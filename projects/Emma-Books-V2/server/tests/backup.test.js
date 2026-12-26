import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function listFilesRecursive(root) {
  if (!fs.existsSync(root)) return [];

  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(root, entry.name);
    return entry.isDirectory() ? listFilesRecursive(fullPath) : [fullPath];
  });
}

test("disaster-recovery backup includes uploaded book files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub-backup-test-"));
  const dataDir = path.join(root, "data");
  const booksDir = path.join(dataDir, "books");
  const backupDir = path.join(root, "backups");

  fs.mkdirSync(booksDir, { recursive: true });

  const db = openDatabase(dataDir);
  const repository = createRepository(db);

  const book = repository.addBook({
    title: "Backup fixture",
    originalFilename: "fixture.pdf",
    storedFilename: "fixture-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  const storedPath = path.join(booksDir, book.stored_filename);
  fs.writeFileSync(storedPath, "%PDF-1.4 backup fixture");
  db.close();

  try {
    const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

    const result = spawnSync(process.execPath, ["server/src/backup.js"], {
      cwd: projectRoot,
      env: {
        ...process.env,
        AYOUB_OS_DATA_DIR: dataDir,
        AYOUB_OS_BOOKS_DIR: booksDir,
      },
      encoding: "utf8",
    });

    assert.equal(
      result.status,
      0,
      `Backup command failed:\n${result.stderr || result.stdout}`,
    );

    const files = listFilesRecursive(backupDir);

    assert.ok(
      files.some((file) => path.basename(file).endsWith(".json")),
      "Backup must retain a JSON data export.",
    );

    assert.ok(
      files.some((file) => path.basename(file) === "fixture-stored.pdf"),
      "Backup must include the original uploaded book file.",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("disaster-recovery snapshot can restore database and books together", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub-restore-test-"));
  const dataDir = path.join(root, "data");
  const booksDir = path.join(dataDir, "books");
  const backupDir = path.join(root, "backups");

  fs.mkdirSync(booksDir, { recursive: true });

  const db = openDatabase(dataDir);
  const repository = createRepository(db);

  repository.addTask({
    title: "Restore fixture task",
    priority: "high",
  });

  const book = repository.addBook({
    title: "Restore fixture book",
    originalFilename: "restore.pdf",
    storedFilename: "restore-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  fs.writeFileSync(
    path.join(booksDir, book.stored_filename),
    "%PDF-1.4 restore fixture",
  );

  db.close();

  try {
    const projectRoot = fileURLToPath(new URL("../../", import.meta.url));

    const result = spawnSync(process.execPath, ["server/src/backup.js"], {
      cwd: projectRoot,
      env: {
        ...process.env,
        AYOUB_OS_DATA_DIR: dataDir,
        AYOUB_OS_BOOKS_DIR: booksDir,
      },
      encoding: "utf8",
    });

    assert.equal(
      result.status,
      0,
      `Backup command failed:\n${result.stderr || result.stdout}`,
    );

    const snapshotName = fs
      .readdirSync(backupDir, { withFileTypes: true })
      .find((entry) => entry.isDirectory())?.name;

    assert.ok(snapshotName, "Backup snapshot directory must exist.");

    const snapshotDir = path.join(backupDir, snapshotName);
    const databaseBackup = path.join(snapshotDir, "ayoub-os.sqlite");
    const booksBackup = path.join(snapshotDir, "books");

    assert.equal(
      fs.existsSync(databaseBackup),
      true,
      "Snapshot must contain a restorable SQLite database.",
    );

    const restoredDataDir = path.join(root, "restored-data");
    const restoredBooksDir = path.join(restoredDataDir, "books");

    fs.mkdirSync(restoredDataDir, { recursive: true });
    fs.copyFileSync(
      databaseBackup,
      path.join(restoredDataDir, "ayoub-os.sqlite"),
    );
    fs.cpSync(booksBackup, restoredBooksDir, { recursive: true });

    const restoredDb = openDatabase(restoredDataDir);
    const restoredRepository = createRepository(restoredDb);

    try {
      assert.ok(
        restoredRepository
          .listTasks()
          .some((task) => task.title === "Restore fixture task"),
      );

      const restoredBook = restoredRepository
        .listBooks()
        .find((item) => item.title === "Restore fixture book");

      assert.ok(restoredBook);
      assert.equal(
        fs.existsSync(
          path.join(restoredBooksDir, restoredBook.stored_filename),
        ),
        true,
      );
    } finally {
      restoredDb.close();
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
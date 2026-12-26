import fs from "node:fs";
import path from "node:path";
import { backup } from "node:sqlite";
import { loadConfig } from "./config.js";
import { openDatabase } from "./database.js";
import { createRepository } from "./repository.js";

const config = loadConfig();
const database = openDatabase(config.dataDir);
const repository = createRepository(database);

const backupDir = path.resolve(config.dataDir, "..", "backups");
fs.mkdirSync(backupDir, { recursive: true });

const exportedAt = new Date().toISOString();
const stamp = exportedAt.replaceAll(":", "-");
const snapshotDir = path.join(backupDir, `ayoub-os-${stamp}`);
const dataOutputPath = path.join(snapshotDir, "data.json");
const databaseOutputPath = path.join(snapshotDir, "ayoub-os.sqlite");
const manifestOutputPath = path.join(snapshotDir, "manifest.json");
const booksOutputDir = path.join(snapshotDir, "books");

fs.mkdirSync(snapshotDir, { recursive: true });

let completed = false;

try {
  await backup(database, databaseOutputPath);

  fs.writeFileSync(
    dataOutputPath,
    JSON.stringify(
      {
        exportedAt,
        version: 2,
        data: repository.exportAll(),
      },
      null,
      2,
    ),
  );

  if (fs.existsSync(config.booksDir)) {
    fs.cpSync(config.booksDir, booksOutputDir, { recursive: true });
  } else {
    fs.mkdirSync(booksOutputDir, { recursive: true });
  }

  fs.writeFileSync(
    manifestOutputPath,
    JSON.stringify(
      {
        format: "ayoub-os-disaster-recovery",
        version: 1,
        exportedAt,
        dataFile: "data.json",
        databaseFile: "ayoub-os.sqlite",
        booksDirectory: "books",
      },
      null,
      2,
    ),
  );

  completed = true;
} finally {
  database.close();

  if (!completed) {
    fs.rmSync(snapshotDir, { recursive: true, force: true });
  }
}

console.log(`Backup created: ${snapshotDir}`);

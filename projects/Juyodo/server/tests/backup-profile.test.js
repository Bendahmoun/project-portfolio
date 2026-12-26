import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { openDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import {
  createCanonicalBackupProfile,
  createCanonicalEncryptedSnapshot,
  recoveryMetadataForConfig,
} from "../src/backup-profile.js";
import {
  generateRecoveryKey,
  openEncryptedBackupRepository,
} from "../src/encrypted-backup.js";

function tempRoot() {
  return fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "emma-backup-profile-",
    ),
  );
}

function baseConfig(root) {
  const dataDir =
    path.join(
      root,
      "data",
    );

  return {
    host: "127.0.0.1",
    port: 8787,
    dataDir,
    booksDir:
      path.join(
        dataDir,
        "books",
      ),
    dashboardDir:
      path.join(
        root,
        "dashboard",
      ),
    mobileToken:
      "SECRET_MOBILE_TOKEN_9281",
    ollamaUrl:
      "http://127.0.0.1:11434",
    ollamaModel:
      "qwen3:4b",
    includeJournalInAi:
      false,
    saveChatHistory:
      true,
    obsidianVaultDir:
      "",
    courseBookPath:
      path.join(
        root,
        "course.md",
      ),
  };
}

function recursiveFiles(root) {
  if (!fs.existsSync(root)) {
    return [];
  }

  return fs
    .readdirSync(
      root,
      {
        withFileTypes: true,
      },
    )
    .flatMap(
      (entry) => {
        const full =
          path.join(
            root,
            entry.name,
          );

        return entry.isDirectory()
          ? recursiveFiles(full)
          : [full];
      },
    );
}

test(
  "canonical profile uses a consistent SQLite snapshot while the live database remains open",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    const database =
      openDatabase(
        config.dataDir,
      );

    const repository =
      createRepository(
        database,
      );

    try {
      repository.addTask({
        title:
          "CONSISTENT_DB_MARKER_7712",
      });

      const profile =
        await createCanonicalBackupProfile({
          database,
          config,
          workingRoot:
            path.join(
              root,
              "work",
            ),
        });

      try {
        const databaseFile =
          profile.files.find(
            (item) =>
              item.logicalPath ===
              "emma/database/ayoub-os.sqlite",
          );

        assert.ok(
          databaseFile,
        );

        const copied =
          new DatabaseSync(
            databaseFile.sourcePath,
            {
              readOnly: true,
            },
          );

        try {
          assert.equal(
            copied
              .prepare(
                "PRAGMA integrity_check",
              )
              .get()
              .integrity_check,
            "ok",
          );

          assert.equal(
            copied
              .prepare(
                "SELECT COUNT(*) AS count FROM tasks WHERE title=?",
              )
              .get(
                "CONSISTENT_DB_MARKER_7712",
              )
              .count,
            1,
          );
        } finally {
          copied.close();
        }
      } finally {
        profile.cleanup();
      }
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "canonical profile includes every database-referenced uploaded book with exact bytes",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    fs.mkdirSync(
      config.booksDir,
      {
        recursive: true,
      },
    );

    const database =
      openDatabase(
        config.dataDir,
      );

    const repository =
      createRepository(
        database,
      );

    try {
      const book =
        repository.addBook({
          title:
            "Encrypted backup book",
          originalFilename:
            "source.pdf",
          storedFilename:
            "stored-fixture.pdf",
          mimeType:
            "application/pdf",
          totalPages:
            1,
        });

      const marker =
        Buffer.from(
          "%PDF-1.4 BOOK_BYTES_MARKER_4431",
        );

      fs.writeFileSync(
        path.join(
          config.booksDir,
          book.stored_filename,
        ),
        marker,
      );

      const profile =
        await createCanonicalBackupProfile({
          database,
          config,
          workingRoot:
            path.join(
              root,
              "work",
            ),
        });

      try {
        const item =
          profile.files.find(
            (file) =>
              file.logicalPath ===
              "emma/books/stored-fixture.pdf",
          );

        assert.ok(item);

        assert.deepEqual(
          fs.readFileSync(
            item.sourcePath,
          ),
          marker,
        );
      } finally {
        profile.cleanup();
      }
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "canonical profile fails closed when the database references a missing book file",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    fs.mkdirSync(
      config.booksDir,
      {
        recursive: true,
      },
    );

    const database =
      openDatabase(
        config.dataDir,
      );

    const repository =
      createRepository(
        database,
      );

    try {
      repository.addBook({
        title:
          "Missing file fixture",
        originalFilename:
          "missing.pdf",
        storedFilename:
          "missing-stored.pdf",
        mimeType:
          "application/pdf",
        totalPages:
          1,
      });

      await assert.rejects(
        () =>
          createCanonicalBackupProfile({
            database,
            config,
            workingRoot:
              path.join(
                root,
                "work",
              ),
          }),
        /missing uploaded book/i,
      );
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "Obsidian backup keeps user files but excludes editor metadata trash and sync internals",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    const vault =
      path.join(
        root,
        "vault",
      );

    config.obsidianVaultDir =
      vault;

    fs.mkdirSync(
      path.join(
        vault,
        "Arabic",
      ),
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      path.join(
        vault,
        ".obsidian",
      ),
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      path.join(
        vault,
        ".trash",
      ),
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      path.join(
        vault,
        ".stfolder",
      ),
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      path.join(
        vault,
        ".git",
      ),
      {
        recursive: true,
      },
    );

    fs.writeFileSync(
      path.join(
        vault,
        "Arabic",
        "nahw.md",
      ),
      "OBSIDIAN_NOTE_MARKER_1882",
    );

    fs.writeFileSync(
      path.join(
        vault,
        ".obsidian",
        "workspace.json",
      ),
      "DO_NOT_BACK_UP",
    );

    fs.writeFileSync(
      path.join(
        vault,
        ".trash",
        "deleted.md",
      ),
      "DO_NOT_BACK_UP",
    );

    fs.writeFileSync(
      path.join(
        vault,
        ".stfolder",
        "sync",
      ),
      "DO_NOT_BACK_UP",
    );

    fs.writeFileSync(
      path.join(
        vault,
        ".git",
        "index",
      ),
      "DO_NOT_BACK_UP",
    );

    const database =
      openDatabase(
        config.dataDir,
      );

    try {
      const profile =
        await createCanonicalBackupProfile({
          database,
          config,
          workingRoot:
            path.join(
              root,
              "work",
            ),
        });

      try {
        const logical =
          profile.files.map(
            (item) =>
              item.logicalPath,
          );

        assert.ok(
          logical.includes(
            "obsidian/Arabic/nahw.md",
          ),
        );

        assert.equal(
          logical.some(
            (value) =>
              value.includes(
                "/.obsidian/",
              ),
          ),
          false,
        );

        assert.equal(
          logical.some(
            (value) =>
              value.includes(
                "/.trash/",
              ),
          ),
          false,
        );

        assert.equal(
          logical.some(
            (value) =>
              value.includes(
                "/.stfolder/",
              ),
          ),
          false,
        );

        assert.equal(
          logical.some(
            (value) =>
              value.includes(
                "/.git/",
              ),
          ),
          false,
        );
      } finally {
        profile.cleanup();
      }
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "Second Brain checkpoint files are included under their own recovery namespace",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    const secondBrain =
      path.join(
        root,
        "second-brain-checkpoints",
      );

    fs.mkdirSync(
      path.join(
        secondBrain,
        "006",
      ),
      {
        recursive: true,
      },
    );

    fs.writeFileSync(
      path.join(
        secondBrain,
        "006",
        "candidate.zip",
      ),
      "SECOND_BRAIN_ZIP_6628",
    );

    fs.writeFileSync(
      path.join(
        secondBrain,
        "006",
        "candidate.sha256",
      ),
      "SECOND_BRAIN_HASH_6628",
    );

    const database =
      openDatabase(
        config.dataDir,
      );

    try {
      const profile =
        await createCanonicalBackupProfile({
          database,
          config,
          secondBrainCheckpointsDir:
            secondBrain,
          workingRoot:
            path.join(
              root,
              "work",
            ),
        });

      try {
        const logical =
          profile.files.map(
            (item) =>
              item.logicalPath,
          );

        assert.ok(
          logical.includes(
            "second-brain/checkpoints/006/candidate.zip",
          ),
        );

        assert.ok(
          logical.includes(
            "second-brain/checkpoints/006/candidate.sha256",
          ),
        );
      } finally {
        profile.cleanup();
      }
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "recovery metadata preserves useful settings without storing authentication secrets",
  () => {
    const root =
      tempRoot();

    try {
      const config =
        baseConfig(root);

      const metadata =
        recoveryMetadataForConfig(
          config,
        );

      const text =
        JSON.stringify(
          metadata,
        );

      assert.equal(
        text.includes(
          "SECRET_MOBILE_TOKEN_9281",
        ),
        false,
      );

      assert.equal(
        Object.hasOwn(
          metadata,
          "mobileToken",
        ),
        false,
      );

      assert.equal(
        metadata.ollamaModel,
        "qwen3:4b",
      );

      assert.equal(
        metadata.includeJournalInAi,
        false,
      );

      assert.equal(
        metadata.saveChatHistory,
        true,
      );
    } finally {
      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

test(
  "canonical encrypted snapshot contains database books Obsidian and Second Brain while exposing no plaintext markers",
  async () => {
    const root =
      tempRoot();

    const config =
      baseConfig(root);

    const vault =
      path.join(
        root,
        "vault",
      );

    const secondBrain =
      path.join(
        root,
        "second-brain-checkpoints",
      );

    config.obsidianVaultDir =
      vault;

    fs.mkdirSync(
      config.booksDir,
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      vault,
      {
        recursive: true,
      },
    );

    fs.mkdirSync(
      secondBrain,
      {
        recursive: true,
      },
    );

    const database =
      openDatabase(
        config.dataDir,
      );

    const repository =
      createRepository(
        database,
      );

    try {
      repository.addTask({
        title:
          "DB_SECRET_MARKER_8129",
      });

      const book =
        repository.addBook({
          title:
            "Encrypted profile book",
          originalFilename:
            "book.pdf",
          storedFilename:
            "book-stored.pdf",
          mimeType:
            "application/pdf",
          totalPages:
            1,
        });

      fs.writeFileSync(
        path.join(
          config.booksDir,
          book.stored_filename,
        ),
        "%PDF-1.4 BOOK_SECRET_MARKER_7124",
      );

      fs.writeFileSync(
        path.join(
          vault,
          "note.md",
        ),
        "OBSIDIAN_SECRET_MARKER_5529",
      );

      fs.writeFileSync(
        path.join(
          secondBrain,
          "checkpoint.zip",
        ),
        "SECOND_BRAIN_SECRET_MARKER_3351",
      );

      const repositoryRoot =
        path.join(
          root,
          "encrypted-repository",
        );

      const recoveryKey =
        generateRecoveryKey();

      const result =
        await createCanonicalEncryptedSnapshot({
          repositoryRoot,
          recoveryKey,
          database,
          config,
          secondBrainCheckpointsDir:
            secondBrain,
          workingRoot:
            path.join(
              root,
              "work",
            ),
          metadata: {
            reason:
              "synthetic-test",
          },
        });

      assert.equal(
        result.verification.ok,
        true,
      );

      const encryptedRepository =
        openEncryptedBackupRepository(
          repositoryRoot,
          recoveryKey,
        );

      const manifest =
        encryptedRepository.loadSnapshot(
          result.snapshot.snapshotId,
        );

      const logical =
        manifest.files.map(
          (item) =>
            item.logicalPath,
        );

      assert.ok(
        logical.includes(
          "emma/database/ayoub-os.sqlite",
        ),
      );

      assert.ok(
        logical.includes(
          "emma/books/book-stored.pdf",
        ),
      );

      assert.ok(
        logical.includes(
          "obsidian/note.md",
        ),
      );

      assert.ok(
        logical.includes(
          "second-brain/checkpoints/checkpoint.zip",
        ),
      );

      assert.ok(
        logical.includes(
          "recovery/profile.json",
        ),
      );

      const repositoryText =
        recursiveFiles(
          repositoryRoot,
        )
          .map(
            (file) =>
              fs.readFileSync(
                file,
              ).toString(
                "utf8",
              ),
          )
          .join("\n");

      for (const marker of [
        "DB_SECRET_MARKER_8129",
        "BOOK_SECRET_MARKER_7124",
        "OBSIDIAN_SECRET_MARKER_5529",
        "SECOND_BRAIN_SECRET_MARKER_3351",
        "SECRET_MOBILE_TOKEN_9281",
      ]) {
        assert.equal(
          repositoryText.includes(
            marker,
          ),
          false,
          marker,
        );
      }
    } finally {
      database.close();

      fs.rmSync(
        root,
        {
          recursive: true,
          force: true,
        },
      );
    }
  },
);

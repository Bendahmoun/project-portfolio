import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DatabaseSync,
  backup,
} from "node:sqlite";

import {
  initializeEncryptedBackupRepository,
  openEncryptedBackupRepository,
} from "./encrypted-backup.js";

const OBSIDIAN_EXCLUDED_DIRECTORIES =
  new Set([
    ".obsidian",
    ".trash",
    ".stfolder",
    ".git",
  ]);

function requireDatabase(
  database,
) {
  if (
    !database ||
    typeof database.prepare !==
      "function"
  ) {
    throw new Error(
      "An open SQLite database is required.",
    );
  }
}

function makeWorkingDirectory(
  workingRoot,
) {
  const parent =
    workingRoot
      ? path.resolve(
          workingRoot,
        )
      : os.tmpdir();

  fs.mkdirSync(
    parent,
    {
      recursive: true,
    },
  );

  return fs.mkdtempSync(
    path.join(
      parent,
      "emma-backup-profile-",
    ),
  );
}

function normalizedRelativePath(
  value,
) {
  return value
    .split(
      path.sep,
    )
    .join("/");
}

function assertDirectory(
  directory,
  label,
) {
  if (
    !fs.existsSync(
      directory,
    )
  ) {
    throw new Error(
      `${label} does not exist: ${directory}`,
    );
  }

  const stat =
    fs.lstatSync(
      directory,
    );

  if (
    stat.isSymbolicLink() ||
    !stat.isDirectory()
  ) {
    throw new Error(
      `${label} must be a real directory: ${directory}`,
    );
  }
}

function collectRegularFiles(
  rootValue,
  {
    excludeDirectories =
      new Set(),
  } = {},
) {
  const root =
    path.resolve(
      rootValue,
    );

  assertDirectory(
    root,
    "Backup source directory",
  );

  const result = [];

  function walk(
    directory,
    relativeDirectory = "",
  ) {
    const entries =
      fs.readdirSync(
        directory,
        {
          withFileTypes: true,
        },
      )
        .sort(
          (a, b) =>
            a.name.localeCompare(
              b.name,
            ),
        );

    for (
      const entry of
      entries
    ) {
      if (
        excludeDirectories.has(
          entry.name,
        ) &&
        entry.isDirectory()
      ) {
        continue;
      }

      const fullPath =
        path.join(
          directory,
          entry.name,
        );

      const relativePath =
        relativeDirectory
          ? path.join(
              relativeDirectory,
              entry.name,
            )
          : entry.name;

      const stat =
        fs.lstatSync(
          fullPath,
        );

      if (
        stat.isSymbolicLink()
      ) {
        throw new Error(
          `Backup source contains a symbolic link or junction: ${fullPath}`,
        );
      }

      if (
        stat.isDirectory()
      ) {
        walk(
          fullPath,
          relativePath,
        );

        continue;
      }

      if (
        !stat.isFile()
      ) {
        throw new Error(
          `Backup source contains an unsupported filesystem entry: ${fullPath}`,
        );
      }

      result.push({
        sourcePath:
          fullPath,
        relativePath:
          normalizedRelativePath(
            relativePath,
          ),
      });
    }
  }

  walk(root);

  return result;
}

function verifySqliteSnapshot(
  databasePath,
) {
  const database =
    new DatabaseSync(
      databasePath,
      {
        readOnly: true,
      },
    );

  try {
    const row =
      database
        .prepare(
          "PRAGMA integrity_check",
        )
        .get();

    if (
      row?.integrity_check !==
      "ok"
    ) {
      throw new Error(
        "SQLite backup integrity_check failed.",
      );
    }
  } finally {
    database.close();
  }
}

function referencedBooks(
  database,
) {
  return database
    .prepare(
      `SELECT
         id,
         stored_filename
       FROM books
       ORDER BY id`,
    )
    .all();
}

function safeStoredFilename(
  value,
) {
  if (
    typeof value !==
      "string" ||
    !value ||
    path.basename(value) !==
      value
  ) {
    throw new Error(
      "Database contains an unsafe stored book filename.",
    );
  }

  return value;
}

export function recoveryMetadataForConfig(
  config = {},
) {
  return {
    format:
      "emma-recovery-profile",
    version: 1,
    host:
      config.host ??
      "127.0.0.1",
    port:
      config.port ??
      8787,
    ollamaUrl:
      config.ollamaUrl ??
      "http://127.0.0.1:11434",
    ollamaModel:
      config.ollamaModel ??
      "qwen3:4b",
    includeJournalInAi:
      Boolean(
        config.includeJournalInAi,
      ),
    saveChatHistory:
      config.saveChatHistory !==
      false,
    obsidianEnabled:
      Boolean(
        config.obsidianVaultDir,
      ),
  };
}

export async function createCanonicalBackupProfile({
  database,
  config,
  secondBrainCheckpointsDir = "",
  workingRoot = "",
} = {}) {
  requireDatabase(
    database,
  );

  if (
    !config ||
    typeof config !==
      "object"
  ) {
    throw new Error(
      "Backup configuration is required.",
    );
  }

  const workDir =
    makeWorkingDirectory(
      workingRoot,
    );

  let complete = false;

  const cleanup = () => {
    fs.rmSync(
      workDir,
      {
        recursive: true,
        force: true,
      },
    );
  };

  try {
    const files = [];

    const snapshotDatabasePath =
      path.join(
        workDir,
        "ayoub-os.sqlite",
      );

    await backup(
      database,
      snapshotDatabasePath,
    );

    verifySqliteSnapshot(
      snapshotDatabasePath,
    );

    files.push({
      logicalPath:
        "emma/database/ayoub-os.sqlite",
      sourcePath:
        snapshotDatabasePath,
    });

    const books =
      referencedBooks(
        database,
      );

    if (
      books.length
    ) {
      const booksDir =
        path.resolve(
          config.booksDir,
        );

      assertDirectory(
        booksDir,
        "Uploaded books directory",
      );

      for (
        const book of
        books
      ) {
        const filename =
          safeStoredFilename(
            book.stored_filename,
          );

        const sourcePath =
          path.join(
            booksDir,
            filename,
          );

        if (
          !fs.existsSync(
            sourcePath,
          ) ||
          !fs.lstatSync(
            sourcePath,
          ).isFile()
        ) {
          throw new Error(
            `Missing uploaded book file referenced by the database: ${filename}`,
          );
        }

        if (
          fs.lstatSync(
            sourcePath,
          ).isSymbolicLink()
        ) {
          throw new Error(
            `Uploaded book file cannot be a symbolic link: ${filename}`,
          );
        }

        files.push({
          logicalPath:
            `emma/books/${filename}`,
          sourcePath,
        });
      }
    }

    let obsidianFileCount = 0;

    if (
      config.obsidianVaultDir
    ) {
      const vault =
        path.resolve(
          config.obsidianVaultDir,
        );

      const vaultFiles =
        collectRegularFiles(
          vault,
          {
            excludeDirectories:
              OBSIDIAN_EXCLUDED_DIRECTORIES,
          },
        );

      for (
        const file of
        vaultFiles
      ) {
        files.push({
          logicalPath:
            `obsidian/${file.relativePath}`,
          sourcePath:
            file.sourcePath,
        });
      }

      obsidianFileCount =
        vaultFiles.length;
    }

    let secondBrainFileCount = 0;

    if (
      secondBrainCheckpointsDir
    ) {
      const checkpointRoot =
        path.resolve(
          secondBrainCheckpointsDir,
        );

      const checkpointFiles =
        collectRegularFiles(
          checkpointRoot,
        );

      for (
        const file of
        checkpointFiles
      ) {
        files.push({
          logicalPath:
            `second-brain/checkpoints/${file.relativePath}`,
          sourcePath:
            file.sourcePath,
        });
      }

      secondBrainFileCount =
        checkpointFiles.length;
    }

    const recoveryMetadata = {
      ...recoveryMetadataForConfig(
        config,
      ),
      createdAt:
        new Date()
          .toISOString(),
      contents: {
        database: true,
        referencedBooks:
          books.length,
        obsidianFiles:
          obsidianFileCount,
        secondBrainCheckpointFiles:
          secondBrainFileCount,
      },
    };

    files.push({
      logicalPath:
        "recovery/profile.json",
      bytes:
        Buffer.from(
          `${JSON.stringify(
            recoveryMetadata,
            null,
            2,
          )}\n`,
          "utf8",
        ),
    });

    const logicalPaths =
      files.map(
        (item) =>
          item.logicalPath,
      );

    if (
      new Set(
        logicalPaths,
      ).size !==
      logicalPaths.length
    ) {
      throw new Error(
        "Backup profile contains duplicate logical paths.",
      );
    }

    complete = true;

    return {
      files,
      recoveryMetadata,
      workDir,
      cleanup,
    };
  } finally {
    if (
      !complete
    ) {
      cleanup();
    }
  }
}

export async function createCanonicalEncryptedSnapshot({
  repositoryRoot,
  recoveryKey,
  database,
  config,
  secondBrainCheckpointsDir = "",
  workingRoot = "",
  metadata = {},
} = {}) {
  if (
    typeof repositoryRoot !==
      "string" ||
    !repositoryRoot.trim()
  ) {
    throw new Error(
      "repositoryRoot is required.",
    );
  }

  initializeEncryptedBackupRepository(
    repositoryRoot,
    recoveryKey,
  );

  const encryptedRepository =
    openEncryptedBackupRepository(
      repositoryRoot,
      recoveryKey,
    );

  const profile =
    await createCanonicalBackupProfile({
      database,
      config,
      secondBrainCheckpointsDir,
      workingRoot,
    });

  try {
    const snapshot =
      encryptedRepository.createSnapshot(
        profile.files,
        {
          kind:
            "emma-canonical-backup",
          profileVersion:
            1,
          ...metadata,
        },
      );

    const verification =
      encryptedRepository.verifySnapshot(
        snapshot.snapshotId,
      );

    if (
      !verification.ok
    ) {
      throw new Error(
        "Encrypted snapshot verification failed.",
      );
    }

    return {
      snapshot,
      verification,
      recoveryMetadata:
        profile.recoveryMetadata,
    };
  } finally {
    profile.cleanup();
  }
}

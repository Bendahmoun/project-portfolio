import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadConfig,
} from "./config.js";

import {
  openDatabase,
} from "./database.js";

import {
  createCanonicalEncryptedSnapshot,
} from "./backup-profile.js";

const repositoryRoot =
  process.env
    .EMMA_BACKUP_REPOSITORY_DIR ??
  "";

const recoveryKey =
  process.env
    .EMMA_BACKUP_RECOVERY_KEY ??
  "";

if (
  !repositoryRoot.trim()
) {
  throw new Error(
    "EMMA_BACKUP_REPOSITORY_DIR is required.",
  );
}

if (
  !recoveryKey.trim()
) {
  throw new Error(
    "EMMA_BACKUP_RECOVERY_KEY is required.",
  );
}

const defaultSecondBrain =
  path.join(
    os.homedir(),
    "Emma",
    "Checkpoints",
    "Second Brain",
  );

const configuredSecondBrain =
  process.env
    .EMMA_SECOND_BRAIN_CHECKPOINTS_DIR;

const secondBrainCheckpointsDir =
  configuredSecondBrain !==
  undefined
    ? configuredSecondBrain
    : fs.existsSync(
          defaultSecondBrain,
        )
      ? defaultSecondBrain
      : "";

const config =
  loadConfig();

const database =
  openDatabase(
    config.dataDir,
  );

try {
  const result =
    await createCanonicalEncryptedSnapshot({
      repositoryRoot:
        path.resolve(
          repositoryRoot,
        ),
      recoveryKey,
      database,
      config,
      secondBrainCheckpointsDir,
      metadata: {
        createdBy:
          "Ayoub OS encrypted backup command",
      },
    });

  console.log(
    `Encrypted backup snapshot: ${result.snapshot.snapshotId}`,
  );

  console.log(
    `Files: ${result.snapshot.fileCount}`,
  );

  console.log(
    `Logical bytes: ${result.snapshot.totalBytes}`,
  );

  console.log(
    `New encrypted objects: ${result.snapshot.newObjects}`,
  );

  console.log(
    `Reused encrypted objects: ${result.snapshot.reusedObjects}`,
  );

  console.log(
    `Verification: ${result.verification.ok ? "PASS" : "FAIL"}`,
  );
} finally {
  database.close();
}

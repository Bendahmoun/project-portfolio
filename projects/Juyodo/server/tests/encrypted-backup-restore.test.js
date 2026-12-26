import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  generateRecoveryKey,
  initializeEncryptedBackupRepository,
  openEncryptedBackupRepository,
} from "../src/encrypted-backup.js";

function tempRoot() {
  return fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "emma-restore-test-",
    ),
  );
}

function objectFileFor(
  repositoryRoot,
  objectId,
) {
  return path.join(
    repositoryRoot,
    "objects",
    objectId.slice(0, 2),
    `${objectId}.blob`,
  );
}

test(
  "encrypted snapshot restores exact nested file bytes and verifies them independently",
  () => {
    const root = tempRoot();

    try {
      const repositoryRoot =
        path.join(
          root,
          "repository",
        );

      const destination =
        path.join(
          root,
          "restore",
        );

      const key =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        repositoryRoot,
        key,
      );

      const repository =
        openEncryptedBackupRepository(
          repositoryRoot,
          key,
          {
            chunkSize: 4,
          },
        );

      const first =
        Buffer.from(
          "AAAABBBBCCCC",
        );

      const second =
        Buffer.from([
          0,
          1,
          2,
          3,
          255,
          254,
        ]);

      const snapshot =
        repository.createSnapshot([
          {
            logicalPath:
              "emma/database/test.sqlite",
            bytes: first,
          },
          {
            logicalPath:
              "obsidian/nested/note.bin",
            bytes: second,
          },
          {
            logicalPath:
              "recovery/empty.txt",
            bytes:
              Buffer.alloc(0),
          },
        ]);

      const restored =
        repository.restoreSnapshot(
          snapshot.snapshotId,
          destination,
        );

      assert.equal(
        restored.fileCount,
        3,
      );

      assert.deepEqual(
        fs.readFileSync(
          path.join(
            destination,
            "emma",
            "database",
            "test.sqlite",
          ),
        ),
        first,
      );

      assert.deepEqual(
        fs.readFileSync(
          path.join(
            destination,
            "obsidian",
            "nested",
            "note.bin",
          ),
        ),
        second,
      );

      assert.equal(
        fs.statSync(
          path.join(
            destination,
            "recovery",
            "empty.txt",
          ),
        ).size,
        0,
      );

      const verification =
        repository.verifyRestoredSnapshot(
          snapshot.snapshotId,
          destination,
        );

      assert.equal(
        verification.ok,
        true,
      );

      assert.equal(
        verification.fileCount,
        3,
      );

      assert.equal(
        verification.totalBytes,
        first.length +
          second.length,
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
  "restore refuses an existing destination and never overwrites its contents",
  () => {
    const root = tempRoot();

    try {
      const repositoryRoot =
        path.join(
          root,
          "repository",
        );

      const destination =
        path.join(
          root,
          "existing",
        );

      fs.mkdirSync(
        destination,
        {
          recursive: true,
        },
      );

      const sentinel =
        path.join(
          destination,
          "KEEP.txt",
        );

      fs.writeFileSync(
        sentinel,
        "KEEP_ME",
      );

      const key =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        repositoryRoot,
        key,
      );

      const repository =
        openEncryptedBackupRepository(
          repositoryRoot,
          key,
        );

      const snapshot =
        repository.createSnapshot([
          {
            logicalPath:
              "x.txt",
            bytes:
              Buffer.from(
                "new",
              ),
          },
        ]);

      assert.throws(
        () =>
          repository.restoreSnapshot(
            snapshot.snapshotId,
            destination,
          ),
        /must not already exist/i,
      );

      assert.equal(
        fs.readFileSync(
          sentinel,
          "utf8",
        ),
        "KEEP_ME",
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
  "corrupted encrypted data fails before publishing the restore destination",
  () => {
    const root = tempRoot();

    try {
      const repositoryRoot =
        path.join(
          root,
          "repository",
        );

      const destination =
        path.join(
          root,
          "restore",
        );

      const key =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        repositoryRoot,
        key,
      );

      const repository =
        openEncryptedBackupRepository(
          repositoryRoot,
          key,
        );

      const snapshot =
        repository.createSnapshot([
          {
            logicalPath:
              "x.txt",
            bytes:
              Buffer.from(
                "CORRUPT_ME",
              ),
          },
        ]);

      const manifest =
        repository.loadSnapshot(
          snapshot.snapshotId,
        );

      const objectId =
        manifest.files[0]
          .chunks[0].id;

      const objectFile =
        objectFileFor(
          repositoryRoot,
          objectId,
        );

      const bytes =
        fs.readFileSync(
          objectFile,
        );

      bytes[
        bytes.length - 1
      ] ^= 1;

      fs.writeFileSync(
        objectFile,
        bytes,
      );

      assert.throws(
        () =>
          repository.restoreSnapshot(
            snapshot.snapshotId,
            destination,
          ),
        /authentication/i,
      );

      assert.equal(
        fs.existsSync(
          destination,
        ),
        false,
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
  "restored snapshot verification detects changed and unexpected plaintext files",
  () => {
    const root = tempRoot();

    try {
      const repositoryRoot =
        path.join(
          root,
          "repository",
        );

      const firstDestination =
        path.join(
          root,
          "restore-a",
        );

      const secondDestination =
        path.join(
          root,
          "restore-b",
        );

      const key =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        repositoryRoot,
        key,
      );

      const repository =
        openEncryptedBackupRepository(
          repositoryRoot,
          key,
          {
            chunkSize: 4,
          },
        );

      const snapshot =
        repository.createSnapshot([
          {
            logicalPath:
              "x.txt",
            bytes:
              Buffer.from(
                "ABCDEFGH",
              ),
          },
        ]);

      repository.restoreSnapshot(
        snapshot.snapshotId,
        firstDestination,
      );

      fs.writeFileSync(
        path.join(
          firstDestination,
          "x.txt",
        ),
        "XXXXXXXX",
      );

      assert.throws(
        () =>
          repository.verifyRestoredSnapshot(
            snapshot.snapshotId,
            firstDestination,
          ),
        /identity mismatch/i,
      );

      repository.restoreSnapshot(
        snapshot.snapshotId,
        secondDestination,
      );

      fs.writeFileSync(
        path.join(
          secondDestination,
          "unexpected.txt",
        ),
        "unexpected",
      );

      assert.throws(
        () =>
          repository.verifyRestoredSnapshot(
            snapshot.snapshotId,
            secondDestination,
          ),
        /inventory mismatch/i,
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

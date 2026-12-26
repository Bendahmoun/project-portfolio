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

function makeTempRoot() {
  return fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "emma-encrypted-backup-",
    ),
  );
}

function listFilesRecursive(
  root,
) {
  if (
    !fs.existsSync(root)
  ) {
    return [];
  }

  return fs
    .readdirSync(
      root,
      {
        withFileTypes:
          true,
      },
    )
    .flatMap(
      (entry) => {
        const filePath =
          path.join(
            root,
            entry.name,
          );

        return entry.isDirectory()
          ? listFilesRecursive(
              filePath,
            )
          : [filePath];
      },
    );
}

test(
  "encrypted repository requires its separate recovery key and never stores that key",
  () => {
    const root =
      makeTempRoot();

    try {
      const recoveryKey =
        generateRecoveryKey();

      assert.equal(
        Buffer.from(
          recoveryKey,
          "base64url",
        ).length,
        32,
      );

      const metadata =
        initializeEncryptedBackupRepository(
          root,
          recoveryKey,
        );

      assert.equal(
        metadata.version,
        1,
      );

      const repositoryJson =
        fs.readFileSync(
          path.join(
            root,
            "repository.json",
          ),
          "utf8",
        );

      assert.equal(
        repositoryJson.includes(
          recoveryKey,
        ),
        false,
      );

      const repository =
        openEncryptedBackupRepository(
          root,
          recoveryKey,
        );

      assert.equal(
        repository.repositoryId,
        metadata.repositoryId,
      );

      assert.throws(
        () =>
          openEncryptedBackupRepository(
            root,
            generateRecoveryKey(),
          ),
        /authentication|Recovery key/i,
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
  "snapshot contents and manifest stay encrypted while the snapshot verifies",
  () => {
    const root =
      makeTempRoot();

    try {
      const recoveryKey =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        root,
        recoveryKey,
      );

      const repository =
        openEncryptedBackupRepository(
          root,
          recoveryKey,
          {
            chunkSize: 8,
          },
        );

      const marker =
        "SECRET_MARKER_ABC";

      const snapshot =
        repository.createSnapshot(
          [
            {
              logicalPath:
                "emma/data/a.txt",
              bytes:
                Buffer.from(
                  marker,
                ),
            },
          ],
          {
            kind: "test",
          },
        );

      assert.equal(
        snapshot.fileCount,
        1,
      );

      assert.equal(
        repository.verifySnapshot(
          snapshot.snapshotId,
        ).ok,
        true,
      );

      const storedText =
        listFilesRecursive(
          root,
        )
          .map(
            (file) =>
              fs.readFileSync(
                file,
              ),
          )
          .map(
            (bytes) =>
              bytes.toString(
                "utf8",
              ),
          )
          .join("\n");

      assert.equal(
        storedText.includes(
          marker,
        ),
        false,
      );

      const manifest =
        repository.loadSnapshot(
          snapshot.snapshotId,
        );

      assert.equal(
        manifest.files[0]
          .logicalPath,
        "emma/data/a.txt",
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
  "unchanged encrypted chunks are reused by later snapshots",
  () => {
    const root =
      makeTempRoot();

    try {
      const recoveryKey =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        root,
        recoveryKey,
      );

      const repository =
        openEncryptedBackupRepository(
          root,
          recoveryKey,
          {
            chunkSize: 4,
          },
        );

      const first =
        repository.createSnapshot([
          {
            logicalPath:
              "x.bin",
            bytes:
              Buffer.from(
                "AAAABBBBCCCC",
              ),
          },
        ]);

      assert.equal(
        first.newObjects,
        3,
      );

      const before =
        listFilesRecursive(
          path.join(
            root,
            "objects",
          ),
        ).length;

      const second =
        repository.createSnapshot([
          {
            logicalPath:
              "x.bin",
            bytes:
              Buffer.from(
                "AAAABBBBZZZZ",
              ),
          },
        ]);

      const after =
        listFilesRecursive(
          path.join(
            root,
            "objects",
          ),
        ).length;

      assert.equal(
        second.reusedObjects,
        2,
      );

      assert.equal(
        second.newObjects,
        1,
      );

      assert.equal(
        after,
        before + 1,
      );

      assert.equal(
        repository.listSnapshots()
          .length,
        2,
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
  "encrypted object corruption is detected instead of being silently accepted",
  () => {
    const root =
      makeTempRoot();

    try {
      const recoveryKey =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        root,
        recoveryKey,
      );

      const repository =
        openEncryptedBackupRepository(
          root,
          recoveryKey,
          {
            chunkSize: 64,
          },
        );

      const snapshot =
        repository.createSnapshot([
          {
            logicalPath:
              "x.txt",
            bytes:
              Buffer.from(
                "corrupt-me",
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
        path.join(
          root,
          "objects",
          objectId.slice(
            0,
            2,
          ),
          `${objectId}.blob`,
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
          repository.verifySnapshot(
            snapshot.snapshotId,
          ),
        /authentication/i,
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
  "unsafe or duplicate logical paths never publish a snapshot",
  () => {
    const root =
      makeTempRoot();

    try {
      const recoveryKey =
        generateRecoveryKey();

      initializeEncryptedBackupRepository(
        root,
        recoveryKey,
      );

      const repository =
        openEncryptedBackupRepository(
          root,
          recoveryKey,
        );

      assert.throws(
        () =>
          repository.createSnapshot([
            {
              logicalPath:
                "../x",
              bytes:
                Buffer.from(
                  "x",
                ),
            },
          ]),
        /Unsafe/,
      );

      assert.throws(
        () =>
          repository.createSnapshot([
            {
              logicalPath:
                "x",
              bytes:
                Buffer.from(
                  "a",
                ),
            },
            {
              logicalPath:
                "x",
              bytes:
                Buffer.from(
                  "b",
                ),
            },
          ]),
        /Duplicate/,
      );

      assert.equal(
        repository.listSnapshots()
          .length,
        0,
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

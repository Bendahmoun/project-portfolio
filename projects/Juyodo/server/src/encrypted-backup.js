import fs from "node:fs";
import path from "node:path";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

const REPOSITORY_FORMAT =
  "emma-encrypted-backup-repository";

const REPOSITORY_VERSION = 1;

const SNAPSHOT_FORMAT =
  "emma-encrypted-backup-snapshot";

const SNAPSHOT_VERSION = 1;

const DEFAULT_CHUNK_SIZE =
  4 * 1024 * 1024;

const OBJECT_MAGIC =
  Buffer.from("EOBJv001");

const MANIFEST_MAGIC =
  Buffer.from("EMANv001");

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

const KEY_CHECK_TEXT =
  Buffer.from(
    "emma-backup-key-check-v1",
    "utf8",
  );

function requireDirectoryValue(
  value,
  field,
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      `${field} is required.`,
    );
  }

  return path.resolve(value);
}

function normalizeMasterKey(
  recoveryKey,
) {
  if (
    typeof recoveryKey !== "string" ||
    !recoveryKey.trim()
  ) {
    throw new Error(
      "Recovery key is required.",
    );
  }

  const value =
    recoveryKey.trim();

  let bytes;

  try {
    bytes =
      Buffer.from(
        value,
        "base64url",
      );
  } catch {
    throw new Error(
      "Recovery key is invalid.",
    );
  }

  if (
    bytes.length !== KEY_BYTES ||
    bytes.toString("base64url") !==
      value
  ) {
    throw new Error(
      "Recovery key is invalid.",
    );
  }

  return bytes;
}

function deriveKeys(
  masterKey,
  repositoryId,
) {
  const salt =
    Buffer.from(
      `emma-backup:${repositoryId}`,
      "utf8",
    );

  return {
    encryptionKey:
      Buffer.from(
        hkdfSync(
          "sha256",
          masterKey,
          salt,
          Buffer.from(
            "encryption-v1",
          ),
          KEY_BYTES,
        ),
      ),

    objectIdKey:
      Buffer.from(
        hkdfSync(
          "sha256",
          masterKey,
          salt,
          Buffer.from(
            "object-id-v1",
          ),
          KEY_BYTES,
        ),
      ),
  };
}

function encryptPacked(
  magic,
  plaintext,
  key,
  aad,
) {
  const nonce =
    randomBytes(
      NONCE_BYTES,
    );

  const cipher =
    createCipheriv(
      "aes-256-gcm",
      key,
      nonce,
    );

  cipher.setAAD(aad);

  const ciphertext =
    Buffer.concat([
      cipher.update(
        plaintext,
      ),
      cipher.final(),
    ]);

  const tag =
    cipher.getAuthTag();

  return Buffer.concat([
    magic,
    nonce,
    tag,
    ciphertext,
  ]);
}

function decryptPacked(
  expectedMagic,
  packed,
  key,
  aad,
) {
  const headerBytes =
    expectedMagic.length +
    NONCE_BYTES +
    TAG_BYTES;

  if (
    !Buffer.isBuffer(packed) ||
    packed.length <
      headerBytes
  ) {
    throw new Error(
      "Encrypted backup payload is truncated.",
    );
  }

  const magic =
    packed.subarray(
      0,
      expectedMagic.length,
    );

  if (
    !timingSafeEqual(
      magic,
      expectedMagic,
    )
  ) {
    throw new Error(
      "Encrypted backup payload format is invalid.",
    );
  }

  const nonceStart =
    expectedMagic.length;

  const tagStart =
    nonceStart +
    NONCE_BYTES;

  const bodyStart =
    tagStart +
    TAG_BYTES;

  const nonce =
    packed.subarray(
      nonceStart,
      tagStart,
    );

  const tag =
    packed.subarray(
      tagStart,
      bodyStart,
    );

  const ciphertext =
    packed.subarray(
      bodyStart,
    );

  try {
    const decipher =
      createDecipheriv(
        "aes-256-gcm",
        key,
        nonce,
      );

    decipher.setAAD(aad);
    decipher.setAuthTag(tag);

    return Buffer.concat([
      decipher.update(
        ciphertext,
      ),
      decipher.final(),
    ]);
  } catch {
    throw new Error(
      "Encrypted backup authentication failed.",
    );
  }
}

function encryptSmallJsonValue(
  plaintext,
  key,
  aad,
) {
  return encryptPacked(
    Buffer.alloc(0),
    plaintext,
    key,
    aad,
  ).toString("base64url");
}

function decryptSmallJsonValue(
  value,
  key,
  aad,
) {
  let packed;

  try {
    packed =
      Buffer.from(
        value,
        "base64url",
      );
  } catch {
    throw new Error(
      "Encrypted backup key check is invalid.",
    );
  }

  return decryptPacked(
    Buffer.alloc(0),
    packed,
    key,
    aad,
  );
}

function atomicWriteNew(
  filePath,
  bytes,
) {
  fs.mkdirSync(
    path.dirname(
      filePath,
    ),
    {
      recursive: true,
    },
  );

  const temporaryPath =
    `${filePath}.tmp-${randomUUID()}`;

  let handle;

  try {
    handle =
      fs.openSync(
        temporaryPath,
        "wx",
        0o600,
      );

    fs.writeFileSync(
      handle,
      bytes,
    );

    fs.fsyncSync(
      handle,
    );

    fs.closeSync(
      handle,
    );

    handle =
      undefined;

    fs.renameSync(
      temporaryPath,
      filePath,
    );
  } finally {
    if (
      handle !==
      undefined
    ) {
      fs.closeSync(
        handle,
      );
    }

    fs.rmSync(
      temporaryPath,
      {
        force: true,
      },
    );
  }
}

function normalizeLogicalPath(
  value,
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      "Backup logicalPath is required.",
    );
  }

  const normalized =
    value
      .trim()
      .replaceAll(
        "\\",
        "/",
      );

  if (
    normalized.startsWith("/") ||
    /^[A-Za-z]:\//.test(
      normalized,
    ) ||
    normalized
      .split("/")
      .some(
        (part) =>
          !part ||
          part === "." ||
          part === "..",
      )
  ) {
    throw new Error(
      `Unsafe backup logicalPath: ${value}`,
    );
  }

  return normalized;
}

function objectIdFor(
  bytes,
  objectIdKey,
) {
  return createHmac(
    "sha256",
    objectIdKey,
  )
    .update(bytes)
    .digest("hex");
}

function objectPath(
  rootDir,
  objectId,
) {
  return path.join(
    rootDir,
    "objects",
    objectId.slice(0, 2),
    `${objectId}.blob`,
  );
}

function objectAad(
  repositoryId,
  objectId,
) {
  return Buffer.from(
    `emma-object-v1:${repositoryId}:${objectId}`,
    "utf8",
  );
}

function manifestAad(
  repositoryId,
  snapshotId,
) {
  return Buffer.from(
    `emma-manifest-v1:${repositoryId}:${snapshotId}`,
    "utf8",
  );
}

function keyCheckAad(
  repositoryId,
) {
  return Buffer.from(
    `emma-key-check-v1:${repositoryId}`,
    "utf8",
  );
}

function readRepositoryMetadata(
  rootDir,
) {
  const metadataPath =
    path.join(
      rootDir,
      "repository.json",
    );

  if (
    !fs.existsSync(
      metadataPath,
    )
  ) {
    throw new Error(
      "Encrypted backup repository is not initialized.",
    );
  }

  let metadata;

  try {
    metadata =
      JSON.parse(
        fs.readFileSync(
          metadataPath,
          "utf8",
        ),
      );
  } catch {
    throw new Error(
      "Encrypted backup repository metadata is invalid.",
    );
  }

  if (
    metadata?.format !==
      REPOSITORY_FORMAT ||
    metadata?.version !==
      REPOSITORY_VERSION ||
    typeof metadata.repositoryId !==
      "string" ||
    !metadata.repositoryId ||
    typeof metadata.keyCheck !==
      "string" ||
    !metadata.keyCheck
  ) {
    throw new Error(
      "Encrypted backup repository metadata is unsupported.",
    );
  }

  return metadata;
}

export function generateRecoveryKey() {
  return randomBytes(
    KEY_BYTES,
  ).toString(
    "base64url",
  );
}

export function initializeEncryptedBackupRepository(
  rootValue,
  recoveryKey,
) {
  const rootDir =
    requireDirectoryValue(
      rootValue,
      "rootDir",
    );

  const masterKey =
    normalizeMasterKey(
      recoveryKey,
    );

  fs.mkdirSync(
    rootDir,
    {
      recursive: true,
    },
  );

  const metadataPath =
    path.join(
      rootDir,
      "repository.json",
    );

  if (
    fs.existsSync(
      metadataPath,
    )
  ) {
    openEncryptedBackupRepository(
      rootDir,
      recoveryKey,
    );

    return readRepositoryMetadata(
      rootDir,
    );
  }

  const repositoryId =
    randomUUID();

  const {
    encryptionKey,
  } =
    deriveKeys(
      masterKey,
      repositoryId,
    );

  const keyCheck =
    encryptSmallJsonValue(
      KEY_CHECK_TEXT,
      encryptionKey,
      keyCheckAad(
        repositoryId,
      ),
    );

  const metadata = {
    format:
      REPOSITORY_FORMAT,
    version:
      REPOSITORY_VERSION,
    repositoryId,
    keyCheck,
  };

  atomicWriteNew(
    metadataPath,
    Buffer.from(
      `${
        JSON.stringify(
          metadata,
          null,
          2,
        )
      }\n`,
      "utf8",
    ),
  );

  fs.mkdirSync(
    path.join(
      rootDir,
      "objects",
    ),
    {
      recursive: true,
    },
  );

  fs.mkdirSync(
    path.join(
      rootDir,
      "snapshots",
    ),
    {
      recursive: true,
    },
  );

  return metadata;
}

export function openEncryptedBackupRepository(
  rootValue,
  recoveryKey,
  options = {},
) {
  const rootDir =
    requireDirectoryValue(
      rootValue,
      "rootDir",
    );

  const masterKey =
    normalizeMasterKey(
      recoveryKey,
    );

  const metadata =
    readRepositoryMetadata(
      rootDir,
    );

  const {
    encryptionKey,
    objectIdKey,
  } =
    deriveKeys(
      masterKey,
      metadata.repositoryId,
    );

  const check =
    decryptSmallJsonValue(
      metadata.keyCheck,
      encryptionKey,
      keyCheckAad(
        metadata.repositoryId,
      ),
    );

  if (
    check.length !==
      KEY_CHECK_TEXT.length ||
    !timingSafeEqual(
      check,
      KEY_CHECK_TEXT,
    )
  ) {
    throw new Error(
      "Recovery key does not match this backup repository.",
    );
  }

  const chunkSize =
    Number(
      options.chunkSize ??
      DEFAULT_CHUNK_SIZE,
    );

  if (
    !Number.isInteger(
      chunkSize,
    ) ||
    chunkSize < 1 ||
    chunkSize >
      64 * 1024 * 1024
  ) {
    throw new Error(
      "chunkSize must be an integer between 1 byte and 64 MiB.",
    );
  }

  function readObject(
    objectId,
  ) {
    const filePath =
      objectPath(
        rootDir,
        objectId,
      );

    if (
      !fs.existsSync(
        filePath,
      )
    ) {
      throw new Error(
        `Backup object is missing: ${objectId}`,
      );
    }

    const plaintext =
      decryptPacked(
        OBJECT_MAGIC,
        fs.readFileSync(
          filePath,
        ),
        encryptionKey,
        objectAad(
          metadata.repositoryId,
          objectId,
        ),
      );

    if (
      objectIdFor(
        plaintext,
        objectIdKey,
      ) !== objectId
    ) {
      throw new Error(
        `Backup object identity mismatch: ${objectId}`,
      );
    }

    return plaintext;
  }

  function storeChunk(
    bytes,
  ) {
    const objectId =
      objectIdFor(
        bytes,
        objectIdKey,
      );

    const filePath =
      objectPath(
        rootDir,
        objectId,
      );

    if (
      fs.existsSync(
        filePath,
      )
    ) {
      readObject(
        objectId,
      );

      return {
        id: objectId,
        size: bytes.length,
        reused: true,
      };
    }

    const packed =
      encryptPacked(
        OBJECT_MAGIC,
        bytes,
        encryptionKey,
        objectAad(
          metadata.repositoryId,
          objectId,
        ),
      );

    atomicWriteNew(
      filePath,
      packed,
    );

    return {
      id: objectId,
      size: bytes.length,
      reused: false,
    };
  }

  function chunksFromBuffer(
    bytes,
  ) {
    const chunks = [];

    for (
      let offset = 0;
      offset < bytes.length;
      offset += chunkSize
    ) {
      const chunk =
        bytes.subarray(
          offset,
          Math.min(
            bytes.length,
            offset +
              chunkSize,
          ),
        );

      chunks.push(
        storeChunk(
          chunk,
        ),
      );
    }

    return chunks;
  }

  function chunksFromFile(
    sourcePath,
  ) {
    const before =
      fs.statSync(
        sourcePath,
      );

    if (
      !before.isFile()
    ) {
      throw new Error(
        `Backup source is not a file: ${sourcePath}`,
      );
    }

    const chunks = [];

    const fd =
      fs.openSync(
        sourcePath,
        "r",
      );

    try {
      let offset = 0;

      while (
        offset <
        before.size
      ) {
        const size =
          Math.min(
            chunkSize,
            before.size -
              offset,
          );

        const buffer =
          Buffer.allocUnsafe(
            size,
          );

        const bytesRead =
          fs.readSync(
            fd,
            buffer,
            0,
            size,
            offset,
          );

        if (
          bytesRead !== size
        ) {
          throw new Error(
            `Backup source changed while reading: ${sourcePath}`,
          );
        }

        chunks.push(
          storeChunk(
            buffer,
          ),
        );

        offset +=
          bytesRead;
      }
    } finally {
      fs.closeSync(fd);
    }

    const after =
      fs.statSync(
        sourcePath,
      );

    if (
      after.size !==
        before.size ||
      after.mtimeMs !==
        before.mtimeMs
    ) {
      throw new Error(
        `Backup source changed while reading: ${sourcePath}`,
      );
    }

    return {
      chunks,
      size:
        before.size,
      mtimeMs:
        before.mtimeMs,
    };
  }

  function loadSnapshot(
    snapshotId,
  ) {
    if (
      typeof snapshotId !==
        "string" ||
      !/^[0-9a-f-]{36}$/i.test(
        snapshotId,
      )
    ) {
      throw new Error(
        "Snapshot ID is invalid.",
      );
    }

    const snapshotPath =
      path.join(
        rootDir,
        "snapshots",
        `${snapshotId}.manifest`,
      );

    if (
      !fs.existsSync(
        snapshotPath,
      )
    ) {
      throw new Error(
        "Backup snapshot not found.",
      );
    }

    const plaintext =
      decryptPacked(
        MANIFEST_MAGIC,
        fs.readFileSync(
          snapshotPath,
        ),
        encryptionKey,
        manifestAad(
          metadata.repositoryId,
          snapshotId,
        ),
      );

    let manifest;

    try {
      manifest =
        JSON.parse(
          plaintext.toString(
            "utf8",
          ),
        );
    } catch {
      throw new Error(
        "Backup snapshot manifest is invalid.",
      );
    }

    if (
      manifest?.format !==
        SNAPSHOT_FORMAT ||
      manifest?.version !==
        SNAPSHOT_VERSION ||
      manifest?.repositoryId !==
        metadata.repositoryId ||
      manifest?.snapshotId !==
        snapshotId ||
      !Array.isArray(
        manifest.files,
      )
    ) {
      throw new Error(
        "Backup snapshot manifest is unsupported.",
      );
    }

    return manifest;
  }

  function createSnapshot(
    files,
    snapshotMetadata = {},
  ) {
    if (
      !Array.isArray(
        files,
      ) ||
      files.length === 0
    ) {
      throw new Error(
        "At least one backup file is required.",
      );
    }

    const snapshotId =
      randomUUID();

    const seenPaths =
      new Set();

    const manifestFiles =
      [];

    let newObjects = 0;
    let reusedObjects = 0;
    let totalBytes = 0;

    const ordered =
      [...files].sort(
        (a, b) =>
          String(
            a?.logicalPath ??
              "",
          ).localeCompare(
            String(
              b?.logicalPath ??
                "",
            ),
          ),
      );

    for (
      const item of
      ordered
    ) {
      const logicalPath =
        normalizeLogicalPath(
          item?.logicalPath,
        );

      if (
        seenPaths.has(
          logicalPath,
        )
      ) {
        throw new Error(
          `Duplicate backup logicalPath: ${logicalPath}`,
        );
      }

      seenPaths.add(
        logicalPath,
      );

      let result;

      if (
        item.bytes !==
        undefined
      ) {
        const bytes =
          Buffer.isBuffer(
            item.bytes,
          )
            ? item.bytes
            : Buffer.from(
                item.bytes,
              );

        const chunks =
          chunksFromBuffer(
            bytes,
          );

        result = {
          chunks,
          size:
            bytes.length,
          mtimeMs:
            null,
        };
      } else if (
        typeof item.sourcePath ===
          "string" &&
        item.sourcePath
      ) {
        result =
          chunksFromFile(
            path.resolve(
              item.sourcePath,
            ),
          );
      } else {
        throw new Error(
          `Backup file has no source: ${logicalPath}`,
        );
      }

      for (
        const chunk of
        result.chunks
      ) {
        if (
          chunk.reused
        ) {
          reusedObjects += 1;
        } else {
          newObjects += 1;
        }
      }

      totalBytes +=
        result.size;

      manifestFiles.push({
        logicalPath,
        size:
          result.size,
        mtimeMs:
          result.mtimeMs,
        chunks:
          result.chunks.map(
            ({
              id,
              size,
            }) => ({
              id,
              size,
            }),
          ),
      });
    }

    const manifest = {
      format:
        SNAPSHOT_FORMAT,
      version:
        SNAPSHOT_VERSION,
      repositoryId:
        metadata.repositoryId,
      snapshotId,
      createdAt:
        new Date()
          .toISOString(),
      metadata:
        snapshotMetadata &&
        typeof snapshotMetadata ===
          "object"
          ? snapshotMetadata
          : {},
      files:
        manifestFiles,
    };

    const packed =
      encryptPacked(
        MANIFEST_MAGIC,
        Buffer.from(
          JSON.stringify(
            manifest,
          ),
          "utf8",
        ),
        encryptionKey,
        manifestAad(
          metadata.repositoryId,
          snapshotId,
        ),
      );

    atomicWriteNew(
      path.join(
        rootDir,
        "snapshots",
        `${snapshotId}.manifest`,
      ),
      packed,
    );

    return {
      snapshotId,
      createdAt:
        manifest.createdAt,
      fileCount:
        manifestFiles.length,
      totalBytes,
      newObjects,
      reusedObjects,
    };
  }

  function listSnapshots() {
    const snapshotsDir =
      path.join(
        rootDir,
        "snapshots",
      );

    if (
      !fs.existsSync(
        snapshotsDir,
      )
    ) {
      return [];
    }

    return fs
      .readdirSync(
        snapshotsDir,
        {
          withFileTypes:
            true,
        },
      )
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.endsWith(
            ".manifest",
          ),
      )
      .map(
        (entry) =>
          loadSnapshot(
            entry.name.slice(
              0,
              -".manifest"
                .length,
            ),
          ),
      )
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(
            a.createdAt,
          ),
      );
  }

  function verifySnapshot(
    snapshotId,
  ) {
    const manifest =
      loadSnapshot(
        snapshotId,
      );

    let totalBytes = 0;
    let objectCount = 0;

    for (
      const file of
      manifest.files
    ) {
      const logicalPath =
        normalizeLogicalPath(
          file.logicalPath,
        );

      let fileBytes = 0;

      for (
        const chunk of
        file.chunks ?? []
      ) {
        if (
          typeof chunk?.id !==
            "string" ||
          !/^[0-9a-f]{64}$/.test(
            chunk.id,
          )
        ) {
          throw new Error(
            `Backup chunk ID is invalid for ${logicalPath}.`,
          );
        }

        const plaintext =
          readObject(
            chunk.id,
          );

        if (
          plaintext.length !==
          chunk.size
        ) {
          throw new Error(
            `Backup chunk size mismatch for ${logicalPath}.`,
          );
        }

        fileBytes +=
          plaintext.length;

        objectCount += 1;
      }

      if (
        fileBytes !==
        file.size
      ) {
        throw new Error(
          `Backup file size mismatch for ${logicalPath}.`,
        );
      }

      totalBytes +=
        fileBytes;
    }

    return {
      ok: true,
      snapshotId,
      fileCount:
        manifest.files.length,
      objectCount,
      totalBytes,
    };
  }

  function restoreTargetPath(
    destinationRoot,
    logicalPath,
  ) {
    const normalized =
      normalizeLogicalPath(
        logicalPath,
      );

    const candidate =
      path.resolve(
        destinationRoot,
        ...normalized.split("/"),
      );

    const relative =
      path.relative(
        destinationRoot,
        candidate,
      );

    if (
      !relative ||
      relative.startsWith("..") ||
      path.isAbsolute(
        relative,
      )
    ) {
      throw new Error(
        `Unsafe restore path: ${logicalPath}`,
      );
    }

    return {
      normalized,
      candidate,
    };
  }

  function validateManifestFile(
    file,
  ) {
    if (
      !file ||
      typeof file !== "object"
    ) {
      throw new Error(
        "Backup snapshot file entry is invalid.",
      );
    }

    const logicalPath =
      normalizeLogicalPath(
        file.logicalPath,
      );

    if (
      !Number.isInteger(
        file.size,
      ) ||
      file.size < 0
    ) {
      throw new Error(
        `Backup file size is invalid for ${logicalPath}.`,
      );
    }

    if (
      !Array.isArray(
        file.chunks,
      )
    ) {
      throw new Error(
        `Backup chunks are invalid for ${logicalPath}.`,
      );
    }

    for (
      const chunk of
      file.chunks
    ) {
      if (
        typeof chunk?.id !==
          "string" ||
        !/^[0-9a-f]{64}$/.test(
          chunk.id,
        ) ||
        !Number.isInteger(
          chunk.size,
        ) ||
        chunk.size < 0 ||
        chunk.size >
          64 * 1024 * 1024
      ) {
        throw new Error(
          `Backup chunk metadata is invalid for ${logicalPath}.`,
        );
      }
    }

    return logicalPath;
  }

  function restoredFileInventory(
    destinationRoot,
  ) {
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
        const fullPath =
          path.join(
            directory,
            entry.name,
          );

        const relativePath =
          relativeDirectory
            ? `${relativeDirectory}/${entry.name}`
            : entry.name;

        const stat =
          fs.lstatSync(
            fullPath,
          );

        if (
          stat.isSymbolicLink()
        ) {
          throw new Error(
            `Restored inventory contains a symbolic link: ${relativePath}`,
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
            `Restored inventory contains an unsupported entry: ${relativePath}`,
          );
        }

        result.push(
          relativePath,
        );
      }
    }

    walk(
      destinationRoot,
    );

    return result.sort();
  }

  function verifyRestoredSnapshot(
    snapshotId,
    destinationValue,
  ) {
    const destinationRoot =
      requireDirectoryValue(
        destinationValue,
        "destinationRoot",
      );

    if (
      !fs.existsSync(
        destinationRoot,
      )
    ) {
      throw new Error(
        "Restored snapshot destination does not exist.",
      );
    }

    const destinationStat =
      fs.lstatSync(
        destinationRoot,
      );

    if (
      destinationStat.isSymbolicLink() ||
      !destinationStat.isDirectory()
    ) {
      throw new Error(
        "Restored snapshot destination must be a real directory.",
      );
    }

    const manifest =
      loadSnapshot(
        snapshotId,
      );

    const expectedPaths = [];
    const seen =
      new Set();

    let totalBytes = 0;

    for (
      const file of
      manifest.files
    ) {
      const logicalPath =
        validateManifestFile(
          file,
        );

      if (
        seen.has(
          logicalPath,
        )
      ) {
        throw new Error(
          `Duplicate restored logical path: ${logicalPath}`,
        );
      }

      seen.add(
        logicalPath,
      );

      const {
        candidate,
      } =
        restoreTargetPath(
          destinationRoot,
          logicalPath,
        );

      if (
        !fs.existsSync(
          candidate,
        )
      ) {
        throw new Error(
          `Restored file is missing: ${logicalPath}`,
        );
      }

      const stat =
        fs.lstatSync(
          candidate,
        );

      if (
        stat.isSymbolicLink() ||
        !stat.isFile()
      ) {
        throw new Error(
          `Restored path is not a regular file: ${logicalPath}`,
        );
      }

      if (
        stat.size !==
        file.size
      ) {
        throw new Error(
          `Restored file size mismatch: ${logicalPath}`,
        );
      }

      const fd =
        fs.openSync(
          candidate,
          "r",
      );

      try {
        let offset = 0;

        for (
          const chunk of
          file.chunks
        ) {
          const buffer =
            Buffer.alloc(
              chunk.size,
            );

          const bytesRead =
            fs.readSync(
              fd,
              buffer,
              0,
              chunk.size,
              offset,
            );

          if (
            bytesRead !==
            chunk.size
          ) {
            throw new Error(
              `Restored file truncated: ${logicalPath}`,
            );
          }

          const calculated =
            objectIdFor(
              buffer,
              objectIdKey,
            );

          if (
            calculated !==
            chunk.id
          ) {
            throw new Error(
              `Restored file identity mismatch: ${logicalPath}`,
            );
          }

          offset +=
            bytesRead;
        }

        if (
          offset !==
          file.size
        ) {
          throw new Error(
            `Restored file chunk size mismatch: ${logicalPath}`,
          );
        }
      } finally {
        fs.closeSync(fd);
      }

      expectedPaths.push(
        logicalPath,
      );

      totalBytes +=
        file.size;
    }

    const actualPaths =
      restoredFileInventory(
        destinationRoot,
      );

    expectedPaths.sort();

    if (
      expectedPaths.length !==
        actualPaths.length ||
      expectedPaths.some(
        (value, index) =>
          value !==
          actualPaths[index],
      )
    ) {
      throw new Error(
        "Restored snapshot inventory mismatch.",
      );
    }

    return {
      ok: true,
      snapshotId,
      fileCount:
        expectedPaths.length,
      totalBytes,
    };
  }

  function restoreSnapshot(
    snapshotId,
    destinationValue,
  ) {
    const destinationRoot =
      requireDirectoryValue(
        destinationValue,
        "destinationRoot",
      );

    if (
      fs.existsSync(
        destinationRoot,
      )
    ) {
      throw new Error(
        "Restore destination must not already exist.",
      );
    }

    const parent =
      path.dirname(
        destinationRoot,
      );

    fs.mkdirSync(
      parent,
      {
        recursive: true,
      },
    );

    const parentStat =
      fs.lstatSync(
        parent,
      );

    if (
      parentStat.isSymbolicLink() ||
      !parentStat.isDirectory()
    ) {
      throw new Error(
        "Restore parent must be a real directory.",
      );
    }

    const stagingRoot =
      path.join(
        parent,
        `.${path.basename(
          destinationRoot,
        )}.restore-${randomUUID()}`,
      );

    if (
      fs.existsSync(
        stagingRoot,
      )
    ) {
      throw new Error(
        "Restore staging directory already exists.",
      );
    }

    fs.mkdirSync(
      stagingRoot,
      {
        recursive: false,
      },
    );

    let published = false;

    try {
      const manifest =
        loadSnapshot(
          snapshotId,
        );

      const seen =
        new Set();

      let totalBytes = 0;

      for (
        const file of
        manifest.files
      ) {
        const logicalPath =
          validateManifestFile(
            file,
          );

        if (
          seen.has(
            logicalPath,
          )
        ) {
          throw new Error(
            `Duplicate restore logical path: ${logicalPath}`,
          );
        }

        seen.add(
          logicalPath,
        );

        const {
          candidate,
        } =
          restoreTargetPath(
            stagingRoot,
            logicalPath,
          );

        fs.mkdirSync(
          path.dirname(
            candidate,
          ),
          {
            recursive: true,
          },
        );

        const fd =
          fs.openSync(
            candidate,
            "wx",
            0o600,
          );

        try {
          let written = 0;

          for (
            const chunk of
            file.chunks
          ) {
            const plaintext =
              readObject(
                chunk.id,
              );

            if (
              plaintext.length !==
              chunk.size
            ) {
              throw new Error(
                `Backup chunk size mismatch during restore: ${logicalPath}`,
              );
            }

            fs.writeSync(
              fd,
              plaintext,
              0,
              plaintext.length,
              written,
            );

            written +=
              plaintext.length;
          }

          if (
            written !==
            file.size
          ) {
            throw new Error(
              `Restored file size mismatch during restore: ${logicalPath}`,
            );
          }

          fs.fsyncSync(
            fd,
          );
        } finally {
          fs.closeSync(fd);
        }

        totalBytes +=
          file.size;
      }

      verifyRestoredSnapshot(
        snapshotId,
        stagingRoot,
      );

      fs.renameSync(
        stagingRoot,
        destinationRoot,
      );

      published = true;

      return {
        ok: true,
        snapshotId,
        destinationRoot,
        fileCount:
          manifest.files.length,
        totalBytes,
      };
    } finally {
      if (
        !published
      ) {
        fs.rmSync(
          stagingRoot,
          {
            recursive: true,
            force: true,
          },
        );
      }
    }
  }

  return {
    repositoryId:
      metadata.repositoryId,
    createSnapshot,
    listSnapshots,
    loadSnapshot,
    verifySnapshot,
    restoreSnapshot,
    verifyRestoredSnapshot,
  };
}

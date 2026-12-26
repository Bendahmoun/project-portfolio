import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/database.js";

test("existing unscoped chat rows migrate safely into general chat", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub-chat-migration-"));
  const databasePath = path.join(dataDir, "legacy.sqlite");
  const legacy = new DatabaseSync(databasePath);
  legacy.exec(`
    CREATE TABLE chat_messages (
      id INTEGER PRIMARY KEY,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO chat_messages(role, content, source)
    VALUES ('user', 'legacy general message', '');
  `);
  legacy.close();

  const migrated = openDatabase(dataDir, "legacy.sqlite");
  try {
    const columns = migrated
      .prepare("PRAGMA table_info(chat_messages)")
      .all()
      .map((column) => column.name);
    assert.ok(columns.includes("book_id"));
    const message = migrated
      .prepare("SELECT content, book_id FROM chat_messages")
      .get();
    assert.equal(message.content, "legacy general message");
    assert.equal(message.book_id, null);
  } finally {
    migrated.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../src/database.js";

test("legacy general and per-book histories migrate into conversations exactly once", () => {
  const dataDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-conversation-migration-"),
  );
  const databasePath = path.join(dataDir, "legacy.sqlite");

  const legacy = new DatabaseSync(databasePath);

  legacy.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE books (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      total_pages INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE chat_messages (
      id INTEGER PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('user','assistant')),
      content TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    INSERT INTO books(
      id,
      title,
      original_filename,
      stored_filename,
      mime_type,
      total_pages
    )
    VALUES (
      7,
      'Migration Book',
      'migration.pdf',
      'migration-stored.pdf',
      'application/pdf',
      20
    );

    INSERT INTO chat_messages(
      id, role, content, source, book_id, created_at
    ) VALUES
      (
        10,
        'user',
        'GENERAL USER',
        '',
        NULL,
        '2026-09-01 10:00:00'
      ),
      (
        11,
        'assistant',
        'GENERAL ASSISTANT',
        'ollama',
        NULL,
        '2026-09-01 10:01:00'
      ),
      (
        12,
        'user',
        'BOOK USER',
        '',
        7,
        '2026-09-02 11:00:00'
      ),
      (
        13,
        'assistant',
        'BOOK ASSISTANT',
        'ollama',
        7,
        '2026-09-02 11:01:00'
      );
  `);

  legacy.close();

  let migrated = openDatabase(dataDir, "legacy.sqlite");

  try {
    const tables = migrated
      .prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type='table'
        ORDER BY name
      `)
      .all()
      .map((row) => row.name);

    assert.ok(
      tables.includes("conversations"),
      "conversation migration must create conversations table",
    );

    const messageColumns = migrated
      .prepare("PRAGMA table_info(chat_messages)")
      .all()
      .map((column) => column.name);

    assert.ok(
      messageColumns.includes("conversation_id"),
      "chat_messages must gain conversation_id",
    );

    const conversations = migrated
      .prepare(`
        SELECT
          id,
          title,
          book_id,
          mode,
          pinned,
          archived,
          draft
        FROM conversations
        ORDER BY id
      `)
      .all();

    assert.equal(
      conversations.length,
      2,
      "legacy general + one book scope must become exactly two conversations",
    );

    const generalConversation = conversations.find(
      (conversation) => conversation.book_id === null,
    );

    const bookConversation = conversations.find(
      (conversation) => Number(conversation.book_id) === 7,
    );

    assert.ok(generalConversation, "general conversation must exist");
    assert.ok(bookConversation, "book conversation must exist");

    assert.equal(generalConversation.mode, "assistant");
    assert.equal(bookConversation.mode, "assistant");
    assert.equal(generalConversation.pinned, 0);
    assert.equal(generalConversation.archived, 0);
    assert.equal(generalConversation.draft, "");

    const messages = migrated
      .prepare(`
        SELECT
          id,
          role,
          content,
          source,
          book_id,
          conversation_id,
          created_at
        FROM chat_messages
        ORDER BY id
      `)
      .all();

    assert.deepEqual(
      messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        source: message.source,
        book_id: message.book_id,
        created_at: message.created_at,
      })),
      [
        {
          id: 10,
          role: "user",
          content: "GENERAL USER",
          source: "",
          book_id: null,
          created_at: "2026-09-01 10:00:00",
        },
        {
          id: 11,
          role: "assistant",
          content: "GENERAL ASSISTANT",
          source: "ollama",
          book_id: null,
          created_at: "2026-09-01 10:01:00",
        },
        {
          id: 12,
          role: "user",
          content: "BOOK USER",
          source: "",
          book_id: 7,
          created_at: "2026-09-02 11:00:00",
        },
        {
          id: 13,
          role: "assistant",
          content: "BOOK ASSISTANT",
          source: "ollama",
          book_id: 7,
          created_at: "2026-09-02 11:01:00",
        },
      ],
      "migration must preserve every legacy message exactly",
    );

    assert.deepEqual(
      messages.slice(0, 2).map((message) => message.conversation_id),
      [generalConversation.id, generalConversation.id],
    );

    assert.deepEqual(
      messages.slice(2).map((message) => message.conversation_id),
      [bookConversation.id, bookConversation.id],
    );
  } finally {
    migrated.close();
  }

  // Opening the same migrated database again must be idempotent.
  migrated = openDatabase(dataDir, "legacy.sqlite");

  try {
    assert.equal(
      migrated.prepare("SELECT COUNT(*) AS count FROM conversations").get().count,
      2,
      "reopening must not create duplicate imported conversations",
    );

    assert.equal(
      migrated
        .prepare(`
          SELECT COUNT(*) AS count
          FROM chat_messages
          WHERE conversation_id IS NULL
        `)
        .get().count,
      0,
      "every legacy message must remain attached to a conversation",
    );

    assert.deepEqual(
      migrated
        .prepare("SELECT id FROM chat_messages ORDER BY id")
        .all()
        .map((row) => row.id),
      [10, 11, 12, 13],
      "legacy message IDs must remain unchanged",
    );
  } finally {
    migrated.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

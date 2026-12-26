import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const schema = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high')),
  due_date TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS goals (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','completed')),
  deadline TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS habits (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  target_per_week INTEGER NOT NULL DEFAULT 3 CHECK(target_per_week BETWEEN 1 AND 7),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS habit_logs (
  id INTEGER PRIMARY KEY,
  habit_id INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  UNIQUE(habit_id, day)
);
CREATE TABLE IF NOT EXISTS journal_entries (
  id INTEGER PRIMARY KEY,
  entry_date TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  mood INTEGER CHECK(mood BETWEEN 1 AND 5),
  energy INTEGER CHECK(energy BETWEEN 1 AND 5),
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS learning_sessions (
  id INTEGER PRIMARY KEY,
  session_date TEXT NOT NULL,
  topic TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS finance_entries (
  id INTEGER PRIMARY KEY,
  entry_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
  amount REAL NOT NULL CHECK(amount >= 0),
  label TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS wellbeing_entries (
  id INTEGER PRIMARY KEY,
  entry_date TEXT NOT NULL,
  sleep_hours REAL CHECK(sleep_hours BETWEEN 0 AND 24),
  mood INTEGER CHECK(mood BETWEEN 1 AND 5),
  energy INTEGER CHECK(energy BETWEEN 1 AND 5),
  stress INTEGER CHECK(stress BETWEEN 1 AND 5),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'general',
  fact TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS captures (
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'inbox' CHECK(kind IN ('inbox','task','idea','note')),
  processed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  total_pages INTEGER NOT NULL DEFAULT 0 CHECK(total_pages BETWEEN 0 AND 100000),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  book_id INTEGER REFERENCES books(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'assistant'
    CHECK(mode IN ('assistant','librarian','explainer','teacher','practice','planner','challenge')),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  draft TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_conversations_book_updated
  ON conversations(book_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS book_pages (
  id INTEGER PRIMARY KEY,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL CHECK(page_number BETWEEN 1 AND 100000),
  content TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'embedded' CHECK(source IN ('embedded','ocr','internet-archive','text')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(book_id, page_number)
);
CREATE INDEX IF NOT EXISTS idx_book_pages_book_page
  ON book_pages(book_id, page_number);
`;

function ensureChatScopeSchema(database) {
  const columns = database.prepare("PRAGMA table_info(chat_messages)").all();

  if (!columns.some((column) => column.name === "book_id")) {
    database.exec(
      "ALTER TABLE chat_messages ADD COLUMN book_id INTEGER REFERENCES books(id) ON DELETE CASCADE",
    );
  }

  const refreshedColumns = database
    .prepare("PRAGMA table_info(chat_messages)")
    .all();

  if (!refreshedColumns.some((column) => column.name === "conversation_id")) {
    database.exec(
      "ALTER TABLE chat_messages ADD COLUMN conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE",
    );
  }

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_chat_messages_scope
      ON chat_messages(book_id, id);

    CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation
      ON chat_messages(conversation_id, id);
  `);

  const legacyScopes = database
    .prepare(`
      SELECT
        book_id,
        MIN(id) AS first_message_id,
        MIN(created_at) AS created_at,
        MAX(created_at) AS updated_at
      FROM chat_messages
      WHERE conversation_id IS NULL
      GROUP BY book_id
      ORDER BY first_message_id
    `)
    .all();

  if (!legacyScopes.length) return;

  database.exec("BEGIN IMMEDIATE");

  try {
    const insertConversation = database.prepare(`
      INSERT INTO conversations(
        title,
        book_id,
        mode,
        pinned,
        archived,
        draft,
        created_at,
        updated_at
      )
      VALUES (?, ?, 'assistant', 0, 0, '', ?, ?)
    `);

    const updateGeneral = database.prepare(`
      UPDATE chat_messages
      SET conversation_id=?
      WHERE conversation_id IS NULL
        AND book_id IS NULL
    `);

    const updateBook = database.prepare(`
      UPDATE chat_messages
      SET conversation_id=?
      WHERE conversation_id IS NULL
        AND book_id=?
    `);

    const getBookTitle = database.prepare(
      "SELECT title FROM books WHERE id=?",
    );

    for (const scope of legacyScopes) {
      const bookId = scope.book_id;

      const title =
        bookId === null
          ? "Imported General Chat"
          : `Imported ? ${
              getBookTitle.get(bookId)?.title ?? `Book ${bookId}`
            }`;

      const result = insertConversation.run(
        title,
        bookId,
        scope.created_at,
        scope.updated_at,
      );

      const conversationId = result.lastInsertRowid;

      if (bookId === null) {
        updateGeneral.run(conversationId);
      } else {
        updateBook.run(conversationId, bookId);
      }
    }

    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function openDatabase(dataDir, filename = "ayoub-os.sqlite") {
  fs.mkdirSync(dataDir, { recursive: true });
  const database = new DatabaseSync(path.join(dataDir, filename));
  database.exec(schema);
  ensureChatScopeSchema(database);
  return database;
}

export function openMemoryDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  ensureChatScopeSchema(database);
  return database;
}

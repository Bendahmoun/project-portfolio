import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function setup() {
  const db = openMemoryDatabase();
  return { db, repository: createRepository(db) };
}

test("tasks can be created and completed", () => {
  const { db, repository } = setup();
  const task = repository.addTask({
    title: "Study functions",
    priority: "high",
  });
  assert.equal(task.status, "open");
  const done = repository.updateTask(task.id, { status: "done" });
  assert.equal(done.status, "done");
  assert.ok(done.completed_at);
  db.close();
});

test("habit check-ins are idempotent per day", () => {
  const { db, repository } = setup();
  const habit = repository.addHabit({ name: "Read", targetPerWeek: 5 });
  repository.checkHabit(habit.id, { day: "2026-09-03", note: "ten pages" });
  repository.checkHabit(habit.id, { day: "2026-09-03", note: "twelve pages" });
  const logs = repository.listHabits(5000)[0].logs;
  assert.equal(logs.length, 1);
  assert.equal(logs[0].note, "twelve pages");
  db.close();
});

test("only approved memories enter AI context queries", () => {
  const { db, repository } = setup();
  repository.addMemory({ fact: "approved", approved: true });
  repository.addMemory({ fact: "draft", approved: false });
  assert.deepEqual(
    repository.listMemories(true).map((item) => item.fact),
    ["approved"],
  );
  db.close();
});

test("chat history stays ordered and can be cleared", () => {
  const { db, repository } = setup();
  repository.addChatMessage({ role: "user", content: "Hello" });
  repository.addChatMessage({
    role: "assistant",
    content: "Hello, Ayoub.",
    source: "ollama",
  });
  assert.deepEqual(
    repository.listChatMessages().map((item) => item.role),
    ["user", "assistant"],
  );
  assert.equal(repository.clearChatMessages(), 2);
  assert.deepEqual(repository.listChatMessages(), []);
  db.close();
});

test("general and per-book chat histories stay isolated and restorable", () => {
  const { db, repository } = setup();
  const arabicBook = repository.addBook({
    title: "البيان والتعريف",
    originalFilename: "arabic.pdf",
    storedFilename: "arabic-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 10,
  });
  const harry = repository.addBook({
    title: "harry",
    originalFilename: "harry.pdf",
    storedFilename: "harry-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 10,
  });
  repository.addChatMessage({ role: "user", content: "GENERAL_ONLY" });
  repository.addChatMessage({
    role: "user",
    content: "ARABIC_ONLY",
    bookId: arabicBook.id,
  });
  repository.addChatMessage({
    role: "user",
    content: "HARRY_ONLY",
    bookId: harry.id,
  });

  assert.deepEqual(
    repository.listChatMessages(50).map((message) => message.content),
    ["GENERAL_ONLY"],
  );
  assert.deepEqual(
    repository
      .listChatMessages(50, arabicBook.id)
      .map((message) => message.content),
    ["ARABIC_ONLY"],
  );
  assert.deepEqual(
    repository.listChatMessages(50, harry.id).map((message) => message.content),
    ["HARRY_ONLY"],
  );

  assert.equal(repository.clearChatMessages(harry.id), 1);
  assert.deepEqual(repository.listChatMessages(50, harry.id), []);
  assert.equal(repository.listChatMessages(50).length, 1);
  assert.equal(repository.listChatMessages(50, arabicBook.id).length, 1);
  db.close();
});

test("deleting a book removes only that book conversation", () => {
  const { db, repository } = setup();
  const first = repository.addBook({
    title: "First",
    originalFilename: "first.pdf",
    storedFilename: "first-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });
  const selected = repository.addBook({
    title: "Selected",
    originalFilename: "selected.pdf",
    storedFilename: "selected-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });
  repository.addChatMessage({ role: "user", content: "general" });
  repository.addChatMessage({ role: "user", content: "first", bookId: first.id });
  repository.addChatMessage({
    role: "user",
    content: "selected",
    bookId: selected.id,
  });

  assert.equal(repository.deleteBook(selected.id), true);
  assert.deepEqual(repository.listChatMessages(50, selected.id), []);
  assert.equal(repository.listChatMessages(50)[0].content, "general");
  assert.equal(repository.listChatMessages(50, first.id)[0].content, "first");
  db.close();
});

test("books and searchable pages stay linked and are deleted together", () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "البيان والتعريف",
    originalFilename: "book.pdf",
    storedFilename: "stored.pdf",
    mimeType: "application/pdf",
    totalPages: 342,
  });
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      { pageNumber: 12, content: "نص عربي مستخرج من الصفحة الثانية عشرة" },
      { pageNumber: 13, content: "شرح سبب ورود الحديث الشريف" },
    ],
  });
  const listed = repository.listBooks()[0];
  assert.equal(listed.indexed_pages, 2);
  assert.equal(listed.total_pages, 342);
  assert.equal(listed.last_indexed_page, 13);
  assert.equal(repository.listBookPages(book.id, 13, 13)[0].source, "ocr");

  assert.equal(repository.deleteBook(book.id), true);
  assert.deepEqual(repository.listAllBookPages(), []);
  db.close();
});

test("lower-quality OCR cannot overwrite embedded searchable PDF text", () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "كتاب عربي قابل للبحث",
    originalFilename: "clean.pdf",
    storedFilename: "clean-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [{ pageNumber: 12, content: "نص عربي أصلي قابل للبحث" }],
  });
  repository.upsertBookPages(book.id, {
    source: "internet-archive",
    pages: [{ pageNumber: 12, content: "نص أرشيفي أقل جودة" }],
  });
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [{ pageNumber: 12, content: "نص OCR أقل جودة" }],
  });

  const [page] = repository.listBookPages(book.id, 12, 12);
  assert.equal(page.page_number, 12);
  assert.equal(page.content, "نص عربي أصلي قابل للبحث");
  assert.equal(page.source, "embedded");
  db.close();
});

test("book indexing reports the first missing page when later pages are already indexed", () => {
  const { db, repository } = setup();

  const book = repository.addBook({
    title: "Sparse PDF",
    originalFilename: "sparse.pdf",
    storedFilename: "sparse-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 3,
  });

  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      { pageNumber: 1, content: "Page one contains searchable text." },
      { pageNumber: 3, content: "Page three contains searchable text." },
    ],
  });

  const indexed = repository.getBook(book.id);

  assert.equal(indexed.indexed_pages, 2);
  assert.equal(indexed.last_indexed_page, 3);
  assert.equal(indexed.first_missing_page, 2);

  db.close();
});
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openMemoryDatabase } from "../src/database.js";
import { createHttpServer } from "../src/http.js";
import { createRepository } from "../src/repository.js";

test("the local API serves health and creates a task", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: fileURLToPath(new URL("../../dashboard/", import.meta.url)),
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "llama3.2",
      includeJournalInAi: false,
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const health = await fetch(`http://127.0.0.1:${port}/api/health`).then(
      (response) => response.json(),
    );
    assert.deepEqual(health, { ok: true, localFirst: true });

    const dashboard = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.headers.get("cache-control"), "no-store");

    const response = await fetch(`http://127.0.0.1:${port}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Integration test task",
        priority: "high",
      }),
    });
    assert.equal(response.status, 201);
    const task = await response.json();
    assert.equal(task.title, "Integration test task");
    assert.equal(repository.listTasks().length, 1);

    repository.addChatMessage({ role: "user", content: "Private hello" });
    const history = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history`,
    ).then((item) => item.json());
    assert.equal(history[0].content, "Private hello");
    const cleared = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history`,
      { method: "DELETE" },
    ).then((item) => item.json());
    assert.equal(cleared.deleted, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test("assistant history API isolates general chat and each live book", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "harry",
    originalFilename: "harry.pdf",
    storedFilename: "harry-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 250,
  });
  repository.addChatMessage({ role: "user", content: "general" });
  repository.addChatMessage({
    role: "user",
    content: "book only",
    bookId: book.id,
  });
  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const general = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history`,
    ).then((response) => response.json());
    const scoped = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history?bookId=${book.id}`,
    ).then((response) => response.json());
    assert.deepEqual(general.map((message) => message.content), ["general"]);
    assert.deepEqual(scoped.map((message) => message.content), ["book only"]);

    const cleared = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history?bookId=${book.id}`,
      { method: "DELETE" },
    ).then((response) => response.json());
    assert.equal(cleared.deleted, 1);
    assert.equal(repository.listChatMessages(50).length, 1);
    assert.deepEqual(repository.listChatMessages(50, book.id), []);

    const missing = await fetch(
      `http://127.0.0.1:${port}/api/assistant/history?bookId=9999`,
    );
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test("a failed Assistant request does not crash the server and the next request succeeds", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  let modelCalls = 0;
  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
      saveChatHistory: true,
    },
    fetchImpl: async () => {
      modelCalls += 1;
      if (modelCalls === 1) throw new Error("temporary Ollama failure");
      return {
        ok: true,
        json: async () => ({
          done: true,
          message: { role: "assistant", content: "Second request succeeded." },
        }),
      };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const ask = (message) =>
    fetch(`http://127.0.0.1:${port}/api/assistant/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });

  try {
    const failedResponse = await ask("First request");
    assert.equal(failedResponse.status, 200);
    const failed = await failedResponse.json();
    assert.equal(failed.source, "local-fallback");
    assert.deepEqual(repository.listChatMessages(), []);

    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);

    const successfulResponse = await ask("Second request");
    assert.equal(successfulResponse.status, 200);
    const successful = await successfulResponse.json();
    assert.equal(successful.source, "ollama");
    assert.equal(successful.answer, "Second request succeeded.");
    assert.deepEqual(
      repository.listChatMessages().map((message) => message.role),
      ["user", "assistant"],
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test("the books API uploads, indexes, serves, and deletes a private PDF", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const booksDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub-books-test-"));
  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      booksDir,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const upload = await fetch(
      `http://127.0.0.1:${port}/api/books/upload?title=${encodeURIComponent("البيان والتعريف")}&filename=book.pdf`,
      {
        method: "POST",
        headers: { "content-type": "application/pdf" },
        body: Buffer.from("%PDF-1.4\nprivate test book"),
      },
    );
    assert.equal(upload.status, 201);
    const book = await upload.json();
    assert.equal(fs.readdirSync(booksDir).length, 1);

    const indexed = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}/pages`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "ocr",
          pages: [{ pageNumber: 7, content: "صفحة عربية قابلة للبحث" }],
        }),
      },
    ).then((response) => response.json());
    assert.equal(indexed.indexed_pages, 1);

    const file = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}/file`,
    );
    assert.equal(file.headers.get("content-type"), "application/pdf");
    assert.equal(file.headers.get("content-disposition")?.startsWith("inline;"), true);
    assert.equal(file.headers.get("accept-ranges"), "bytes");
    assert.equal(file.headers.get("x-content-type-options"), "nosniff");
    assert.match(await file.text(), /^%PDF-1\.4/);

    const partial = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}/file`,
      { headers: { range: "bytes=0-4" } },
    );
    assert.equal(partial.status, 206);
    assert.match(partial.headers.get("content-range"), /^bytes 0-4\/\d+$/);
    assert.equal(await partial.text(), "%PDF-");

    const removed = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}`,
      { method: "DELETE" },
    ).then((response) => response.json());
    assert.equal(removed.ok, true);
    assert.deepEqual(fs.readdirSync(booksDir), []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(booksDir, { recursive: true, force: true });
  }
});

test("the books API imports a public OCR companion through the local server", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const booksDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub-ocr-test-"));
  const fetchImpl = async () =>
    new Response(
      "<DJVUXML><BODY><OBJECT><PAGE><WORD>نص</WORD><WORD>عربي</WORD><WORD>قابل</WORD><WORD>للبحث</WORD></PAGE></OBJECT></BODY></DJVUXML>",
      { status: 200, headers: { "content-type": "application/xml" } },
    );
  const server = createHttpServer({
    repository,
    fetchImpl,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      booksDir,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const book = repository.addBook({
      title: "كتاب عربي",
      originalFilename: "archive-book.pdf",
      storedFilename: "archive-book.pdf",
      mimeType: "application/pdf",
      totalPages: 1,
    });
    fs.writeFileSync(path.join(booksDir, "archive-book.pdf"), "%PDF-test");
    const response = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}/public-ocr`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ identifier: "archive-book" }),
      },
    );
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.importedPages, 1);
    assert.equal(result.book.indexed_pages, 1);
    assert.equal(
      repository.listBookPages(book.id, 1, 1)[0].source,
      "internet-archive",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(booksDir, { recursive: true, force: true });
  }
});

test("missing DELETE targets never report ok true", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
    },
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const taskResponse = await fetch(
      `http://127.0.0.1:${port}/api/tasks/999999`,
      { method: "DELETE" },
    );
    const taskBody = await taskResponse.json();

    assert.equal(taskResponse.status, 404);
    assert.equal(taskBody.ok, false);

    const memoryResponse = await fetch(
      `http://127.0.0.1:${port}/api/memories/999999`,
      { method: "DELETE" },
    );
    const memoryBody = await memoryResponse.json();

    assert.equal(memoryResponse.status, 404);
    assert.equal(memoryBody.ok, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
test("book file survives when database deletion fails", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const booksDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "ayoub-book-delete-failure-"),
  );

  const book = repository.addBook({
    title: "Delete failure fixture",
    originalFilename: "fixture.pdf",
    storedFilename: "fixture-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  const filePath = path.join(booksDir, book.stored_filename);
  fs.writeFileSync(filePath, "%PDF-1.4 test");

  const originalDeleteBook = repository.deleteBook;
  repository.deleteBook = () => {
    throw new Error("forced database delete failure");
  };

  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      booksDir,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
    },
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/books/${book.id}`,
      { method: "DELETE" },
    );

    assert.equal(response.status, 500);
    assert.equal(fs.existsSync(filePath), true);
    assert.ok(repository.getBook(book.id));
  } finally {
    repository.deleteBook = originalDeleteBook;
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(booksDir, { recursive: true, force: true });
  }
});
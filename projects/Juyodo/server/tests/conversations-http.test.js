import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { createHttpServer } from "../src/http.js";

function serverConfig() {
  return {
    dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
    mobileToken: "",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b",
    includeJournalInAi: false,
    saveChatHistory: true,
  };
}

async function postJson(url, body) {
  return fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

test("conversation HTTP API creates new chats without deleting previous chats", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const server = createHttpServer({
    repository,
    config: serverConfig(),
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const firstResponse = await postJson(
      `${base}/api/conversations`,
      {
        title: "First General Chat",
      },
    );

    assert.equal(firstResponse.status, 201);

    const first = await firstResponse.json();

    repository.addConversationMessage({
      conversationId: first.id,
      role: "user",
      content: "KEEP THIS MESSAGE",
    });

    const secondResponse = await postJson(
      `${base}/api/conversations`,
      {
        title: "Second General Chat",
      },
    );

    assert.equal(secondResponse.status, 201);

    const second = await secondResponse.json();

    assert.notEqual(
      second.id,
      first.id,
      "New chat must create a different conversation.",
    );

    const firstMessages = await fetch(
      `${base}/api/conversations/${first.id}/messages`,
    ).then((response) => {
      assert.equal(response.status, 200);
      return response.json();
    });

    assert.deepEqual(
      firstMessages.map((message) => message.content),
      ["KEEP THIS MESSAGE"],
      "Creating another chat must never clear the previous chat.",
    );

    const secondMessages = await fetch(
      `${base}/api/conversations/${second.id}/messages`,
    ).then((response) => {
      assert.equal(response.status, 200);
      return response.json();
    });

    assert.deepEqual(secondMessages, []);

    const conversations = await fetch(
      `${base}/api/conversations`,
    ).then((response) => {
      assert.equal(response.status, 200);
      return response.json();
    });

    assert.equal(conversations.length, 2);
    assert.deepEqual(
      new Set(conversations.map((conversation) => conversation.id)),
      new Set([first.id, second.id]),
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test("conversation HTTP API supports several chats for the same book", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const book = repository.addBook({
    title: "Arabic Grammar",
    originalFilename: "grammar.pdf",
    storedFilename: "grammar-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 100,
  });

  const server = createHttpServer({
    repository,
    config: serverConfig(),
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const first = await postJson(
      `${base}/api/conversations`,
      {
        title: "Chapter One",
        bookId: book.id,
        mode: "teacher",
      },
    ).then(async (response) => {
      assert.equal(response.status, 201);
      return response.json();
    });

    const second = await postJson(
      `${base}/api/conversations`,
      {
        title: "Exam Review",
        bookId: book.id,
        mode: "librarian",
      },
    ).then(async (response) => {
      assert.equal(response.status, 201);
      return response.json();
    });

    assert.notEqual(first.id, second.id);
    assert.equal(first.book_id, book.id);
    assert.equal(second.book_id, book.id);

    const bookChats = await fetch(
      `${base}/api/conversations?bookId=${book.id}`,
    ).then((response) => {
      assert.equal(response.status, 200);
      return response.json();
    });

    assert.equal(bookChats.length, 2);

    assert.deepEqual(
      new Set(bookChats.map((conversation) => conversation.id)),
      new Set([first.id, second.id]),
    );

    const missing = await fetch(
      `${base}/api/conversations/99999/messages`,
    );

    assert.equal(missing.status, 404);

    const badBook = await postJson(
      `${base}/api/conversations`,
      {
        title: "Invalid book chat",
        bookId: 99999,
      },
    );

    assert.equal(badBook.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { createHttpServer } from "../src/http.js";

function testConfig() {
  return {
    dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
    mobileToken: "",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b",
    includeJournalInAi: false,
    saveChatHistory: true,
    courseBookPath: "",
    obsidianVaultDir: "",
  };
}

test("repository persists isolated draft and mode per conversation", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const first = repository.createConversation({
    title: "First",
  });

  const second = repository.createConversation({
    title: "Second",
  });

  const updated = repository.updateConversation(first.id, {
    draft: "FIRST_DRAFT_4412",
    mode: "teacher",
  });

  assert.equal(updated.draft, "FIRST_DRAFT_4412");
  assert.equal(updated.mode, "teacher");

  assert.equal(
    repository.getConversation(second.id).draft,
    "",
  );

  assert.equal(
    repository.getConversation(second.id).mode,
    "assistant",
  );

  assert.throws(
    () =>
      repository.updateConversation(first.id, {
        mode: "invalid-mode",
      }),
    /mode/i,
  );

  assert.throws(
    () =>
      repository.updateConversation(first.id, {
        draft: "x".repeat(4001),
      }),
    /draft/i,
  );

  db.close();
});

test("conversation state update does not change message history or book scope", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const book = repository.addBook({
    title: "State Test Book",
    originalFilename: "state-test.pdf",
    storedFilename: "state-test.pdf",
    mimeType: "application/pdf",
    sizeBytes: 10,
  });

  const conversation = repository.createConversation({
    title: "Book Chat",
    bookId: book.id,
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "KEEP_ME_7788",
  });

  const before =
    repository.listConversationMessages(
      conversation.id,
      50,
    );

  repository.updateConversation(conversation.id, {
    draft: "BOOK_DRAFT_9911",
    mode: "librarian",
  });

  const after =
    repository.listConversationMessages(
      conversation.id,
      50,
    );

  const reloaded =
    repository.getConversation(conversation.id);

  assert.deepEqual(after, before);
  assert.equal(reloaded.book_id, book.id);
  assert.equal(reloaded.draft, "BOOK_DRAFT_9911");
  assert.equal(reloaded.mode, "librarian");

  db.close();
});

test("HTTP PATCH persists conversation draft and mode", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation =
    repository.createConversation({
      title: "HTTP State",
    });

  const server = createHttpServer({
    repository,
    config: testConfig(),
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/conversations/${conversation.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          draft: "HTTP_DRAFT_2244",
          mode: "explainer",
        }),
      },
    );

    assert.equal(response.status, 200);

    const updated = await response.json();

    assert.equal(updated.draft, "HTTP_DRAFT_2244");
    assert.equal(updated.mode, "explainer");

    const missing = await fetch(
      `http://127.0.0.1:${port}/api/conversations/99999`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          draft: "NO",
        }),
      },
    );

    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) =>
      server.close(resolve),
    );
    db.close();
  }
});


import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { createHttpServer } from "../src/http.js";

test("repository export preserves conversations and their messages", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation = repository.createConversation({
    title: "Export Test Chat",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "EXPORT_CONVERSATION_MARKER_5521",
  });

  const exported = repository.exportAll();

  assert.ok(
    Array.isArray(exported.conversations),
    "export must contain conversations",
  );

  assert.equal(exported.conversations.length, 1);
  assert.equal(
    exported.conversations[0].title,
    "Export Test Chat",
  );

  assert.equal(exported.chat_messages.length, 1);
  assert.equal(
    exported.chat_messages[0].conversation_id,
    conversation.id,
  );

  db.close();
});

test("HTTP export declares the conversation-aware export format", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation = repository.createConversation({
    title: "HTTP Export Test",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "HTTP_EXPORT_MARKER_7714",
  });

  const server = createHttpServer({
    repository,
    config: {
      dashboardDir: new URL("../../dashboard", import.meta.url).pathname,
      mobileToken: "",
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
      includeJournalInAi: false,
      saveChatHistory: true,
      courseBookPath: "",
      obsidianVaultDir: "",
    },
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/export`,
    );

    assert.equal(response.status, 200);

    const exported = await response.json();

    assert.equal(
      exported.version,
      3,
      "conversation-aware export must use version 3",
    );

    assert.equal(
      exported.data.conversations.length,
      1,
    );

    assert.equal(
      exported.data.conversations[0].id,
      conversation.id,
    );

    assert.equal(
      exported.data.chat_messages[0].conversation_id,
      conversation.id,
    );
  } finally {
    await new Promise((resolve) =>
      server.close(resolve),
    );
    db.close();
  }
});

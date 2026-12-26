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

test("conversation metadata can be renamed pinned and archived without changing history state", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation = repository.createConversation({
    title: "Original",
    mode: "teacher",
  });

  repository.updateConversation(conversation.id, {
    draft: "KEEP_DRAFT_6621",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "KEEP_MESSAGE_9182",
  });

  const before = repository.listConversationMessages(
    conversation.id,
    50,
  );

  const updated = repository.updateConversation(
    conversation.id,
    {
      title: "Renamed chat",
      pinned: true,
      archived: true,
    },
  );

  assert.equal(updated.title, "Renamed chat");
  assert.equal(updated.pinned, 1);
  assert.equal(updated.archived, 1);
  assert.equal(updated.mode, "teacher");
  assert.equal(updated.draft, "KEEP_DRAFT_6621");

  assert.deepEqual(
    repository.listConversationMessages(
      conversation.id,
      50,
    ),
    before,
  );

  assert.throws(
    () =>
      repository.updateConversation(
        conversation.id,
        { pinned: "yes" },
      ),
    /pinned/i,
  );

  db.close();
});

test("safe conversation deletion requires the exact title and cascades only that chat", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const first = repository.createConversation({
    title: "Delete Me Exactly",
  });

  const second = repository.createConversation({
    title: "Keep Me",
  });

  repository.addConversationMessage({
    conversationId: first.id,
    role: "user",
    content: "FIRST_ONLY",
  });

  repository.addConversationMessage({
    conversationId: second.id,
    role: "user",
    content: "SECOND_ONLY",
  });

  assert.throws(
    () =>
      repository.deleteConversation(
        first.id,
        {
          confirmTitle: "wrong title",
        },
      ),
    /confirmTitle/i,
  );

  assert.ok(
    repository.getConversation(first.id),
  );

  const result = repository.deleteConversation(
    first.id,
    {
      confirmTitle: "Delete Me Exactly",
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.id, first.id);
  assert.equal(result.deleted_messages, 1);

  assert.equal(
    repository.getConversation(first.id),
    null,
  );

  assert.ok(
    repository.getConversation(second.id),
  );

  assert.equal(
    repository.listConversationMessages(
      second.id,
      50,
    )[0].content,
    "SECOND_ONLY",
  );

  db.close();
});

test("single conversation export contains its exact metadata and complete ordered history", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation = repository.createConversation({
    title: "Export Chat",
    mode: "explainer",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "FIRST_EXPORT_MESSAGE",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "assistant",
    content: "SECOND_EXPORT_MESSAGE",
    source: "ollama",
  });

  const exported =
    repository.exportConversation(
      conversation.id,
    );

  assert.equal(
    exported.format,
    "ayoub-os-conversation-v1",
  );

  assert.equal(
    exported.conversation.title,
    "Export Chat",
  );

  assert.deepEqual(
    exported.messages.map(
      (message) => message.content,
    ),
    [
      "FIRST_EXPORT_MESSAGE",
      "SECOND_EXPORT_MESSAGE",
    ],
  );

  db.close();
});

test("HTTP conversation management supports metadata export and safe delete", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation = repository.createConversation({
    title: "Managed HTTP Chat",
  });

  repository.addConversationMessage({
    conversationId: conversation.id,
    role: "user",
    content: "HTTP_EXPORT_MESSAGE",
  });

  const server = createHttpServer({
    repository,
    config: testConfig(),
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const patch = await fetch(
      `${base}/api/conversations/${conversation.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          title: "HTTP Renamed",
          pinned: true,
          archived: true,
        }),
      },
    );

    assert.equal(patch.status, 200);

    const patched = await patch.json();

    assert.equal(patched.title, "HTTP Renamed");
    assert.equal(patched.pinned, 1);
    assert.equal(patched.archived, 1);

    const exportResponse = await fetch(
      `${base}/api/conversations/${conversation.id}/export`,
    );

    assert.equal(exportResponse.status, 200);

    const exported =
      await exportResponse.json();

    assert.equal(
      exported.messages[0].content,
      "HTTP_EXPORT_MESSAGE",
    );

    const wrongDelete = await fetch(
      `${base}/api/conversations/${conversation.id}`,
      {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          confirmTitle: "wrong",
        }),
      },
    );

    assert.equal(wrongDelete.status, 400);

    assert.ok(
      repository.getConversation(
        conversation.id,
      ),
    );

    const correctDelete = await fetch(
      `${base}/api/conversations/${conversation.id}`,
      {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          confirmTitle: "HTTP Renamed",
        }),
      },
    );

    assert.equal(correctDelete.status, 200);

    assert.equal(
      repository.getConversation(
        conversation.id,
      ),
      null,
    );
  } finally {
    await new Promise((resolve) =>
      server.close(resolve),
    );

    db.close();
  }
});

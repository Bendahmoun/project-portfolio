import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { createHttpServer } from "../src/http.js";

function config() {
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

test("POST assistant chat uses and saves only the requested conversation", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const first = repository.createConversation({
    title: "First Chat",
  });

  const second = repository.createConversation({
    title: "Second Chat",
  });

  repository.addConversationMessage({
    conversationId: first.id,
    role: "user",
    content: "HTTP_FIRST_SECRET_9911",
  });

  repository.addConversationMessage({
    conversationId: first.id,
    role: "assistant",
    content: "HTTP_FIRST_REPLY_9911",
    source: "ollama",
  });

  repository.addConversationMessage({
    conversationId: second.id,
    role: "user",
    content: "HTTP_SECOND_CONTEXT_8822",
  });

  repository.addConversationMessage({
    conversationId: second.id,
    role: "assistant",
    content: "HTTP_SECOND_REPLY_8822",
    source: "ollama",
  });

  let ollamaBody = null;

  const fetchImpl = async (_url, options = {}) => {
    ollamaBody = JSON.parse(options.body);

    return {
      ok: true,
      json: async () => ({
        done: true,
        message: {
          role: "assistant",
          content: "HTTP_CONVERSATION_REPLY",
        },
      }),
    };
  };

  const server = createHttpServer({
    repository,
    config: config(),
    fetchImpl,
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const response = await fetch(
      `${base}/api/assistant/chat`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message: "Continue our discussion.",
          conversationId: second.id,
        }),
      },
    );

    assert.equal(response.status, 200);

    const result = await response.json();

    assert.equal(
      result.answer,
      "HTTP_CONVERSATION_REPLY",
    );

    const prompt = JSON.stringify(
      ollamaBody?.messages ?? [],
    );

    assert.match(
      prompt,
      /HTTP_SECOND_CONTEXT_8822/,
    );

    assert.match(
      prompt,
      /HTTP_SECOND_REPLY_8822/,
    );

    assert.doesNotMatch(
      prompt,
      /HTTP_FIRST_SECRET_9911/,
      "another conversation must not leak through HTTP",
    );

    assert.doesNotMatch(
      prompt,
      /HTTP_FIRST_REPLY_9911/,
      "another conversation reply must not leak through HTTP",
    );

    assert.deepEqual(
      repository
        .listConversationMessages(first.id, 50)
        .map((item) => item.content),
      [
        "HTTP_FIRST_SECRET_9911",
        "HTTP_FIRST_REPLY_9911",
      ],
    );

    assert.deepEqual(
      repository
        .listConversationMessages(second.id, 50)
        .map((item) => item.content),
      [
        "HTTP_SECOND_CONTEXT_8822",
        "HTTP_SECOND_REPLY_8822",
        "Continue our discussion.",
        "HTTP_CONVERSATION_REPLY",
      ],
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

test("POST assistant chat rejects an unknown conversation before Ollama", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  let modelCalled = false;

  const fetchImpl = async () => {
    modelCalled = true;

    return {
      ok: true,
      json: async () => ({
        done: true,
        message: {
          role: "assistant",
          content: "SHOULD_NOT_RUN",
        },
      }),
    };
  };

  const server = createHttpServer({
    repository,
    config: config(),
    fetchImpl,
  });

  await new Promise((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const { port } = server.address();

  try {
    const response = await fetch(
      `http://127.0.0.1:${port}/api/assistant/chat`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message: "Hello",
          conversationId: 99999,
        }),
      },
    );

    assert.equal(response.status, 400);

    assert.equal(
      modelCalled,
      false,
      "invalid conversation must fail before Ollama",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});

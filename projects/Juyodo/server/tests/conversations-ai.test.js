import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { answerWithLocalAi } from "../src/ai.js";

function setup() {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const config = {
    saveChatHistory: true,
    includeJournalInAi: false,
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b",
    courseBookPath: "",
    obsidianVaultDir: "",
  };

  return { db, repository, config };
}

test("AI history and saved exchange stay inside the selected conversation", async () => {
  const { db, repository, config } = setup();

  try {
    const first = repository.createConversation({
      title: "First Chat",
    });

    const second = repository.createConversation({
      title: "Second Chat",
    });

    repository.addConversationMessage({
      conversationId: first.id,
      role: "user",
      content: "FIRST_CHAT_SECRET_7319",
    });

    repository.addConversationMessage({
      conversationId: first.id,
      role: "assistant",
      content: "FIRST_CHAT_REPLY_7319",
      source: "ollama",
    });

    repository.addConversationMessage({
      conversationId: second.id,
      role: "user",
      content: "SECOND_CHAT_CONTEXT_8421",
    });

    repository.addConversationMessage({
      conversationId: second.id,
      role: "assistant",
      content: "SECOND_CHAT_REPLY_8421",
      source: "ollama",
    });

    let ollamaBody = null;

    const fakeFetch = async (_url, options = {}) => {
      ollamaBody = JSON.parse(options.body);

      return {
        ok: true,
        json: async () => ({
          done: true,
          message: {
            role: "assistant",
            content: "CONVERSATION_AWARE_REPLY",
          },
        }),
      };
    };

    const result = await answerWithLocalAi(
      "What were we discussing?",
      repository,
      config,
      fakeFetch,
      {
        conversationId: second.id,
      },
    );

    assert.equal(result.answer, "CONVERSATION_AWARE_REPLY");

    const serializedPrompt = JSON.stringify(
      ollamaBody?.messages ?? [],
    );

    assert.match(
      serializedPrompt,
      /SECOND_CHAT_CONTEXT_8421/,
      "selected conversation history must reach Ollama",
    );

    assert.match(
      serializedPrompt,
      /SECOND_CHAT_REPLY_8421/,
      "selected conversation assistant history must reach Ollama",
    );

    assert.doesNotMatch(
      serializedPrompt,
      /FIRST_CHAT_SECRET_7319/,
      "another conversation must never leak into the prompt",
    );

    assert.doesNotMatch(
      serializedPrompt,
      /FIRST_CHAT_REPLY_7319/,
      "another conversation assistant reply must never leak into the prompt",
    );

    assert.deepEqual(
      repository
        .listConversationMessages(first.id, 50)
        .map((message) => message.content),
      [
        "FIRST_CHAT_SECRET_7319",
        "FIRST_CHAT_REPLY_7319",
      ],
      "unselected conversation must remain unchanged",
    );

    assert.deepEqual(
      repository
        .listConversationMessages(second.id, 50)
        .map((message) => message.content),
      [
        "SECOND_CHAT_CONTEXT_8421",
        "SECOND_CHAT_REPLY_8421",
        "What were we discussing?",
        "CONVERSATION_AWARE_REPLY",
      ],
      "new exchange must be saved inside the selected conversation",
    );
  } finally {
    db.close();
  }
});

test("AI rejects an unknown conversationId instead of falling back to another history", async () => {
  const { db, repository, config } = setup();

  try {
    let modelCalled = false;

    const fakeFetch = async () => {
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

    await assert.rejects(
      () =>
        answerWithLocalAi(
          "Hello",
          repository,
          config,
          fakeFetch,
          {
            conversationId: 99999,
          },
        ),
      /conversation/i,
    );

    assert.equal(
      modelCalled,
      false,
      "invalid conversation must be rejected before Ollama is called",
    );
  } finally {
    db.close();
  }
});

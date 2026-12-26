import test from "node:test";
import assert from "node:assert/strict";

import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";
import { answerWithLocalAi } from "../src/ai.js";

function config() {
  return {
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b",
    includeJournalInAi: false,
    saveChatHistory: true,
    courseBookPath: "",
    obsidianVaultDir: "",
  };
}

function fakeOllama(calls) {
  return async (_url, options) => {
    const request = JSON.parse(options.body);
    calls.push(request);

    return {
      ok: true,
      status: 200,
      async json() {
        return {
          message: {
            role: "assistant",
            content: "MODE_TEST_REPLY",
          },
          done: true,
        };
      },
    };
  };
}

const expectations = {
  assistant: [
    "CONVERSATION MODE — ASSISTANT",
    "full general Emma assistant",
  ],
  librarian: [
    "CONVERSATION MODE — LIBRARIAN",
    "Evidence comes first",
  ],
  explainer: [
    "CONVERSATION MODE — EXPLAINER",
    "Optimize for understanding",
  ],
  teacher: [
    "CONVERSATION MODE — TEACHER",
    "Teach actively",
  ],
};

for (const [mode, markers] of Object.entries(expectations)) {
  test(`AI uses persisted ${mode} mode from the selected conversation`, async () => {
    const db = openMemoryDatabase();
    const repository = createRepository(db);

    const conversation =
      repository.createConversation({
        title: `${mode} test`,
        mode,
      });

    const calls = [];

    try {
      await answerWithLocalAi(
        "Explain this idea in a useful way.",
        repository,
        config(),
        fakeOllama(calls),
        {
          conversationId: conversation.id,
        },
      );

      assert.equal(calls.length, 1);

      const system = calls[0].messages.find(
        (message) => message.role === "system",
      )?.content ?? "";

      for (const marker of markers) {
        assert.match(
          system,
          new RegExp(
            marker.replace(
              /[.*+?^${}()|[\]\\]/g,
              "\\$&",
            ),
          ),
        );
      }
    } finally {
      db.close();
    }
  });
}

test("conversation mode is authoritative even when requestOptions tries to claim another mode", async () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);

  const conversation =
    repository.createConversation({
      title: "Authoritative librarian",
      mode: "librarian",
    });

  const calls = [];

  try {
    await answerWithLocalAi(
      "Tell me what the evidence supports.",
      repository,
      config(),
      fakeOllama(calls),
      {
        conversationId: conversation.id,
        mode: "teacher",
      },
    );

    const system =
      calls[0].messages[0].content;

    assert.match(
      system,
      /CONVERSATION MODE — LIBRARIAN/,
    );

    assert.doesNotMatch(
      system,
      /CONVERSATION MODE — TEACHER/,
    );
  } finally {
    db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  suggestConversationTitle,
} from "../src/ai.js";

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

const http = fs.readFileSync(
  new URL("../src/http.js", import.meta.url),
  "utf8",
);

test(
  "New Chat asks how the chat should be named",
  () => {
    assert.match(
      app,
      /function requestNewConversationName\s*\(/,
    );

    assert.match(
      app,
      /Name it myself/,
    );

    assert.match(
      app,
      /name it from the subject/,
    );

    assert.match(
      app,
      /createConversationWithNamingChoice/,
    );
  },
);

test(
  "automatic naming waits for the companion answer",
  () => {
    assert.match(
      app,
      /COMPANION_AUTO_TITLE_KEY/,
    );

    assert.match(
      app,
      /conversationNeedsCompanionAutoTitle/,
    );

    assert.match(
      app,
      /\/api\/assistant\/title/,
    );

    assert.match(
      app,
      /assistantAnswer/,
    );
  },
);

test(
  "local AI title generation preserves multilingual output",
  async () => {
    const repository = {
      getConversation(id) {
        return Number(id) === 17
          ? {
              id: 17,
              title: "New Chat",
              mode: "teacher",
              book_id: null,
            }
          : null;
      },

      getBook() {
        return null;
      },
    };

    const expected =
      "\u0627\u0644\u0646\u062d\u0648 - " +
      "\u0627\u0644\u0645\u0628\u062a\u062f\u0623 " +
      "\u0648\u0627\u0644\u062e\u0628\u0631";

    const fakeFetch =
      async () => ({
        ok: true,

        async json() {
          return {
            message: {
              content: expected,
            },
          };
        },
      });

    const result =
      await suggestConversationTitle(
        {
          conversationId: 17,
          message:
            "Please explain this lesson.",
          assistantAnswer:
            "The lesson is about Arabic nominal sentences.",
        },
        repository,
        {
          ollamaUrl:
            "http://127.0.0.1:11434",
          ollamaModel:
            "test-model",
        },
        fakeFetch,
      );

    assert.equal(
      result.title,
      expected,
    );

    assert.equal(
      result.source,
      "ollama",
    );
  },
);

test(
  "HTTP provides the private smart-title endpoint",
  () => {
    assert.match(
      http,
      /\/api\/assistant\/title/,
    );

    assert.match(
      http,
      /suggestConversationTitle/,
    );
  },
);

test(
  "smart naming uses an in-app desktop dialog",
  () => {
    assert.match(
      css,
      /UX4_SMART_CHAT_NAMING/,
    );

    assert.match(
      css,
      /\.conversation-name-overlay/,
    );

    assert.match(
      css,
      /\.conversation-name-dialog/,
    );
  },
);

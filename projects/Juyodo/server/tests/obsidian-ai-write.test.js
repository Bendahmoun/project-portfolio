import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { answerWithLocalAi } from "../src/ai.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

test("full Emma AI flow can explicitly create a safe Obsidian note", async (t) => {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-ai-write-"),
  );

  const db = openMemoryDatabase();
  const repository = createRepository(db);

  t.after(() => {
    db.close();
    fs.rmSync(vault, { recursive: true, force: true });
  });

  const config = {
    includeJournalInAi: false,
    saveChatHistory: false,
    courseBookPath: "",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "test-model",
    obsidianVaultDir: vault,
  };

  const requests = [];

  const fakeFetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);

    if (requests.length === 1) {
      const toolNames = (request.tools ?? []).map(
        (tool) => tool.function?.name,
      );

      assert.ok(
        toolNames.includes("save_obsidian_note"),
        "Explicit note request must expose save_obsidian_note to the model.",
      );

      return {
        ok: true,
        json: async () => ({
          done: true,
          message: {
            role: "assistant",
            content: "",
            tool_calls: [
              {
                function: {
                  name: "save_obsidian_note",
                  arguments: {
                    title: "Arabic grammar reminder",
                    content: "Review النواسخ tomorrow.",
                  },
                },
              },
            ],
          },
        }),
      };
    }

    return {
      ok: true,
      json: async () => ({
        done: true,
        message: {
          role: "assistant",
          content: "Saved it to your Obsidian notes.",
        },
      }),
    };
  };

  const result = await answerWithLocalAi(
    "Emma, take a note that I need to review النواسخ tomorrow.",
    repository,
    config,
    fakeFetch,
  );

  assert.equal(requests.length, 2);

  assert.deepEqual(result.actions, [
    "Saved Obsidian note: Emma Notes/Arabic grammar reminder.md",
  ]);

  assert.equal(
    result.answer,
    "Saved it to your Obsidian notes.",
  );

  const notePath = path.join(
    vault,
    "Emma Notes",
    "Arabic grammar reminder.md",
  );

  assert.equal(fs.existsSync(notePath), true);

  assert.equal(
    fs.readFileSync(notePath, "utf8"),
    "# Arabic grammar reminder\n\nReview النواسخ tomorrow.\n",
  );

  assert.equal(
    fs.existsSync(path.join(vault, ".obsidian")),
    false,
  );
});

test("full Emma AI flow does not expose the writer during ordinary conversation", async (t) => {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-ai-no-write-"),
  );

  const db = openMemoryDatabase();
  const repository = createRepository(db);

  t.after(() => {
    db.close();
    fs.rmSync(vault, { recursive: true, force: true });
  });

  const config = {
    includeJournalInAi: false,
    saveChatHistory: false,
    courseBookPath: "",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "test-model",
    obsidianVaultDir: vault,
  };

  const fakeFetch = async (_url, options) => {
    const request = JSON.parse(options.body);

    const toolNames = (request.tools ?? []).map(
      (tool) => tool.function?.name,
    );

    assert.equal(
      toolNames.includes("save_obsidian_note"),
      false,
      "Ordinary conversation must not expose the Obsidian writer.",
    );

    return {
      ok: true,
      json: async () => ({
        done: true,
        message: {
          role: "assistant",
          content: "That sounds like a useful thing to review.",
        },
      }),
    };
  };

  const result = await answerWithLocalAi(
    "I think I need to review النواسخ tomorrow.",
    repository,
    config,
    fakeFetch,
  );

  assert.deepEqual(result.actions, []);
  assert.equal(
    fs.existsSync(path.join(vault, "Emma Notes")),
    false,
  );
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { answerWithLocalAi } from "../src/ai.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

test("successful Obsidian note action is not replaced by book verification", async (t) => {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-book-action-"),
  );

  const db = openMemoryDatabase();
  const repository = createRepository(db);

  t.after(() => {
    db.close();
    fs.rmSync(vault, { recursive: true, force: true });
  });

  const book = repository.addBook({
    title: "Selected test book",
    originalFilename: "test.pdf",
    storedFilename: "test-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  const config = {
    includeJournalInAi: false,
    saveChatHistory: false,
    courseBookPath: "",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "test-model",
    obsidianVaultDir: vault,
  };

  let requestCount = 0;

  const fakeFetch = async (_url, options) => {
    requestCount += 1;

    const request = JSON.parse(options.body);

    if (requestCount === 1) {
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
                    title: "Book chat note",
                    content: "This note must still be saved.",
                  },
                },
              },
            ],
          },
        }),
      };
    }

    if (requestCount === 2) {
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
    }

    throw new Error(
      "Book verification should not run after a successful explicit note action.",
    );
  };

  const result = await answerWithLocalAi(
    "Emma, take a note titled Book chat note that says: This note must still be saved.",
    repository,
    config,
    fakeFetch,
    { bookId: book.id },
  );

  assert.equal(requestCount, 2);

  assert.deepEqual(result.actions, [
    "Saved Obsidian note: Emma Notes/Book chat note.md",
  ]);

  assert.match(
    result.answer,
    /saved|done|obsidian/iu,
  );

  assert.equal(
    fs.existsSync(
      path.join(vault, "Emma Notes", "Book chat note.md"),
    ),
    true,
  );
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { answerWithLocalAi } from "../src/ai.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

test("explicit action overrides selected-book answering for that turn", async (t) => {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-action-mode-"),
  );

  const db = openMemoryDatabase();
  const repository = createRepository(db);

  t.after(() => {
    db.close();
    fs.rmSync(vault, { recursive: true, force: true });
  });

  const book = repository.addBook({
    title: "Selected distracting book",
    originalFilename: "book.pdf",
    storedFilename: "book-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [{
      pageNumber: 1,
      content: "DISTRACTING_BOOK_EVIDENCE that must not control an explicit action.",
    }],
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
      const toolNames = (request.tools ?? []).map(
        (tool) => tool.function?.name,
      );

      assert.deepEqual(toolNames, ["save_obsidian_note"]);

      const systemText = request.messages
        .filter((message) => message.role === "system")
        .map((message) => message.content)
        .join("\n");

      assert.match(systemText, /CURRENT ACTION REQUEST/u);
      assert.doesNotMatch(
        systemText,
        /CURRENT BOOK CONVERSATION — AUTHORITATIVE/u,
      );
      assert.doesNotMatch(
        systemText,
        /DISTRACTING_BOOK_EVIDENCE/u,
      );

      return {
        ok: true,
        json: async () => ({
          done: true,
          message: {
            role: "assistant",
            content: "",
            tool_calls: [{
              function: {
                name: "save_obsidian_note",
                arguments: {
                  title: "Action mode proof",
                  content: "The explicit action won over book mode.",
                },
              },
            }],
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
          content: "Done. I saved the note.",
        },
      }),
    };
  };

  const result = await answerWithLocalAi(
    "Emma, take a note titled Action mode proof that says: The explicit action won over book mode.",
    repository,
    config,
    fakeFetch,
    { bookId: book.id },
  );

  assert.equal(requestCount, 2);

  assert.deepEqual(result.actions, [
    "Saved Obsidian note: Emma Notes/Action mode proof.md",
  ]);

  assert.equal(result.answer, "Done. I saved the note.");

  assert.equal(
    fs.existsSync(
      path.join(vault, "Emma Notes", "Action mode proof.md"),
    ),
    true,
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { answerWithLocalAi } from "../src/ai.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function setup(t) {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-ai-"),
  );

  t.after(() => {
    fs.rmSync(vault, { recursive: true, force: true });
  });

  const db = openMemoryDatabase();
  const repository = createRepository(db);

  t.after(() => db.close());

  return { vault, repository };
}

function config(vault) {
  return {
    includeJournalInAi: false,
    saveChatHistory: false,
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b",
    obsidianVaultDir: vault,
  };
}

test("general Emma chat receives matching read-only Obsidian evidence", async (t) => {
  const { vault, repository } = setup(t);

  const notes = path.join(vault, "notes");
  fs.mkdirSync(notes, { recursive: true });

  fs.writeFileSync(
    path.join(notes, "study.md"),
    [
      "# Study note",
      "",
      "special-obsidian-marker belongs to this private study note.",
    ].join("\n"),
    "utf8",
  );

  const requests = [];

  const result = await answerWithLocalAi(
    "What did I write about special-obsidian-marker?",
    repository,
    config(vault),
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          done: true,
          message: {
            role: "assistant",
            content: "Your study note contains that marker.",
          },
        }),
      };
    },
  );

  assert.equal(requests.length, 1);

  const systemPrompt = requests[0].messages[0].content;

  assert.match(systemPrompt, /RETRIEVED OBSIDIAN NOTES:/u);
  assert.match(systemPrompt, /special-obsidian-marker/u);
  assert.match(systemPrompt, /notes\/study\.md/u);

  assert.deepEqual(result.obsidianReferences, [
    "notes/study.md",
  ]);
});

test("selected uploaded-book conversations do not receive Obsidian note content", async (t) => {
  const { vault, repository } = setup(t);

  fs.writeFileSync(
    path.join(vault, "private.md"),
    [
      "# Private note",
      "",
      "book-only-marker OBSIDIAN_SHOULD_NOT_APPEAR",
    ].join("\n"),
    "utf8",
  );

  const book = repository.addBook({
    title: "Selected fixture",
    originalFilename: "fixture.pdf",
    storedFilename: "fixture-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });

  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content:
          "book-only-marker is supported by this selected book.",
      },
    ],
  });

  const requests = [];

  const result = await answerWithLocalAi(
    "Explain book-only-marker from this book.",
    repository,
    config(vault),
    async (_url, options) => {
      requests.push(JSON.parse(options.body));

      return {
        ok: true,
        json: async () => ({
          done: true,
          done_reason: "stop",
          message: {
            role: "assistant",
            content:
              "The selected book supports book-only-marker. (PDF page 1)",
          },
        }),
      };
    },
    { bookId: book.id },
  );

  assert.ok(requests.length >= 2);

  assert.ok(
    requests.every(
      (request) =>
        !JSON.stringify(request.messages).includes(
          "OBSIDIAN_SHOULD_NOT_APPEAR",
        ),
    ),
  );

  assert.deepEqual(result.obsidianReferences, []);
});
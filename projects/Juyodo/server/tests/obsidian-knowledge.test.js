import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  listObsidianMarkdownFiles,
  retrieveObsidianSections,
} from "../src/obsidian-knowledge.js";

function temporaryVault(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-"),
  );

  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  return root;
}

test("Obsidian retrieval finds nested Arabic Markdown notes", (t) => {
  const vault = temporaryVault(t);

  const studies = path.join(
    vault,
    "Ayoub-Islamic-Studies-Vault",
  );

  fs.mkdirSync(studies, { recursive: true });

  fs.writeFileSync(
    path.join(studies, "S3 - أصول الفقه.md"),
    [
      "# أصول الفقه",
      "",
      "يتناول هذا الدرس الدلالات والاجتهاد وأهميتهما في أصول الفقه.",
    ].join("\n"),
    "utf8",
  );

  const results = retrieveObsidianSections(
    "اشرح الدلالات والاجتهاد",
    vault,
  );

  assert.ok(results.length >= 1);
  assert.match(results[0].path, /أصول الفقه/u);
  assert.match(results[0].excerpt, /الدلالات والاجتهاد/u);
});

test("Obsidian reader ignores metadata, trash, and sync folders", (t) => {
  const vault = temporaryVault(t);

  for (const directory of [".obsidian", ".trash", ".stfolder"]) {
    const hidden = path.join(vault, directory);
    fs.mkdirSync(hidden, { recursive: true });
    fs.writeFileSync(
      path.join(hidden, "hidden.md"),
      "secret-hidden-marker",
      "utf8",
    );
  }

  const nestedMetadata = path.join(
    vault,
    "Ayoub-Islamic-Studies-Vault",
    ".obsidian",
  );

  fs.mkdirSync(nestedMetadata, { recursive: true });

  fs.writeFileSync(
    path.join(nestedMetadata, "nested-hidden.md"),
    "nested-secret-marker",
    "utf8",
  );

  assert.equal(
    retrieveObsidianSections("secret hidden marker", vault).length,
    0,
  );

  assert.equal(
    retrieveObsidianSections("nested secret marker", vault).length,
    0,
  );

  assert.equal(listObsidianMarkdownFiles(vault).length, 0);
});

test("Obsidian retrieval is read-only", (t) => {
  const vault = temporaryVault(t);
  const note = path.join(vault, "study-note.md");

  fs.writeFileSync(
    note,
    "# Study note\n\nimmutable-read-only-marker",
    "utf8",
  );

  const before = fs.readFileSync(note, "utf8");

  const results = retrieveObsidianSections(
    "immutable read only marker",
    vault,
  );

  const after = fs.readFileSync(note, "utf8");

  assert.equal(results.length, 1);
  assert.equal(after, before);
});

test("missing Obsidian vault fails safely", () => {
  const missing = path.join(
    os.tmpdir(),
    "emma-vault-that-does-not-exist",
  );

  assert.deepEqual(listObsidianMarkdownFiles(missing), []);
  assert.deepEqual(
    retrieveObsidianSections("anything", missing),
    [],
  );
});

test("Obsidian retrieval ignores YAML frontmatter", (t) => {
  const vault = temporaryVault(t);
  const note = path.join(vault, "lesson.md");

  fs.writeFileSync(
    note,
    [
      "---",
      "title: yamlfrontmattersecret",
      "semester: S3",
      "---",
      "",
      "# Lesson",
      "",
      "bodylessoncontent is part of the actual lesson.",
    ].join("\n"),
    "utf8",
  );

  assert.deepEqual(
    retrieveObsidianSections("yamlfrontmattersecret", vault),
    [],
  );

  const results = retrieveObsidianSections(
    "bodylessoncontent",
    vault,
  );

  assert.equal(results.length, 1);
  assert.match(results[0].excerpt, /bodylessoncontent/u);
  assert.doesNotMatch(results[0].excerpt, /semester: S3/u);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { saveObsidianNote } from "../src/obsidian-notes.js";

function withVault(run) {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-notes-"),
  );

  try {
    return run(vault);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
}

test("creates a Markdown note only inside the fixed Emma Notes folder", () => {
  withVault((vault) => {
    const result = saveObsidianNote(vault, {
      title: "Study plan",
      content: "Review chapter one.",
    });

    assert.equal(result.ok, true);
    assert.equal(result.path, "Emma Notes/Study plan.md");

    const file = path.join(vault, "Emma Notes", "Study plan.md");

    assert.equal(
      fs.readFileSync(file, "utf8"),
      "# Study plan\n\nReview chapter one.\n",
    );
  });
});

test("supports Arabic Markdown note titles and content", () => {
  withVault((vault) => {
    const result = saveObsidianNote(vault, {
      title: "النواسخ",
      content: "مراجعة كان وأخواتها.",
    });

    assert.equal(result.path, "Emma Notes/النواسخ.md");

    const file = path.join(vault, "Emma Notes", "النواسخ.md");

    assert.match(
      fs.readFileSync(file, "utf8"),
      /مراجعة كان وأخواتها/u,
    );
  });
});

test("never overwrites an existing note", () => {
  withVault((vault) => {
    saveObsidianNote(vault, {
      title: "Protected",
      content: "Original text.",
    });

    assert.throws(
      () =>
        saveObsidianNote(vault, {
          title: "Protected",
          content: "Replacement text.",
        }),
      /did not overwrite/iu,
    );

    assert.equal(
      fs.readFileSync(
        path.join(vault, "Emma Notes", "Protected.md"),
        "utf8",
      ),
      "# Protected\n\nOriginal text.\n",
    );
  });
});

test("rejects path traversal in a model supplied title", () => {
  withVault((vault) => {
    assert.throws(
      () =>
        saveObsidianNote(vault, {
          title: "../../escape",
          content: "This must never escape.",
        }),
      /unsafe path/iu,
    );

    assert.equal(
      fs.existsSync(path.join(vault, "escape.md")),
      false,
    );
  });
});

test("does not write into Obsidian internal metadata folders", () => {
  withVault((vault) => {
    fs.mkdirSync(path.join(vault, ".obsidian"));

    saveObsidianNote(vault, {
      title: "Normal note",
      content: "Safe.",
    });

    assert.deepEqual(
      fs.readdirSync(path.join(vault, ".obsidian")),
      [],
    );
  });
});

test("fails safely when the configured vault does not exist", () => {
  const missing = path.join(
    os.tmpdir(),
    `missing-emma-vault-${Date.now()}`,
  );

  assert.throws(
    () =>
      saveObsidianNote(missing, {
        title: "Test",
        content: "Nothing should be written.",
      }),
    /does not exist/iu,
  );
});

test("rejects empty note content", () => {
  withVault((vault) => {
    assert.throws(
      () =>
        saveObsidianNote(vault, {
          title: "Empty",
          content: "   ",
        }),
      /content is required/iu,
    );
  });
});

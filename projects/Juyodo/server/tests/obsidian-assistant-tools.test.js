import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assistantToolsForQuestion,
  executeAssistantTool,
} from "../src/assistant-tools.js";

function toolNames(question) {
  return assistantToolsForQuestion(question).map(
    (tool) => tool.function.name,
  );
}

function saveCall(title = "Study plan", content = "Review النواسخ.") {
  return {
    function: {
      name: "save_obsidian_note",
      arguments: JSON.stringify({ title, content }),
    },
  };
}

function withVault(run) {
  const vault = fs.mkdtempSync(
    path.join(os.tmpdir(), "emma-obsidian-tool-"),
  );

  try {
    return run(vault);
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
}

test("explicit take-note command exposes the Obsidian save tool", () => {
  assert.ok(
    toolNames(
      "Emma, take a note that I need to review النواسخ tomorrow.",
    ).includes("save_obsidian_note"),
  );
});

test("explicit save-to-Obsidian command exposes the tool", () => {
  assert.ok(
    toolNames("Save this to Obsidian please.").includes(
      "save_obsidian_note",
    ),
  );
});

test("ordinary conversation does not expose the Obsidian save tool", () => {
  assert.equal(
    toolNames(
      "I think I need to review النواسخ tomorrow.",
    ).includes("save_obsidian_note"),
    false,
  );
});

test("instruction questions do not expose the write tool", () => {
  assert.equal(
    toolNames(
      "How do I take a note in Obsidian?",
    ).includes("save_obsidian_note"),
    false,
  );
});

test("explicit tool execution writes only through the configured vault", () => {
  withVault((vault) => {
    const executed = executeAssistantTool(
      saveCall("Arabic grammar", "Review كان وأخواتها."),
      "Emma, take a note about Arabic grammar.",
      null,
      { obsidianVaultDir: vault },
    );

    assert.equal(executed.result.ok, true);
    assert.equal(
      executed.result.path,
      "Emma Notes/Arabic grammar.md",
    );
    assert.equal(
      executed.action,
      "Saved Obsidian note: Emma Notes/Arabic grammar.md",
    );

    assert.equal(
      fs.readFileSync(
        path.join(
          vault,
          "Emma Notes",
          "Arabic grammar.md",
        ),
        "utf8",
      ),
      "# Arabic grammar\n\nReview كان وأخواتها.\n",
    );
  });
});

test("model cannot force a write without explicit user intent", () => {
  withVault((vault) => {
    const executed = executeAssistantTool(
      saveCall(),
      "I should probably study tomorrow.",
      null,
      { obsidianVaultDir: vault },
    );

    assert.equal(executed.result.ok, false);
    assert.equal(executed.action, null);
    assert.equal(
      fs.existsSync(path.join(vault, "Emma Notes")),
      false,
    );
  });
});

test("missing vault configuration fails safely", () => {
  const executed = executeAssistantTool(
    saveCall(),
    "Emma, take a note that this is a test.",
    null,
    {},
  );

  assert.equal(executed.result.ok, false);
  assert.equal(executed.action, null);
  assert.match(
    executed.result.error,
    /vault directory is required/iu,
  );
});
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const html = fs.readFileSync(
  new URL("../../dashboard/index.html", import.meta.url),
  "utf8",
);

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

test("assistant exposes an accessible local-save indicator", () => {
  assert.match(
    html,
    /id=["']assistant-save-status["']/,
  );

  assert.match(
    html,
    /aria-live=["']polite["']/,
  );

  assert.match(
    css,
    /\.assistant-save-status\s*\{/,
  );
});

test("draft writes are serialized instead of racing each other", () => {
  assert.match(
    app,
    /let draftSaveQueue\s*=\s*Promise\.resolve\(\)/,
  );

  assert.match(
    app,
    /draftSaveQueue\s*=\s*pending\.catch/,
  );

  assert.match(
    app,
    /async function persistConversationDraft\s*\(/,
  );
});

test("save status distinguishes saving success and failure", () => {
  assert.match(
    app,
    /function setAssistantSaveStatus\s*\(/,
  );

  assert.match(
    app,
    /Saving\.\.\./,
  );

  assert.match(
    app,
    /Saved locally/,
  );

  assert.match(
    app,
    /Save failed/,
  );
});

test("switching conversations and metadata changes use confirmed local persistence", () => {
  assert.match(
    app,
    /async function flushActiveConversationDraft\s*\(/,
  );

  assert.match(
    app,
    /async function saveConversationMode\s*\(/,
  );

  assert.match(
    app,
    /async function updateConversationManagement\s*\(/,
  );
});

test("backgrounding the dashboard flushes the current draft", () => {
  assert.match(
    app,
    /visibilitychange/,
  );

  assert.match(
    app,
    /document\.visibilityState\s*===\s*"hidden"/,
  );

  assert.match(
    app,
    /flushActiveConversationDraft\(\)/,
  );
});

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

test("assistant exposes the four compact conversation modes", () => {
  assert.match(
    html,
    /id=["']assistant-mode["']/,
  );

  for (const mode of [
    "assistant",
    "librarian",
    "explainer",
    "teacher",
  ]) {
    assert.match(
      html,
      new RegExp(
        `<option\\s+value=["']${mode}["']`,
      ),
    );
  }
});

test("mode changes persist through the conversation PATCH API", () => {
  assert.match(
    app,
    /async function saveConversationMode\s*\(/,
  );

  assert.match(
    app,
    /method:\s*"PATCH"/,
  );

  assert.match(
    app,
    /body:\s*\{\s*mode\s*\}/,
  );

  assert.match(
    app,
    /#assistant-mode/,
  );
});

test("selecting a conversation restores its own mode", () => {
  assert.match(
    app,
    /conversation\?\.mode\s*\?\?\s*"assistant"/,
  );

  assert.match(
    app,
    /modeSelect\.value/,
  );

  assert.match(
    app,
    /modeSelect\.disabled/,
  );
});

test("mode selector has compact styling", () => {
  assert.match(
    css,
    /\.assistant-mode-picker\s*\{/,
  );

  assert.match(
    css,
    /\.assistant-mode-picker select\s*\{/,
  );
});

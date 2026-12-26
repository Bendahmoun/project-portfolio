import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

test("Assistant activates a dedicated desktop app layout", () => {
  assert.match(
    app,
    /document\.body\.classList\.toggle\(\s*"assistant-page-active",\s*page\s*===\s*"assistant"/s,
  );

  assert.match(
    css,
    /UX1_ASSISTANT_DESKTOP_SHELL/,
  );

  assert.match(
    css,
    /body\.assistant-page-active\s+main/,
  );

  assert.match(
    css,
    /overflow:\s*hidden/,
  );
});

test("Assistant messages own the scrolling area", () => {
  assert.match(
    css,
    /body\.assistant-page-active[\s\S]*\.assistant-card[\s\S]*grid-template-rows/,
  );

  assert.match(
    css,
    /body\.assistant-page-active[\s\S]*\.assistant-card\s+\.chat[\s\S]*overflow-y:\s*auto/,
  );

  assert.match(
    css,
    /body\.assistant-page-active[\s\S]*\.conversation-list[\s\S]*overflow-y:\s*auto/,
  );
});

test("Assistant composer stays at the bottom", () => {
  assert.match(
    css,
    /body\.assistant-page-active[\s\S]*\.assistant-composer-shell[\s\S]*position:\s*sticky/,
  );

  assert.match(
    css,
    /bottom:\s*0/,
  );
});

test("Enter sends and Shift Enter remains multiline", () => {
  assert.match(
    app,
    /chatMessageInput\.addEventListener\(\s*"keydown"/s,
  );

  assert.match(
    app,
    /event\.key\s*!==\s*"Enter"/,
  );

  assert.match(
    app,
    /event\.shiftKey/,
  );

  assert.match(
    app,
    /event\.isComposing/,
  );

  assert.match(
    app,
    /chatForm\.requestSubmit\(\s*chatSubmitButton\s*,?\s*\)/s,
  );
});

test("Enter submission still refuses blank and pending messages", () => {
  assert.match(
    app,
    /chatMessageInput\.value\.trim\(\)/,
  );

  assert.match(
    app,
    /assistantRequestController\.pending/,
  );
});

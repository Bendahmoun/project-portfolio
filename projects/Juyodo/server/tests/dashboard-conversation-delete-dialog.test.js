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

test("chat deletion uses an in-app exact-title confirmation", () => {
  assert.match(
    app,
    /function requestConversationDeleteTitle\s*\(/,
  );

  assert.match(
    app,
    /await requestConversationDeleteTitle\(\s*conversation\.title\s*,?\s*\)/s,
  );

  assert.match(
    app,
    /confirmTitle !== conversation\.title/,
  );

  assert.doesNotMatch(
    app,
    /const confirmTitle\s*=\s*prompt\s*\(/,
  );
});

test("delete confirmation is modal and keyboard-safe", () => {
  assert.match(
    app,
    /aria-modal/,
  );

  assert.match(
    app,
    /event\.key === "Escape"/,
  );

  assert.match(
    app,
    /conversation-delete-confirm/,
  );
});

test("delete confirmation has desktop styling", () => {
  assert.match(
    css,
    /UX4_CHAT_DELETE_DIALOG/,
  );

  assert.match(
    css,
    /\.conversation-delete-overlay/,
  );

  assert.match(
    css,
    /\.conversation-delete-dialog/,
  );
});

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

test("saved-chat rail exposes search and archived controls", () => {
  assert.match(
    html,
    /id=["']conversation-search["']/,
  );

  assert.match(
    html,
    /id=["']conversation-archive-toggle["']/,
  );

  assert.match(
    app,
    /conversationSearchTerm/,
  );

  assert.match(
    app,
    /showArchivedConversations/,
  );
});

test("each saved conversation exposes management actions", () => {
  for (const marker of [
    "data-conversation-menu",
    "data-conversation-rename",
    "data-conversation-pin",
    "data-conversation-archive",
    "data-conversation-export",
    "data-conversation-delete",
  ]) {
    assert.match(
      app,
      new RegExp(marker),
    );
  }
});

test("conversation export creates a local markdown download", () => {
  assert.match(
    app,
    /async function exportConversation\s*\(/,
  );

  assert.match(
    app,
    /new Blob\s*\(/,
  );

  assert.match(
    app,
    /URL\.createObjectURL/,
  );

  assert.match(
    app,
    /\.md/,
  );
});

test("safe delete requires exact title confirmation", () => {
  assert.match(
    app,
    /confirmTitle/,
  );

  assert.match(
    app,
    /Type the exact chat title/,
  );

  assert.match(
    app,
    /method:\s*"DELETE"/,
  );
});

test("new conversations receive a title from their first user message", () => {
  assert.match(
    app,
    /function automaticConversationTitle\s*\(/,
  );

  assert.match(
    app,
    /async function maybeAutoTitleActiveConversation\s*\(/,
  );

  assert.match(
    app,
    /await maybeAutoTitleActiveConversation\(\s*message\s*\)/s,
  );
});

test("conversation management has compact sidebar styling", () => {
  assert.match(
    css,
    /\.conversation-management-bar\s*\{/,
  );

  assert.match(
    css,
    /\.conversation-row-shell\s*\{/,
  );

  assert.match(
    css,
    /\.conversation-action-menu\s*\{/,
  );
});

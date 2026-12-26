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

test("assistant contains a persistent saved-chat sidebar", () => {
  for (const id of [
    "assistant-workspace",
    "conversation-sidebar",
    "conversation-sidebar-toggle",
    "sidebar-new-chat-button",
    "conversation-list",
  ]) {
    assert.match(
      html,
      new RegExp(`id=["']${id}["']`),
      `missing ${id}`,
    );
  }

  assert.match(
    html,
    /aria-label=["']Saved conversations["']/,
  );
});

test("dashboard can render and select exact saved conversations", () => {
  assert.match(app, /conversations:\s*\[\]/);
  assert.match(app, /function renderConversationSidebar\s*\(/);
  assert.match(app, /async function refreshConversations\s*\(/);
  assert.match(app, /async function selectConversation\s*\(/);
  assert.match(app, /data-conversation-id/);

  assert.match(app, /Today/);
  assert.match(app, /Yesterday/);
  assert.match(app, /Previous 7 Days/);
  assert.match(app, /Older/);

  assert.match(
    app,
    /await selectConversation\(\s*conversationButton\.dataset\.conversationId\s*\)/s,
  );
});

test("conversation sidebar is collapsible and responsive", () => {
  assert.match(css, /\.assistant-workspace\s*\{/);
  assert.match(css, /\.conversation-sidebar\s*\{/);
  assert.match(css, /\.conversation-row\.active/);
  assert.match(
    css,
    /\.assistant-workspace\.sidebar-collapsed/,
  );
  assert.match(
    app,
    /ayoub-os-conversation-sidebar-collapsed/,
  );
});

test("sidebar new chat remains non-destructive", () => {
  assert.match(
    html,
    /id=["']sidebar-new-chat-button["'][^>]*data-new-chat/s,
  );

  const branchStart =
    app.indexOf("} else if (newChat) {");

  assert.notEqual(
    branchStart,
    -1,
  );

  const branchEnd =
    app.indexOf(
      "} else if (taskToggle)",
      branchStart,
    );

  assert.notEqual(
    branchEnd,
    -1,
  );

  const branch =
    app.slice(
      branchStart,
      branchEnd,
    );

  assert.match(
    branch,
    /createConversationWithNamingChoice\(/,
  );

  assert.doesNotMatch(
    branch,
    /DELETE/,
  );

  assert.doesNotMatch(
    branch,
    /assistantHistoryPath/,
  );

  const helperStart =
    app.indexOf(
      "async function createConversationWithNamingChoice(",
    );

  assert.notEqual(
    helperStart,
    -1,
  );

  const helperEnd =
    app.indexOf(
      "async function applyCompanionConversationTitle(",
      helperStart,
    );

  assert.notEqual(
    helperEnd,
    -1,
  );

  const helper =
    app.slice(
      helperStart,
      helperEnd,
    );

  assert.match(
    helper,
    /api\(\s*["']\/api\/conversations["']/s,
  );

  assert.match(
    helper,
    /method:\s*["']POST["']/,
  );

  assert.doesNotMatch(
    helper,
    /DELETE/,
  );

  assert.doesNotMatch(
    helper,
    /assistantHistoryPath/,
  );
});

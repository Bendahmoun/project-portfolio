import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appPath = path.resolve(here, "../../dashboard/app.js");
const app = fs.readFileSync(appPath, "utf8");

test("dashboard uses persistent conversation IDs for assistant chat", () => {
  assert.match(
    app,
    /activeConversationId/,
    "dashboard state must track the selected conversation",
  );

  assert.match(
    app,
    /\/api\/conversations/,
    "dashboard must use the conversations API",
  );

  assert.match(
    app,
    /\/api\/conversations\/\$\{[^}]+\}\/messages/,
    "dashboard must load messages from the selected conversation",
  );

  assert.match(
    app,
    /conversationId/,
    "assistant requests must carry conversationId",
  );
});

test("New chat creates a conversation and never clears existing history", () => {
  const newChatStart = app.indexOf("} else if (newChat) {");

  assert.notEqual(
    newChatStart,
    -1,
    "New chat handler must exist",
  );

  const newChatEnd = app.indexOf(
    "} else if (taskToggle)",
    newChatStart,
  );

  assert.notEqual(
    newChatEnd,
    -1,
    "Could not isolate New chat handler",
  );

  const block = app.slice(newChatStart, newChatEnd);

  assert.match(
    block,
    /api\("\/api\/conversations"/,
    "New chat must POST a new conversation",
  );

  assert.doesNotMatch(
    block,
    /DELETE/,
    "New chat must never DELETE chat history",
  );

  assert.doesNotMatch(
    block,
    /assistantHistoryPath/,
    "New chat must not use the legacy destructive history endpoint",
  );

  assert.doesNotMatch(
    block,
    /storeScopedHistory\([^)]*,\s*\[\]\)/,
    "New chat must not erase the previous cached history",
  );
});

test("assistant request sends the exact selected conversation", () => {
  const controllerStart = app.indexOf(
    "const assistantRequestController",
  );

  assert.notEqual(
    controllerStart,
    -1,
    "assistant request controller must exist",
  );

  const submitStart = app.indexOf(
    'chatForm.addEventListener("submit"',
  );

  assert.notEqual(
    submitStart,
    -1,
    "chat submit handler must exist",
  );

  const relevant = app.slice(
    controllerStart,
    Math.min(app.length, submitStart + 2500),
  );

  assert.match(
    relevant,
    /body:\s*\{\s*message,\s*bookId,\s*conversationId\s*\}/s,
    "POST /api/assistant/chat must include conversationId",
  );

  assert.match(
    relevant,
    /conversationId:\s*activeConversationId/s,
    "submit must use the currently selected conversation",
  );
});

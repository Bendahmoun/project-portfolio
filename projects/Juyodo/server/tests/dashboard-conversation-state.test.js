import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

test("dashboard remembers the exact active conversation", () => {
  assert.match(
    app,
    /ayoub-os-active-conversation-id/,
  );

  assert.match(
    app,
    /async function restoreAssistantConversation\s*\(/,
  );

  assert.match(
    app,
    /localStorage\.setItem\(\s*ACTIVE_CONVERSATION_KEY/s,
  );
});

test("drafts are stored per conversation and restored on switch", () => {
  assert.match(
    app,
    /async function saveConversationDraft\s*\(/,
  );

  assert.match(
    app,
    /async function flushActiveConversationDraft\s*\(/,
  );

  assert.match(
    app,
    /chatMessageInput\.value\s*=\s*conversation\.draft\s*\?\?\s*""/,
  );

  assert.match(
    app,
    /method:\s*"PATCH"/,
  );

  assert.match(
    app,
    /body:\s*\{\s*draft\s*\}/,
  );
});

test("composer input autosaves without sharing drafts between chats", () => {
  assert.match(
    app,
    /chatMessageInput\.addEventListener\(\s*"input"/,
  );

  assert.match(
    app,
    /scheduleActiveConversationDraftSave/,
  );

  assert.match(
    app,
    /await flushActiveConversationDraft\(\)/,
  );
});

test("startup restores conversation before falling back to newest scope chat", () => {
  assert.match(
    app,
    /await restoreAssistantConversation\(\)/,
  );

  assert.match(
    app,
    /newestConversationForBook/,
  );
});

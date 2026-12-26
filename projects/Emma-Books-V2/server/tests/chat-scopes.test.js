import test from "node:test";
import assert from "node:assert/strict";
import {
  chatScopeKey,
  removeBookConversation,
  restoreScopedHistory,
  storeScopedHistory,
} from "../../dashboard/chat-scopes.js";

test("browser state restores general and each book history separately", () => {
  const cache = new Map();
  storeScopedHistory(cache, null, [{ content: "general" }]);
  storeScopedHistory(cache, 2, [{ content: "Arabic" }]);
  storeScopedHistory(cache, 3, [{ content: "Harry" }]);

  assert.equal(chatScopeKey(null), "general");
  assert.deepEqual(restoreScopedHistory(cache, null), [{ content: "general" }]);
  assert.deepEqual(restoreScopedHistory(cache, 2), [{ content: "Arabic" }]);
  assert.deepEqual(restoreScopedHistory(cache, 3), [{ content: "Harry" }]);
});

test("deleting a selected book drops only its browser-side conversation", () => {
  const cache = new Map();
  storeScopedHistory(cache, null, [{ content: "general" }]);
  storeScopedHistory(cache, 2, [{ content: "Arabic" }]);
  storeScopedHistory(cache, 3, [{ content: "Harry" }]);

  assert.equal(removeBookConversation(cache, 3), true);
  assert.deepEqual(restoreScopedHistory(cache, 3), []);
  assert.deepEqual(restoreScopedHistory(cache, 2), [{ content: "Arabic" }]);
  assert.deepEqual(restoreScopedHistory(cache, null), [{ content: "general" }]);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

function conversationRowSource(source) {
  const start =
    source.indexOf(
      "function conversationRowHtml(conversation) {",
    );

  const end =
    source.indexOf(
      "function renderConversationSidebar",
      start,
    );

  assert.notEqual(
    start,
    -1,
    "conversationRowHtml is missing",
  );

  assert.notEqual(
    end,
    -1,
    "renderConversationSidebar boundary is missing",
  );

  return source.slice(
    start,
    end,
  );
}

test("persona chat-row rendering keeps pin and archive metadata", () => {
  const row =
    conversationRowSource(app);

  assert.match(
    row,
    /const modeName\s*=\s*personaForMode\(/s,
  );

  assert.match(
    row,
    /const pinned\s*=\s*Boolean\(\s*Number\(conversation\.pinned\)\s*\)/s,
  );

  assert.match(
    row,
    /const archived\s*=\s*Boolean\(\s*Number\(conversation\.archived\)\s*\)/s,
  );

  assert.match(
    row,
    /\$\{pinned\s*\?/,
  );

  assert.match(
    row,
    /\$\{archived\s*\?/,
  );
});

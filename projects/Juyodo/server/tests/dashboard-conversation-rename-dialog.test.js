import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

function functionBlock(name) {
  const start =
    app.indexOf(`async function ${name}(`);

  assert.notEqual(
    start,
    -1,
    `${name} must exist`,
  );

  const next =
    app.indexOf(
      "\nasync function ",
      start + 20,
    );

  return app.slice(
    start,
    next === -1 ? app.length : next,
  );
}

test(
  "conversation rename uses an in-app dialog instead of browser prompt",
  () => {
    const block =
      functionBlock(
        "renameConversation",
      );

    assert.match(
      app,
      /function requestConversationRenameTitle\s*\(/,
    );

    assert.match(
      block,
      /await requestConversationRenameTitle\(/,
    );

    assert.doesNotMatch(
      block,
      /\bprompt\s*\(/,
    );

    assert.match(
      block,
      /updateConversationManagement\(/,
    );
  },
);

test(
  "manual rename prevents later automatic title overwrite",
  () => {
    const block =
      functionBlock(
        "renameConversation",
      );

    assert.match(
      block,
      /setConversationCompanionAutoTitle\(\s*conversationId,\s*false/s,
    );
  },
);

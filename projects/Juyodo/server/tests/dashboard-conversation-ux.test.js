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

test("assistant has sticky and collapsible source controls", () => {
  for (const id of [
    "assistant-top-shell",
    "assistant-source-panel",
    "assistant-source-toggle",
    "assistant-source-name",
  ]) {
    assert.match(
      html,
      new RegExp(`id=["']${id}["']`),
    );
  }

  assert.match(css, /\.assistant-top-shell\s*\{/);
  assert.match(css, /position:\s*sticky/);
  assert.match(css, /\.source-collapsed/);
  assert.match(
    app,
    /ayoub-os-assistant-source-collapsed/,
  );
});

test("composer can minimize without destroying its textarea", () => {
  for (const id of [
    "assistant-composer-shell",
    "assistant-composer-toggle",
    "chat-form",
  ]) {
    assert.match(
      html,
      new RegExp(`id=["']${id}["']`),
    );
  }

  assert.match(css, /\.composer-collapsed/);
  assert.match(
    app,
    /ayoub-os-assistant-composer-collapsed/,
  );
});

test("composer keeps browser native text context menu", () => {
  assert.match(
    html,
    /data-native-context-menu=["']true["']/,
  );

  assert.doesNotMatch(
    app,
    /addEventListener\(["']contextmenu["']/,
  );

  assert.doesNotMatch(
    app,
    /oncontextmenu/,
  );
});

test("saved user messages expose resend and edit-resend controls", () => {
  assert.match(app, /function userMessageHtml\s*\(/);
  assert.match(app, /data-message-menu-button/);
  assert.match(app, /data-message-resend/);
  assert.match(app, /data-message-edit/);

  assert.match(
    app,
    /async function resendSavedMessage\s*\(/,
  );

  assert.match(
    app,
    /function editSavedMessage\s*\(/,
  );

  assert.match(css, /\.message-menu-button/);
  assert.match(css, /\.message-menu\s*\{/);
});

test("assistant supports distraction-reduced focus mode", () => {
  assert.match(
    html,
    /id=["']assistant-focus-toggle["']/,
  );

  assert.match(
    app,
    /ayoub-os-assistant-focus-mode/,
  );

  assert.match(
    app,
    /function toggleAssistantFocusMode\s*\(/,
  );

  assert.match(
    css,
    /\.assistant-workspace\.focus-mode/,
  );
});

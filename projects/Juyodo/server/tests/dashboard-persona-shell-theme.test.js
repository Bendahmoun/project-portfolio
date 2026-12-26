import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

const app = fs.readFileSync(
  new URL("../../dashboard/app.js", import.meta.url),
  "utf8",
);

const personas = [
  "emma",
  "fujioka",
  "isshin",
  "hanbei",
  "kuro",
  "tengu",
  "sculptor",
];

test(
  "all seven personas expose a body-level shell palette",
  () => {
    for (const persona of personas) {
      assert.match(
        css,
        new RegExp(
          `body\\[data-persona=["']${persona}["']\\]`,
        ),
        `missing whole-app theme for ${persona}`,
      );
    }
  },
);

test(
  "persona shell theme overrides the shared Ayoub OS variables",
  () => {
    for (const variable of [
      "--bg",
      "--workspace",
      "--panel",
      "--panel-solid",
      "--panel-2",
      "--surface-soft",
      "--line",
      "--text",
      "--muted",
      "--accent",
      "--button-bg",
      "--hero",
      "--persona-accent",
    ]) {
      assert.match(
        css,
        new RegExp(
          variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        ),
      );
    }
  },
);

test(
  "the body remains synchronized with the active persona",
  () => {
    assert.match(
      app,
      /document\.body\.dataset\.persona/,
    );
  },
);

test(
  "whole-app theme styles nav panels composer and saved-chat rail",
  () => {
    assert.match(
      css,
      /UX4_5_GLOBAL_PERSONA_THEME/,
    );

    assert.match(
      css,
      /\.app-shell/,
    );

    assert.match(
      css,
      /\.sidebar/,
    );

    assert.match(
      css,
      /\.conversation-sidebar/,
    );

    assert.match(
      css,
      /\.assistant-composer|\.chat-form/,
    );
  },
);

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(
  new URL(
    "../../dashboard/styles.css",
    import.meta.url,
  ),
  "utf8",
);

const app = fs.readFileSync(
  new URL(
    "../../dashboard/app.js",
    import.meta.url,
  ),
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
  "E13.6 authoritative theme exists",
  () => {
    assert.match(
      css,
      /E13_6_AUTHORITATIVE_PERSONA_THEME/,
    );
  },
);

test(
  "all seven workspace personas can drive body",
  () => {
    for (const persona of personas) {
      assert.match(
        css,
        new RegExp(
          `assistant-workspace\\[data-persona=["']${persona}["']\\]`,
        ),
      );
    }
  },
);

test(
  "full palette includes composer variables",
  () => {
    for (const variable of [
      "--panel",
      "--panel-solid",
      "--input-bg",
      "--sidebar-bg",
      "--persona-accent",
      "--persona-deep",
    ]) {
      assert.match(
        css,
        new RegExp(variable),
      );
    }
  },
);

test(
  "workspace persona synchronizes to body",
  () => {
    assert.match(
      app,
      /E13_6_PERSONA_BODY_SYNC/,
    );

    assert.match(
      app,
      /MutationObserver/,
    );

    assert.match(
      app,
      /document\.body\.dataset\.persona/,
    );
  },
);

test(
  "composer explicitly consumes active palette",
  () => {
    assert.match(
      css,
      /\.chat-form[\s\S]*var\(--panel\)/,
    );

    assert.match(
      css,
      /textarea[\s\S]*var\(--input-bg\)/,
    );
  },
);

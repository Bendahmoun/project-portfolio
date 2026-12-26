import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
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

test("E13.11 exists", () => {
  assert.match(
    css,
    /E13_11_LAST_COLOR_RESIDUE_FIX/,
  );
});

test("every persona defines chat background", () => {
  for (const persona of personas) {
    const re = new RegExp(
      `data-persona=["']${persona}["'][\\s\\S]{0,500}--chat-bg`,
    );

    assert.match(
      css,
      re,
      `missing chat background for ${persona}`,
    );
  }
});

test("real text navigation icons follow persona", () => {
  assert.match(
    css,
    /#navigation\s+\[data-page\]\s*>\s*span\[aria-hidden=["']true["']\]/,
  );

  assert.match(
    css,
    /var\(--persona-accent\)/,
  );
});

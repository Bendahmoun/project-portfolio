import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

test("E13.2 final persona sidebar override exists", () => {
  assert.match(css, /E13_2_FINAL_PERSONA_SIDEBAR/);
});

test("sidebar consumes active persona variables", () => {
  assert.match(
    css,
    /body\[data-persona\]\s+\.sidebar/,
  );

  assert.match(css, /var\(--persona-accent\)/);
  assert.match(css, /var\(--persona-deep\)/);
});

test("brand mark is no longer forced to legacy Emma colors", () => {
  assert.match(
    css,
    /body\[data-persona\]\s+\.brand-mark/,
  );

  assert.match(
    css,
    /linear-gradient[\s\S]*var\(--persona-accent\)[\s\S]*var\(--persona-deep\)/,
  );
});

test("active navigation follows companion accent", () => {
  assert.match(
    css,
    /\.sidebar\s+\[data-page\]\.active/,
  );

  assert.match(
    css,
    /inset 3px 0 0 var\(--persona-accent\)/,
  );
});

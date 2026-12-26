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

test("persona ambient engine reuses the lightweight ambient layer", () => {
  assert.match(
    html,
    /class=["']petal-layer["']/,
  );

  assert.match(
    css,
    /UX3_PERSONA_AMBIENT_ENGINE/,
  );
});

test("all seven personas have distinct ambient treatments", () => {
  const personas = [
    "emma",
    "fujioka",
    "isshin",
    "hanbei",
    "kuro",
    "tengu",
    "sculptor",
  ];

  for (const persona of personas) {
    assert.match(
      css,
      new RegExp(
        `assistant-page-active\\[data-persona=["']${persona}["']\\]`,
      ),
    );
  }
});

test("ambient engine reacts to pointer movement without a continuous JS loop", () => {
  assert.match(
    app,
    /pointermove/,
  );

  assert.match(
    app,
    /requestAnimationFrame/,
  );

  assert.match(
    app,
    /--ambient-shift-x/,
  );

  assert.doesNotMatch(
    app,
    /function\s+personaAmbientLoop/,
  );
});

test("ambient engine pauses while Emma is hidden", () => {
  assert.match(
    app,
    /visibilitychange/,
  );

  assert.match(
    app,
    /document\.hidden/,
  );

  assert.match(
    css,
    /animation-play-state:\s*paused/,
  );
});

test("ambient motion respects reduced motion", () => {
  assert.match(
    app,
    /reducedMotionPreference\.matches/,
  );

  assert.match(
    css,
    /prefers-reduced-motion:\s*reduce/,
  );

  assert.match(
    css,
    /data-petals=["']off["']/,
  );
});

test("persona becomes available to the body-level ambient layer", () => {
  assert.match(
    app,
    /document\.body\.dataset\.persona\s*=\s*persona\.key/,
  );
});

test("persona ambient effects stay non-interactive", () => {
  assert.match(
    css,
    /\.petal-layer[\s\S]*pointer-events:\s*none/,
  );
});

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

const repository = fs.readFileSync(
  new URL("../src/repository.js", import.meta.url),
  "utf8",
);

const ai = fs.readFileSync(
  new URL("../src/ai.js", import.meta.url),
  "utf8",
);

const personas = [
  ["assistant", "Emma"],
  ["librarian", "Fujioka"],
  ["teacher", "Isshin"],
  ["practice", "Hanbei"],
  ["planner", "Kuro"],
  ["challenge", "Tengu"],
  ["explainer", "Sculptor"],
];

test("Assistant exposes all seven persona portraits", () => {
  assert.match(
    html,
    /id=["']assistant-persona-trigger["']/,
  );

  assert.match(
    html,
    /id=["']assistant-persona-picker["']/,
  );

  for (const [mode, name] of personas) {
    assert.match(
      html,
      new RegExp(
        `data-persona-mode=["']${mode}["']`,
      ),
    );

    assert.match(
      html,
      new RegExp(`>${name}<|>${name}\\s*<`),
    );
  }
});

test("persona identity is derived from persisted conversation mode", () => {
  assert.match(
    app,
    /const PERSONAS\s*=/,
  );

  assert.match(
    app,
    /function personaForMode\s*\(/,
  );

  assert.match(
    app,
    /function applyAssistantPersona\s*\(/,
  );

  assert.match(
    app,
    /saveConversationMode\(/,
  );

  assert.match(
    app,
    /workspace\.dataset\.persona/,
  );
});

test("new persona modes are accepted by repository validation", () => {
  for (const mode of [
    "practice",
    "planner",
    "challenge",
  ]) {
    assert.match(
      repository,
      new RegExp(`["']${mode}["']`),
    );
  }
});

test("AI has dedicated guidance for all seven personas", () => {
  for (const marker of [
    "PERSONA — EMMA",
    "PERSONA — FUJIOKA",
    "PERSONA — ISSHIN",
    "PERSONA — HANBEI",
    "PERSONA — KURO",
    "PERSONA — TENGU",
    "PERSONA — SCULPTOR",
  ]) {
    assert.match(
      ai,
      new RegExp(marker),
    );
  }
});

test("all seven personas have independent visual themes", () => {
  for (const persona of [
    "emma",
    "fujioka",
    "isshin",
    "hanbei",
    "kuro",
    "tengu",
    "sculptor",
  ]) {
    assert.match(
      css,
      new RegExp(
        `data-persona=["']${persona}["']`,
      ),
    );
  }
});

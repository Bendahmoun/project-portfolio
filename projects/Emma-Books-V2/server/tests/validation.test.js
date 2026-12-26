import test from "node:test";
import assert from "node:assert/strict";
import { isoDate, numberInRange, positiveId, requiredText } from "../src/validation.js";

test("requiredText trims useful input", () => {
  assert.equal(
    requiredText("  learn JavaScript  ", "title"),
    "learn JavaScript",
  );
});

test("requiredText rejects blank input", () => {
  assert.throws(() => requiredText("   ", "title"), /required/);
});

test("isoDate rejects impossible calendar dates", () => {
  assert.throws(() => isoDate("2026-02-31", "day"), /real date/);
});

test("numberInRange accepts numeric text and rejects overflow", () => {
  assert.equal(numberInRange("4", "mood", 1, 5), 4);
  assert.throws(() => numberInRange(6, "mood", 1, 5), /between/);
});

test("positiveId rejects partially numeric IDs", () => {
  assert.equal(positiveId("1"), 1);
  assert.equal(positiveId(1), 1);
  assert.throws(() => positiveId("1junk"), /Invalid item id/);
  assert.throws(() => positiveId("1.5"), /Invalid item id/);
  assert.throws(() => positiveId("0"), /Invalid item id/);
});
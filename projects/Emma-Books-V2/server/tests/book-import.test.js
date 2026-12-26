import test from "node:test";
import assert from "node:assert/strict";
import {
  extractArchiveIdentifier,
  splitTextIntoPages,
} from "../../dashboard/book-import.js";

test("plain-text books split into numbered local sections", () => {
  const pages = splitTextIntoPages("First paragraph.\n\nSecond paragraph.", 18);
  assert.ok(pages.length >= 2);
  assert.equal(pages[0].pageNumber, 1);
  assert.ok(pages.every((page) => page.content.length > 0));
});

test("an Internet Archive identifier is discovered in PDF metadata", () => {
  const id = extractArchiveIdentifier({
    info: {
      Keywords:
        "https://archive.org/details/albayanwaaltarif01amza",
    },
  });
  assert.equal(id, "albayanwaaltarif01amza");
});

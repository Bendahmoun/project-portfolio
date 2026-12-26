import test from "node:test";
import assert from "node:assert/strict";
import {
  bookFileUrl,
  openBookInNewTab,
} from "../../dashboard/book-open.js";

test("the original book URL stays on the Ayoub OS origin", () => {
  assert.equal(
    bookFileUrl(12, "http://127.0.0.1:8787"),
    "http://127.0.0.1:8787/api/books/12/file",
  );
  assert.throws(
    () => bookFileUrl("12/../../tasks", "http://127.0.0.1:8787"),
    /invalid/,
  );
});

test("opening a book creates an isolated tab before navigating to the PDF", () => {
  const calls = [];
  const tab = {
    opener: { unsafe: true },
    location: {
      replace(url) {
        calls.push({ replace: url });
      },
    },
  };
  const url = openBookInNewTab(7, {
    origin: "http://localhost:8787",
    openWindow(...args) {
      calls.push({ open: args });
      return tab;
    },
  });

  assert.deepEqual(calls, [
    { open: ["about:blank", "_blank"] },
    { replace: "http://localhost:8787/api/books/7/file" },
  ]);
  assert.equal(tab.opener, null);
  assert.equal(url, "http://localhost:8787/api/books/7/file");
});

test("a blocked PDF tab produces a useful error", () => {
  assert.throws(
    () =>
      openBookInNewTab(7, {
        origin: "http://localhost:8787",
        openWindow: () => null,
      }),
    /blocked/,
  );
});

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
const styles = fs.readFileSync(
  new URL("../../dashboard/styles.css", import.meta.url),
  "utf8",
);

test("desktop keeps every working page and its important controls", () => {
  for (const page of [
    "today",
    "plans",
    "habits",
    "journal",
    "growth",
    "books",
    "assistant",
    "memory",
    "settings",
  ]) {
    assert.match(html, new RegExp(`data-page-panel=["']${page}["']`));
    assert.match(html, new RegExp(`data-page=["']${page}["']`));
  }
  for (const id of [
    "capture-form",
    "journal-form",
    "learning-form",
    "wellbeing-form",
    "finance-form",
    "book-upload-form",
    "book-list",
    "assistant-book-context",
    "assistant-conversation-title",
    "new-chat-button",
    "chat",
    "chat-form",
    "memory-form",
  ]) {
    assert.match(html, new RegExp(`id=["']${id}["']`));
  }
  assert.match(app, /openBookInNewTab\(bookOpen\.dataset\.bookOpen\)/);
  assert.match(app, /data-book-study/);
  assert.match(app, /data-book-delete/);
  assert.match(app, /window\.addEventListener\("hashchange"/);
  assert.match(app, /setNavigationOpen\(/);
  for (const form of [
    "#capture-form",
    "#task-form",
    "#goal-form",
    "#habit-form",
    "#journal-form",
    "#learning-form",
    "#wellbeing-form",
    "#finance-form",
    "#memory-form",
  ]) {
    assert.match(app, new RegExp(`bindForm\\(\\s*"${form}"`));
  }
  assert.match(app, /api\("\/api\/assistant\/chat"/);
  assert.match(app, /assistantHistoryPath\(bookId\)/);
  assert.match(app, /removeBookConversation\(state\.chatHistories, id\)/);
  assert.match(app, /await selectAssistantBook\(id\)/);
  assert.match(app, /createAssistantRequestController/);
  assert.match(app, /Emma is thinking…/u);
  assert.match(app, /chatSubmitButton\.disabled = locked/);
  assert.match(app, /assistantRequestController\.pending/);
  assert.match(app, /view\.user\.remove\(\)/);
  assert.match(styles, /\.message\.request-error/);
});

test("Settings exposes the complete personalization workflow and live preview", () => {
  for (const name of [
    "theme",
    "petalsEnabled",
    "backgroundIntensity",
    "textSize",
    "cardDensity",
  ]) {
    assert.match(html, new RegExp(`name=["']${name}["']`));
  }
  for (const id of [
    "personalization-form",
    "personalization-preview",
    "personalization-cancel",
    "personalization-defaults",
    "personalization-status",
  ]) {
    assert.match(html, new RegExp(`id=["']${id}["']`));
  }
  assert.match(
    html,
    /<option value="emma-sakura">Juyodo Adaptive Night<\/option>/,
  );
  assert.match(html, /<option value="ayoub-midnight">Ayoub Midnight<\/option>/);
});

test("Emma Sakura keeps its stored value while using dark night surfaces", () => {
  assert.match(styles, /color-scheme:\s*dark/);
  assert.match(styles, /--bg:\s*#0d070b/);
  assert.match(styles, /--workspace:\s*#140a11/);
  assert.match(styles, /--sidebar-bg:\s*rgba\(24, 10, 18, 0\.98\)/);
  assert.match(styles, /--panel-solid:\s*#21111a/);
  assert.match(styles, /--panel-2:\s*#2b1722/);
  assert.match(styles, /--hero:\s*#3a1024/);
  assert.match(styles, /--accent:\s*#ff7eb3/);
  assert.match(styles, /--text:\s*#fff7fb/);
  assert.match(styles, /--muted:\s*#c9acb9/);
  assert.match(html, /meta name="theme-color" content="#0d070b"/);
  assert.match(app, /attributes\.theme === "emma-sakura" \? "#0d070b"/);
  assert.doesNotMatch(styles, /--bg:\s*#fbf4f6/);
  assert.doesNotMatch(styles, /--panel-solid:\s*#fffdfd/);
});

test("sparse PDF keeps OCR controls visible and resumes from the first missing page", () => {
  const start = app.indexOf("function bookHtml(book) {");
  const end = app.indexOf("\nfunction selectedBookId()", start);

  assert.ok(start >= 0 && end > start, "bookHtml source should be discoverable");

  const source = app.slice(start, end);

  const bookHtml = new Function(
    "escapeHtml",
    "MAX_LOCAL_OCR_PAGES",
    `${source}
return bookHtml;`,
  )(
    (value) => String(value),
    20,
  );

  const sparse = bookHtml({
    id: 1,
    title: "Sparse PDF",
    original_filename: "sparse.pdf",
    mime_type: "application/pdf",
    total_pages: 3,
    indexed_pages: 2,
    last_indexed_page: 3,
    first_missing_page: 2,
  });

  assert.match(sparse, /data-book-ocr="1"/);
  assert.match(sparse, /data-book-start="1"[^>]*value="2"/);

  const complete = bookHtml({
    id: 2,
    title: "Complete PDF",
    original_filename: "complete.pdf",
    mime_type: "application/pdf",
    total_pages: 3,
    indexed_pages: 3,
    last_indexed_page: 3,
    first_missing_page: null,
  });

  assert.doesNotMatch(complete, /data-book-ocr="2"/);
});
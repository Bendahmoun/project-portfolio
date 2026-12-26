import test from "node:test";
import assert from "node:assert/strict";
import {
  archiveIdentifierFromFilename,
  parseDjvuXml,
} from "../src/archive-ocr.js";

test("Internet Archive identifiers are inferred from downloaded filenames", () => {
  assert.equal(
    archiveIdentifierFromFilename("albayanwaaltarif01amza(1).pdf"),
    "albayanwaaltarif01amza",
  );
});

test("DjVu XML becomes numbered searchable pages", () => {
  const pages = parseDjvuXml(`
    <DJVUXML><BODY>
      <OBJECT><PAGE><WORD>البيان</WORD><WORD>والتعريف</WORD><WORD>&amp;</WORD></PAGE></OBJECT>
      <OBJECT><PAGE><WORD>صفحة</WORD><WORD>عربية</WORD><WORD>ثانية</WORD></PAGE></OBJECT>
    </BODY></DJVUXML>`);
  assert.deepEqual(pages, [
    { pageNumber: 1, content: "البيان والتعريف &" },
    { pageNumber: 2, content: "صفحة عربية ثانية" },
  ]);
});

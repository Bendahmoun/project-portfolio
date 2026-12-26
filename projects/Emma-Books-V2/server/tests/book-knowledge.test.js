import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeBookQuery,
  inspectBookQueryEvidence,
  retrieveBookExampleSections,
  retrieveBookSections,
} from "../src/book-knowledge.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function setupBook() {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "البيان والتعريف في أسباب ورود الحديث الشريف",
    originalFilename: "book.pdf",
    storedFilename: "stored.pdf",
    mimeType: "application/pdf",
    totalPages: 342,
  });
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      { pageNumber: 17, content: "مقدمة عامة في علم الحديث" },
      { pageNumber: 44, content: "بيان سبب ورود الحديث وفهم سياقه" },
    ],
  });
  return { db, repository, book };
}

test("Arabic terms retrieve the most relevant uploaded-book page", () => {
  const { db, repository, book } = setupBook();
  const sections = retrieveBookSections("اشرح سبب ورود الحديث", repository, {
    bookId: book.id,
  });
  assert.equal(sections[0].pageNumber, 44);
  assert.equal(sections[0].source, "ocr");
  db.close();
});

test("Arabic definition query favors close topic terms over early noisy pages", () => {
  const { db, repository, book } = setupBook();
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      {
        pageNumber: 8,
        content: "مقدمة مضطربة تذكر الحديث ومعرفة الاسباب دون بيان الموضوع",
      },
      {
        pageNumber: 9,
        content: `الباب الأول ورود ${"نص ".repeat(120)} الحديث ${"كلام ".repeat(120)} اسباب`,
      },
      {
        pageNumber: 10,
        content: "المقصود هنا اسباب ورود الحديث وبيان سياقه",
      },
      {
        pageNumber: 331,
        content:
          "تم طبع البيان والتعريف في اسباب ورود الحديث الشريف ويليه الجزء الثاني",
      },
    ],
  });

  const sections = retrieveBookSections(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب",
    repository,
    { bookId: book.id },
  );

  assert.deepEqual(
    sections.map((section) => section.pageNumber),
    [10],
  );
  db.close();
});

test("clean embedded Arabic text beats title echoes and stays in the selected book", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const deletedBook = repository.addBook({
    title: "نسخة قديمة محذوفة",
    originalFilename: "old.pdf",
    storedFilename: "old-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 342,
  });
  repository.upsertBookPages(deletedBook.id, {
    source: "internet-archive",
    pages: [
      {
        pageNumber: 8,
        content: "تعريف أسباب ورود الحديث في النسخة القديمة المحذوفة",
      },
    ],
  });
  assert.equal(repository.deleteBook(deletedBook.id), true);

  const selectedBook = repository.addBook({
    title: "البيان والتعريف في أسباب ورود الحديث الشريف",
    originalFilename: "clean-searchable.pdf",
    storedFilename: "clean-searchable-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(selectedBook.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content: "البيان والتعريف في أسباب ورود الحديث الشريف",
      },
      {
        pageNumber: 4,
        content:
          "يرتب الكتاب الأحاديث ثم يذكر سببه والواقعة التي ورد الحديث بشأنها لبيان سياقه.",
      },
      {
        pageNumber: 148,
        content: "البيان والتعريف في أسباب ورود الحديث الشريف الجزء الثاني",
      },
    ],
  });

  const sections = retrieveBookSections(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب",
    repository,
    { bookId: selectedBook.id },
  );

  assert.equal(sections[0].pageNumber, 4);
  assert.ok(sections.every((section) => section.bookId === selectedBook.id));
  assert.ok(sections.every((section) => section.source === "embedded"));
  assert.ok(sections.every((section) => ![1, 148].includes(section.pageNumber)));
  assert.doesNotMatch(
    sections.map((section) => section.excerpt).join(" "),
    /النسخة القديمة المحذوفة/,
  );
  db.close();
});

test("embedded PDF text is preferred over equally relevant OCR text", () => {
  const { db, repository, book } = setupBook();
  const content =
    "أسباب ورود الحديث هي الوقائع والسياقات التي ورد الحديث بشأنها";
  repository.upsertBookPages(book.id, {
    source: "internet-archive",
    pages: [{ pageNumber: 70, content }],
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [{ pageNumber: 71, content }],
  });

  const sections = retrieveBookSections(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب",
    repository,
    { bookId: book.id },
  );

  assert.equal(sections[0].pageNumber, 71);
  assert.equal(sections[0].source, "embedded");
  db.close();
});

test("bounded expansion returns new high-ranking pages from the same book", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "كتاب أسباب الورود",
    originalFilename: "clean.pdf",
    storedFilename: "clean-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [4, 11, 12, 20].map((pageNumber) => ({
      pageNumber,
      content: `أسباب ورود الحديث يوضحها سبب وواقعة في المثال رقم ${pageNumber}`,
    })),
  });
  const question =
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.";
  const first = retrieveBookSections(question, repository, {
    bookId: book.id,
  });
  const expanded = retrieveBookSections(question, repository, {
    bookId: book.id,
    excludePageNumbers: first.map((section) => section.pageNumber),
  });

  assert.deepEqual(
    first.map((section) => section.pageNumber),
    [4, 11],
  );
  assert.deepEqual(
    expanded.map((section) => section.pageNumber),
    [12, 20],
  );
  assert.ok(expanded.every((section) => section.bookId === book.id));
  assert.ok(expanded.every((section) => section.source === "embedded"));
  db.close();
});

test("book retrieval does not fall back to the earliest pages without topic terms", () => {
  const { db, repository, book } = setupBook();
  const sections = retrieveBookSections(
    "لخّص هذا الكتاب باختصار",
    repository,
    { bookId: book.id },
  );
  assert.deepEqual(sections, []);
  db.close();
});

test("Arabic-Indic page numbers select an exact PDF page", () => {
  const { db, repository, book } = setupBook();
  const sections = retrieveBookSections("اشرح صفحة ٤٤", repository, {
    bookId: book.id,
  });
  assert.equal(sections[0].pageNumber, 44);
  db.close();
});

test("uploaded-book retrieval hard-caps pages and OCR excerpt lengths", () => {
  const { db, repository, book } = setupBook();
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      { pageNumber: 60, content: `needle ${"a".repeat(1400)}` },
      { pageNumber: 61, content: `needle ${"b".repeat(1400)}` },
      { pageNumber: 62, content: `needle ${"c".repeat(1400)}` },
    ],
  });

  const sections = retrieveBookSections("needle", repository, {
    bookId: book.id,
    limit: 20,
    maxTotalLength: 9000,
    maxExcerptLength: 9000,
  });

  assert.equal(sections.length, 2);
  assert.ok(sections.every((section) => section.excerpt.length <= 900));
  assert.ok(
    sections.reduce((total, section) => total + section.excerpt.length, 0) <=
      1800,
  );
  db.close();
});

test("uploaded-book excerpts surround the strongest matching words", () => {
  const { db, repository, book } = setupBook();
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      {
        pageNumber: 80,
        content: `UNRELATED_PAGE_START ${"x".repeat(1200)} targetword supported evidence ${"y".repeat(500)}`,
      },
    ],
  });

  const sections = retrieveBookSections("Explain targetword", repository, {
    bookId: book.id,
  });

  const matched = sections.find((section) => section.pageNumber === 80);
  assert.ok(matched);
  assert.match(matched.excerpt, /targetword supported evidence/);
  assert.doesNotMatch(matched.excerpt, /UNRELATED_PAGE_START/);
  db.close();
});

test("English relationship retrieval keeps proper names and outranks distant generic pages", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "Harry Potter and the Sorcerer's Stone",
    originalFilename: "english.pdf",
    storedFilename: "english-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 250,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content: `Harry Potter and the Sorcerer's Stone. Mr. and Mrs. Dursley lived at number four, Privet Drive. The Dursleys had a son called Dudley, and in their opinion there was no finer boy anywhere. ${"Ordinary household details filled the opening description. ".repeat(14)}The Dursleys feared anyone discovering the Potters. Mrs. Potter was Mrs. Dursley's sister, and Harry was their nephew.`,
      },
      {
        pageNumber: 134,
        content:
          "Harry practiced at school and wondered what another family might say about the match.",
      },
      {
        pageNumber: 245,
        content:
          "Harry Potter returned from the final challenge while his friends celebrated.",
      },
    ],
  });
  const question =
    "What does the book say about Harry Potter and the Dursley family? Explain using only the uploaded book and cite the PDF pages.";

  const analysis = analyzeBookQuery(question);
  const sections = retrieveBookSections(question, repository, {
    bookId: book.id,
  });
  const audit = inspectBookQueryEvidence(question, repository, {
    bookId: book.id,
  });

  assert.deepEqual(analysis.entityGroups, [["harry", "potter"], ["dursley"]]);
  assert.ok(analysis.tokens.includes("harry"));
  assert.ok(analysis.tokens.includes("potter"));
  assert.ok(analysis.tokens.includes("dursley"));
  assert.ok(!analysis.suppressedTerms.includes("harry"));
  assert.deepEqual(
    sections.map((section) => section.pageNumber),
    [1],
  );
  assert.doesNotMatch(
    sections.map((section) => section.excerpt).join(" "),
    /final challenge|practiced at school/iu,
  );
  assert.match(sections[0].excerpt, /Mrs\. Potter was Mrs\. Dursley's sister/u);
  assert.doesNotMatch(sections[0].excerpt, /no finer boy/iu);
  assert.deepEqual(audit.missingTerms, []);
  assert.deepEqual(audit.directEvidencePageNumbers, [1]);
  assert.equal(audit.searchedPageCount, 3);
  db.close();
});

test("English surname retrieval matches safe plural variants without substring noise", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "English fixture",
    originalFilename: "english.pdf",
    storedFilename: "english-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 20,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 6,
        content: "The Dursleys lived together at number four, Privet Drive.",
      },
      {
        pageNumber: 7,
        content: "An unrelated description used the word Dursleyishness.",
      },
    ],
  });

  const sections = retrieveBookSections("Who are the Dursley family?", repository, {
    bookId: book.id,
  });

  assert.deepEqual(
    sections.map((section) => section.pageNumber),
    [6],
  );
  assert.match(sections[0].excerpt, /Dursleys/u);
  db.close();
});

test("Arabic example retrieval returns complete heading-and-reason entries", () => {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  const book = repository.addBook({
    title: "البيان والتعريف في أسباب ورود الحديث الشريف",
    originalFilename: "clean.pdf",
    storedFilename: "clean-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 4,
        content:
          "( # 10 ) آية المنافق ثلاث أخرجه الشيخان. سببه أن الحديث ورد في رجل بعينه، وكان النبي صلى الله عليه وسلم يعرض فيقول ما بال أقوام يفعلون كذا.",
      },
      {
        pageNumber: 11,
        content:
          "( # 40 ) االثنان فما فوقهما جماعة أخرجه أحمد. سببه أن النبي صلى الله عليه وسلم رأى رجال يصلي وحده فقال أال رجل يتصدق على هذا فيصلي معه، فقام رجل فصلى معه، فقال صلى الله عليه وسلم هذان جماعة. رواه أحمد. ( 41 ) اجتنب الغضب أخرجه البخاري عن أبي هريرة أن رجال قال يا رسول الله أوصني قال ال تغضب. سببه كما في المعجم أن رجال قال يا رسول الله حدثني بكلمات أعيش بهن وال تكثر علي قال فذكره. زاد الطبراني كلاما آخر. ( # 42 ) عنوان تال أخرجه فلان. سببه نص لا يرتبط بالسؤال ولا يكفي مثالاً.",
      },
    ],
  });

  const sections = retrieveBookExampleSections(
    "اذكر مثالين من الكتاب لأسباب ورود الحديث، مع توضيح سبب ورود كل حديث.",
    repository,
    { bookId: book.id },
  );

  assert.deepEqual(
    sections.map((section) => section.entryNumber),
    [40, 41],
  );
  assert.deepEqual(
    sections.map((section) => section.pageNumber),
    [11, 11],
  );
  assert.ok(sections.every((section) => section.source === "embedded"));
  assert.match(sections[0].heading, /االثنان فما فوقهما جماعة/u);
  assert.match(sections[0].reason, /رأى رجال يصلي وحده/u);
  assert.match(sections[0].reason, /فقام رجل فصلى معه/u);
  assert.match(sections[1].heading, /اجتنب الغضب/u);
  assert.match(sections[1].reason, /حدثني بكلمات أعيش بهن/u);
  assert.ok(
    sections.every((section) =>
      section.excerpt.includes(`COMPLETE BOOK ENTRY ${section.entryNumber}`),
    ),
  );
  assert.doesNotMatch(
    sections.map((section) => section.heading).join(" "),
    /ما بال أقوام/u,
  );
  assert.ok(sections.every((section) => section.excerpt.length <= 900));
  assert.ok(
    sections.reduce((total, section) => total + section.excerpt.length, 0) <=
      1800,
  );
  db.close();
});

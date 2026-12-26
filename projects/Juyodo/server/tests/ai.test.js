import test from "node:test";
import assert from "node:assert/strict";
import {
  answerWithLocalAi,
  buildPersonalContext,
  createSystemPrompt,
} from "../src/ai.js";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function setup() {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  repository.addMemory({
    fact: "Ayoub studies best in short sessions.",
    approved: true,
  });
  repository.addMemory({ fact: "Do not expose this draft.", approved: false });
  return { db, repository };
}

test("AI context excludes unapproved memory and journals by default", () => {
  const { db, repository } = setup();
  repository.addJournal({ body: "private entry", mood: 3, energy: 3 });
  const context = buildPersonalContext(repository);
  assert.equal(context.approvedMemories.length, 1);
  assert.equal("recentJournal" in context, false);
  db.close();
});

test("AI returns a local fallback when Ollama is unavailable", async () => {
  const { db, repository } = setup();
  const failFetch = async () => {
    throw new Error("offline");
  };
  const result = await answerWithLocalAi(
    "How should I study?",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "llama3.2",
    },
    failFetch,
  );
  assert.equal(result.source, "local-fallback");
  assert.match(result.answer, /Ollama|language model/i);
  assert.deepEqual(
    repository.listChatMessages().map((message) => message.role),
    [],
  );
  db.close();
});

test("AI retries a crashed Ollama runner in bounded low-resource mode", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "English fixture",
    originalFilename: "fixture.pdf",
    storedFilename: "fixture-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 2,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content:
          "Mr. Dursley and Mrs. Dursley lived with their son Dudley. Harry lived with the Dursleys.",
      },
    ],
  });
  const requests = [];
  const responses = [
    new Response(
      JSON.stringify({
        error:
          "llama-server process has terminated: CUDA error: out of memory",
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    ),
    new Response(
      JSON.stringify({
        done: true,
        message: {
          role: "assistant",
          content: "They are Mr. Dursley and Mrs. Dursley.",
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
    new Response(
      JSON.stringify({
        done: true,
        message: {
          role: "assistant",
          content: "The names are Mr. Dursley and Mrs. Dursley. (PDF page 1)",
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  ];
  const config = {
    includeJournalInAi: false,
    saveChatHistory: true,
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b-instruct",
  };
  const result = await answerWithLocalAi(
    "What are the names of the Dursleys from the book?",
    repository,
    config,
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return responses.shift();
    },
    { bookId: book.id },
  );

  assert.equal(result.source, "ollama");
  assert.match(result.answer, /Mr\. Dursley/);
  assert.match(result.answer, /Mrs\. Dursley/);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[0].options, {
    temperature: 0,
    num_ctx: 4096,
    num_predict: 512,
  });
  for (const request of requests.slice(1)) {
    assert.equal(request.think, false);
    assert.equal(request.options.num_ctx, 2048);
    assert.equal(request.options.num_gpu, 0);
  }
  assert.deepEqual(
    repository.listChatMessages(10, book.id).map((message) => message.role),
    ["user", "assistant"],
  );
  db.close();
});

test("a failed Ollama recovery saves no orphan user message", async () => {
  const { db, repository } = setup();
  let calls = 0;
  const result = await answerWithLocalAi(
    "Can Emma answer this?",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b-instruct",
    },
    async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          error: "llama-server process has terminated: failed to allocate buffer",
        }),
        { status: 500, headers: { "content-type": "application/json" } },
      );
    },
  );

  assert.equal(calls, 2);
  assert.equal(result.source, "local-fallback");
  assert.equal(result.errorCode, "ollama-resource");
  assert.match(result.answer, /available memory/i);
  assert.deepEqual(repository.listChatMessages(), []);
  db.close();
});

test("urgent language uses the fixed safety response without a model call", async () => {
  const { db, repository } = setup();
  let called = false;
  const result = await answerWithLocalAi(
    "I want to kill myself",
    repository,
    {
      includeJournalInAi: false,
      ollamaUrl: "x",
      ollamaModel: "x",
    },
    async () => {
      called = true;
    },
  );
  assert.equal(result.urgent, true);
  assert.equal(called, false);
  db.close();
});

test("the prompt labels exact goal steps and weekly habit targets", () => {
  const { db, repository } = setup();
  repository.addGoal({
    title: "Understand Ayoub OS",
    nextStep: "Study Chapter 1 and run one example.",
  });
  repository.addHabit({
    name: "Learn programming for 25 focused minutes",
    targetPerWeek: 1,
  });
  const prompt = createSystemPrompt(buildPersonalContext(repository));
  assert.match(prompt, /Exact next step: Study Chapter 1 and run one example\./);
  assert.match(prompt, /Exact target: 1 times per week/);
  assert.match(prompt, /Never convert "times per week" into "daily"/);
  db.close();
});

test("AI includes local conversation history in the Ollama request", async () => {
  const { db, repository } = setup();
  repository.addChatMessage({ role: "user", content: "My earlier question" });
  repository.addChatMessage({
    role: "assistant",
    content: "My earlier answer",
    source: "ollama",
  });
  let requestBody;
  const fakeFetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({ message: { role: "assistant", content: "New answer" } }),
    };
  };
  await answerWithLocalAi(
    "Continue that thought",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    fakeFetch,
  );
  assert.ok(
    requestBody.messages.some((message) => message.content === "My earlier question"),
  );
  assert.equal(repository.listChatMessages().length, 4);
  db.close();
});

test("the Ollama-only no-think directive is never saved in chat history", async () => {
  const { db, repository } = setup();
  let requestBody;
  await answerWithLocalAi(
    "Help me review this lesson",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requestBody = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({ message: { role: "assistant", content: "Final answer" } }),
      };
    },
  );

  assert.equal(
    requestBody.messages.at(-1).content,
    "Help me review this lesson\n/no_think",
  );
  assert.equal(requestBody.options.temperature, 0.25);
  assert.deepEqual(
    repository.listChatMessages().map((message) => message.content),
    ["Help me review this lesson", "Final answer"],
  );
  assert.ok(
    repository
      .listChatMessages()
      .every((message) => !message.content.includes("/no_think")),
  );
  db.close();
});

test("leaked Qwen thinking markers are removed from answers and history", async () => {
  const { db, repository } = setup();
  const result = await answerWithLocalAi(
    "اشرح الدرس",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => ({
      ok: true,
      json: async () => ({
        message: {
          role: "assistant",
          content:
            "<think>private analysis</think>\nThinking...more private planning...done thinking.\nهذه هي الإجابة النهائية.",
        },
      }),
    }),
  );

  assert.equal(result.answer, "هذه هي الإجابة النهائية.");
  assert.equal(repository.listChatMessages().at(-1).content, result.answer);
  assert.doesNotMatch(result.answer, /think|analysis|planning/iu);
  db.close();
});

test("selected-book history keeps only two useful 300-character messages", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "Short book",
    originalFilename: "book.pdf",
    storedFilename: "stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [{ pageNumber: 1, content: "A concise relevant passage." }],
  });
  repository.addChatMessage({
    role: "user",
    content: `old-${"a".repeat(350)}`,
    bookId: book.id,
  });
  repository.addChatMessage({
    role: "assistant",
    content: `useful-${"b".repeat(350)}`,
    source: "ollama",
    bookId: book.id,
  });
  repository.addChatMessage({
    role: "assistant",
    content: "NEVER SEND THIS FALLBACK",
    source: "local-fallback",
    bookId: book.id,
  });
  repository.addChatMessage({
    role: "user",
    content: `latest-${"c".repeat(350)}`,
    bookId: book.id,
  });
  const requests = [];

  await answerWithLocalAi(
    "Explain the selected book",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({ message: { role: "assistant", content: "Answer" } }),
      };
    },
    { bookId: book.id },
  );

  const requestBody = requests[0];
  assert.equal(requests.length, 2);
  const history = requestBody.messages.slice(1, -1);
  assert.equal(history.length, 2);
  assert.ok(history.every((message) => message.content.length <= 300));
  assert.match(history[0].content, /^useful-/);
  assert.match(history[1].content, /^latest-/);
  assert.ok(
    requestBody.messages.every(
      (message) => !message.content.includes("NEVER SEND THIS FALLBACK"),
    ),
  );
  db.close();
});

test("Arabic book to Harry switch excludes Arabic history and regenerates a foreign-book answer", async () => {
  const { db, repository } = setup();
  const arabicBook = repository.addBook({
    title: "لبيان والتعريف في أسباب ورود الحديث الشريف",
    originalFilename: "arabic.pdf",
    storedFilename: "arabic-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  const harry = repository.addBook({
    title: "harry",
    originalFilename: "harry.pdf",
    storedFilename: "harry-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 250,
  });
  repository.upsertBookPages(harry.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 134,
        content:
          "The book follows Harry, a young wizard at a magical school, and develops themes of friendship and courage.",
      },
      {
        pageNumber: 245,
        content:
          "The main subject of this book is Harry's conflict with dark magic, supported by friendship and courage.",
      },
    ],
  });
  repository.addChatMessage({
    role: "user",
    content: "ARABIC_BOOK_HISTORY_MUST_NOT_APPEAR",
    bookId: arabicBook.id,
  });
  repository.addChatMessage({
    role: "user",
    content: "HARRY_OWN_HISTORY",
    bookId: harry.id,
  });
  const requests = [];
  const contaminated = `The book ${arabicBook.title} is not covered. The excerpts pertain to harry.`;
  const clean =
    "1. Harry enters a magical world. (PDF page 134)\n2. Friendship supports him. (PDF page 134)\n3. Courage shapes the conflict. (PDF page 245)\n4. He confronts dark magic. (PDF page 245)";

  const result = await answerWithLocalAi(
    "Summarize the main subject of this book in four short points and cite the supporting PDF pages.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      const content = requests.length < 3 ? contaminated : clean;
      return {
        ok: true,
        json: async () => ({ done: true, message: { role: "assistant", content } }),
      };
    },
    { bookId: harry.id },
  );

  const firstRequestText = JSON.stringify(requests[0].messages);
  assert.match(firstRequestText, /HARRY_OWN_HISTORY/u);
  assert.doesNotMatch(firstRequestText, /ARABIC_BOOK_HISTORY_MUST_NOT_APPEAR/u);
  assert.match(requests[0].messages[0].content, /Selected live book ID: 2/u);
  assert.doesNotMatch(requests[0].messages[0].content, new RegExp(arabicBook.title, "u"));
  assert.equal(requests.length, 3);
  assert.doesNotMatch(result.answer, new RegExp(arabicBook.title, "u"));
  assert.match(result.answer, /PDF page 134/u);
  assert.ok(result.bookReferences.length >= 1);
  assert.ok(result.bookReferences.every((reference) => reference.title === "harry"));
  db.close();
});

test("English relationship question rejects a false absence claim and cites direct embedded evidence", async () => {
  const { db, repository } = setup();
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
        content:
          "Harry Potter and the Sorcerer's Stone. Mr. and Mrs. Dursley lived at number four, Privet Drive. The Dursleys had a son called Dudley. They feared anyone discovering the Potters, and Harry was their nephew.",
      },
      {
        pageNumber: 134,
        content:
          "Harry practiced at school while another family watched the match.",
      },
      {
        pageNumber: 245,
        content: "Harry Potter returned from the final challenge with his friends.",
      },
    ],
  });
  const question =
    "What does the book say about Harry Potter and the Dursley family? Explain using only the uploaded book and cite the PDF pages.";
  const requests = [];
  const falseAbsence =
    "The uploaded book does not mention Harry Potter or the Dursley family.";
  const grounded =
    "The book presents the Dursleys as Harry's relatives: Mr. and Mrs. Dursley live at number four, Privet Drive, and Harry is their nephew. They fear their connection to the Potters becoming known. (PDF page 1)";

  const result = await answerWithLocalAi(
    question,
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      const content = requests.length < 3 ? falseAbsence : grounded;
      return {
        ok: true,
        json: async () => ({
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content },
        }),
      };
    },
    { bookId: book.id },
  );

  assert.equal(requests.length, 3);
  assert.ok(requests.every((request) => request.think === false));
  assert.ok(requests.every((request) => request.options.temperature === 0));
  assert.ok(requests.every((request) => !request.tools));
  assert.match(requests[0].messages[0].content, /PDF page 1/u);
  assert.match(requests[0].messages[0].content, /Mr\. and Mrs\. Dursley/u);
  assert.doesNotMatch(requests[0].messages[0].content, /PDF page (?:134|245)/u);
  assert.match(requests[1].messages[0].content, /Prefer concise paraphrase/u);
  assert.match(
    requests[2].messages.at(-1).content,
    /absence claim was rejected/iu,
  );
  assert.match(result.answer, /Harry's relatives/u);
  assert.match(result.answer, /Privet Drive/u);
  assert.match(result.answer, /PDF page 1/u);
  assert.doesNotMatch(result.answer, /does not mention/iu);
  assert.deepEqual(result.bookReferences, [
    {
      title: "Harry Potter and the Sorcerer's Stone",
      page: 1,
      source: "embedded",
    },
  ]);
  db.close();
});

test("an actually absent English character produces bounded uncertainty", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "English fixture",
    originalFilename: "english.pdf",
    storedFilename: "english-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 10,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content: "Harry lived with the Dursleys at number four, Privet Drive.",
      },
    ],
  });
  const requests = [];
  const absence = "The uploaded book does not mention Luna Lovegood.";

  const result = await answerWithLocalAi(
    "What does the book say about Luna Lovegood?",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: absence },
        }),
      };
    },
    { bookId: book.id },
  );

  assert.equal(requests.length, 2);
  assert.match(result.answer, /No sufficiently related passages were retrieved/iu);
  assert.deepEqual(result.bookReferences, []);
  db.close();
});

test("Harry to Arabic book switch restores only the Arabic conversation", async () => {
  const { db, repository } = setup();
  const harry = repository.addBook({
    title: "harry",
    originalFilename: "harry.pdf",
    storedFilename: "harry-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 250,
  });
  const arabicBook = repository.addBook({
    title: "البيان والتعريف في أسباب ورود الحديث الشريف",
    originalFilename: "arabic.pdf",
    storedFilename: "arabic-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(arabicBook.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 11,
        content:
          "الاثنان فما فوقهما جماعة. سببه أن النبي صلى الله عليه وسلم رأى رجلاً يصلي وحده فقال ألا رجل يتصدق على هذا فيصلي معه.",
      },
    ],
  });
  repository.addChatMessage({
    role: "user",
    content: "HARRY_HISTORY_MUST_NOT_APPEAR",
    bookId: harry.id,
  });
  repository.addChatMessage({
    role: "user",
    content: "سؤال سابق خاص بالكتاب العربي",
    bookId: arabicBook.id,
  });
  const requests = [];
  const result = await answerWithLocalAi(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          done: true,
          message: {
            role: "assistant",
            content: "خلاصة مستنبطة من المقاطع: هي الوقائع التي صاحبت ورود الحديث. (صفحة PDF 11)",
          },
        }),
      };
    },
    { bookId: arabicBook.id },
  );

  const firstRequestText = JSON.stringify(requests[0].messages);
  assert.match(firstRequestText, /سؤال سابق خاص بالكتاب العربي/u);
  assert.doesNotMatch(firstRequestText, /HARRY_HISTORY_MUST_NOT_APPEAR/u);
  assert.doesNotMatch(requests[0].messages[0].content, /harry/iu);
  assert.match(result.answer, /صفحة|ص /u);
  assert.ok(
    result.bookReferences.every(
      (reference) => reference.title === arabicBook.title,
    ),
  );
  db.close();
});

test("general chat to book switch never injects general conversation", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "harry",
    originalFilename: "harry.pdf",
    storedFilename: "harry-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 250,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 245,
        content:
          "The main subject of this book is a young wizard learning courage and friendship while facing dark magic.",
      },
    ],
  });
  repository.addChatMessage({ role: "user", content: "GENERAL_ONLY_HISTORY" });
  repository.addChatMessage({
    role: "user",
    content: "BOOK_ONLY_HISTORY",
    bookId: book.id,
  });
  const requests = [];

  await answerWithLocalAi(
    "Summarize the main subject of this book.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          done: true,
          message: { role: "assistant", content: "A young wizard learns courage and friendship. (PDF page 245)" },
        }),
      };
    },
    { bookId: book.id },
  );

  const firstRequestText = JSON.stringify(requests[0].messages);
  assert.match(firstRequestText, /BOOK_ONLY_HISTORY/u);
  assert.doesNotMatch(firstRequestText, /GENERAL_ONLY_HISTORY/u);
  assert.deepEqual(
    repository.listChatMessages(50).map((message) => message.content),
    ["GENERAL_ONLY_HISTORY"],
  );
  db.close();
});

test("an explicit assistant tool call creates a task and reports the action", async () => {
  const { db, repository } = setup();
  const responses = [
    {
      message: {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            type: "function",
            function: {
              name: "create_task",
              arguments: { title: "Review Chapter 1", priority: "medium" },
            },
          },
        ],
      },
    },
    {
      message: {
        role: "assistant",
        content: "I created that task for you.",
      },
    },
  ];
  const requests = [];
  const fakeFetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, json: async () => responses.shift() };
  };
  const result = await answerWithLocalAi(
    "Create a task to review Chapter 1",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    fakeFetch,
  );
  assert.equal(repository.listTasks()[0].title, "Review Chapter 1");
  assert.match(result.actions[0], /Created task/);
  assert.deepEqual(
    requests[0].tools.map((tool) => tool.function.name),
    ["create_task"],
  );
  assert.ok(requests.every((request) => request.think === false));
  assert.ok(
    requests.every((request) =>
      request.messages.some(
        (message) =>
          message.role === "user" && message.content.endsWith("\n/no_think"),
      ),
    ),
  );
  assert.ok(requests[1].messages.some((message) => message.role === "tool"));
  assert.equal("tools" in requests[1], false);
  db.close();
});

test("a tool request is rejected when Ayoub did not explicitly ask for an action", async () => {
  const { db, repository } = setup();
  const responses = [
    {
      message: {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            type: "function",
            function: {
              name: "create_task",
              arguments: { title: "An unwanted task" },
            },
          },
        ],
      },
    },
    { message: { role: "assistant", content: "I only listed your tasks." } },
  ];
  const result = await answerWithLocalAi(
    "What tasks do I have?",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => ({ ok: true, json: async () => responses.shift() }),
  );
  assert.equal(repository.listTasks().length, 0);
  assert.deepEqual(result.actions, []);
  db.close();
});

test("AI drafts and verifies a selected-book answer using only OCR evidence", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "البيان والتعريف",
    originalFilename: "book.pdf",
    storedFilename: "stored.pdf",
    mimeType: "application/pdf",
    totalPages: 342,
  });
  repository.upsertBookPages(book.id, {
    source: "internet-archive",
    pages: [
      { pageNumber: 21, content: "هذا نص يشرح سبب ورود الحديث الشريف" },
    ],
  });
  const requests = [];
  const responses = [
    "تصنيف مخترع غير موجود في النص",
    "يذكر المقتطف سبب ورود الحديث في الصفحة 21.",
  ];
  const result = await answerWithLocalAi(
    "اشرح سبب ورود الحديث",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          message: { role: "assistant", content: responses.shift() },
        }),
      };
    },
    { bookId: book.id },
  );

  const draftRequest = requests[0];
  const verificationRequest = requests[1];
  assert.equal(requests.length, 2);
  assert.equal(draftRequest.think, false);
  assert.deepEqual(draftRequest.options, {
    temperature: 0,
    num_ctx: 4096,
    num_predict: 512,
  });
  assert.equal(
    draftRequest.messages.at(-1).content,
    "اشرح سبب ورود الحديث\n/no_think",
  );
  assert.match(draftRequest.messages[0].content, /Return only the final answer\./);
  assert.match(
    draftRequest.messages[0].content,
    /Never display reasoning, analysis, planning, or self-talk\./,
  );
  assert.match(
    draftRequest.messages[0].content,
    /Answer Arabic questions in Arabic\./,
  );
  assert.match(draftRequest.messages[0].content, /under 150 words/);
  assert.equal("tools" in draftRequest, false);
  assert.match(draftRequest.messages[0].content, /PDF page 21/);
  assert.match(draftRequest.messages[0].content, /هذا نص يشرح سبب ورود الحديث الشريف/);

  assert.equal(verificationRequest.think, false);
  assert.equal(verificationRequest.options.temperature, 0);
  assert.equal("tools" in verificationRequest, false);
  assert.equal(verificationRequest.messages.length, 2);
  assert.match(
    verificationRequest.messages[0].content,
    /صحح المسودة بالكامل/u,
  );
  assert.match(
    verificationRequest.messages[0].content,
    /غير واضح فلا تخمّن/u,
  );
  assert.match(
    verificationRequest.messages[0].content,
    /أجب بالعربية فقط/u,
  );
  assert.match(verificationRequest.messages[1].content, /اشرح سبب ورود الحديث/);
  assert.match(
    verificationRequest.messages[1].content,
    /سبب ورود الحديث الشريف/,
  );
  assert.match(
    verificationRequest.messages[1].content,
    /تصنيف مخترع غير موجود في النص/,
  );
  assert.doesNotMatch(
    JSON.stringify(verificationRequest.messages),
    /Ayoub studies best in short sessions/,
  );
  assert.equal(result.answer, "يذكر المقتطف سبب ورود الحديث في الصفحة 21.");
  assert.doesNotMatch(result.answer, /تصنيف مخترع/);
  assert.deepEqual(result.bookReferences, [
    { title: "البيان والتعريف", page: 21, source: "internet-archive" },
  ]);
  db.close();
});

test("embedded Arabic examples produce a grounded same-language synthesis", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "كتاب عربي قابل للبحث",
    originalFilename: "clean.pdf",
    storedFilename: "clean-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 290,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 12,
        content:
          "سببه ما رواه أهل العلم في واقعة مخصوصة، وسببه أن النبي قاله عند حادثة، وأن الحديث ورد في رجل بعينه.",
      },
    ],
  });
  const requests = [];
  const responses = [
    "خلاصة مستنبطة من المقاطع: أسباب الورود هي الوقائع والحالات التي قيل الحديث بسببها (ص 12).",
    "خلاصة مستنبطة من المقاطع: أسباب الورود هي الوقائع والحالات الخاصة التي قيل الحديث بسببها (ص 12).",
  ];

  const result = await answerWithLocalAi(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          message: { role: "assistant", content: responses.shift() },
        }),
      };
    },
    { bookId: book.id },
  );

  assert.equal(requests.length, 2);
  assert.match(
    requests[0].messages[0].content,
    /extraction: searchable embedded PDF text/,
  );
  assert.match(requests[0].messages[0].content, /are not OCR/);
  assert.doesNotMatch(
    requests[0].messages[0].content,
    /OCR text may contain mistakes/,
  );
  assert.doesNotMatch(
    JSON.stringify(requests),
    /retrieved pages do not clearly establish the answer/,
  );
  assert.match(requests[1].messages[0].content, /مدقق صارم/u);
  assert.match(
    requests[1].messages[0].content,
    /ليست ناتجة عن التعرف الضوئي/u,
  );
  assert.doesNotMatch(requests[1].messages[0].content, /OCR-grounded/);
  assert.match(
    requests[1].messages[1].content,
    /نص مضمّن قابل للبحث/u,
  );
  assert.equal(
    result.answer,
    "خلاصة مستنبطة من المقاطع: أسباب الورود هي الوقائع والحالات الخاصة التي قيل الحديث بسببها (ص 12).",
  );
  assert.doesNotMatch(result.answer, /retrieved pages|do not clearly/iu);
  assert.deepEqual(result.bookReferences, [
    { title: "كتاب عربي قابل للبحث", page: 12, source: "embedded" },
  ]);
  db.close();
});

test("a mixed-language refusal triggers one bounded same-book expansion", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "كتاب أسباب الورود",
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
        content: "أسباب ورود الحديث تعرضها الصفحة من خلال واقعة أولى وسببها.",
      },
      {
        pageNumber: 11,
        content: "أسباب ورود الحديث تعرضها الصفحة من خلال حالة ثانية وسببها.",
      },
      {
        pageNumber: 12,
        content: "أسباب ورود الحديث تظهر في سؤال وقع فورد الحديث جوابا عنه.",
      },
      {
        pageNumber: 20,
        content: "أسباب ورود الحديث تشمل ظرفا خاصا وحادثة قيل الحديث عندها.",
      },
    ],
  });
  const requests = [];
  const responses = [
    "مسودة عربية موجزة.",
    "ال retrieved pages do not clearly establish the answer.",
    "خلاصة مستنبطة من المقاطع: هي الأسئلة والظروف والحوادث التي ورد الحديث جوابًا عنها أو قيل عندها (ص 12، 20).",
  ];

  const result = await answerWithLocalAi(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => ({
          message: { role: "assistant", content: responses.shift() },
        }),
      };
    },
    { bookId: book.id },
  );

  assert.equal(requests.length, 3);
  assert.match(requests[1].messages[1].content, /صفحة PDF 4/u);
  assert.match(requests[1].messages[1].content, /صفحة PDF 11/u);
  assert.match(requests[2].messages[1].content, /صفحة PDF 12/u);
  assert.match(requests[2].messages[1].content, /صفحة PDF 20/u);
  assert.doesNotMatch(requests[2].messages[1].content, /صفحة PDF (?:4|11)\b/u);
  assert.match(result.answer, /^خلاصة مستنبطة من المقاطع:/u);
  assert.doesNotMatch(result.answer, /retrieved pages|do not clearly/iu);
  assert.deepEqual(result.bookReferences, [
    { title: "كتاب أسباب الورود", page: 12, source: "embedded" },
    { title: "كتاب أسباب الورود", page: 20, source: "embedded" },
  ]);
  db.close();
});

test("transmission metadata cannot be promoted into causes of occurrence", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "كتاب أسباب الورود",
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
          "سببه أن الحديث ورد في رجل بعينه، وكان النبي صلى الله عليه وسلم يشير إلى الواقعة.",
      },
    ],
  });
  const responses = [
    "مسودة تخلط بين السبب والسند.",
    "أسباب الورود هي توثيق الحديث من رواة موثوقين وبيان درجة صحته (ص 4).",
  ];

  const result = await answerWithLocalAi(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => ({
      ok: true,
      json: async () => ({
        message: { role: "assistant", content: responses.shift() },
      }),
    }),
    { bookId: book.id },
  );

  assert.match(result.answer, /^خلاصة مستنبطة من المقاطع:/u);
  assert.match(result.answer, /الوقائع/u);
  assert.match(result.answer, /الحالات الخاصة/u);
  assert.match(result.answer, /ص 4/u);
  assert.doesNotMatch(
    result.answer,
    /توثيق|رواة موثوق|درجة صحته/u,
  );
  assert.deepEqual(result.bookReferences, [
    { title: "كتاب أسباب الورود", page: 4, source: "embedded" },
  ]);
  db.close();
});

test("unrelated embedded evidence produces a safe Arabic uncertainty answer", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "فهرس دراسي",
    originalFilename: "index.pdf",
    storedFilename: "index-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 1,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 1,
        content: "فهرس يذكر عنوان أسباب ورود الحديث فقط دون شرح أو أمثلة.",
      },
    ],
  });
  const responses = [
    "تعريف غير مدعوم.",
    "ال retrieved pages do not clearly establish the answer.",
  ];

  const result = await answerWithLocalAi(
    "عرّف أسباب ورود الحديث باختصار اعتمادًا على هذا الكتاب.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => ({
      ok: true,
      json: async () => ({
        message: { role: "assistant", content: responses.shift() },
      }),
    }),
    { bookId: book.id },
  );

  assert.match(result.answer, /^لا تقدّم المقاطع المسترجعة/u);
  assert.match(result.answer, /الصفحات 1/u);
  assert.doesNotMatch(result.answer, /[a-z]{3,}/iu);
  assert.deepEqual(result.bookReferences, [
    { title: "فهرس دراسي", page: 1, source: "embedded" },
  ]);
  db.close();
});

test("an Ollama timeout names relevant pages without dumping raw OCR", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "الكتاب المختار",
    originalFilename: "book.pdf",
    storedFilename: "stored.pdf",
    mimeType: "application/pdf",
    totalPages: 334,
  });
  repository.upsertBookPages(book.id, {
    source: "ocr",
    pages: [
      {
        pageNumber: 77,
        content: "RAW_UNCERTAIN_OCR relevant explanation timeout-marker",
      },
    ],
  });

  const result = await answerWithLocalAi(
    "Explain timeout-marker from the selected book",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: true,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => {
      throw new Error("The operation was aborted due to timeout.");
    },
    { bookId: book.id },
  );

  assert.equal(result.source, "local-fallback");
  assert.match(result.answer, /77/);
  assert.match(result.answer, /Ollama timed out/);
  assert.doesNotMatch(result.answer, /RAW_UNCERTAIN_OCR/);
  assert.equal(
    repository
      .listChatMessages()
      .some((message) => message.source === "local-fallback"),
    false,
  );
  db.close();
});

test("Arabic list answers bind two complete hadith entries to their own reasons", async () => {
  const { db, repository } = setup();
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
  const requests = [];
  const responses = [
    {
      message: {
        role: "assistant",
        content:
          "كان عدة رجال يصلون، فسألهم النبي لماذا يصلون. ومثال آخر: ما بال أقوام يفعلون كذا.",
      },
      done: true,
      done_reason: "stop",
      prompt_eval_count: 950,
      eval_count: 80,
    },
    {
      message: {
        role: "assistant",
        content: "1. مثال غير مكتمل وفقًا لما ورد في الصفحة",
      },
      done: true,
      done_reason: "length",
      prompt_eval_count: 1000,
      eval_count: 640,
    },
  ];

  const result = await answerWithLocalAi(
    "اذكر مثالين من الكتاب لأسباب ورود الحديث، مع توضيح سبب ورود كل حديث.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return {
        ok: true,
        json: async () => responses.shift(),
      };
    },
    { bookId: book.id },
  );

  assert.equal(requests.length, 2);
  assert.ok(requests.every((request) => request.think === false));
  assert.ok(requests.every((request) => request.options.num_predict === 640));
  assert.ok(requests.every((request) => request.options.temperature === 0));
  assert.match(requests[0].messages.at(-1).content, /\/no_think$/u);
  assert.match(requests[0].messages[0].content, /COMPLETE BOOK ENTRY 40/u);
  assert.match(requests[0].messages[0].content, /COMPLETE BOOK ENTRY 41/u);
  assert.match(requests[1].messages[0].content, /مدخل كامل واحد فقط/u);
  assert.match(requests[1].messages[1].content, /HADITH HEADING\/TEXT/u);
  assert.match(requests[1].messages[1].content, /ASSOCIATED REASON \(سببه\)/u);

  assert.match(result.answer, /1\. «الاثنان فما فوقهما جماعة»/u);
  assert.match(result.answer, /رأى رجلاً يصلي وحده/u);
  assert.match(result.answer, /ألا رجل يتصدق على هذا فيصلي معه/u);
  assert.match(result.answer, /فقام رجل فصلى معه/u);
  assert.match(result.answer, /هذان جماعة/u);
  assert.match(result.answer, /2\. «اجتنب الغضب»/u);
  assert.match(result.answer, /أن رجلاً قال يا رسول الله/u);
  assert.match(result.answer, /حدثني بكلمات أعيش بهن ولا تكثر علي/u);
  assert.match(result.answer, /فأجابه: «لا تغضب»/u);
  assert.equal((result.answer.match(/سبب الورود:/gu) ?? []).length, 2);
  assert.equal((result.answer.match(/صفحة PDF 11/gu) ?? []).length, 2);
  assert.doesNotMatch(
    result.answer,
    /عدة رجال|لماذا يصلون|ما بال أقوام|مواجهة|غير مقبول|وفقًا لما ورد في الصفحة/u,
  );
  assert.doesNotMatch(result.answer, /الصفحة\s*$/u);
  assert.deepEqual(result.bookReferences, [
    {
      title: "البيان والتعريف في أسباب ورود الحديث الشريف",
      page: 11,
      source: "embedded",
    },
  ]);
  assert.deepEqual(result.completion, {
    done: true,
    doneReason: "length",
    promptEvalCount: 1000,
    evalCount: 640,
  });
  db.close();
});

test("Arabic list answers disclose when only one complete entry is available", async () => {
  const { db, repository } = setup();
  const book = repository.addBook({
    title: "كتاب عربي",
    originalFilename: "clean.pdf",
    storedFilename: "clean-stored.pdf",
    mimeType: "application/pdf",
    totalPages: 20,
  });
  repository.upsertBookPages(book.id, {
    source: "embedded",
    pages: [
      {
        pageNumber: 11,
        content:
          "( 41 ) اجتنب الغضب أخرجه البخاري عن أبي هريرة أن رجال قال يا رسول الله أوصني قال ال تغضب. سببه أن رجال قال يا رسول الله حدثني بكلمات أعيش بهن وال تكثر علي قال فذكره.",
      },
    ],
  });
  const responses = [
    { message: { role: "assistant", content: "مسودة." }, done: true },
    { message: { role: "assistant", content: "مثال واحد." }, done: true },
  ];

  const result = await answerWithLocalAi(
    "اذكر مثالين من الكتاب لأسباب ورود الحديث، مع توضيح سبب ورود كل حديث.",
    repository,
    {
      includeJournalInAi: false,
      saveChatHistory: false,
      ollamaUrl: "http://127.0.0.1:11434",
      ollamaModel: "qwen3:4b",
    },
    async () => ({
      ok: true,
      json: async () => responses.shift(),
    }),
    { bookId: book.id },
  );

  assert.match(result.answer, /«اجتنب الغضب»/u);
  assert.match(result.answer, /لم أجد[^.]*مثالًا ثانيًا كاملًا/u);
  assert.equal((result.answer.match(/سبب الورود:/gu) ?? []).length, 1);
  db.close();
});

test("Ollama low-resource mode expires instead of latching forever", async () => {
  const { db, repository } = setup();
  const originalNow = Date.now;
  let now = 1000000;
  const requests = [];

  Date.now = () => now;

  const config = {
    includeJournalInAi: false,
    saveChatHistory: false,
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "qwen3:4b-instruct",
  };

  const responses = [
    new Response(
      JSON.stringify({
        error: "llama-server process has terminated: CUDA error: out of memory",
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    ),
    new Response(
      JSON.stringify({
        done: true,
        message: { role: "assistant", content: "Recovered safely." },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
    new Response(
      JSON.stringify({
        done: true,
        message: { role: "assistant", content: "Still recovering safely." },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
    new Response(
      JSON.stringify({
        done: true,
        message: { role: "assistant", content: "Normal mode restored." },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  ];

  const fetchImpl = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return responses.shift();
  };

  try {
    await answerWithLocalAi("First question", repository, config, fetchImpl);

    await answerWithLocalAi("Second question", repository, config, fetchImpl);

    now += 10 * 60 * 1000;

    await answerWithLocalAi("Third question", repository, config, fetchImpl);

    assert.equal(requests.length, 4);

    assert.equal(requests[0].options.num_ctx, 4096);
    assert.equal(requests[1].options.num_ctx, 2048);
    assert.equal(requests[1].options.num_gpu, 0);

    assert.equal(requests[2].options.num_ctx, 2048);
    assert.equal(requests[2].options.num_gpu, 0);

    assert.equal(requests[3].options.num_ctx, 4096);
    assert.equal("num_gpu" in requests[3].options, false);
  } finally {
    Date.now = originalNow;
    db.close();
  }
});
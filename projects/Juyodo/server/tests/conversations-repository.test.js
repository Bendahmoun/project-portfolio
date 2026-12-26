import test from "node:test";
import assert from "node:assert/strict";
import { openMemoryDatabase } from "../src/database.js";
import { createRepository } from "../src/repository.js";

function setup() {
  const db = openMemoryDatabase();
  const repository = createRepository(db);
  return { db, repository };
}

test("repository supports multiple isolated conversations including several for one book", () => {
  const { db, repository } = setup();

  try {
    const book = repository.addBook({
      title: "Arabic Grammar",
      originalFilename: "grammar.pdf",
      storedFilename: "grammar-stored.pdf",
      mimeType: "application/pdf",
      totalPages: 100,
    });

    const generalOne = repository.createConversation({
      title: "General One",
    });

    const generalTwo = repository.createConversation({
      title: "General Two",
      mode: "explainer",
    });

    const bookOne = repository.createConversation({
      title: "Chapter One",
      bookId: book.id,
      mode: "teacher",
    });

    const bookTwo = repository.createConversation({
      title: "Exam Review",
      bookId: book.id,
      mode: "librarian",
    });

    assert.equal(generalOne.book_id, null);
    assert.equal(generalOne.mode, "assistant");

    assert.equal(generalTwo.book_id, null);
    assert.equal(generalTwo.mode, "explainer");

    assert.equal(bookOne.book_id, book.id);
    assert.equal(bookOne.mode, "teacher");

    assert.equal(bookTwo.book_id, book.id);
    assert.equal(bookTwo.mode, "librarian");

    assert.equal(
      repository.getConversation(bookOne.id).title,
      "Chapter One",
    );

    const generalChats = repository.listConversations({
      bookId: null,
    });

    assert.deepEqual(
      new Set(generalChats.map((conversation) => conversation.id)),
      new Set([generalOne.id, generalTwo.id]),
    );

    const bookChats = repository.listConversations({
      bookId: book.id,
    });

    assert.deepEqual(
      new Set(bookChats.map((conversation) => conversation.id)),
      new Set([bookOne.id, bookTwo.id]),
    );

    const allChats = repository.listConversations();

    assert.equal(allChats.length, 4);

    repository.addConversationMessage({
      conversationId: generalOne.id,
      role: "user",
      content: "GENERAL ONE ONLY",
    });

    repository.addConversationMessage({
      conversationId: generalTwo.id,
      role: "user",
      content: "GENERAL TWO ONLY",
    });

    repository.addConversationMessage({
      conversationId: bookOne.id,
      role: "user",
      content: "BOOK CHAT ONE",
    });

    repository.addConversationMessage({
      conversationId: bookOne.id,
      role: "assistant",
      content: "BOOK CHAT ONE ANSWER",
      source: "ollama",
    });

    repository.addConversationMessage({
      conversationId: bookTwo.id,
      role: "user",
      content: "BOOK CHAT TWO",
    });

    assert.deepEqual(
      repository
        .listConversationMessages(generalOne.id, 50)
        .map((message) => message.content),
      ["GENERAL ONE ONLY"],
    );

    assert.deepEqual(
      repository
        .listConversationMessages(generalTwo.id, 50)
        .map((message) => message.content),
      ["GENERAL TWO ONLY"],
    );

    assert.deepEqual(
      repository
        .listConversationMessages(bookOne.id, 50)
        .map((message) => message.content),
      ["BOOK CHAT ONE", "BOOK CHAT ONE ANSWER"],
    );

    assert.deepEqual(
      repository
        .listConversationMessages(bookTwo.id, 50)
        .map((message) => message.content),
      ["BOOK CHAT TWO"],
    );

    const storedBookMessage = repository
      .listConversationMessages(bookOne.id, 50)[0];

    assert.equal(
      storedBookMessage.book_id,
      book.id,
      "message scope must come from its owning conversation",
    );

    assert.equal(
      storedBookMessage.conversation_id,
      bookOne.id,
    );

    const storedGeneralMessage = repository
      .listConversationMessages(generalOne.id, 50)[0];

    assert.equal(storedGeneralMessage.book_id, null);
    assert.equal(
      storedGeneralMessage.conversation_id,
      generalOne.id,
    );
  } finally {
    db.close();
  }
});

test("conversation repository rejects missing conversations and missing books", () => {
  const { db, repository } = setup();

  try {
    assert.throws(
      () =>
        repository.createConversation({
          title: "Broken book chat",
          bookId: 99999,
        }),
      /book/i,
    );

    assert.throws(
      () =>
        repository.addConversationMessage({
          conversationId: 99999,
          role: "user",
          content: "This must not be stored",
        }),
      /conversation/i,
    );

    assert.throws(
      () => repository.listConversationMessages(99999, 50),
      /conversation/i,
    );
  } finally {
    db.close();
  }
});

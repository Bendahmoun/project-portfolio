import test from "node:test";
import assert from "node:assert/strict";

import {
  openMemoryDatabase,
} from "../src/database.js";

test("SQLite conversations schema accepts all seven persona modes", () => {
  const db =
    openMemoryDatabase();

  try {
    const modes = [
      "assistant",
      "librarian",
      "explainer",
      "teacher",
      "practice",
      "planner",
      "challenge",
    ];

    for (const mode of modes) {
      assert.doesNotThrow(() => {
        db.prepare(
          `
          INSERT INTO conversations(
            title,
            book_id,
            mode,
            pinned,
            archived,
            draft
          )
          VALUES (?, NULL, ?, 0, 0, '')
          `,
        ).run(
          `Mode ${mode}`,
          mode,
        );
      });
    }
  } finally {
    db.close();
  }
});

import {
  enumValue,
  InputError,
  isoDate,
  numberInRange,
  optionalText,
  positiveId,
  requiredText,
} from "./validation.js";

const today = () => new Date().toISOString().slice(0, 10);

export function createRepository(db) {
  const api = {
    listTasks() {
      return db
        .prepare(
          "SELECT * FROM tasks ORDER BY status, COALESCE(due_date, '9999-12-31'), CASE priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, id DESC",
        )
        .all();
    },
    addTask(input) {
      const title = requiredText(input.title, "title", 160);
      const notes = optionalText(input.notes, "notes", 3000);
      const priority = enumValue(
        input.priority,
        "priority",
        ["low", "medium", "high"],
        "medium",
      );
      const dueDate = input.dueDate ? isoDate(input.dueDate, "dueDate") : null;
      const result = db
        .prepare(
          "INSERT INTO tasks(title, notes, priority, due_date) VALUES (?, ?, ?, ?)",
        )
        .run(title, notes, priority, dueDate);
      return db
        .prepare("SELECT * FROM tasks WHERE id = ?")
        .get(result.lastInsertRowid);
    },
    updateTask(idValue, input) {
      const id = positiveId(idValue);
      const current = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
      if (!current) return null;
      const title =
        input.title === undefined
          ? current.title
          : requiredText(input.title, "title", 160);
      const notes =
        input.notes === undefined
          ? current.notes
          : optionalText(input.notes, "notes", 3000);
      const priority =
        input.priority === undefined
          ? current.priority
          : enumValue(input.priority, "priority", ["low", "medium", "high"]);
      const status =
        input.status === undefined
          ? current.status
          : enumValue(input.status, "status", ["open", "done"]);
      const dueDate =
        input.dueDate === undefined
          ? current.due_date
          : input.dueDate
            ? isoDate(input.dueDate, "dueDate")
            : null;
      const completedAt =
        status === "done"
          ? (current.completed_at ?? new Date().toISOString())
          : null;
      db.prepare(
        "UPDATE tasks SET title=?, notes=?, priority=?, status=?, due_date=?, completed_at=? WHERE id=?",
      ).run(title, notes, priority, status, dueDate, completedAt, id);
      return db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
    },
    deleteTask(idValue) {
      return (
        db.prepare("DELETE FROM tasks WHERE id = ?").run(positiveId(idValue))
          .changes > 0
      );
    },

    listGoals() {
      return db
        .prepare(
          "SELECT * FROM goals ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, COALESCE(deadline, '9999-12-31'), id DESC",
        )
        .all();
    },
    addGoal(input) {
      const title = requiredText(input.title, "title", 180);
      const why = optionalText(input.why, "why", 2000);
      const nextStep = optionalText(input.nextStep, "nextStep", 500);
      const deadline = input.deadline
        ? isoDate(input.deadline, "deadline")
        : null;
      const result = db
        .prepare(
          "INSERT INTO goals(title, why, next_step, deadline) VALUES (?, ?, ?, ?)",
        )
        .run(title, why, nextStep, deadline);
      return db
        .prepare("SELECT * FROM goals WHERE id=?")
        .get(result.lastInsertRowid);
    },
    updateGoal(idValue, input) {
      const id = positiveId(idValue);
      const current = db.prepare("SELECT * FROM goals WHERE id=?").get(id);
      if (!current) return null;
      const title =
        input.title === undefined
          ? current.title
          : requiredText(input.title, "title", 180);
      const why =
        input.why === undefined
          ? current.why
          : optionalText(input.why, "why", 2000);
      const nextStep =
        input.nextStep === undefined
          ? current.next_step
          : optionalText(input.nextStep, "nextStep", 500);
      const status =
        input.status === undefined
          ? current.status
          : enumValue(input.status, "status", [
              "active",
              "paused",
              "completed",
            ]);
      const deadline =
        input.deadline === undefined
          ? current.deadline
          : input.deadline
            ? isoDate(input.deadline, "deadline")
            : null;
      db.prepare(
        "UPDATE goals SET title=?, why=?, next_step=?, status=?, deadline=? WHERE id=?",
      ).run(title, why, nextStep, status, deadline, id);
      return db.prepare("SELECT * FROM goals WHERE id=?").get(id);
    },

    listHabits(days = 14) {
      const since = new Date(Date.now() - Math.max(1, days) * 86400000)
        .toISOString()
        .slice(0, 10);
      const habits = db
        .prepare("SELECT * FROM habits WHERE active=1 ORDER BY id DESC")
        .all();
      const logs = db
        .prepare("SELECT * FROM habit_logs WHERE day >= ? ORDER BY day DESC")
        .all(since);
      return habits.map((habit) => ({
        ...habit,
        logs: logs.filter((log) => log.habit_id === habit.id),
      }));
    },
    addHabit(input) {
      const name = requiredText(input.name, "name", 100);
      const target = numberInRange(
        input.targetPerWeek,
        "targetPerWeek",
        1,
        7,
        3,
      );
      const result = db
        .prepare("INSERT INTO habits(name, target_per_week) VALUES (?, ?)")
        .run(name, target);
      return db
        .prepare("SELECT * FROM habits WHERE id=?")
        .get(result.lastInsertRowid);
    },
    checkHabit(idValue, input = {}) {
      const habitId = positiveId(idValue);
      if (
        !db
          .prepare("SELECT id FROM habits WHERE id=? AND active=1")
          .get(habitId)
      )
        return null;
      const day = isoDate(input.day, "day", today());
      const note = optionalText(input.note, "note", 300);
      db.prepare(
        "INSERT INTO habit_logs(habit_id, day, note) VALUES (?, ?, ?) ON CONFLICT(habit_id, day) DO UPDATE SET note=excluded.note",
      ).run(habitId, day, note);
      return db
        .prepare("SELECT * FROM habit_logs WHERE habit_id=? AND day=?")
        .get(habitId, day);
    },
    uncheckHabit(idValue, dayValue = today()) {
      return (
        db
          .prepare("DELETE FROM habit_logs WHERE habit_id=? AND day=?")
          .run(positiveId(idValue), isoDate(dayValue, "day")).changes > 0
      );
    },

    listJournal(limit = 50) {
      return db
        .prepare(
          "SELECT * FROM journal_entries ORDER BY entry_date DESC, id DESC LIMIT ?",
        )
        .all(Math.min(200, Math.max(1, Number(limit) || 50)))
        .map((row) => ({ ...row, tags: JSON.parse(row.tags) }));
    },
    addJournal(input) {
      const entryDate = isoDate(input.entryDate, "entryDate", today());
      const title = optionalText(input.title, "title", 160);
      const body = requiredText(input.body, "body", 20000);
      const mood = input.mood ? numberInRange(input.mood, "mood", 1, 5) : null;
      const energy = input.energy
        ? numberInRange(input.energy, "energy", 1, 5)
        : null;
      const tags = Array.isArray(input.tags)
        ? input.tags.map((tag) => requiredText(tag, "tag", 30)).slice(0, 12)
        : [];
      const result = db
        .prepare(
          "INSERT INTO journal_entries(entry_date,title,body,mood,energy,tags) VALUES (?,?,?,?,?,?)",
        )
        .run(entryDate, title, body, mood, energy, JSON.stringify(tags));
      return {
        ...db
          .prepare("SELECT * FROM journal_entries WHERE id=?")
          .get(result.lastInsertRowid),
        tags,
      };
    },

    listLearning(limit = 100) {
      return db
        .prepare(
          "SELECT * FROM learning_sessions ORDER BY session_date DESC, id DESC LIMIT ?",
        )
        .all(Math.min(500, Math.max(1, Number(limit) || 100)));
    },
    addLearning(input) {
      const sessionDate = isoDate(input.sessionDate, "sessionDate", today());
      const topic = requiredText(input.topic, "topic", 160);
      const minutes = numberInRange(input.minutes, "minutes", 1, 1440);
      const notes = optionalText(input.notes, "notes", 3000);
      const result = db
        .prepare(
          "INSERT INTO learning_sessions(session_date,topic,minutes,notes) VALUES (?,?,?,?)",
        )
        .run(sessionDate, topic, minutes, notes);
      return db
        .prepare("SELECT * FROM learning_sessions WHERE id=?")
        .get(result.lastInsertRowid);
    },

    listFinances(limit = 100) {
      return db
        .prepare(
          "SELECT * FROM finance_entries ORDER BY entry_date DESC, id DESC LIMIT ?",
        )
        .all(Math.min(500, Math.max(1, Number(limit) || 100)));
    },
    addFinance(input) {
      const entryDate = isoDate(input.entryDate, "entryDate", today());
      const kind = enumValue(
        input.kind,
        "kind",
        ["income", "expense"],
        "expense",
      );
      const amount = numberInRange(input.amount, "amount", 0, 100000000);
      const label = requiredText(input.label, "label", 120);
      const notes = optionalText(input.notes, "notes", 1000);
      const result = db
        .prepare(
          "INSERT INTO finance_entries(entry_date,kind,amount,label,notes) VALUES (?,?,?,?,?)",
        )
        .run(entryDate, kind, amount, label, notes);
      return db
        .prepare("SELECT * FROM finance_entries WHERE id=?")
        .get(result.lastInsertRowid);
    },

    listWellbeing(limit = 30) {
      return db
        .prepare(
          "SELECT * FROM wellbeing_entries ORDER BY entry_date DESC, id DESC LIMIT ?",
        )
        .all(Math.min(365, Math.max(1, Number(limit) || 30)));
    },
    addWellbeing(input) {
      const entryDate = isoDate(input.entryDate, "entryDate", today());
      const sleep =
        input.sleepHours === "" || input.sleepHours === undefined
          ? null
          : numberInRange(input.sleepHours, "sleepHours", 0, 24);
      const mood = numberInRange(input.mood, "mood", 1, 5);
      const energy = numberInRange(input.energy, "energy", 1, 5);
      const stress = numberInRange(input.stress, "stress", 1, 5);
      const note = optionalText(input.note, "note", 2000);
      const result = db
        .prepare(
          "INSERT INTO wellbeing_entries(entry_date,sleep_hours,mood,energy,stress,note) VALUES (?,?,?,?,?,?)",
        )
        .run(entryDate, sleep, mood, energy, stress, note);
      return db
        .prepare("SELECT * FROM wellbeing_entries WHERE id=?")
        .get(result.lastInsertRowid);
    },

    listMemories(approvedOnly = false) {
      return db
        .prepare(
          `SELECT * FROM memories ${approvedOnly ? "WHERE approved=1" : ""} ORDER BY approved DESC, updated_at DESC`,
        )
        .all();
    },
    addMemory(input) {
      const category =
        optionalText(input.category, "category", 60) || "general";
      const fact = requiredText(input.fact, "fact", 1000);
      const approved = input.approved === true ? 1 : 0;
      const result = db
        .prepare("INSERT INTO memories(category,fact,approved) VALUES (?,?,?)")
        .run(category, fact, approved);
      return db
        .prepare("SELECT * FROM memories WHERE id=?")
        .get(result.lastInsertRowid);
    },
    approveMemory(idValue, approved = true) {
      const id = positiveId(idValue);
      db.prepare(
        "UPDATE memories SET approved=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      ).run(approved ? 1 : 0, id);
      return db.prepare("SELECT * FROM memories WHERE id=?").get(id) ?? null;
    },
    deleteMemory(idValue) {
      return (
        db.prepare("DELETE FROM memories WHERE id=?").run(positiveId(idValue))
          .changes > 0
      );
    },

    listCaptures(limit = 100) {
      return db
        .prepare("SELECT * FROM captures ORDER BY processed, id DESC LIMIT ?")
        .all(Math.min(500, Math.max(1, Number(limit) || 100)));
    },
    addCapture(input) {
      const text = requiredText(input.text, "text", 2000);
      const kind = enumValue(
        input.kind,
        "kind",
        ["inbox", "task", "idea", "note"],
        "inbox",
      );
      if (kind === "task")
        return api.addTask({ title: text, priority: "medium" });
      const result = db
        .prepare("INSERT INTO captures(text,kind) VALUES (?,?)")
        .run(text, kind);
      return db
        .prepare("SELECT * FROM captures WHERE id=?")
        .get(result.lastInsertRowid);
    },

    createConversation(input = {}) {
      const title = requiredText(input.title, "title", 200);
      const mode = enumValue(input.mode ?? "assistant", "mode", [
        "assistant",
        "librarian",
        "explainer",
        "teacher",
        "practice",
        "planner",
        "challenge",
      ]);

      const bookId =
        input.bookId === null ||
        input.bookId === undefined ||
        input.bookId === ""
          ? null
          : positiveId(input.bookId);

      if (bookId !== null && !api.getBook(bookId)) {
        throw new InputError(
          "bookId must reference a live uploaded book.",
          "bookId",
        );
      }

      const result = db
        .prepare(
          `INSERT INTO conversations(
            title,
            book_id,
            mode,
            pinned,
            archived,
            draft
          )
          VALUES (?, ?, ?, 0, 0, '')`,
        )
        .run(title, bookId, mode);

      return db
        .prepare("SELECT * FROM conversations WHERE id=?")
        .get(result.lastInsertRowid);
    },

    getConversation(idValue) {
      const id = positiveId(idValue);
      return (
        db
          .prepare("SELECT * FROM conversations WHERE id=?")
          .get(id) ?? null
      );
    },

    listConversations(options = {}) {
      const hasBookFilter = Object.prototype.hasOwnProperty.call(
        options,
        "bookId",
      );

      if (!hasBookFilter) {
        return db
          .prepare(
            `SELECT *
             FROM conversations
             ORDER BY pinned DESC, updated_at DESC, id DESC`,
          )
          .all();
      }

      const bookId =
        options.bookId === null ||
        options.bookId === undefined ||
        options.bookId === ""
          ? null
          : positiveId(options.bookId);

      if (bookId !== null && !api.getBook(bookId)) {
        throw new InputError(
          "bookId must reference a live uploaded book.",
          "bookId",
        );
      }

      return bookId === null
        ? db
            .prepare(
              `SELECT *
               FROM conversations
               WHERE book_id IS NULL
               ORDER BY pinned DESC, updated_at DESC, id DESC`,
            )
            .all()
        : db
            .prepare(
              `SELECT *
               FROM conversations
               WHERE book_id=?
               ORDER BY pinned DESC, updated_at DESC, id DESC`,
            )
            .all(bookId);
    },

    updateConversation(idValue, input = {}) {
      const id = positiveId(idValue);
      const current = api.getConversation(id);

      if (!current) return null;

      const mode =
        input.mode === undefined
          ? current.mode
          : enumValue(input.mode, "mode", [
        "assistant",
        "librarian",
        "explainer",
        "teacher",
        "practice",
        "planner",
        "challenge",
      ]);

      const title =
        input.title === undefined
          ? current.title
          : requiredText(
              input.title,
              "title",
              200,
            );

      let draft = current.draft ?? "";

      if (input.draft !== undefined) {
        if (typeof input.draft !== "string") {
          throw new InputError(
            "draft must be text.",
            "draft",
          );
        }

        if (input.draft.length > 4000) {
          throw new InputError(
            "draft must be at most 4000 characters.",
            "draft",
          );
        }

        draft = input.draft;
      }

      let pinned =
        Number(current.pinned) ? 1 : 0;

      if (input.pinned !== undefined) {
        if (typeof input.pinned !== "boolean") {
          throw new InputError(
            "pinned must be true or false.",
            "pinned",
          );
        }

        pinned = input.pinned ? 1 : 0;
      }

      let archived =
        Number(current.archived) ? 1 : 0;

      if (input.archived !== undefined) {
        if (typeof input.archived !== "boolean") {
          throw new InputError(
            "archived must be true or false.",
            "archived",
          );
        }

        archived = input.archived ? 1 : 0;
      }

      db.prepare(
        `UPDATE conversations
         SET title=?,
             mode=?,
             pinned=?,
             archived=?,
             draft=?
         WHERE id=?`,
      ).run(
        title,
        mode,
        pinned,
        archived,
        draft,
        id,
      );

      return api.getConversation(id);
    },

    exportConversation(idValue) {
      const id = positiveId(idValue);
      const conversation =
        api.getConversation(id);

      if (!conversation) return null;

      const messages = db
        .prepare(
          `SELECT *
           FROM chat_messages
           WHERE conversation_id=?
           ORDER BY id`,
        )
        .all(id);

      return {
        format: "ayoub-os-conversation-v1",
        conversation,
        messages,
      };
    },

    deleteConversation(idValue, input = {}) {
      const id = positiveId(idValue);
      const conversation =
        api.getConversation(id);

      if (!conversation) return null;

      const confirmTitle = requiredText(
        input.confirmTitle,
        "confirmTitle",
        200,
      );

      if (
        confirmTitle !== conversation.title
      ) {
        throw new InputError(
          "confirmTitle must exactly match the conversation title.",
          "confirmTitle",
        );
      }

      const deletedMessages = Number(
        db
          .prepare(
            `SELECT COUNT(*) AS count
             FROM chat_messages
             WHERE conversation_id=?`,
          )
          .get(id)?.count ?? 0,
      );

      db.prepare(
        "DELETE FROM conversations WHERE id=?",
      ).run(id);

      return {
        ok: true,
        id,
        title: conversation.title,
        deleted_messages: deletedMessages,
      };
    },

    addConversationMessage(input) {
      const conversationId = positiveId(input.conversationId);
      const conversation = api.getConversation(conversationId);

      if (!conversation) {
        throw new InputError(
          "conversationId must reference an existing conversation.",
          "conversationId",
        );
      }

      const role = enumValue(input.role, "role", ["user", "assistant"]);
      const content = requiredText(input.content, "content", 12000);
      const source = optionalText(input.source, "source", 80);

      const result = db
        .prepare(
          `INSERT INTO chat_messages(
            role,
            content,
            source,
            book_id,
            conversation_id
          )
          VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          role,
          content,
          source,
          conversation.book_id,
          conversationId,
        );

      db.prepare(
        `UPDATE conversations
         SET updated_at=CURRENT_TIMESTAMP
         WHERE id=?`,
      ).run(conversationId);

      return db
        .prepare("SELECT * FROM chat_messages WHERE id=?")
        .get(result.lastInsertRowid);
    },

    listConversationMessages(conversationIdValue, limit = 24) {
      const conversationId = positiveId(conversationIdValue);
      const conversation = api.getConversation(conversationId);

      if (!conversation) {
        throw new InputError(
          "conversationId must reference an existing conversation.",
          "conversationId",
        );
      }

      const safeLimit = Math.min(
        100,
        Math.max(1, Number(limit) || 24),
      );

      return db
        .prepare(
          `SELECT *
           FROM (
             SELECT *
             FROM chat_messages
             WHERE conversation_id=?
             ORDER BY id DESC
             LIMIT ?
           )
           ORDER BY id`,
        )
        .all(conversationId, safeLimit);
    },

    listChatMessages(limit = 24, bookIdValue = null) {
      const safeLimit = Math.min(100, Math.max(1, Number(limit) || 24));
      const bookId =
        bookIdValue === null || bookIdValue === undefined || bookIdValue === ""
          ? null
          : positiveId(bookIdValue);
      return db
        .prepare(
          bookId === null
            ? "SELECT * FROM (SELECT * FROM chat_messages WHERE book_id IS NULL ORDER BY id DESC LIMIT ?) ORDER BY id"
            : "SELECT * FROM (SELECT * FROM chat_messages WHERE book_id=? ORDER BY id DESC LIMIT ?) ORDER BY id",
        )
        .all(...(bookId === null ? [safeLimit] : [bookId, safeLimit]));
    },
    addChatMessage(input) {
      const role = enumValue(input.role, "role", ["user", "assistant"]);
      const content = requiredText(input.content, "content", 12000);
      const source = optionalText(input.source, "source", 80);
      const bookId =
        input.bookId === null ||
        input.bookId === undefined ||
        input.bookId === ""
          ? null
          : positiveId(input.bookId);
      if (bookId !== null && !api.getBook(bookId)) {
        throw new InputError(
          "bookId must reference a live uploaded book.",
          "bookId",
        );
      }
      const result = db
        .prepare(
          "INSERT INTO chat_messages(role,content,source,book_id) VALUES (?,?,?,?)",
        )
        .run(role, content, source, bookId);
      return db
        .prepare("SELECT * FROM chat_messages WHERE id=?")
        .get(result.lastInsertRowid);
    },
    clearChatMessages(bookIdValue = null) {
      const bookId =
        bookIdValue === null || bookIdValue === undefined || bookIdValue === ""
          ? null
          : positiveId(bookIdValue);
      return bookId === null
        ? db.prepare("DELETE FROM chat_messages WHERE book_id IS NULL").run()
            .changes
        : db.prepare("DELETE FROM chat_messages WHERE book_id=?").run(bookId)
            .changes;
    },

    listBooks() {
      return db
        .prepare(
          `SELECT books.*,
             COUNT(book_pages.id) AS indexed_pages,
             COALESCE(MIN(book_pages.page_number), 0) AS first_indexed_page,
             COALESCE(MAX(book_pages.page_number), 0) AS last_indexed_page,
             CASE
               WHEN books.total_pages IS NULL OR books.total_pages <= 0 THEN NULL
               WHEN NOT EXISTS (
                 SELECT 1
                 FROM book_pages AS page_one
                 WHERE page_one.book_id = books.id
                   AND page_one.page_number = 1
               ) THEN 1
               ELSE (
                 SELECT current_page.page_number + 1
                 FROM book_pages AS current_page
                 WHERE current_page.book_id = books.id
                   AND current_page.page_number >= 1
                   AND current_page.page_number < books.total_pages
                   AND NOT EXISTS (
                     SELECT 1
                     FROM book_pages AS next_page
                     WHERE next_page.book_id = current_page.book_id
                       AND next_page.page_number = current_page.page_number + 1
                   )
                 ORDER BY current_page.page_number
                 LIMIT 1
               )
             END AS first_missing_page,
             CASE
               WHEN books.total_pages IS NULL OR books.total_pages <= 0 THEN NULL
               WHEN NOT EXISTS (
                 SELECT 1
                 FROM book_pages AS page_one
                 WHERE page_one.book_id = books.id
                   AND page_one.page_number = 1
               ) THEN 1
               ELSE (
                 SELECT current_page.page_number + 1
                 FROM book_pages AS current_page
                 WHERE current_page.book_id = books.id
                   AND current_page.page_number >= 1
                   AND current_page.page_number < books.total_pages
                   AND NOT EXISTS (
                     SELECT 1
                     FROM book_pages AS next_page
                     WHERE next_page.book_id = current_page.book_id
                       AND next_page.page_number = current_page.page_number + 1
                   )
                 ORDER BY current_page.page_number
                 LIMIT 1
               )
             END AS first_missing_page
           FROM books
           LEFT JOIN book_pages ON book_pages.book_id = books.id
           GROUP BY books.id
           ORDER BY books.updated_at DESC, books.id DESC`,
        )
        .all();
    },
    getBook(idValue) {
      const id = positiveId(idValue);
      return (
        db
          .prepare(
            `SELECT books.*,
               COUNT(book_pages.id) AS indexed_pages,
               COALESCE(MIN(book_pages.page_number), 0) AS first_indexed_page,
               COALESCE(MAX(book_pages.page_number), 0) AS last_indexed_page,
             CASE
               WHEN books.total_pages IS NULL OR books.total_pages <= 0 THEN NULL
               WHEN NOT EXISTS (
                 SELECT 1
                 FROM book_pages AS page_one
                 WHERE page_one.book_id = books.id
                   AND page_one.page_number = 1
               ) THEN 1
               ELSE (
                 SELECT current_page.page_number + 1
                 FROM book_pages AS current_page
                 WHERE current_page.book_id = books.id
                   AND current_page.page_number >= 1
                   AND current_page.page_number < books.total_pages
                   AND NOT EXISTS (
                     SELECT 1
                     FROM book_pages AS next_page
                     WHERE next_page.book_id = current_page.book_id
                       AND next_page.page_number = current_page.page_number + 1
                   )
                 ORDER BY current_page.page_number
                 LIMIT 1
               )
             END AS first_missing_page,
             CASE
               WHEN books.total_pages IS NULL OR books.total_pages <= 0 THEN NULL
               WHEN NOT EXISTS (
                 SELECT 1
                 FROM book_pages AS page_one
                 WHERE page_one.book_id = books.id
                   AND page_one.page_number = 1
               ) THEN 1
               ELSE (
                 SELECT current_page.page_number + 1
                 FROM book_pages AS current_page
                 WHERE current_page.book_id = books.id
                   AND current_page.page_number >= 1
                   AND current_page.page_number < books.total_pages
                   AND NOT EXISTS (
                     SELECT 1
                     FROM book_pages AS next_page
                     WHERE next_page.book_id = current_page.book_id
                       AND next_page.page_number = current_page.page_number + 1
                   )
                 ORDER BY current_page.page_number
                 LIMIT 1
               )
             END AS first_missing_page
             FROM books
             LEFT JOIN book_pages ON book_pages.book_id = books.id
             WHERE books.id = ?
             GROUP BY books.id`,
          )
          .get(id) ?? null
      );
    },
    addBook(input) {
      const title = requiredText(input.title, "title", 300);
      const originalFilename = requiredText(
        input.originalFilename,
        "originalFilename",
        260,
      );
      const storedFilename = requiredText(
        input.storedFilename,
        "storedFilename",
        260,
      );
      const mimeType = enumValue(input.mimeType, "mimeType", [
        "application/pdf",
        "text/plain",
        "text/markdown",
      ]);
      const totalPages = numberInRange(
        input.totalPages,
        "totalPages",
        0,
        100000,
        0,
      );
      const result = db
        .prepare(
          "INSERT INTO books(title,original_filename,stored_filename,mime_type,total_pages) VALUES (?,?,?,?,?)",
        )
        .run(title, originalFilename, storedFilename, mimeType, totalPages);
      return api.getBook(result.lastInsertRowid);
    },
    updateBook(idValue, input) {
      const id = positiveId(idValue);
      const current = api.getBook(id);
      if (!current) return null;
      const title =
        input.title === undefined
          ? current.title
          : requiredText(input.title, "title", 300);
      const totalPages =
        input.totalPages === undefined
          ? current.total_pages
          : numberInRange(
              input.totalPages,
              "totalPages",
              0,
              100000,
            );
      db.prepare(
        "UPDATE books SET title=?, total_pages=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      ).run(title, totalPages, id);
      return api.getBook(id);
    },
    upsertBookPages(idValue, input) {
      const bookId = positiveId(idValue);
      if (!api.getBook(bookId)) return null;
      if (!Array.isArray(input.pages) || !input.pages.length) {
        throw new InputError("pages must contain at least one page.", "pages");
      }
      if (input.pages.length > 40) {
        throw new InputError("Import at most 40 pages at a time.", "pages");
      }
      const source = enumValue(
        input.source,
        "source",
        ["embedded", "ocr", "internet-archive", "text"],
        "embedded",
      );
      const pages = input.pages.map((page) => ({
        pageNumber: numberInRange(
          page.pageNumber,
          "pageNumber",
          1,
          100000,
        ),
        content: requiredText(page.content, "content", 60000),
      }));
      const statement = db.prepare(
        `INSERT INTO book_pages(book_id,page_number,content,source)
         VALUES (?,?,?,?)
         ON CONFLICT(book_id,page_number) DO UPDATE SET
           content=excluded.content,
           source=excluded.source,
           updated_at=CURRENT_TIMESTAMP
         WHERE excluded.source=book_pages.source
            OR CASE excluded.source
                 WHEN 'embedded' THEN 4
                 WHEN 'text' THEN 4
                 WHEN 'ocr' THEN 2
                 WHEN 'internet-archive' THEN 1
                 ELSE 0
               END >
               CASE book_pages.source
                 WHEN 'embedded' THEN 4
                 WHEN 'text' THEN 4
                 WHEN 'ocr' THEN 2
                 WHEN 'internet-archive' THEN 1
                 ELSE 0
               END`,
      );
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const page of pages) {
          statement.run(bookId, page.pageNumber, page.content, source);
        }
        const highestPage = Math.max(...pages.map((page) => page.pageNumber));
        db.prepare(
          `UPDATE books
           SET total_pages=MAX(total_pages, ?), updated_at=CURRENT_TIMESTAMP
           WHERE id=?`,
        ).run(highestPage, bookId);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return api.getBook(bookId);
    },
    listBookPages(idValue, startValue = 1, endValue = 100000) {
      const bookId = positiveId(idValue);
      const start = numberInRange(startValue, "start", 1, 100000, 1);
      const end = numberInRange(endValue, "end", start, 100000, 100000);
      return db
        .prepare(
          "SELECT page_number,content,source FROM book_pages WHERE book_id=? AND page_number BETWEEN ? AND ? ORDER BY page_number",
        )
        .all(bookId, start, end);
    },
    listAllBookPages(idValue = null) {
      if (idValue !== null && idValue !== undefined && idValue !== "") {
        const bookId = positiveId(idValue);
        return db
          .prepare(
            `SELECT book_pages.page_number,book_pages.content,book_pages.source,
                    books.id AS book_id,books.title
             FROM book_pages
             JOIN books ON books.id=book_pages.book_id
             WHERE books.id=?
             ORDER BY book_pages.page_number`,
          )
          .all(bookId);
      }
      return db
        .prepare(
          `SELECT book_pages.page_number,book_pages.content,book_pages.source,
                  books.id AS book_id,books.title
           FROM book_pages
           JOIN books ON books.id=book_pages.book_id
           ORDER BY books.id DESC,book_pages.page_number`,
        )
        .all();
    },
    deleteBook(idValue) {
      return (
        db.prepare("DELETE FROM books WHERE id=?").run(positiveId(idValue))
          .changes > 0
      );
    },

    todaySummary() {
      const date = today();
      const weekAgo = new Date(Date.now() - 6 * 86400000)
        .toISOString()
        .slice(0, 10);
      return {
        date,
        tasks: db
          .prepare(
            "SELECT * FROM tasks WHERE status='open' ORDER BY CASE WHEN due_date IS NULL THEN 2 WHEN due_date <= ? THEN 0 ELSE 1 END, due_date, CASE priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END LIMIT 12",
          )
          .all(date),
        goals: db
          .prepare(
            "SELECT * FROM goals WHERE status='active' ORDER BY COALESCE(deadline,'9999-12-31') LIMIT 6",
          )
          .all(),
        habits: api.listHabits(7),
        learningMinutesThisWeek: db
          .prepare(
            "SELECT COALESCE(SUM(minutes),0) AS total FROM learning_sessions WHERE session_date >= ?",
          )
          .get(weekAgo).total,
        balance: db
          .prepare(
            "SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE -amount END),0) AS total FROM finance_entries",
          )
          .get().total,
        latestWellbeing:
          db
            .prepare(
              "SELECT * FROM wellbeing_entries ORDER BY entry_date DESC, id DESC LIMIT 1",
            )
            .get() ?? null,
      };
    },

    exportAll() {
      const tables = [
        "tasks",
        "goals",
        "habits",
        "habit_logs",
        "journal_entries",
        "learning_sessions",
        "finance_entries",
        "wellbeing_entries",
        "memories",
        "captures",
        "conversations",
        "chat_messages",
        "books",
        "book_pages",
      ];
      return Object.fromEntries(
        tables.map((table) => [
          table,
          db.prepare(`SELECT * FROM ${table}`).all(),
        ]),
      );
    },
  };
  return api;
}

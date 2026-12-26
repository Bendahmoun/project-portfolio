import {
  extractArchiveIdentifier,
  extractEmbeddedPages,
  MAX_LOCAL_OCR_PAGES,
  ocrPdfPages,
  openPdf,
  sampleEmbeddedText,
  splitTextIntoPages,
} from "./book-import.js";
import { openBookInNewTab } from "./book-open.js";
import {
  chatScopeKey,
  removeBookConversation,
  restoreScopedHistory,
  storeScopedHistory,
} from "./chat-scopes.js";
import {
  DEFAULT_PERSONALIZATION,
  loadPersonalization,
  personalizationAttributes,
  savePersonalization,
} from "./personalization.js";
import { createAssistantRequestController } from "./assistant-request.js";

const state = {
  today: null,
  tasks: [],
  goals: [],
  habits: [],
  journal: [],
  learning: [],
  finances: [],
  wellbeing: [],
  memories: [],
  chatHistory: [],
  chatHistories: new Map(),
  books: [],
};
const titles = {
  today: "Today",
  plans: "Plans",
  habits: "Habits",
  journal: "Journal",
  growth: "Growth",
  books: "Books",
  assistant: "Assistant",
  memory: "Memory",
  settings: "Settings",
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>'"]/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        char
      ],
  );
const displayDate = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
        new Date(`${value}T00:00:00`),
      )
    : "No date";

const reducedMotionPreference = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
);
const loadedPersonalization = loadPersonalization(localStorage);
let savedPersonalization = { ...loadedPersonalization.preferences };
let draftPersonalization = { ...savedPersonalization };

function applyPersonalization(preferences) {
  const attributes = personalizationAttributes(preferences, {
    reducedMotion: reducedMotionPreference.matches,
  });
  const root = document.documentElement;
  Object.entries(attributes).forEach(([name, value]) => {
    root.dataset[name] = value;
  });
  const themeColor = document.querySelector('meta[name="theme-color"]');
  themeColor?.setAttribute(
    "content",
    attributes.theme === "emma-sakura" ? "#0d070b" : "#08111f",
  );
}

function writePersonalizationForm(preferences) {
  const form = $("#personalization-form");
  if (!form) return;
  form.elements.theme.value = preferences.theme;
  form.elements.petalsEnabled.checked = preferences.petalsEnabled;
  form.elements.backgroundIntensity.value = preferences.backgroundIntensity;
  form.elements.textSize.value = preferences.textSize;
  form.elements.cardDensity.value = preferences.cardDensity;
}

function readPersonalizationForm(form, petalsUserSet) {
  return {
    theme: form.elements.theme.value,
    petalsEnabled: form.elements.petalsEnabled.checked,
    petalsUserSet,
    backgroundIntensity: form.elements.backgroundIntensity.value,
    textSize: form.elements.textSize.value,
    cardDensity: form.elements.cardDensity.value,
  };
}

function setPersonalizationStatus(message) {
  const status = $("#personalization-status");
  if (status) status.textContent = message;
}

function initializePersonalization() {
  const form = $("#personalization-form");
  if (!form) return;
  applyPersonalization(draftPersonalization);
  writePersonalizationForm(draftPersonalization);
  if (loadedPersonalization.recovered) {
    setPersonalizationStatus(
      "Invalid saved preferences were ignored. Emma Sakura Night defaults are active.",
    );
  } else if (
    reducedMotionPreference.matches &&
    !draftPersonalization.petalsUserSet
  ) {
    setPersonalizationStatus(
      "Reduced motion is active, so petals are paused until you explicitly enable them.",
    );
  }

  form.addEventListener("change", (event) => {
    const petalsUserSet =
      draftPersonalization.petalsUserSet ||
      event.target.name === "petalsEnabled";
    draftPersonalization = readPersonalizationForm(form, petalsUserSet);
    applyPersonalization(draftPersonalization);
    setPersonalizationStatus("Live preview updated. Save to keep this look.");
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      draftPersonalization = readPersonalizationForm(
        form,
        draftPersonalization.petalsUserSet,
      );
      savedPersonalization = savePersonalization(
        draftPersonalization,
        localStorage,
      );
      draftPersonalization = { ...savedPersonalization };
      applyPersonalization(draftPersonalization);
      setPersonalizationStatus("Saved locally in this browser.");
      notify("Personalization saved.");
    } catch {
      setPersonalizationStatus(
        "This browser could not save the preference. Your live preview is still active.",
      );
    }
  });

  $("#personalization-cancel").addEventListener("click", () => {
    draftPersonalization = { ...savedPersonalization };
    writePersonalizationForm(draftPersonalization);
    applyPersonalization(draftPersonalization);
    setPersonalizationStatus("Unsaved changes cancelled.");
  });

  $("#personalization-defaults").addEventListener("click", () => {
    draftPersonalization = { ...DEFAULT_PERSONALIZATION };
    writePersonalizationForm(draftPersonalization);
    applyPersonalization(draftPersonalization);
    setPersonalizationStatus(
      "Emma Sakura Night defaults restored in the preview. Save to keep them.",
    );
  });

  reducedMotionPreference.addEventListener?.("change", () => {
    applyPersonalization(draftPersonalization);
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers ?? {}) },
    body:
      options.body && typeof options.body !== "string"
        ? JSON.stringify(options.body)
        : options.body,
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

let noticeTimer;
function notify(message, error = false) {
  const element = $("#notice");
  element.textContent = message;
  element.classList.toggle("error", error);
  element.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    element.hidden = true;
  }, 3500);
}

function empty(message) {
  return `<div class="empty">${escapeHtml(message)}</div>`;
}

function taskHtml(task) {
  return `<div class="item ${task.status === "done" ? "done" : ""} ${task.priority === "high" ? "priority-high" : ""}">
    <div class="item-main"><strong>${escapeHtml(task.title)}</strong><small><span class="pill">${escapeHtml(task.priority)}</span>${task.due_date ? `Due ${escapeHtml(displayDate(task.due_date))}` : "No due date"}${task.notes ? ` - ${escapeHtml(task.notes)}` : ""}</small></div>
    <div class="item-actions"><button class="ghost" data-task-toggle="${task.id}" data-status="${task.status}">${task.status === "done" ? "Reopen" : "Done"}</button><button class="danger" data-task-delete="${task.id}">Delete</button></div>
  </div>`;
}

function goalHtml(goal) {
  return `<div class="item ${goal.status === "completed" ? "done" : ""}"><div class="item-main"><strong>${escapeHtml(goal.title)}</strong><small>${goal.deadline ? displayDate(goal.deadline) : "No deadline"}${goal.next_step ? ` - Next: ${escapeHtml(goal.next_step)}` : ""}</small>${goal.why ? `<div class="journal-body">${escapeHtml(goal.why)}</div>` : ""}</div><div class="item-actions"><button class="ghost" data-goal-toggle="${goal.id}" data-status="${goal.status}">${goal.status === "completed" ? "Activate" : "Complete"}</button></div></div>`;
}

function habitHtml(habit, compact = false) {
  const today = new Date().toISOString().slice(0, 10);
  const checkedToday = habit.logs.some((log) => log.day === today);
  const recentDays = Array.from({ length: 7 }, (_, index) =>
    new Date(Date.now() - (6 - index) * 86400000).toISOString().slice(0, 10),
  );
  if (compact)
    return `<div class="item"><div class="item-main"><strong>${escapeHtml(habit.name)}</strong><small>${habit.logs.length} check-ins shown</small></div><button class="${checkedToday ? "secondary" : ""}" data-habit-check="${habit.id}" data-checked="${checkedToday}">${checkedToday ? "Undo" : "Check"}</button></div>`;
  return `<div class="habit-card"><h3>${escapeHtml(habit.name)}</h3><small class="muted">Target: ${habit.target_per_week} times/week</small><div class="week-dots" title="Last seven days">${recentDays.map((day) => `<span class="${habit.logs.some((log) => log.day === day) ? "checked" : ""}" title="${day}"></span>`).join("")}</div><button class="${checkedToday ? "secondary" : ""}" data-habit-check="${habit.id}" data-checked="${checkedToday}">${checkedToday ? "Undo today" : "Done today"}</button></div>`;
}

function renderToday() {
  const data = state.today;
  if (!data) return;
  const firstTask = data.tasks[0];
  $("#focus-title").textContent = firstTask
    ? firstTask.title
    : "Choose one meaningful next step.";
  $("#focus-note").textContent =
    firstTask?.notes ||
    (firstTask
      ? "Finish this before adding more pressure."
      : "You do not need to solve your whole life today.");
  $("#today-stats").innerHTML = [
    [data.tasks.length, "open tasks shown"],
    [data.goals.length, "active goals"],
    [`${data.learningMinutesThisWeek}m`, "learning this week"],
    [`${Number(data.balance).toFixed(0)} MAD`, "recorded balance"],
  ]
    .map(
      ([value, label]) =>
        `<div class="stat"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`,
    )
    .join("");
  $("#today-tasks").innerHTML = data.tasks.length
    ? data.tasks.map(taskHtml).join("")
    : empty("No open tasks. Add one when something genuinely matters.");
  $("#today-habits").innerHTML = data.habits.length
    ? data.habits.map((habit) => habitHtml(habit, true)).join("")
    : empty("No habits yet.");
}

function renderPlans() {
  $("#task-list").innerHTML = state.tasks.length
    ? state.tasks.map(taskHtml).join("")
    : empty("No tasks yet.");
  $("#goal-list").innerHTML = state.goals.length
    ? state.goals.map(goalHtml).join("")
    : empty("No goals yet.");
}

function renderHabits() {
  $("#habit-list").innerHTML = state.habits.length
    ? state.habits.map((habit) => habitHtml(habit)).join("")
    : empty("Create a small habit you can actually repeat.");
}

function renderJournal() {
  $("#journal-list").innerHTML = state.journal.length
    ? state.journal
        .map(
          (entry) =>
            `<article class="item"><div class="item-main"><strong>${escapeHtml(entry.title || displayDate(entry.entry_date))}</strong><small>${escapeHtml(displayDate(entry.entry_date))}${entry.mood ? ` - Mood ${entry.mood}/5` : ""}${entry.energy ? ` - Energy ${entry.energy}/5` : ""}</small><div class="journal-body">${escapeHtml(entry.body)}</div>${entry.tags.length ? `<small>${entry.tags.map((tag) => `<span class="pill">${escapeHtml(tag)}</span>`).join("")}</small>` : ""}</div></article>`,
        )
        .join("")
    : empty("Your journal is empty.");
}

function renderGrowth() {
  const events = [
    ...state.learning.map((item) => ({
      date: item.session_date,
      label: `${item.minutes} minutes learning ${item.topic}`,
      type: "Learning",
    })),
    ...state.finances.map((item) => ({
      date: item.entry_date,
      label: `${item.kind === "income" ? "+" : "-"}${Number(item.amount).toFixed(2)} MAD - ${item.label}`,
      type: "Money",
    })),
    ...state.wellbeing.map((item) => ({
      date: item.entry_date,
      label: `Mood ${item.mood}/5, energy ${item.energy}/5, stress ${item.stress}/5`,
      type: "Wellbeing",
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 25);
  $("#growth-list").innerHTML = events.length
    ? events
        .map(
          (event) =>
            `<div class="item"><div class="item-main"><strong>${escapeHtml(event.label)}</strong><small><span class="pill">${event.type}</span>${displayDate(event.date)}</small></div></div>`,
        )
        .join("")
    : empty("Nothing logged yet. One honest entry is enough to begin.");
}

function renderMemory() {
  $("#memory-list").innerHTML = state.memories.length
    ? state.memories
        .map(
          (memory) =>
            `<div class="item"><div class="item-main"><strong>${escapeHtml(memory.fact)}</strong><small><span class="pill">${escapeHtml(memory.category)}</span>${memory.approved ? "Approved for AI" : "Waiting for approval"}</small></div><div class="item-actions"><button class="ghost" data-memory-approve="${memory.id}" data-approved="${memory.approved}">${memory.approved ? "Hide" : "Approve"}</button><button class="danger" data-memory-delete="${memory.id}">Forget</button></div></div>`,
        )
        .join("")
    : empty("No memories. The assistant knows only current dashboard data.");
}

function bookHtml(book) {
  const total = book.total_pages || "unknown";
  const totalPages = Number(book.total_pages);
  const hasKnownTotal = Number.isInteger(totalPages) && totalPages > 0;
  const firstMissingPage = Number(book.first_missing_page);
  const hasMissingPage =
    hasKnownTotal &&
    Number.isInteger(firstMissingPage) &&
    firstMissingPage >= 1 &&
    firstMissingPage <= totalPages;
  const nextPage = hasMissingPage
    ? firstMissingPage
    : Math.max(1, Number(book.last_indexed_page || 0) + 1);
  const suggestedEnd = book.total_pages
    ? Math.min(book.total_pages, nextPage + 9)
    : nextPage + 9;
  const incomplete =
    book.mime_type === "application/pdf" &&
    (!hasKnownTotal || hasMissingPage);
  return `<article class="item book-item" dir="auto">
    <div class="item-main">
      <strong>${escapeHtml(book.title)}</strong>
      <small>${escapeHtml(book.original_filename)} · ${book.indexed_pages} indexed pages / ${escapeHtml(total)}</small>
      ${incomplete ? `<div class="book-ocr-controls" dir="ltr">
        <label>OCR pages <input data-book-start="${book.id}" type="number" min="1" max="${book.total_pages || 100000}" value="${nextPage}" /></label>
        <label>to <input data-book-end="${book.id}" type="number" min="1" max="${book.total_pages || 100000}" value="${suggestedEnd}" /></label>
        <button class="ghost" data-book-public-ocr="${book.id}">Get public OCR (fast)</button>
        <button class="ghost" data-book-ocr="${book.id}">Read Arabic pages locally</button>
      </div><small>Public OCR downloads already-public text only. Local OCR handles at most ${MAX_LOCAL_OCR_PAGES} pages per batch.</small>` : ""}
    </div>
    <div class="item-actions">
      <button class="ghost" data-book-study="${book.id}">Study</button>
      <button class="ghost" type="button" data-book-open="${book.id}">Open</button>
      <button class="danger" data-book-delete="${book.id}">Delete</button>
    </div>
  </article>`;
}

function selectedBookId() {
  const value = Number($("#assistant-book-context").value);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function selectedBookRecord() {
  const bookId = selectedBookId();
  return bookId === null
    ? null
    : (state.books.find((book) => Number(book.id) === bookId) ?? null);
}

function updateAssistantConversationHeader() {
  const book = selectedBookRecord();
  $("#assistant-conversation-label").textContent = book
    ? "Selected book"
    : "Conversation";
  $("#assistant-conversation-title").textContent = book
    ? book.title
    : "General Assistant chat";
  $("#new-chat-button").textContent = book
    ? "New book chat"
    : "New general chat";
}

function assistantHistoryPath(bookId) {
  const params = new URLSearchParams({ limit: "50" });
  if (bookId !== null) params.set("bookId", String(bookId));
  return `/api/assistant/history?${params}`;
}

async function loadAssistantHistory(bookId = selectedBookId()) {
  const scope = chatScopeKey(bookId);
  if (scope === chatScopeKey(selectedBookId())) {
    state.chatHistory = restoreScopedHistory(state.chatHistories, bookId);
    renderChatHistory();
  }
  const history = await api(assistantHistoryPath(bookId));
  storeScopedHistory(state.chatHistories, bookId, history);
  if (scope === chatScopeKey(selectedBookId())) {
    state.chatHistory = [...history];
    renderChatHistory();
  }
  return history;
}

async function selectAssistantBook(bookIdValue) {
  const requestedId = Number(bookIdValue);
  const book = state.books.find(
    (item) => Number(item.id) === requestedId && requestedId > 0,
  );
  const bookId = book?.id ?? null;
  $("#assistant-book-context").value = bookId === null ? "" : String(bookId);
  if (bookId === null) localStorage.removeItem("ayoub-os-book-id");
  else localStorage.setItem("ayoub-os-book-id", String(bookId));
  updateAssistantConversationHeader();
  state.chatHistory = restoreScopedHistory(state.chatHistories, bookId);
  renderChatHistory();
  await loadAssistantHistory(bookId);
}

function renderBooks() {
  $("#book-list").innerHTML = state.books.length
    ? state.books.map(bookHtml).join("")
    : empty("No books yet. Import one when you are ready to study it.");

  const select = $("#assistant-book-context");
  const previous = select.value || localStorage.getItem("ayoub-os-book-id") || "";
  select.innerHTML = `<option value="">No uploaded book selected</option>${state.books
    .map(
      (book) =>
        `<option value="${book.id}">${escapeHtml(book.title)} (${book.indexed_pages} pages)</option>`,
    )
    .join("")}`;
  if (state.books.some((book) => String(book.id) === previous)) {
    select.value = previous;
  } else {
    if (previous) removeBookConversation(state.chatHistories, previous);
    localStorage.removeItem("ayoub-os-book-id");
  }
  updateAssistantConversationHeader();
}

function assistantMessageHtml(message, details = {}) {
  const source = details.source ?? message.source;
  const references = details.references ?? [];
  const bookReferences = details.bookReferences ?? [];
  const actions = details.actions ?? [];
  const meta = [
    source ? `Source: ${escapeHtml(source)}` : "",
    references.length
      ? `Book: ${references.map((item) => escapeHtml(item)).join(", ")}`
      : "",
    bookReferences.length
      ? `Uploaded book: ${bookReferences
          .map(
            (item) =>
              `${escapeHtml(item.title)} — PDF page ${escapeHtml(item.page)} (${escapeHtml(item.source)})`,
          )
          .join(", ")}`
      : "",
    ...actions.map(
      (action) => `<span class="message-action">${escapeHtml(action)}</span>`,
    ),
  ].filter(Boolean);
  return `<div class="message assistant ${details.urgent ? "urgent" : ""}" dir="auto">${escapeHtml(message.content ?? message.answer)}${meta.length ? `<small class="form-note" dir="auto">${meta.join("<br>")}</small>` : ""}</div>`;
}

function renderChatHistory() {
  const chat = $("#chat");
  chat.innerHTML = state.chatHistory.length
    ? state.chatHistory
        .map((message) =>
          message.role === "user"
            ? `<div class="message user" dir="auto">${escapeHtml(message.content)}</div>`
            : assistantMessageHtml(message),
        )
        .join("")
    : assistantMessageHtml({
        content:
          "I can talk things through with you, help you study from the Ayoub OS book, and use the plans and memories you approved. Ask naturally in English or Arabic.",
      });
  chat.scrollTop = chat.scrollHeight;
}

async function loadAll() {
  try {
    const [
      today,
      tasks,
      goals,
      habits,
      journal,
      learning,
      finances,
      wellbeing,
      memories,
      books,
    ] = await Promise.all([
      api("/api/today"),
      api("/api/tasks"),
      api("/api/goals"),
      api("/api/habits"),
      api("/api/journal?limit=20"),
      api("/api/learning?limit=20"),
      api("/api/finances?limit=20"),
      api("/api/wellbeing?limit=20"),
      api("/api/memories"),
      api("/api/books"),
    ]);
    Object.assign(state, {
      today,
      tasks,
      goals,
      habits,
      journal,
      learning,
      finances,
      wellbeing,
      memories,
      books,
    });
    renderToday();
    renderPlans();
    renderHabits();
    renderJournal();
    renderGrowth();
    renderMemory();
    renderBooks();
    await loadAssistantHistory();
  } catch (error) {
    notify(error.message, true);
  }
}

function showPage(name) {
  const page = titles[name] ? name : "today";
  document
    .querySelectorAll("[data-page-panel]")
    .forEach((panel) =>
      panel.classList.toggle("active", panel.dataset.pagePanel === page),
    );
  document
    .querySelectorAll("[data-page]")
    .forEach((link) =>
      link.classList.toggle("active", link.dataset.page === page),
    );
  $("#page-title").textContent = titles[page];
  setNavigationOpen(false);
}

function setNavigationOpen(open) {
  $(".sidebar").classList.toggle("open", open);
  document.body.classList.toggle("navigation-open", open);
  $("#menu-button").setAttribute("aria-expanded", String(open));
}

function bindForm(selector, path, transform, success, dialogId = null) {
  $(selector).addEventListener("submit", async (event) => {
    event.preventDefault();
    if (event.submitter?.value === "cancel") return;
    const form = event.currentTarget;
    try {
      const body = transform(formData(form), form);
      await api(path, { method: "POST", body });
      form.reset();
      if (dialogId) $(dialogId).close();
      notify(success);
      await loadAll();
    } catch (error) {
      notify(error.message, true);
    }
  });
}

document.addEventListener("click", async (event) => {
  const dialogButton = event.target.closest("[data-dialog]");
  if (dialogButton) $("#" + dialogButton.dataset.dialog).showModal();
  const taskToggle = event.target.closest("[data-task-toggle]");
  const taskDelete = event.target.closest("[data-task-delete]");
  const goalToggle = event.target.closest("[data-goal-toggle]");
  const habitCheck = event.target.closest("[data-habit-check]");
  const memoryApprove = event.target.closest("[data-memory-approve]");
  const memoryDelete = event.target.closest("[data-memory-delete]");
  const newChat = event.target.closest("#new-chat-button");
  const bookStudy = event.target.closest("[data-book-study]");
  const bookOpen = event.target.closest("[data-book-open]");
  const bookDelete = event.target.closest("[data-book-delete]");
  const bookOcr = event.target.closest("[data-book-ocr]");
  const bookPublicOcr = event.target.closest("[data-book-public-ocr]");
  try {
    if (bookOpen) {
      openBookInNewTab(bookOpen.dataset.bookOpen);
      notify("Opening the original PDF in a new tab.");
      return;
    } else if (bookStudy) {
      const id = bookStudy.dataset.bookStudy;
      await selectAssistantBook(id);
      location.hash = "assistant";
      notify("Book selected for the Assistant.");
      return;
    } else if (bookPublicOcr) {
      await importPublicOcr(bookPublicOcr.dataset.bookPublicOcr);
    } else if (bookOcr) {
      await importLocalOcrPages(bookOcr.dataset.bookOcr);
    } else if (bookDelete && confirm("Delete this book and its local search text?")) {
      const id = bookDelete.dataset.bookDelete;
      await api(`/api/books/${id}`, { method: "DELETE" });
      removeBookConversation(state.chatHistories, id);
      if (localStorage.getItem("ayoub-os-book-id") === id) {
        localStorage.removeItem("ayoub-os-book-id");
        $("#assistant-book-context").value = "";
      }
      notify("Book deleted from this laptop.");
    } else if (newChat) {
      const book = selectedBookRecord();
      const bookId = selectedBookId();
      const confirmed = confirm(
        book
          ? `Start a new chat for “${book.title}”? Only this book conversation will be cleared.`
          : "Start a new general chat? Book conversations will be kept.",
      );
      if (!confirmed) return;
      await api(assistantHistoryPath(bookId), { method: "DELETE" });
      storeScopedHistory(state.chatHistories, bookId, []);
      state.chatHistory = [];
      renderChatHistory();
      notify(book ? "New book chat started." : "New general chat started.");
      return;
    } else if (taskToggle)
      await api(`/api/tasks/${taskToggle.dataset.taskToggle}`, {
        method: "PATCH",
        body: {
          status: taskToggle.dataset.status === "done" ? "open" : "done",
        },
      });
    else if (taskDelete && confirm("Delete this task?"))
      await api(`/api/tasks/${taskDelete.dataset.taskDelete}`, {
        method: "DELETE",
      });
    else if (goalToggle)
      await api(`/api/goals/${goalToggle.dataset.goalToggle}`, {
        method: "PATCH",
        body: {
          status:
            goalToggle.dataset.status === "completed" ? "active" : "completed",
        },
      });
    else if (habitCheck)
      await api(`/api/habits/${habitCheck.dataset.habitCheck}/check`, {
        method: habitCheck.dataset.checked === "true" ? "DELETE" : "POST",
        body: {},
      });
    else if (memoryApprove)
      await api(
        `/api/memories/${memoryApprove.dataset.memoryApprove}/approve`,
        {
          method: "PATCH",
          body: { approved: memoryApprove.dataset.approved !== "1" },
        },
      );
    else if (memoryDelete && confirm("Forget this memory permanently?"))
      await api(`/api/memories/${memoryDelete.dataset.memoryDelete}`, {
        method: "DELETE",
      });
    else return;
    await loadAll();
  } catch (error) {
    notify(error.message, true);
  }
});

window.addEventListener("hashchange", () => showPage(location.hash.slice(1)));
$("#menu-button").addEventListener("click", () =>
  setNavigationOpen(!$(".sidebar").classList.contains("open")),
);
$("#nav-scrim").addEventListener("click", () => setNavigationOpen(false));
$("#navigation").addEventListener("click", () => setNavigationOpen(false));
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setNavigationOpen(false);
});
$("#refresh-button").addEventListener("click", loadAll);

bindForm("#capture-form", "/api/captures", (data) => data, "Captured.");
bindForm(
  "#task-form",
  "/api/tasks",
  (data) => data,
  "Task created.",
  "#task-dialog",
);
bindForm(
  "#goal-form",
  "/api/goals",
  (data) => data,
  "Goal created.",
  "#goal-dialog",
);
bindForm(
  "#habit-form",
  "/api/habits",
  (data) => ({ ...data, targetPerWeek: Number(data.targetPerWeek) }),
  "Habit created.",
  "#habit-dialog",
);
bindForm(
  "#journal-form",
  "/api/journal",
  (data) => ({
    ...data,
    mood: data.mood || null,
    energy: data.energy || null,
    tags: data.tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
  }),
  "Journal saved locally.",
);
bindForm(
  "#learning-form",
  "/api/learning",
  (data) => ({ ...data, minutes: Number(data.minutes) }),
  "Learning session logged.",
);
bindForm(
  "#wellbeing-form",
  "/api/wellbeing",
  (data) => ({
    ...data,
    mood: Number(data.mood),
    energy: Number(data.energy),
    stress: Number(data.stress),
  }),
  "Check-in saved.",
);
bindForm(
  "#finance-form",
  "/api/finances",
  (data) => ({ ...data, amount: Number(data.amount) }),
  "Money entry saved.",
);
bindForm(
  "#memory-form",
  "/api/memories",
  (data, form) => ({
    category: data.category,
    fact: data.fact,
    approved: form.elements.approved.checked,
  }),
  "Memory saved.",
);

function setBookProgress(label, value = null) {
  const container = $("#book-progress");
  container.hidden = false;
  $("#book-progress-label").textContent = label;
  const progress = $("#book-progress-bar");
  if (value === null) {
    progress.removeAttribute("value");
  } else {
    progress.value = Math.max(0, Math.min(100, value));
  }
}

async function uploadBookFile(file, title) {
  const params = new URLSearchParams({ title, filename: file.name });
  const response = await fetch(`/api/books/upload?${params}`, {
    method: "POST",
    headers: {
      "content-type":
        file.type ||
        (file.name.toLowerCase().endsWith(".md")
          ? "text/markdown"
          : "text/plain"),
    },
    body: file,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Book upload failed.");
  return data;
}

async function saveBookPages(bookId, pages, source, onBatch = () => {}) {
  if (!pages.length) throw new Error("No readable text was found.");
  const batchSize = 25;
  for (let start = 0; start < pages.length; start += batchSize) {
    await api(`/api/books/${bookId}/pages`, {
      method: "POST",
      body: { pages: pages.slice(start, start + batchSize), source },
    });
    onBatch(Math.min(pages.length, start + batchSize), pages.length);
  }
}

async function processPdfImport(file, book) {
  setBookProgress("Opening the PDF locally...", null);
  const pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
  await api(`/api/books/${book.id}`, {
    method: "PATCH",
    body: { totalPages: pdf.numPages },
  });
  setBookProgress("Checking whether the PDF contains text...", 5);
  const sampleCharacters = await sampleEmbeddedText(pdf);
  if (sampleCharacters >= 80) {
    const pages = await extractEmbeddedPages(pdf, (page, total) =>
      setBookProgress(
        `Reading text page ${page} of ${total}...`,
        5 + (page / total) * 75,
      ),
    );
    await saveBookPages(book.id, pages, "embedded", (done, total) =>
      setBookProgress("Saving searchable pages locally...", 80 + (done / total) * 20),
    );
    return true;
  }

  let metadata = {};
  try {
    metadata = await pdf.getMetadata();
  } catch {
    metadata = {};
  }
  const archiveId = extractArchiveIdentifier(metadata);
  if (
    archiveId &&
    confirm(
      "This is a scanned public Internet Archive book. Download its public OCR companion for fast full-book search? Your PDF is not uploaded anywhere, and the downloaded text will be stored only on this laptop.",
    )
  ) {
    setBookProgress("Downloading public OCR through Ayoub OS...", null);
    const result = await api(`/api/books/${book.id}/public-ocr`, {
      method: "POST",
      body: { identifier: archiveId },
    });
    setBookProgress(
      `Saved ${result.importedPages} public OCR pages locally.`,
      100,
    );
    return result.importedPages > 0;
  }

  setBookProgress(
    "Scanned PDF saved. Use the page-range controls to run private Arabic OCR.",
    100,
  );
  return false;
}

async function importLocalOcrPages(bookId) {
  const book = state.books.find((item) => String(item.id) === String(bookId));
  if (!book) throw new Error("Book not found.");
  const start = Number($(`[data-book-start="${bookId}"]`).value);
  const end = Number($(`[data-book-end="${bookId}"]`).value);
  if (end < start || end - start + 1 > MAX_LOCAL_OCR_PAGES) {
    throw new Error(`Choose between 1 and ${MAX_LOCAL_OCR_PAGES} pages.`);
  }
  setBookProgress("Opening the saved PDF locally...", null);
  const response = await fetch(`/api/books/${bookId}/file`);
  if (!response.ok) throw new Error("The saved PDF could not be opened.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  setBookProgress("Reading the PDF structure locally...", null);
  const pdf = await openPdf(bytes);
  setBookProgress("Loading the private Arabic OCR engine...", null);
  const pages = await ocrPdfPages(pdf, start, end, ({ page, pageProgress }) => {
    const current = page ?? start;
    const base = ((current - start) / (end - start + 1)) * 100;
    const within = (pageProgress / (end - start + 1)) * 100;
    setBookProgress(
      `Recognizing Arabic on PDF page ${current}...`,
      base + within,
    );
  });
  await saveBookPages(bookId, pages, "ocr");
  setBookProgress("Arabic pages saved locally.", 100);
  notify("Arabic OCR pages are ready for the Assistant.");
}

async function importPublicOcr(bookId) {
  const book = state.books.find((item) => String(item.id) === String(bookId));
  if (!book) throw new Error("Book not found.");
  const suggestedIdentifier = book.original_filename
    .replace(/\.[^.]+$/u, "")
    .replace(/\s*\(\d+\)$/u, "");
  const identifier = prompt(
    "Internet Archive identifier. This downloads already-public OCR text; your PDF is not uploaded:",
    suggestedIdentifier,
  );
  if (!identifier) return;
  setBookProgress("Downloading public OCR through Ayoub OS...", null);
  const result = await api(`/api/books/${bookId}/public-ocr`, {
    method: "POST",
    body: { identifier: identifier.trim() },
  });
  setBookProgress(
    `Saved ${result.importedPages} public OCR pages locally.`,
    100,
  );
  notify("Public OCR text is ready for the Assistant.");
  await loadAll();
}

$("#book-upload-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const file = form.elements.file.files[0];
  const title = form.elements.title.value.trim();
  const button = form.querySelector("button[type='submit']");
  if (!file || !title) return;
  button.disabled = true;
  try {
    setBookProgress("Copying the original book into Ayoub OS...", 1);
    const book = await uploadBookFile(file, title);
    let indexed = true;
    if (file.name.toLowerCase().endsWith(".pdf")) {
      indexed = await processPdfImport(file, book);
    } else {
      const pages = splitTextIntoPages(await file.text());
      await api(`/api/books/${book.id}`, {
        method: "PATCH",
        body: { totalPages: pages.length },
      });
      await saveBookPages(book.id, pages, "text", (done, total) =>
        setBookProgress(
          `Saving text section ${done} of ${total}...`,
          (done / total) * 100,
        ),
      );
    }
    form.reset();
    if (indexed) {
      setBookProgress("Book import finished.", 100);
      notify("Book saved and indexed locally.");
    } else {
      notify("Scanned book saved. Choose pages for local Arabic OCR.");
    }
    await loadAll();
  } catch (error) {
    setBookProgress(error.message, 0);
    notify(error.message, true);
    await loadAll();
  } finally {
    button.disabled = false;
  }
});

$("#assistant-book-context").addEventListener("change", async (event) => {
  try {
    await selectAssistantBook(event.target.value);
  } catch (error) {
    notify(error.message, true);
  }
});

const chatForm = $("#chat-form");
const chatSubmitButton = chatForm.querySelector("button[type='submit']");
const chatMessageInput = chatForm.elements.message;
const assistantRequestController = createAssistantRequestController({
  send: ({ message, bookId }) =>
    api("/api/assistant/chat", {
      method: "POST",
      body: { message, bookId },
    }),
  onLock: (locked) => {
    chatSubmitButton.disabled = locked;
    chatForm.setAttribute("aria-busy", String(locked));
    chatMessageInput.setAttribute("aria-disabled", String(locked));
  },
  onPending: (request) => {
    const chat = $("#chat");
    const user = document.createElement("div");
    user.className = "message user";
    user.dir = "auto";
    user.textContent = request.message;
    const thinking = document.createElement("div");
    thinking.className = "message assistant pending";
    thinking.setAttribute("role", "status");
    thinking.textContent = "Emma is thinking…";
    chat.append(user, thinking);
    chatForm.reset();
    chat.scrollTop = chat.scrollHeight;
    return { chat, user, thinking };
  },
  onSuccess: async (answer, view, request) => {
    view.thinking.remove();
    if (request.scope === chatScopeKey(selectedBookId())) {
      view.chat.insertAdjacentHTML(
        "beforeend",
        assistantMessageHtml(answer, answer),
      );
    }
    try {
      await loadAssistantHistory(request.bookId);
    } catch {
      notify("The answer arrived, but chat history could not be refreshed.", true);
    }
    if (answer.actions?.length) {
      notify(answer.actions.join(" "));
      await loadAll();
    }
  },
  onFailure: (message, view, request) => {
    view.user.remove();
    if (request.scope === chatScopeKey(selectedBookId())) {
      view.thinking.className = "message assistant request-error";
      view.thinking.removeAttribute("role");
      view.thinking.textContent = message;
    } else {
      view.thinking.remove();
    }
  },
});

chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = chatMessageInput.value.trim();
  if (!message || assistantRequestController.pending) return;
  const bookId = selectedBookId();
  await assistantRequestController.submit({
    message,
    bookId,
    scope: chatScopeKey(bookId),
  });
  $("#chat").scrollTop = $("#chat").scrollHeight;
});

$("#today-label").textContent = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
}).format(new Date());
initializePersonalization();
showPage(location.hash.slice(1));
loadAll();

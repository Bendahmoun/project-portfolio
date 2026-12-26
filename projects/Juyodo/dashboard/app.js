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
  conversations: [],
};

let activeConversationId = null;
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
      "Invalid saved preferences were ignored. Juyodo Adaptive Night defaults are active.",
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
      "Juyodo Adaptive Night defaults restored in the preview. Save to keep them.",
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

function activeConversationRecord() {
  return (
    state.conversations.find(
      (conversation) =>
        Number(conversation.id) ===
        Number(activeConversationId),
    ) ?? null
  );
}

function conversationBookRecord(conversation) {
  const bookId = conversation?.book_id ?? null;

  if (bookId === null) return null;

  return (
    state.books.find(
      (book) => Number(book.id) === Number(bookId),
    ) ?? null
  );
}

function conversationScopeName(conversation) {
  const book = conversationBookRecord(conversation);
  return book?.title ?? "General";
}

const PERSONAS = {
  assistant: {
    key: "emma",
    name: "Emma",
    role: "General companion",
    portrait: "assets/personas/emma.png",
  },
  librarian: {
    key: "fujioka",
    name: "Fujioka",
    role: "Research & retrieval",
    portrait: "assets/personas/fujioka.png",
  },
  teacher: {
    key: "isshin",
    name: "Isshin",
    role: "Deep teaching & mastery",
    portrait: "assets/personas/isshin.png",
  },
  practice: {
    key: "hanbei",
    name: "Hanbei",
    role: "Practice & quizzes",
    portrait: "assets/personas/hanbei.png",
  },
  planner: {
    key: "kuro",
    name: "Kuro",
    role: "Planning & decisions",
    portrait: "assets/personas/kuro.png",
  },
  challenge: {
    key: "tengu",
    name: "Tengu",
    role: "Challenge & objectives",
    portrait: "assets/personas/tengu.png",
  },
  explainer: {
    key: "sculptor",
    name: "Sculptor",
    role: "Builder & technical",
    portrait: "assets/personas/sculptor.png",
  },
};

function personaForMode(modeValue) {
  return (
    PERSONAS[
      String(modeValue ?? "assistant")
    ] ?? PERSONAS.assistant
  );
}

function setPersonaPickerOpen(open) {
  const picker =
    $("#assistant-persona-picker");

  const trigger =
    $("#assistant-persona-trigger");

  if (!picker || !trigger) return;

  picker.hidden = !open;

  trigger.setAttribute(
    "aria-expanded",
    String(open),
  );
}

// UX3_PERSONA_AMBIENT_RUNTIME
let personaAmbientPointerFrame = null;
let personaAmbientPointerX = 0;
let personaAmbientPointerY = 0;

function personaAmbientLayer() {
  return document.querySelector(
    ".petal-layer",
  );
}

function personaAmbientMotionAllowed() {
  return (
    document.body.classList.contains(
      "assistant-page-active",
    ) &&
    document.documentElement.dataset.petals !==
      "off" &&
    !reducedMotionPreference.matches &&
    !document.hidden
  );
}

function resetPersonaAmbientPointer() {
  const layer =
    personaAmbientLayer();

  if (!layer) return;

  layer.style.setProperty(
    "--ambient-shift-x",
    "0px",
  );

  layer.style.setProperty(
    "--ambient-shift-y",
    "0px",
  );
}

function applyPersonaAmbientPointer() {
  personaAmbientPointerFrame = null;

  const layer =
    personaAmbientLayer();

  if (
    !layer ||
    !personaAmbientMotionAllowed()
  ) {
    resetPersonaAmbientPointer();
    return;
  }

  const centerX =
    window.innerWidth / 2;

  const centerY =
    window.innerHeight / 2;

  const normalizedX =
    centerX > 0
      ? (
          personaAmbientPointerX -
          centerX
        ) / centerX
      : 0;

  const normalizedY =
    centerY > 0
      ? (
          personaAmbientPointerY -
          centerY
        ) / centerY
      : 0;

  const x =
    Math.max(
      -1,
      Math.min(1, normalizedX),
    ) * 11;

  const y =
    Math.max(
      -1,
      Math.min(1, normalizedY),
    ) * 7;

  layer.style.setProperty(
    "--ambient-shift-x",
    `${x.toFixed(2)}px`,
  );

  layer.style.setProperty(
    "--ambient-shift-y",
    `${y.toFixed(2)}px`,
  );
}

function queuePersonaAmbientPointer(
  event,
) {
  personaAmbientPointerX =
    event.clientX;

  personaAmbientPointerY =
    event.clientY;

  if (
    personaAmbientPointerFrame !== null
  ) {
    return;
  }

  personaAmbientPointerFrame =
    requestAnimationFrame(
      applyPersonaAmbientPointer,
    );
}

function syncPersonaAmbientVisibility() {
  document.body.classList.toggle(
    "ambient-paused",
    document.hidden,
  );

  if (
    document.hidden ||
    reducedMotionPreference.matches
  ) {
    resetPersonaAmbientPointer();
  }
}

window.addEventListener(
  "pointermove",
  queuePersonaAmbientPointer,
  {
    passive: true,
  },
);

window.addEventListener(
  "pointerleave",
  resetPersonaAmbientPointer,
);

document.addEventListener(
  "visibilitychange",
  syncPersonaAmbientVisibility,
);

reducedMotionPreference.addEventListener?.(
  "change",
  () => {
    resetPersonaAmbientPointer();
    syncPersonaAmbientVisibility();
  },
);

syncPersonaAmbientVisibility();

function applyAssistantPersona(
  modeValue,
  enabled = true,
) {
  const mode =
    String(modeValue ?? "assistant");

  const persona =
    personaForMode(mode);

  const workspace =
    $("#assistant-workspace");

  const portrait =
    $("#assistant-persona-portrait");

  const name =
    $("#assistant-persona-name");

  const role =
    $("#assistant-persona-role");

  const trigger =
    $("#assistant-persona-trigger");

  if (workspace) {
    workspace.dataset.persona =
      persona.key;
  }

  document.body.dataset.persona =
    persona.key;

  if (portrait) {
    portrait.src =
      persona.portrait;

    portrait.alt =
      persona.name;
  }

  if (name) {
    name.textContent =
      persona.name;
  }

  if (role) {
    role.textContent =
      persona.role;
  }

  if (trigger) {
    trigger.disabled =
      !enabled;

    trigger.title =
      enabled
        ? `Current companion: ${persona.name}. Click to switch.`
        : "Start or select a conversation first.";
  }

  document
    .querySelectorAll(
      "[data-persona-mode]",
    )
    .forEach((button) => {
      const active =
        button.dataset.personaMode ===
        mode;

      button.classList.toggle(
        "current",
        active,
      );

      button.setAttribute(
        "aria-checked",
        String(active),
      );
    });
}

function updateAssistantConversationHeader() {
  const book = selectedBookRecord();
  const conversation = activeConversationRecord();

  $("#assistant-conversation-label").textContent = book
    ? "Book conversation"
    : "Conversation";

  $("#assistant-conversation-title").textContent =
    conversation?.title ??
    (book ? book.title : "General Assistant chat");

  $("#new-chat-button").textContent = book
    ? "New book chat"
    : "New general chat";

  const sourceName = $("#assistant-source-name");

  if (sourceName) {
    sourceName.textContent = book
      ? book.title
      : "General";
  }
  const modeSelect =
    $("#assistant-mode");

  if (modeSelect) {
    const mode =
      conversation?.mode ?? "assistant";

    modeSelect.value = mode;
    modeSelect.disabled = !conversation;

    modeSelect.title =
      mode === "librarian"
        ? "Evidence-first research and retrieval"
        : mode === "explainer"
          ? "Clear explanations and examples"
          : mode === "teacher"
            ? "Evidence, explanation, and active teaching"
            : "General Emma assistant";
  }

  applyAssistantPersona(
    conversation?.mode ?? "assistant",
    Boolean(conversation),
  );

}

function assistantHistoryPath(bookId) {
  const params = new URLSearchParams({ limit: "50" });
  if (bookId !== null) params.set("bookId", String(bookId));
  return `/api/assistant/history?${params}`;
}

function conversationMessagesPath(conversationId) {
  return `/api/conversations/${conversationId}/messages?limit=50`;
}

function conversationMatchesBook(conversation, bookId) {
  const conversationBookId = conversation?.book_id ?? null;

  if (bookId === null) {
    return conversationBookId === null;
  }

  return Number(conversationBookId) === Number(bookId);
}

const CONVERSATION_SIDEBAR_KEY =
  "ayoub-os-conversation-sidebar-collapsed";
let conversationSearchTerm = "";
let showArchivedConversations = false;


function localDayNumber(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return Math.floor(
    new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
    ).getTime() /
      86400000,
  );
}

function conversationGroupLabel(conversation) {
  const value =
    conversation.updated_at ??
    conversation.created_at;

  const day = localDayNumber(value);
  const today = localDayNumber(new Date());

  if (day === null || today === null) return "Older";

  const difference = today - day;

  if (difference <= 0) return "Today";
  if (difference === 1) return "Yesterday";
  if (difference <= 7) return "Previous 7 Days";

  return "Older";
}

function conversationRowHtml(conversation) {
  const active =
    Number(conversation.id) ===
    Number(activeConversationId);

  const title =
    conversation.title?.trim() ||
    "Untitled chat";

  const scope =
    conversationScopeName(conversation);

  const mode =
    String(
      conversation.mode ?? "assistant",
    );

  const modeName =
    personaForMode(
      conversation.mode ?? "assistant",
    ).name;

  const pinned =
    Boolean(Number(conversation.pinned));

  const archived =
    Boolean(Number(conversation.archived));



  return `<div
    class="conversation-row-shell${active ? " active" : ""}"
    data-conversation-shell="${conversation.id}"
  >
    <button
      class="conversation-row${active ? " active" : ""}"
      type="button"
      data-conversation-id="${conversation.id}"
      aria-current="${active ? "true" : "false"}"
    >
      <span class="conversation-row-title" dir="auto">${escapeHtml(
        `${pinned ? "[Pinned] " : ""}${title}`,
      )}</span>

      <span class="conversation-row-meta" dir="auto">${escapeHtml(
        `${scope} | ${modeName}`,
      )}</span>
    </button>

    <div class="conversation-actions">
      <button
        class="conversation-actions-toggle"
        type="button"
        data-conversation-menu="${conversation.id}"
        aria-label="Conversation actions"
      >...</button>

      <div
        class="conversation-action-menu"
        data-conversation-action-menu="${conversation.id}"
        hidden
      >
        <button
          type="button"
          data-conversation-rename="${conversation.id}"
        >Rename</button>

        <button
          type="button"
          data-conversation-pin="${conversation.id}"
        >${pinned ? "Unpin" : "Pin"}</button>

        <button
          type="button"
          data-conversation-archive="${conversation.id}"
        >${archived ? "Restore" : "Archive"}</button>

        <button
          type="button"
          data-conversation-export="${conversation.id}"
        >Export .md</button>

        <button
          class="conversation-danger-action"
          type="button"
          data-conversation-delete="${conversation.id}"
        >Delete</button>
      </div>
    </div>
  </div>`;
}

function renderConversationSidebar() {
  const list =
    $("#conversation-list");

  if (!list) return;

  const search =
    conversationSearchTerm
      .trim()
      .toLowerCase();

  const archivedCount =
    state.conversations.filter(
      (conversation) =>
        Boolean(
          Number(conversation.archived),
        ),
    ).length;

  const archiveToggle =
    $("#conversation-archive-toggle");

  if (archiveToggle) {
    archiveToggle.textContent =
      showArchivedConversations
        ? "Back to chats"
        : `Archived (${archivedCount})`;

    archiveToggle.setAttribute(
      "aria-pressed",
      String(showArchivedConversations),
    );
  }

  const conversations =
    state.conversations.filter(
      (conversation) => {
        const archived =
          Boolean(
            Number(
              conversation.archived,
            ),
          );

        if (
          archived !==
          showArchivedConversations
        ) {
          return false;
        }

        if (!search) return true;

        const haystack = [
          conversation.title,
          conversationScopeName(
            conversation,
          ),
          conversation.mode,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return haystack.includes(search);
      },
    );

  if (!conversations.length) {
    list.innerHTML = `
      <p class="conversation-empty">
        ${
          search
            ? "No chats match this search."
            : showArchivedConversations
              ? "No archived chats."
              : "No saved chats yet."
        }
      </p>
    `;

    return;
  }

  const labels =
    showArchivedConversations
      ? [
          "Today",
          "Yesterday",
          "Previous 7 Days",
          "Older",
        ]
      : [
          "Pinned",
          "Today",
          "Yesterday",
          "Previous 7 Days",
          "Older",
        ];

  const groups =
    new Map(
      labels.map(
        (label) => [label, []],
      ),
    );

  for (const conversation of conversations) {
    const label =
      !showArchivedConversations &&
      Boolean(
        Number(conversation.pinned),
      )
        ? "Pinned"
        : conversationGroupLabel(
            conversation,
          );

    groups
      .get(label)
      .push(conversation);
  }

  list.innerHTML = labels
    .filter(
      (label) =>
        groups.get(label).length,
    )
    .map(
      (label) => `
        <section class="conversation-group">
          <h3>${label}</h3>

          <div class="conversation-group-list">
            ${groups
              .get(label)
              .map(conversationRowHtml)
              .join("")}
          </div>
        </section>
      `,
    )
    .join("");
}

function conversationSidebarIsCollapsed() {
  return (
    localStorage.getItem(CONVERSATION_SIDEBAR_KEY) ===
    "true"
  );
}

function applyConversationSidebarState() {
  const workspace = $("#assistant-workspace");
  const toggle = $("#conversation-sidebar-toggle");

  if (!workspace || !toggle) return;

  const collapsed = conversationSidebarIsCollapsed();

  workspace.classList.toggle(
    "sidebar-collapsed",
    collapsed,
  );

  toggle.setAttribute(
    "aria-expanded",
    String(!collapsed),
  );

  toggle.textContent = collapsed ? "?" : "?";

  toggle.title = collapsed
    ? "Show saved chats"
    : "Collapse saved chats";
}

function toggleConversationSidebar() {
  localStorage.setItem(
    CONVERSATION_SIDEBAR_KEY,
    String(!conversationSidebarIsCollapsed()),
  );

  applyConversationSidebarState();
}

function conversationById(idValue) {
  const id = Number(idValue);

  if (!Number.isInteger(id)) {
    return null;
  }

  return (
    state.conversations.find(
      (conversation) =>
        Number(conversation.id) === id,
    ) ?? null
  );
}

function closeConversationActionMenus(
  exceptId = null,
) {
  document
    .querySelectorAll(
      "[data-conversation-action-menu]",
    )
    .forEach((menu) => {
      if (
        exceptId !== null &&
        String(
          menu.dataset
            .conversationActionMenu,
        ) === String(exceptId)
      ) {
        return;
      }

      menu.hidden = true;
    });
}

function requestConversationDeleteTitle(
  title,
) {
  return new Promise((resolve) => {
    const overlay =
      document.createElement("div");

    overlay.className =
      "conversation-delete-overlay";

    overlay.setAttribute(
      "role",
      "presentation",
    );

    const dialog =
      document.createElement("section");

    dialog.className =
      "conversation-delete-dialog";

    dialog.setAttribute(
      "role",
      "dialog",
    );

    dialog.setAttribute(
      "aria-modal",
      "true",
    );

    dialog.setAttribute(
      "aria-labelledby",
      "conversation-delete-title",
    );

    const heading =
      document.createElement("h2");

    heading.id =
      "conversation-delete-title";

    heading.textContent =
      "Delete this chat?";

    const warning =
      document.createElement("p");

    warning.className =
      "conversation-delete-warning";

    warning.textContent =
      "This permanently deletes this chat and its saved messages.";

    const instruction =
      document.createElement("p");

    instruction.className =
      "conversation-delete-instruction";

    instruction.append(
      "Type the exact chat title to confirm:",
    );

    const titleBox =
      document.createElement("strong");

    titleBox.className =
      "conversation-delete-target";

    titleBox.dir = "auto";
    titleBox.textContent = title;

    const input =
      document.createElement("input");

    input.className =
      "conversation-delete-input";

    input.type = "text";

    input.autocomplete = "off";
    input.spellcheck = false;

    input.setAttribute(
      "aria-label",
      "Exact chat title",
    );

    const actions =
      document.createElement("div");

    actions.className =
      "conversation-delete-actions";

    const cancel =
      document.createElement("button");

    cancel.type = "button";
    cancel.className = "ghost";
    cancel.textContent = "Cancel";

    const confirm =
      document.createElement("button");

    confirm.type = "button";

    confirm.className =
      "conversation-delete-confirm";

    confirm.textContent =
      "Delete permanently";

    confirm.disabled = true;

    actions.append(
      cancel,
      confirm,
    );

    dialog.append(
      heading,
      warning,
      instruction,
      titleBox,
      input,
      actions,
    );

    overlay.append(dialog);
    document.body.append(overlay);

    let finished = false;

    const finish = (value) => {
      if (finished) return;

      finished = true;

      document.removeEventListener(
        "keydown",
        onKeyDown,
        true,
      );

      overlay.remove();
      resolve(value);
    };

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
    };

    input.addEventListener(
      "input",
      () => {
        confirm.disabled =
          input.value !== title;
      },
    );

    input.addEventListener(
      "keydown",
      (event) => {
        if (
          event.key === "Enter" &&
          input.value === title
        ) {
          event.preventDefault();
          finish(input.value);
        }
      },
    );

    cancel.addEventListener(
      "click",
      () => finish(null),
    );

    confirm.addEventListener(
      "click",
      () => {
        if (input.value === title) {
          finish(input.value);
        }
      },
    );

    overlay.addEventListener(
      "click",
      (event) => {
        if (event.target === overlay) {
          finish(null);
        }
      },
    );

    document.addEventListener(
      "keydown",
      onKeyDown,
      true,
    );

    requestAnimationFrame(() => {
      input.focus();
    });
  });
}

async function updateConversationManagement(
  conversationId,
  body,
) {
  setAssistantSaveStatus(
    "saving",
  );

  try {
    const updated = await api(
      `/api/conversations/${conversationId}`,
      {
        method: "PATCH",
        body,
      },
    );

    replaceConversationState(updated);

    rememberStartupConversationMode(
      updated?.mode ?? mode,
    );

    if (
      typeof applyAssistantPersona ===
      "function"
    ) {
      applyAssistantPersona(
        updated?.mode ?? mode,
      );
    }


    renderConversationSidebar();
    updateAssistantConversationHeader();

    setAssistantSaveStatus(
      "saved",
    );

    return updated;
  } catch (error) {
    setAssistantSaveStatus(
      "error",
    );

    throw error;
  }
}

function requestConversationRenameTitle(
  currentTitle,
) {
  return new Promise((resolve) => {
    const overlay =
      document.createElement("div");

    overlay.className =
      "conversation-name-overlay";

    const dialog =
      document.createElement("section");

    dialog.className =
      "conversation-name-dialog";

    dialog.setAttribute(
      "role",
      "dialog",
    );

    dialog.setAttribute(
      "aria-modal",
      "true",
    );

    dialog.setAttribute(
      "aria-labelledby",
      "conversation-rename-title",
    );

    const heading =
      document.createElement("h2");

    heading.id =
      "conversation-rename-title";

    heading.textContent =
      "Rename chat";

    const description =
      document.createElement("p");

    description.className =
      "conversation-name-context";

    description.textContent =
      "Choose a new name for this conversation.";

    const field =
      document.createElement("label");

    field.className =
      "conversation-name-manual";

    field.textContent =
      "Chat title";

    const input =
      document.createElement("input");

    input.type = "text";
    input.maxLength = 160;
    input.autocomplete = "off";
    input.dir = "auto";

    input.value =
      String(currentTitle ?? "");

    field.append(input);

    const actions =
      document.createElement("div");

    actions.className =
      "conversation-name-actions";

    const cancel =
      document.createElement("button");

    cancel.type = "button";
    cancel.className = "ghost";
    cancel.textContent = "Cancel";

    const save =
      document.createElement("button");

    save.type = "button";
    save.textContent = "Save name";

    actions.append(
      cancel,
      save,
    );

    dialog.append(
      heading,
      description,
      field,
      actions,
    );

    overlay.append(dialog);
    document.body.append(overlay);

    let finished = false;

    const refresh = () => {
      save.disabled =
        !input.value.trim();
    };

    const finish = (value) => {
      if (finished) return;

      finished = true;

      document.removeEventListener(
        "keydown",
        onKeyDown,
        true,
      );

      overlay.remove();
      resolve(value);
    };

    const submit = () => {
      const value =
        input.value.trim();

      if (!value) {
        input.focus();
        return;
      }

      finish(value);
    };

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      }
    };

    input.addEventListener(
      "input",
      refresh,
    );

    input.addEventListener(
      "keydown",
      (event) => {
        if (
          event.key === "Enter" &&
          !event.isComposing
        ) {
          event.preventDefault();
          submit();
        }
      },
    );

    cancel.addEventListener(
      "click",
      () => finish(null),
    );

    save.addEventListener(
      "click",
      submit,
    );

    overlay.addEventListener(
      "click",
      (event) => {
        if (event.target === overlay) {
          finish(null);
        }
      },
    );

    document.addEventListener(
      "keydown",
      onKeyDown,
      true,
    );

    refresh();

    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  });
}

async function renameConversation(
  conversationId,
) {
  const conversation =
    conversationById(
      conversationId,
    );

  if (!conversation) {
    throw new Error(
      "Conversation not found.",
    );
  }

  const title =
    await requestConversationRenameTitle(
      conversation.title,
    );

  if (title === null) {
    return;
  }

  const cleanTitle =
    String(title).trim();

  if (!cleanTitle) {
    throw new Error(
      "Chat title cannot be empty.",
    );
  }

  const updated =
    await updateConversationManagement(
      conversationId,
      {
        title: cleanTitle,
      },
    );

  /*
   * A manual rename is authoritative.
   * Never let pending auto-naming overwrite it later.
   */
  setConversationCompanionAutoTitle(
    conversationId,
    false,
  );

  notify("Chat renamed.");

  return updated;
}

async function toggleConversationPinned(
  conversationId,
) {
  const conversation =
    conversationById(conversationId);

  if (!conversation) {
    throw new Error(
      "Conversation not found.",
    );
  }

  await updateConversationManagement(
    conversation.id,
    {
      pinned:
        !Boolean(
          Number(conversation.pinned),
        ),
    },
  );
}

async function activateConversationFallback(
  bookId,
) {
  activeConversationId = null;
  rememberActiveConversation(null);

  await refreshConversations();

  const available =
    state.conversations.filter(
      (conversation) =>
        !Number(
          conversation.archived,
        ),
    );

  const fallback =
    newestConversationForBook(
      available,
      bookId ?? null,
    );

  if (fallback) {
    await selectConversation(
      fallback.id,
    );

    return;
  }

  state.chatHistory = [];
  chatMessageInput.value = "";

  updateAssistantConversationHeader();
  renderConversationSidebar();
  renderChatHistory();
}

async function toggleConversationArchived(
  conversationId,
) {
  const conversation =
    conversationById(conversationId);

  if (!conversation) {
    throw new Error(
      "Conversation not found.",
    );
  }

  const archived =
    !Boolean(
      Number(conversation.archived),
    );

  const isActive =
    Number(conversation.id) ===
    Number(activeConversationId);

  if (isActive && archived) {
    await flushActiveConversationDraft();
  }

  const updated =
    await updateConversationManagement(
      conversation.id,
      { archived },
    );

  if (isActive && archived) {
    await activateConversationFallback(
      updated.book_id ?? null,
    );
  }
}

function safeConversationFilename(value) {
  const clean = String(
    value ?? "conversation",
  )
    .replace(
      /[^a-zA-Z0-9 _.-]+/g,
      "",
    )
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);

  return clean || "conversation";
}

function conversationExportMarkdown(
  exported,
) {
  const conversation =
    exported.conversation;

  const lines = [
    `# ${conversation.title}`,
    "",
    `- Mode: ${conversation.mode}`,
    `- Pinned: ${Boolean(Number(conversation.pinned))}`,
    `- Archived: ${Boolean(Number(conversation.archived))}`,
    `- Created: ${conversation.created_at}`,
    `- Updated: ${conversation.updated_at}`,
    "",
  ];

  for (const message of exported.messages) {
    lines.push(
      `## ${
        message.role === "user"
          ? "User"
          : "Emma"
      }`,
      "",
      String(message.content ?? ""),
      "",
    );
  }

  return lines.join("\n");
}

function downloadTextFile(
  filename,
  text,
  mimeType = "text/plain",
) {
  const blob = new Blob(
    [text],
    {
      type: `${mimeType};charset=utf-8`,
    },
  );

  const url =
    URL.createObjectURL(blob);

  const link =
    document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(
    () =>
      URL.revokeObjectURL(url),
    0,
  );
}

async function exportConversation(
  conversationId,
) {
  const exported = await api(
    `/api/conversations/${conversationId}/export`,
  );

  const filename =
    `${safeConversationFilename(
      exported.conversation.title,
    )}.md`;

  downloadTextFile(
    filename,
    conversationExportMarkdown(
      exported,
    ),
    "text/markdown",
  );
}

async function deleteConversationSafely(
  conversationId,
) {
  const conversation =
    conversationById(conversationId);

  if (!conversation) {
    throw new Error(
      "Conversation not found.",
    );
  }

  const confirmTitle =
    await requestConversationDeleteTitle(
      conversation.title,
    );

  if (confirmTitle === null) {
    return;
  }

  if (
    confirmTitle !== conversation.title
  ) {
    throw new Error(
      "Delete cancelled: the title did not match exactly.",
    );
  }

  const isActive =
    Number(conversation.id) ===
    Number(activeConversationId);

  if (isActive) {
    await flushActiveConversationDraft();
  }

  await api(
    `/api/conversations/${conversation.id}`,
    {
      method: "DELETE",
      body: { confirmTitle },
    },
  );

  if (isActive) {
    await activateConversationFallback(
      conversation.book_id ?? null,
    );
  } else {
    await refreshConversations();
  }
}

function automaticConversationTitle(
  message,
) {
  const clean = String(message ?? "")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) {
    return "New Chat";
  }

  if (clean.length <= 64) {
    return clean;
  }

  return `${clean.slice(0, 61).trim()}...`;
}

function conversationHasDefaultTitle(
  conversation,
) {
  const title =
    String(
      conversation?.title ?? "",
    );

  return (
    title === "New Chat" ||
    title.startsWith("New - ")
  );
}

async function maybeAutoTitleActiveConversation(
  message,
) {
  const conversation =
    activeConversationRecord();

  if (
    !conversation ||
    conversationNeedsCompanionAutoTitle(
      conversation.id,
    ) ||
    !conversationHasDefaultTitle(
      conversation,
    )
  ) {
    return null;
  }

  const title =
    conversationTitleFromMessage(
      message,
    );

  const updated =
    await api(
      `/api/conversations/${conversation.id}`,
      {
        method: "PATCH",
        body: {
          title,
        },
      },
    );

  replaceConversationState(
    updated,
  );

  updateAssistantConversationHeader();

  renderConversationSidebar();

  return updated;
}

async function refreshConversations() {
  const conversations = await api("/api/conversations");

  state.conversations = Array.isArray(conversations)
    ? conversations
    : [];

  renderConversationSidebar();
  updateAssistantConversationHeader();

  return state.conversations;
}

async function selectConversation(idValue) {
  const conversationId =
    Number(idValue);

  if (
    !Number.isInteger(conversationId) ||
    conversationId <= 0
  ) {
    throw new Error(
      "Invalid conversation.",
    );
  }

  if (activeConversationId !== null) {
    await flushActiveConversationDraft();
  }

  let conversation =
    state.conversations.find(
      (item) =>
        Number(item.id) === conversationId,
    ) ?? null;

  if (!conversation) {
    await refreshConversations();

    conversation =
      state.conversations.find(
        (item) =>
          Number(item.id) === conversationId,
      ) ?? null;
  }

  if (!conversation) {
    throw new Error(
      "That conversation is no longer available.",
    );
  }

  const bookId =
    conversation.book_id ?? null;

  activeConversationId =
    conversation.id;

  rememberStartupConversationMode(
    conversation.mode ??
    "assistant",
  );

  if (
    typeof applyAssistantPersona ===
    "function"
  ) {
    applyAssistantPersona(
      conversation.mode ??
      "assistant",
    );
  }


  rememberActiveConversation(
    conversation.id,
  );

  $("#assistant-book-context").value =
    bookId === null
      ? ""
      : String(bookId);

  if (bookId === null) {
    localStorage.removeItem(
      "ayoub-os-book-id",
    );
  } else {
    localStorage.setItem(
      "ayoub-os-book-id",
      String(bookId),
    );
  }

  applyConversationDraft(conversation);

  updateAssistantConversationHeader();
  renderConversationSidebar();

  await loadAssistantHistory(
    conversation.id,
  );
}

const ACTIVE_CONVERSATION_KEY =
  "ayoub-os-active-conversation-id";

let activeDraftSaveTimer = null;
let draftSaveQueue = Promise.resolve();
let draftSaveSequence = 0;
let latestDraftSaveSequence = 0;

function setAssistantSaveStatus(
  stateValue,
  message = null,
) {
  const element =
    $("#assistant-save-status");

  if (!element) return;

  const state =
    String(stateValue ?? "saved");

  const fallback =
    state === "saving"
      ? "Saving..."
      : state === "error"
        ? "Save failed"
        : "Saved locally";

  element.dataset.state = state;
  element.textContent =
    message ?? fallback;
}


function rememberActiveConversation(
  conversationId = activeConversationId,
) {
  if (
    conversationId === null ||
    conversationId === undefined
  ) {
    localStorage.removeItem(
      ACTIVE_CONVERSATION_KEY,
    );
    return;
  }

  localStorage.setItem(
    ACTIVE_CONVERSATION_KEY,
    String(conversationId),
  );
}

function replaceConversationState(updated) {
  const index = state.conversations.findIndex(
    (conversation) =>
      Number(conversation.id) ===
      Number(updated.id),
  );

  if (index === -1) {
    state.conversations.push(updated);
  } else {
    state.conversations[index] = updated;
  }
}

async function persistConversationDraft(
  conversationId,
  draft,
) {
  const id = Number(conversationId);

  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  const updated = await api(
    `/api/conversations/${id}`,
    {
      method: "PATCH",
      body: { draft },
    },
  );

  replaceConversationState(updated);

  return updated;
}

async function saveConversationDraft(
  conversationId,
  draft,
) {
  const id = Number(conversationId);

  if (!Number.isInteger(id) || id <= 0) {
    return Promise.resolve(null);
  }

  const sequence =
    ++draftSaveSequence;

  latestDraftSaveSequence =
    sequence;

  if (
    Number(activeConversationId) === id
  ) {
    setAssistantSaveStatus(
      "saving",
    );
  }

  const runSave = async () => {
    try {
      const updated =
        await persistConversationDraft(
          id,
          draft,
        );

      if (
        sequence ===
          latestDraftSaveSequence &&
        Number(activeConversationId) === id
      ) {
        setAssistantSaveStatus(
          "saved",
        );
      }

      return updated;
    } catch (error) {
      if (
        sequence ===
          latestDraftSaveSequence &&
        Number(activeConversationId) === id
      ) {
        setAssistantSaveStatus(
          "error",
        );
      }

      throw error;
    }
  };

  const pending =
    draftSaveQueue.then(
      runSave,
      runSave,
    );

  draftSaveQueue =
    pending.catch(() => null);

  return pending;
}

async function saveConversationMode(mode) {
  if (activeConversationId === null) {
    throw new Error(
      "Start or select a conversation before choosing a mode.",
    );
  }

  setAssistantSaveStatus(
    "saving",
  );

  try {
    const updated = await api(
      `/api/conversations/${activeConversationId}`,
      {
        method: "PATCH",
        body: { mode },
      },
    );

    replaceConversationState(updated);

    updateAssistantConversationHeader();
    renderConversationSidebar();

    setAssistantSaveStatus(
      "saved",
    );

    return updated;
  } catch (error) {
    setAssistantSaveStatus(
      "error",
    );

    throw error;
  }
}

async function flushActiveConversationDraft() {
  if (activeDraftSaveTimer !== null) {
    clearTimeout(activeDraftSaveTimer);
    activeDraftSaveTimer = null;
  }

  if (activeConversationId === null) {
    return null;
  }

  return saveConversationDraft(
    activeConversationId,
    chatMessageInput.value,
  );
}

function scheduleActiveConversationDraftSave() {
  if (activeDraftSaveTimer !== null) {
    clearTimeout(activeDraftSaveTimer);
  }

  if (activeConversationId === null) {
    return;
  }

  const conversationId =
    activeConversationId;

  const draft =
    chatMessageInput.value;

  activeDraftSaveTimer = setTimeout(
    async () => {
      activeDraftSaveTimer = null;

      try {
        await saveConversationDraft(
          conversationId,
          draft,
        );
      } catch (error) {
        notify(
          `Draft could not be saved: ${error.message}`,
          true,
        );
      }
    },
    350,
  );
}

function applyConversationDraft(conversation) {
  if (!conversation) {
    chatMessageInput.value = "";

    setAssistantSaveStatus(
      "saved",
    );

    return;
  }

  chatMessageInput.value =
    conversation.draft ?? "";

  setAssistantSaveStatus(
    "saved",
  );
}

const ASSISTANT_SOURCE_COLLAPSED_KEY =
  "ayoub-os-assistant-source-collapsed";

const ASSISTANT_COMPOSER_COLLAPSED_KEY =
  "ayoub-os-assistant-composer-collapsed";

const ASSISTANT_FOCUS_KEY =
  "ayoub-os-assistant-focus-mode";

function savedBoolean(key) {
  return localStorage.getItem(key) === "true";
}

function applyAssistantSourceState() {
  const shell = $("#assistant-top-shell");
  const toggle = $("#assistant-source-toggle");

  if (!shell || !toggle) return;

  const collapsed = savedBoolean(
    ASSISTANT_SOURCE_COLLAPSED_KEY,
  );

  shell.classList.toggle(
    "source-collapsed",
    collapsed,
  );

  toggle.setAttribute(
    "aria-expanded",
    String(!collapsed),
  );

  toggle.textContent = collapsed
    ? "Show source"
    : "Hide source";
}

function toggleAssistantSource() {
  localStorage.setItem(
    ASSISTANT_SOURCE_COLLAPSED_KEY,
    String(
      !savedBoolean(
        ASSISTANT_SOURCE_COLLAPSED_KEY,
      ),
    ),
  );

  applyAssistantSourceState();
}

function applyAssistantComposerState() {
  const shell = $("#assistant-composer-shell");
  const toggle = $("#assistant-composer-toggle");

  if (!shell || !toggle) return;

  const collapsed = savedBoolean(
    ASSISTANT_COMPOSER_COLLAPSED_KEY,
  );

  shell.classList.toggle(
    "composer-collapsed",
    collapsed,
  );

  toggle.setAttribute(
    "aria-expanded",
    String(!collapsed),
  );

  toggle.textContent = collapsed
    ? "Write a message"
    : "Minimize";
}

function setAssistantComposerCollapsed(collapsed) {
  localStorage.setItem(
    ASSISTANT_COMPOSER_COLLAPSED_KEY,
    String(Boolean(collapsed)),
  );

  applyAssistantComposerState();
}

function toggleAssistantComposer() {
  setAssistantComposerCollapsed(
    !savedBoolean(
      ASSISTANT_COMPOSER_COLLAPSED_KEY,
    ),
  );
}

function applyAssistantFocusMode() {
  const workspace = $("#assistant-workspace");
  const toggle = $("#assistant-focus-toggle");

  if (!workspace || !toggle) return;

  const enabled = savedBoolean(
    ASSISTANT_FOCUS_KEY,
  );

  workspace.classList.toggle(
    "focus-mode",
    enabled,
  );

  toggle.setAttribute(
    "aria-pressed",
    String(enabled),
  );

  toggle.textContent = enabled
    ? "Exit focus"
    : "Focus";
}

function toggleAssistantFocusMode() {
  localStorage.setItem(
    ASSISTANT_FOCUS_KEY,
    String(!savedBoolean(ASSISTANT_FOCUS_KEY)),
  );

  applyAssistantFocusMode();
}

function savedUserMessage(messageId) {
  const id = Number(messageId);

  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  return (
    state.chatHistory.find(
      (message) =>
        Number(message.id) === id &&
        message.role === "user",
    ) ?? null
  );
}

function closeMessageMenus(exceptId = null) {
  document
    .querySelectorAll("[data-message-menu-panel]")
    .forEach((panel) => {
      if (
        exceptId !== null &&
        String(panel.dataset.messageMenuPanel) ===
          String(exceptId)
      ) {
        return;
      }

      panel.hidden = true;
    });
}

function userMessageHtml(message) {
  const id = Number(message.id);

  if (!Number.isInteger(id) || id <= 0) {
    return `<div class="message user" dir="auto">${escapeHtml(
      message.content,
    )}</div>`;
  }

  return `<div class="message-row user-message-row">
    <div class="message user" dir="auto">${escapeHtml(
      message.content,
    )}</div>
    <div class="message-menu-shell">
      <button
        class="message-menu-button"
        type="button"
        data-message-menu-button="${id}"
        aria-label="Message options"
        aria-haspopup="menu"
      >?</button>

      <div
        class="message-menu"
        role="menu"
        data-message-menu-panel="${id}"
        hidden
      >
        <button
          type="button"
          role="menuitem"
          data-message-resend="${id}"
        >
          Resend
        </button>

        <button
          type="button"
          role="menuitem"
          data-message-edit="${id}"
        >
          Edit &amp; resend
        </button>
      </div>
    </div>
  </div>`;
}

async function resendSavedMessage(messageId) {
  if (assistantRequestController.pending) {
    notify(
      "Emma is already answering another message.",
      true,
    );
    return;
  }

  const message = savedUserMessage(messageId);

  if (!message) {
    throw new Error(
      "That saved message is no longer available.",
    );
  }

  if (activeConversationId === null) {
    throw new Error(
      "No active conversation is selected.",
    );
  }

  const conversation = activeConversationRecord();

  await assistantRequestController.submit({
    message: message.content,
    bookId: conversation?.book_id ?? null,
    conversationId: activeConversationId,
    scope: `conversation:${activeConversationId}`,
  });
}

function editSavedMessage(messageId) {
  const message = savedUserMessage(messageId);

  if (!message) {
    throw new Error(
      "That saved message is no longer available.",
    );
  }

  setAssistantComposerCollapsed(false);

  chatMessageInput.value = message.content;
  chatMessageInput.focus();

  const length = chatMessageInput.value.length;

  chatMessageInput.setSelectionRange(
    length,
    length,
  );

  notify(
    "Edit the message, then send it again.",
  );
}

function newestConversationForBook(conversations, bookId) {
  return [...conversations]
    .filter((conversation) =>
      conversationMatchesBook(conversation, bookId),
    )
    .sort((left, right) => {
      const leftTime =
        new Date(left.updated_at ?? left.created_at ?? 0).getTime() || 0;
      const rightTime =
        new Date(right.updated_at ?? right.created_at ?? 0).getTime() || 0;

      return rightTime - leftTime || Number(right.id) - Number(left.id);
    })[0] ?? null;
}

async function loadAssistantHistory(
  conversationId = activeConversationId,
) {
  if (conversationId === null) {
    if (activeConversationId === null) {
      state.chatHistory = [];
      renderChatHistory();
    }
    return [];
  }

  const history = await api(
    conversationMessagesPath(conversationId),
  );

  if (Number(conversationId) === Number(activeConversationId)) {
    state.chatHistory = [...history];
    renderChatHistory();
  }

  return history;
}

const COMPANION_AUTO_TITLE_KEY =
  "ayoub-os-companion-auto-title-conversations";

function companionNameForMode(
  modeValue,
) {
  const names = {
    assistant: "Emma",
    librarian: "Fujioka",
    teacher: "Isshin",
    practice: "Hanbei",
    planner: "Kuro",
    challenge: "Tengu",
    explainer: "Sculptor",
  };

  return (
    names[
      String(
        modeValue ??
        "assistant",
      )
    ] ??
    "Emma"
  );
}

function companionAutoTitleIds() {
  try {
    const parsed =
      JSON.parse(
        localStorage.getItem(
          COMPANION_AUTO_TITLE_KEY,
        ) ?? "[]",
      );

    return new Set(
      Array.isArray(parsed)
        ? parsed
            .map(Number)
            .filter(
              (id) =>
                Number.isInteger(id) &&
                id > 0,
            )
        : [],
    );
  } catch {
    return new Set();
  }
}

function setConversationCompanionAutoTitle(
  idValue,
  enabled,
) {
  const id =
    Number(idValue);

  if (
    !Number.isInteger(id) ||
    id <= 0
  ) {
    return;
  }

  const ids =
    companionAutoTitleIds();

  if (enabled) {
    ids.add(id);
  } else {
    ids.delete(id);
  }

  localStorage.setItem(
    COMPANION_AUTO_TITLE_KEY,
    JSON.stringify(
      [...ids],
    ),
  );
}

function conversationNeedsCompanionAutoTitle(
  idValue,
) {
  return (
    companionAutoTitleIds()
      .has(Number(idValue))
  );
}

function requestNewConversationName(
  bookId = selectedBookId(),
) {
  return new Promise(
    (resolve) => {
      const book =
        bookId === null
          ? null
          : (
              state.books.find(
                (item) =>
                  Number(item.id) ===
                  Number(bookId),
              ) ?? null
            );

      const currentMode =
        activeConversationRecord()
          ?.mode ??
        "assistant";

      const companionName =
        companionNameForMode(
          currentMode,
        );

      const overlay =
        document.createElement(
          "div",
        );

      overlay.className =
        "conversation-name-overlay";

      const dialog =
        document.createElement(
          "section",
        );

      dialog.className =
        "conversation-name-dialog";

      dialog.setAttribute(
        "role",
        "dialog",
      );

      dialog.setAttribute(
        "aria-modal",
        "true",
      );

      dialog.setAttribute(
        "aria-labelledby",
        "conversation-name-title",
      );

      const heading =
        document.createElement(
          "h2",
        );

      heading.id =
        "conversation-name-title";

      heading.textContent =
        "How should this chat be named?";

      const context =
        document.createElement(
          "p",
        );

      context.className =
        "conversation-name-context";

      context.textContent =
        book
          ? `Study source: ${book.title}`
          : "General conversation";

      const choices =
        document.createElement(
          "div",
        );

      choices.className =
        "conversation-name-choices";

      const automatic =
        document.createElement(
          "button",
        );

      automatic.type =
        "button";

      automatic.className =
        "conversation-name-choice current";

      const automaticTitle =
        document.createElement(
          "strong",
        );

      automaticTitle.textContent =
        `Let ${companionName} name it`;

      const automaticNote =
        document.createElement(
          "small",
        );

      automaticNote.textContent =
        `${companionName} will name it from the subject after the first meaningful exchange.`;

      automatic.append(
        automaticTitle,
        automaticNote,
      );

      const manual =
        document.createElement(
          "button",
        );

      manual.type =
        "button";

      manual.className =
        "conversation-name-choice";

      const manualTitle =
        document.createElement(
          "strong",
        );

      manualTitle.textContent =
        "Name it myself";

      const manualNote =
        document.createElement(
          "small",
        );

      manualNote.textContent =
        "Choose the exact title now.";

      manual.append(
        manualTitle,
        manualNote,
      );

      choices.append(
        automatic,
        manual,
      );

      const field =
        document.createElement(
          "label",
        );

      field.className =
        "conversation-name-manual";

      field.hidden = true;

      field.textContent =
        "Chat title";

      const input =
        document.createElement(
          "input",
        );

      input.type = "text";
      input.maxLength = 160;
      input.autocomplete = "off";
      input.dir = "auto";

      input.placeholder =
        book
          ? `Example: ${book.title} - lesson topic`
          : "Example: Arabic grammar review";

      field.append(input);

      const actions =
        document.createElement(
          "div",
        );

      actions.className =
        "conversation-name-actions";

      const cancel =
        document.createElement(
          "button",
        );

      cancel.type =
        "button";

      cancel.className =
        "ghost";

      cancel.textContent =
        "Cancel";

      const create =
        document.createElement(
          "button",
        );

      create.type =
        "button";

      create.textContent =
        "Create chat";

      actions.append(
        cancel,
        create,
      );

      dialog.append(
        heading,
        context,
        choices,
        field,
        actions,
      );

      overlay.append(dialog);

      document.body.append(
        overlay,
      );

      let selectedMode =
        "auto";

      let finished =
        false;

      const refresh = () => {
        automatic.classList.toggle(
          "current",
          selectedMode === "auto",
        );

        manual.classList.toggle(
          "current",
          selectedMode === "manual",
        );

        field.hidden =
          selectedMode !== "manual";

        create.disabled =
          selectedMode === "manual" &&
          !input.value.trim();
      };

      const finish = (
        result,
      ) => {
        if (finished) {
          return;
        }

        finished = true;

        document.removeEventListener(
          "keydown",
          onKeyDown,
          true,
        );

        overlay.remove();

        resolve(result);
      };

      const choose = (
        mode,
      ) => {
        selectedMode =
          mode;

        refresh();

        if (
          mode === "manual"
        ) {
          requestAnimationFrame(
            () => input.focus(),
          );
        }
      };

      const submit = () => {
        if (
          selectedMode ===
          "manual"
        ) {
          const title =
            input.value.trim();

          if (!title) {
            input.focus();
            return;
          }

          finish({
            namingMode:
              "manual",
            title,
            conversationMode:
              currentMode,
          });

          return;
        }

        finish({
          namingMode:
            "auto",
          title: null,
          conversationMode:
            currentMode,
        });
      };

      const onKeyDown = (
        event,
      ) => {
        if (
          event.key ===
          "Escape"
        ) {
          event.preventDefault();
          finish(null);
        }
      };

      automatic.addEventListener(
        "click",
        () => choose("auto"),
      );

      manual.addEventListener(
        "click",
        () => choose("manual"),
      );

      input.addEventListener(
        "input",
        refresh,
      );

      input.addEventListener(
        "keydown",
        (event) => {
          if (
            event.key === "Enter" &&
            !event.isComposing
          ) {
            event.preventDefault();
            submit();
          }
        },
      );

      create.addEventListener(
        "click",
        submit,
      );

      cancel.addEventListener(
        "click",
        () => finish(null),
      );

      overlay.addEventListener(
        "click",
        (event) => {
          if (
            event.target ===
            overlay
          ) {
            finish(null);
          }
        },
      );

      document.addEventListener(
        "keydown",
        onKeyDown,
        true,
      );

      refresh();
    },
  );
}

async function createConversationWithNamingChoice(
  bookId = selectedBookId(),
  createConversation = null,
) {
  const choice =
    await requestNewConversationName(
      bookId,
    );

  if (!choice) {
    return null;
  }

  const book =
    bookId === null
      ? null
      : state.books.find(
          (item) =>
            Number(item.id) ===
            Number(bookId),
        ) ?? null;

  const createDefaultConversation =
    async (namingChoice) =>
      api("/api/conversations", {
        method: "POST",
        body: {
          title:
            String(
              namingChoice.title ?? "",
            ).trim() ||
            (
              book
                ? `New - ${book.title}`
                : "New Chat"
            ),
          bookId,
          mode:
            namingChoice.conversationMode,
        },
      });

  const factory =
    typeof createConversation === "function"
      ? createConversation
      : createDefaultConversation;

  const conversation =
    await factory(choice);

  if (!conversation) {
    throw new Error(
      "The conversation could not be created.",
    );
  }

  setConversationCompanionAutoTitle(
    conversation.id,
    choice.namingMode === "auto",
  );

  return conversation;
}

async function applyCompanionConversationTitle(
  request,
  answer,
) {
  const conversationId =
    Number(
      request?.conversationId,
    );

  if (
    !Number.isInteger(
      conversationId,
    ) ||
    !conversationNeedsCompanionAutoTitle(
      conversationId,
    )
  ) {
    return null;
  }

  const conversation =
    state.conversations.find(
      (item) =>
        Number(item.id) ===
        conversationId,
    ) ?? null;

  if (
    conversation &&
    !conversationHasDefaultTitle(
      conversation,
    )
  ) {
    setConversationCompanionAutoTitle(
      conversationId,
      false,
    );

    return null;
  }

  const suggestion =
    await api(
      "/api/assistant/title",
      {
        method: "POST",
        body: {
          conversationId,
          message:
            request.message,
          assistantAnswer:
            String(
              answer?.answer ??
              answer?.message ??
              "",
            ),
        },
      },
    );

  const title =
    String(
      suggestion?.title ?? "",
    ).trim();

  if (!title) {
    return null;
  }

  const updated =
    await api(
      `/api/conversations/${conversationId}`,
      {
        method: "PATCH",
        body: {
          title,
        },
      },
    );

  setConversationCompanionAutoTitle(
    conversationId,
    false,
  );

  replaceConversationState(
    updated,
  );

  renderConversationSidebar();

  updateAssistantConversationHeader();

  return updated;
}

async function createConversationForBook(
  bookId = selectedBookId(),
  options = {},
) {
  const book =
    bookId === null
      ? null
      : state.books.find(
          (item) =>
            Number(item.id) ===
            Number(bookId),
        ) ?? null;

  const requestedTitle =
    String(
      options.title ?? "",
    ).trim();

  const conversationMode =
    options.mode ??
    activeConversationRecord()?.mode ??
    "assistant";

  return api(
    "/api/conversations",
    {
      method: "POST",
      body: {
        title:
          requestedTitle ||
          (
            book
              ? `New - ${book.title}`
              : "New Chat"
          ),
        bookId,
        mode:
          conversationMode,
      },
    },
  );
}

async function restoreAssistantConversation() {
  const conversations =
    await refreshConversations();

  const savedId =
    Number(
      localStorage.getItem(
        ACTIVE_CONVERSATION_KEY,
      ),
    );

  const savedConversation =
    Number.isInteger(savedId) &&
    savedId > 0
      ? conversations.find(
          (conversation) =>
            Number(conversation.id) ===
            savedId,
        ) ?? null
      : null;

  if (savedConversation) {
    await selectConversation(
      savedConversation.id,
    );

    return;
  }

  localStorage.removeItem(
    ACTIVE_CONVERSATION_KEY,
  );

  const fallback =
    newestConversationForBook(
      conversations,
      selectedBookId(),
    );

  if (fallback) {
    await selectConversation(
      fallback.id,
    );

    return;
  }

  activeConversationId = null;

  rememberActiveConversation(null);

  state.chatHistory = [];
  chatMessageInput.value = "";

  updateAssistantConversationHeader();
  renderConversationSidebar();
  renderChatHistory();
}

async function selectAssistantBook(bookIdValue) {
  await flushActiveConversationDraft();

  const requestedId =
    Number(bookIdValue);

  const book = state.books.find(
    (item) =>
      Number(item.id) === requestedId &&
      requestedId > 0,
  );

  const bookId =
    book?.id ?? null;

  $("#assistant-book-context").value =
    bookId === null
      ? ""
      : String(bookId);

  if (bookId === null) {
    localStorage.removeItem(
      "ayoub-os-book-id",
    );
  } else {
    localStorage.setItem(
      "ayoub-os-book-id",
      String(bookId),
    );
  }

  const conversations =
    await refreshConversations();

  const conversation =
    newestConversationForBook(
      conversations,
      bookId,
    );

  if (!conversation) {
    activeConversationId = null;

    rememberActiveConversation(null);

    state.chatHistory = [];
    chatMessageInput.value = "";

    updateAssistantConversationHeader();
    renderConversationSidebar();
    renderChatHistory();

    return;
  }

  await selectConversation(
    conversation.id,
  );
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
            ? userMessageHtml(message)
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
    await restoreAssistantConversation();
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

  document.body.classList.toggle(
    "assistant-page-active",
    page === "assistant",
  );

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
  const conversationToggle = event.target.closest(
    "#conversation-sidebar-toggle",
  );

  if (conversationToggle) {
    toggleConversationSidebar();
    return;
  }

  const conversationMenuButton =
    event.target.closest(
      "[data-conversation-menu]",
    );

  if (conversationMenuButton) {
    const id =
      conversationMenuButton.dataset
        .conversationMenu;

    const menu = document.querySelector(
      `[data-conversation-action-menu="${id}"]`,
    );

    if (!menu) return;

    const shouldOpen =
      menu.hidden;

    closeConversationActionMenus();

    menu.hidden = !shouldOpen;

    return;
  }

  const renameConversationButton =
    event.target.closest(
      "[data-conversation-rename]",
    );

  const pinConversationButton =
    event.target.closest(
      "[data-conversation-pin]",
    );

  const archiveConversationButton =
    event.target.closest(
      "[data-conversation-archive]",
    );

  const exportConversationButton =
    event.target.closest(
      "[data-conversation-export]",
    );

  const deleteConversationButton =
    event.target.closest(
      "[data-conversation-delete]",
    );

  if (renameConversationButton) {
    closeConversationActionMenus();

    try {
      await renameConversation(
        renameConversationButton.dataset
          .conversationRename,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (pinConversationButton) {
    closeConversationActionMenus();

    try {
      await toggleConversationPinned(
        pinConversationButton.dataset
          .conversationPin,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (archiveConversationButton) {
    closeConversationActionMenus();

    try {
      await toggleConversationArchived(
        archiveConversationButton.dataset
          .conversationArchive,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (exportConversationButton) {
    closeConversationActionMenus();

    try {
      await exportConversation(
        exportConversationButton.dataset
          .conversationExport,
      );

      notify(
        "Conversation exported locally.",
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (deleteConversationButton) {
    closeConversationActionMenus();

    try {
      await deleteConversationSafely(
        deleteConversationButton.dataset
          .conversationDelete,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (
    !event.target.closest(
      ".conversation-actions",
    )
  ) {
    closeConversationActionMenus();
  }

  const conversationButton = event.target.closest(
    "[data-conversation-id]",
  );

  if (conversationButton) {
    try {
      await selectConversation(
        conversationButton.dataset.conversationId
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  const sourceToggle = event.target.closest(
    "#assistant-source-toggle",
  );

  if (sourceToggle) {
    toggleAssistantSource();
    return;
  }

  const composerToggle = event.target.closest(
    "#assistant-composer-toggle",
  );

  if (composerToggle) {
    toggleAssistantComposer();
    return;
  }

  const focusToggle = event.target.closest(
    "#assistant-focus-toggle",
  );

  if (focusToggle) {
    toggleAssistantFocusMode();
    return;
  }

  const messageMenuButton = event.target.closest(
    "[data-message-menu-button]",
  );

  if (messageMenuButton) {
    const id =
      messageMenuButton.dataset.messageMenuButton;

    const panel = document.querySelector(
      `[data-message-menu-panel="${id}"]`,
    );

    if (!panel) return;

    const shouldOpen = panel.hidden;

    closeMessageMenus();

    panel.hidden = !shouldOpen;

    return;
  }

  const resendButton = event.target.closest(
    "[data-message-resend]",
  );

  if (resendButton) {
    closeMessageMenus();

    try {
      await resendSavedMessage(
        resendButton.dataset.messageResend,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  const editButton = event.target.closest(
    "[data-message-edit]",
  );

  if (editButton) {
    closeMessageMenus();

    try {
      editSavedMessage(
        editButton.dataset.messageEdit,
      );
    } catch (error) {
      notify(error.message, true);
    }

    return;
  }

  if (!event.target.closest(".message-menu-shell")) {
    closeMessageMenus();
  }

  const dialogButton = event.target.closest("[data-dialog]");
  if (dialogButton) $("#" + dialogButton.dataset.dialog).showModal();
  const taskToggle = event.target.closest("[data-task-toggle]");
  const taskDelete = event.target.closest("[data-task-delete]");
  const goalToggle = event.target.closest("[data-goal-toggle]");
  const habitCheck = event.target.closest("[data-habit-check]");
  const memoryApprove = event.target.closest("[data-memory-approve]");
  const memoryDelete = event.target.closest("[data-memory-delete]");
  const newChat = event.target.closest("[data-new-chat]");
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
      await flushActiveConversationDraft();

      const book =
        selectedBookRecord();

      const bookId =
        selectedBookId();

      const conversation =
        await createConversationWithNamingChoice(
          bookId,
          async (namingChoice) =>
            api("/api/conversations", {
              method: "POST",
              body: {
                title:
                  String(
                    namingChoice.title ?? "",
                  ).trim() ||
                  (
                    book
                      ? `New - ${book.title}`
                      : "New Chat"
                  ),
                bookId,
                mode:
                  namingChoice.conversationMode,
              },
            }),
        );

      if (!conversation) {
        return;
      }

      activeConversationId =
        conversation.id;

      rememberActiveConversation(
        conversation.id,
      );

      state.chatHistory = [];
      chatMessageInput.value = "";

      await refreshConversations();

      updateAssistantConversationHeader();
      renderConversationSidebar();
      renderChatHistory();

      notify(
        book
          ? "New book chat started. Previous chats were kept."
          : "New general chat started. Previous chats were kept.",
      );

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

document.addEventListener(
  "visibilitychange",
  () => {
    if (
      document.visibilityState === "hidden" &&
      activeConversationId !== null
    ) {
      flushActiveConversationDraft()
        .catch((error) => {
          setAssistantSaveStatus(
            "error",
          );

          console.error(
            "Draft save failed while backgrounding.",
            error,
          );
        });
    }
  },
);

$("#conversation-search").addEventListener(
  "input",
  (event) => {
    conversationSearchTerm =
      event.target.value
        .trim()
        .toLowerCase();

    renderConversationSidebar();
  },
);

$("#conversation-archive-toggle").addEventListener(
  "click",
  () => {
    showArchivedConversations =
      !showArchivedConversations;

    closeConversationActionMenus();
    renderConversationSidebar();
  },
);

$("#assistant-persona-trigger").addEventListener(
  "click",
  (event) => {
    event.stopPropagation();

    const picker =
      $("#assistant-persona-picker");

    setPersonaPickerOpen(
      Boolean(picker?.hidden),
    );
  },
);

$("#assistant-persona-picker").addEventListener(
  "click",
  async (event) => {
    const button =
      event.target.closest(
        "[data-persona-mode]",
      );

    if (!button) return;

    const previous =
      activeConversationRecord()?.mode ??
      "assistant";

    setPersonaPickerOpen(false);

    try {
      const updated =
        await saveConversationMode(
          button.dataset.personaMode,
        );

      const persona =
        personaForMode(
          updated.mode,
        );

      notify(
        `${persona.name} is now active for this conversation.`,
      );
    } catch (error) {
      applyAssistantPersona(
        previous,
        true,
      );

      notify(
        error.message,
        true,
      );
    }
  },
);

document.addEventListener(
  "click",
  (event) => {
    if (
      !event.target.closest(
        ".persona-control",
      )
    ) {
      setPersonaPickerOpen(false);
    }
  },
);

$("#assistant-mode").addEventListener(
  "change",
  async (event) => {
    const previous =
      activeConversationRecord()?.mode ??
      "assistant";

    try {
      const updated =
        await saveConversationMode(
          event.target.value,
        );

      notify(
        `Conversation mode: ${
          updated.mode.charAt(0).toUpperCase() +
          updated.mode.slice(1)
        }.`,
      );
    } catch (error) {
      event.target.value = previous;
      notify(error.message, true);
    }
  },
);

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
chatMessageInput.addEventListener(
  "input",
  scheduleActiveConversationDraftSave,
);

// UX1_ENTER_TO_SEND
// Enter sends.
// Shift+Enter keeps a newline.
// IME composition never accidentally submits.
chatMessageInput.addEventListener(
  "keydown",
  (event) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }

    event.preventDefault();

    if (
      !chatMessageInput.value.trim() ||
      assistantRequestController.pending
    ) {
      return;
    }

    chatForm.requestSubmit(
      chatSubmitButton,
    );
  },
);

const assistantRequestController = createAssistantRequestController({
  send: ({ message, bookId, conversationId }) =>
    api("/api/assistant/chat", {
      method: "POST",
      body: { message, bookId, conversationId },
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

    const stillActive =
      Number(request.conversationId) ===
      Number(activeConversationId);

    if (stillActive) {
      view.chat.insertAdjacentHTML(
        "beforeend",
        assistantMessageHtml(answer, answer),
      );
    }

    try {
      if (stillActive) {
        await saveConversationDraft(
          request.conversationId,
          "",
        );

        chatMessageInput.value = "";

        await loadAssistantHistory(
          request.conversationId,
        );

        await refreshConversations();
      }
    } catch {
      notify(
        "The answer arrived, but chat history could not be refreshed.",
        true,
      );
    }

    try {
      await applyCompanionConversationTitle(
        request,
        answer,
      );
    } catch (error) {
      console.warn(
        "Automatic chat naming failed:",
        error,
      );
    }

    if (answer.actions?.length) {
      notify(answer.actions.join(" "));
      await loadAll();
    }
  },
  onFailure: (message, view, request) => {
    view.user.remove();

    const stillActive =
      Number(request.conversationId) ===
      Number(activeConversationId);

    if (stillActive) {
      view.thinking.className =
        "message assistant request-error";
      view.thinking.removeAttribute("role");
      view.thinking.textContent = message;

      chatMessageInput.value =
        request.message;
    } else {
      view.thinking.remove();
    }
  },
});

chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const message = chatMessageInput.value.trim();

  if (!message || assistantRequestController.pending) {
    return;
  }

  const bookId = selectedBookId();

  if (activeConversationId === null) {
    try {
      const conversation =
        await createConversationWithNamingChoice(
          bookId,
        );

      if (!conversation) {
        return;
      }

      activeConversationId =
        conversation.id;

      rememberActiveConversation(
        conversation.id,
      );

      state.chatHistory = [];

      await refreshConversations();

      updateAssistantConversationHeader();
      renderConversationSidebar();
      renderChatHistory();
    } catch (error) {
      notify(error.message, true);
      return;
    }
  }

  try {
    await maybeAutoTitleActiveConversation(
      message
    );
  } catch (error) {
    notify(
      `Chat title could not be updated: ${error.message}`,
      true,
    );
  }

  await flushActiveConversationDraft();

  await assistantRequestController.submit({
    message,
    bookId,
    conversationId: activeConversationId,
    scope: `conversation:${activeConversationId}`,
  });

  $("#chat").scrollTop = $("#chat").scrollHeight;
});

$("#today-label").textContent = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
}).format(new Date());


// ==========================================================
// E13_15_10_STARTUP_PERSONA_HINT
//
// This cache is NOT authoritative.
//
// SQLite conversation.mode remains the source of truth.
// This only prevents the default Emma theme from flashing
// while the saved conversation is loading from the backend.
// ==========================================================

const JUYODO_STARTUP_MODE_KEY =
  "juyodo.startupConversationMode";

function rememberStartupConversationMode(
  modeValue,
) {
  const mode =
    String(
      modeValue ?? "assistant",
    );

  localStorage.setItem(
    JUYODO_STARTUP_MODE_KEY,
    mode,
  );
}

function applyStartupConversationModeHint() {

  const mode =
    localStorage.getItem(
      JUYODO_STARTUP_MODE_KEY,
    );

  if (!mode) {
    return;
  }

  if (
    typeof applyAssistantPersona ===
    "function"
  ) {
    applyAssistantPersona(
      mode,
    );
  }
}

initializePersonalization();

/*
  Paint the last confirmed conversation persona immediately.
  The backend will reconcile it moments later.
*/
applyStartupConversationModeHint();

applyConversationSidebarState();
applyAssistantSourceState();
applyAssistantComposerState();
applyAssistantFocusMode();
showPage(location.hash.slice(1));
loadAll();


// ==========================================================
// E13_6_PERSONA_BODY_SYNC
//
// The workspace is the authoritative active companion.
// Keep document.body synchronized even if future UI code
// changes the persona through another path.
// ==========================================================

(() => {
  const workspace =
    document.querySelector(
      ".assistant-workspace",
    );

  if (!workspace) return;

  const syncBodyPersona = () => {
    const persona =
      workspace.dataset.persona;

    if (!persona) return;

    document.body.dataset.persona =
      persona;
  };

  syncBodyPersona();

  const observer =
    new MutationObserver(
      syncBodyPersona,
    );

  observer.observe(
    workspace,
    {
      attributes: true,
      attributeFilter: [
        "data-persona",
      ],
    },
  );
})();



// ==========================================================
// E13_9_DYNAMIC_COMPOSER_LABEL
//
// "Message Emma" must always reflect the currently selected
// companion while preserving historical conversation labels.
// ==========================================================

(() => {

  const PERSONA_NAMES = {
    emma: "Emma",
    fujioka: "Fujioka",
    isshin: "Isshin",
    hanbei: "Hanbei",
    kuro: "Kuro",
    tengu: "Tengu",
    sculptor: "Sculptor",
  };


  const workspace =
    document.querySelector(
      ".assistant-workspace",
    );

  if (!workspace) return;


  function activePersonaName() {

    const key =
      workspace.dataset.persona ||
      document.body.dataset.persona ||
      "emma";

    return (
      PERSONA_NAMES[key] ??
      "Emma"
    );
  }


  function updateComposerLabel() {

    const heading =
      document.querySelector(
        ".assistant-composer-heading",
      );

    if (!heading) return;

    const name =
      activePersonaName();

    const walker =
      document.createTreeWalker(
        heading,
        NodeFilter.SHOW_TEXT,
      );

    const replacements = [];

    let node;

    while (
      (node = walker.nextNode())
    ) {

      if (
        /Message\s+(Emma|Fujioka|Isshin|Hanbei|Kuro|Tengu|Sculptor)/i
          .test(node.nodeValue ?? "")
      ) {
        replacements.push(node);
      }
    }

    for (
      const textNode
      of replacements
    ) {
      textNode.nodeValue =
        textNode.nodeValue.replace(
          /Message\s+(Emma|Fujioka|Isshin|Hanbei|Kuro|Tengu|Sculptor)/i,
          `Message ${name}`,
        );
    }
  }


  function sync() {

    const persona =
      workspace.dataset.persona;

    if (persona) {
      document.body.dataset.persona =
        persona;
    }

    updateComposerLabel();
  }


  sync();


  const observer =
    new MutationObserver(
      sync,
    );

  observer.observe(
    workspace,
    {
      attributes: true,
      attributeFilter: [
        "data-persona",
      ],
    },
  );


  const composerObserver =
    new MutationObserver(
      updateComposerLabel,
    );

  composerObserver.observe(
    document.body,
    {
      childList: true,
      subtree: true,
    },
  );

})();



// ==========================================================
// E13_12_LUMINARY_ROSTER_SYNC
//
// Pure presentation.
// Does NOT add engines or behavior for future Luminaries.
// ==========================================================

(() => {

  const workspace =
    document.querySelector(
      ".assistant-workspace",
    );

  const roster =
    document.getElementById(
      "luminary-roster",
    );

  if (!workspace || !roster) {
    return;
  }


  function syncLuminaryRoster() {

    const active =
      workspace.dataset.persona ||
      document.body.dataset.persona ||
      "emma";

    roster
      .querySelectorAll(
        "[data-luminary]",
      )
      .forEach((item) => {

        const current =
          item.dataset.luminary ===
          active;

        item.classList.toggle(
          "current",
          current,
        );

        if (current) {
          item.setAttribute(
            "aria-current",
            "true",
          );
        }
        else {
          item.removeAttribute(
            "aria-current",
          );
        }
      });
  }


  syncLuminaryRoster();


  const observer =
    new MutationObserver(
      syncLuminaryRoster,
    );

  observer.observe(
    workspace,
    {
      attributes:
        true,

      attributeFilter: [
        "data-persona",
      ],
    },
  );

})();



// ==========================================================
// E13_13_LUMINARY_GALLERY_INTERACTION
//
// Existing seven may switch persona.
// Future three remain visual-only and disabled.
// ==========================================================

(() => {

  const gallery =
    document.getElementById(
      "luminary-roster",
    );

  if (!gallery) {
    return;
  }


  gallery.addEventListener(
    "click",
    async (event) => {

      const card =
        event.target.closest(
          ".luminary-card[data-status='active']",
        );

      if (!card) {
        return;
      }


      const mode =
        card.dataset.mode;

      if (!mode) {
        return;
      }


      
try {

        /*
          Existing conversation-mode architecture is
          authoritative.

          Save first. Only change the visible persona
          after persistence succeeds.
        */

        if (
          typeof saveConversationMode ===
            "function" &&
          activeConversationId !== null
        ) {

          const updated =
            await saveConversationMode(
              mode,
            );

          if (
            typeof applyAssistantPersona ===
            "function"
          ) {
            applyAssistantPersona(
              updated?.mode ?? mode,
            );
          }

        }
        else if (
          typeof applyAssistantPersona ===
          "function"
        ) {

          /*
            No conversation yet:
            allow a temporary visual selection.
          */

          applyAssistantPersona(
            mode,
          );
        }

      }
      catch (error) {

        notify(
          `Companion could not be changed: ${
            error.message
          }`,
          true,
        );
      }

    },
  );

})();



// ==========================================================
// E13_13_1_STUDY_SOURCE_SOLID
//
// Finds the actual Study Source / Current Source container
// without coupling the repair to a guessed class name.
// ==========================================================

(() => {

  function markStudySourcePanel() {

    const root =
      document.querySelector(
        ".assistant-card",
      );

    if (!root) {
      return;
    }


    const elements =
      root.querySelectorAll(
        "h1,h2,h3,h4,p,span,strong,div",
      );


    for (const element of elements) {

      if (
        element.children.length > 0
      ) {
        continue;
      }


      const text =
        (
          element.textContent ??
          ""
        ).trim();


      if (
        text.toLowerCase() !==
        "study source"
      ) {
        continue;
      }


      let container =
        element.parentElement;


      while (
        container &&
        container !== root
      ) {

        const containerText =
          container.textContent ??
          "";


        const hasSelect =
          Boolean(
            container.querySelector(
              "select",
            ),
          );


        const hasCurrentSource =
          /current\s+source/i.test(
            containerText,
          );


        if (
          hasSelect &&
          hasCurrentSource
        ) {

          container.classList.add(
            "e13-study-source-solid",
          );

          break;
        }


        container =
          container.parentElement;
      }
    }
  }


  markStudySourcePanel();


  const observer =
    new MutationObserver(
      markStudySourcePanel,
    );


  observer.observe(
    document.body,
    {
      childList:
        true,

      subtree:
        true,
    },
  );

})();

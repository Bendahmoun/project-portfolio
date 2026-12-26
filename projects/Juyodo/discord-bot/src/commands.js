export const MAX_CAPTURE_LENGTH = 500;
export const MAX_ASK_LENGTH = 1000;

const CAPTURE_KINDS = new Set(["task", "idea", "note"]);

export const commandDefinitions = [
  { name: "today", description: "Show a short summary of today's tasks" },
  {
    name: "capture",
    description: "Save a low-sensitivity task, idea, or note",
    options: [
      {
        name: "text",
        description: "What you want to capture",
        type: 3,
        required: true,
        max_length: MAX_CAPTURE_LENGTH,
      },
      {
        name: "kind",
        description: "What kind of item this is",
        type: 3,
        required: true,
        choices: [
          { name: "Task", value: "task" },
          { name: "Idea", value: "idea" },
          { name: "Note", value: "note" },
        ],
      },
    ],
  },
  {
    name: "done",
    description: "Complete a task using its numeric ID",
    options: [
      {
        name: "id",
        description: "Task ID shown by /today",
        type: 4,
        required: true,
        min_value: 1,
      },
    ],
  },
  {
    name: "ask",
    description: "Ask the local assistant; Discord messages are not private",
    options: [
      {
        name: "message",
        description: "Do not include sensitive details",
        type: 3,
        required: true,
        max_length: MAX_ASK_LENGTH,
      },
    ],
  },
];

export function isAllowedUser(userId, allowedUserId) {
  return Boolean(allowedUserId) && userId === allowedUserId;
}

export function isAllowedGuild(guildId, allowedGuildId) {
  return Boolean(allowedGuildId) && guildId === allowedGuildId;
}

export function isAllowedContext(
  userId,
  guildId,
  allowedUserId,
  allowedGuildId,
) {
  return (
    isAllowedUser(userId, allowedUserId) &&
    isAllowedGuild(guildId, allowedGuildId)
  );
}

function requiredText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} is required.`);
  }
  const clean = value.trim();
  if (clean.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters.`);
  }
  return clean;
}

function positiveInteger(value) {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("Task ID must be a positive whole number.");
  }
  return value;
}

function oneLine(value) {
  return String(value ?? "").replace(/\s+/gu, " ").trim();
}

export function formatToday(summary) {
  const tasks = (Array.isArray(summary?.tasks) ? summary.tasks : [])
    .filter((task) => task?.status === "open")
    .slice(0, 8);
  if (!tasks.length) return "No open tasks are waiting. Keep the day gentle.";
  return [
    "Today's open tasks:",
    ...tasks.map(
      (task) =>
        `#${task.id} - ${oneLine(task.title)}${task.due_date ? ` (due ${oneLine(task.due_date)})` : ""}`,
    ),
  ].join("\n");
}

export async function executeCommand(name, options, api) {
  if (name === "today") return formatToday(await api.today());
  if (name === "capture") {
    const kind = options.getString("kind", true);
    if (!CAPTURE_KINDS.has(kind)) throw new Error("Invalid capture kind.");
    const text = requiredText(
      options.getString("text", true),
      "Capture text",
      MAX_CAPTURE_LENGTH,
    );
    const item = await api.capture(text, kind);
    return `${kind === "task" ? "Task" : "Capture"} saved with ID #${item.id}.`;
  }
  if (name === "done") {
    const id = positiveInteger(options.getInteger("id", true));
    const task = await api.completeTask(id);
    return `Completed: ${oneLine(task.title)}`;
  }
  if (name === "ask") {
    const message = requiredText(
      options.getString("message", true),
      "Question",
      MAX_ASK_LENGTH,
    );
    const answer = await api.ask(message);
    const content = requiredText(answer?.answer, "Assistant answer", 50_000);
    return `${content}\n\n_Remember that Discord itself is not private._`;
  }
  return "Unknown Ayoub OS command.";
}

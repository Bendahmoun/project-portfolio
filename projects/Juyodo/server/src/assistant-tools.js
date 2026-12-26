import { saveObsidianNote } from "./obsidian-notes.js";

const stringProperty = (description) => ({ type: "string", description });

export const assistantTools = [
  {
    type: "function",
    function: {
      name: "create_task",
      description: "Create a task only when Ayoub explicitly asks to add, create, save, or remind him about a task.",
      parameters: {
        type: "object",
        required: ["title"],
        properties: {
          title: stringProperty("Short task title"),
          notes: stringProperty("Optional useful details"),
          priority: { type: "string", enum: ["low", "medium", "high"], description: "Use medium unless Ayoub clearly indicates urgency" },
          dueDate: stringProperty("Optional due date in YYYY-MM-DD format"),
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_goal",
      description: "Create a goal only when Ayoub explicitly asks to set, add, create, or save a goal.",
      parameters: {
        type: "object",
        required: ["title"],
        properties: {
          title: stringProperty("Goal title"),
          why: stringProperty("Why this goal matters, only if Ayoub said it"),
          nextStep: stringProperty("First concrete step, only if Ayoub said it or asked for help choosing it"),
          deadline: stringProperty("Optional deadline in YYYY-MM-DD format"),
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "log_learning",
      description: "Record a completed learning session only when Ayoub explicitly asks to log or record it.",
      parameters: {
        type: "object",
        required: ["topic", "minutes"],
        properties: {
          topic: stringProperty("What Ayoub studied"),
          minutes: { type: "integer", minimum: 1, maximum: 1440, description: "Exact number of minutes Ayoub reports" },
          notes: stringProperty("Optional lesson notes"),
          sessionDate: stringProperty("Optional date in YYYY-MM-DD format"),
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_memory",
      description: "Propose a personal memory only when Ayoub explicitly says to remember or save a fact about him. It will wait for his approval.",
      parameters: {
        type: "object",
        required: ["fact"],
        properties: {
          fact: stringProperty("The exact personal fact to remember"),
          category: stringProperty("Short category such as studies or preference"),
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_obsidian_note",
      description: "Create a new Markdown note in the configured Obsidian vault only when Ayoub explicitly asks Emma to take, save, write, create, add, or record a note. Never use this during ordinary conversation.",
      parameters: {
        type: "object",
        required: ["title", "content"],
        properties: {
          title: stringProperty("Short descriptive title for the new note"),
          content: stringProperty("The exact useful Markdown content Ayoub asked Emma to save"),
        },
      },
    },
  },
];

const explicitPatterns = {
  save_obsidian_note: /(?:^\s*(?:emma[\s,:-]*)?(?:please\s+)?(?:take|save|write|create|add|record)\s+(?:(?:this|it)\s+(?:as|to)\s+)?(?:an?\s+)?(?:obsidian\s+)?notes?\b|\b(?:save|write|add|record)\s+(?:this|it)\s+(?:to|in)\s+obsidian\b|^\s*(?:إيما[\s،,:-]*)?(?:من فضلك\s+)?(?:احفظ|اكتب|أنشئ|انشئ|سجل|سجّل|دوّن|دون)\b.*(?:ملاحظة|ملاحظات|أوبسيديان|اوبسيديان))/iu,
  create_task: /(?:\b(?:add|creat(?:e)?|make|save|record|set|remind)\b.*\b(?:tasks?|todo|to-do|reminder)\b|(?:أضف|انشئ|أنشئ|سجل|سجّل|ذكرني|ذكّرني).*(?:مهمة|تذكير))/iu,
  create_goal: /(?:\b(?:add|creat(?:e)?|make|save|set)\b.*\bgoals?\b|(?:أضف|انشئ|أنشئ|سجل|سجّل|ضع).*(?:هدف))/iu,
  log_learning: /(?:\b(?:add|create|log|record|save)\b.*\b(?:study|studied|learning|learned|session|minutes?|learning log)\b|(?:أضف|انشئ|أنشئ|سجل|سجّل|احفظ).*(?:دراسة|درست|تعلم|تعلّم|جلسة|دقيقة|سجل التعلم))/iu,
  propose_memory: /(?:\b(?:remember|memorize)\b|\b(?:add|create|make|save)\b.*\b(?:memory|about me)\b|(?:أضف|انشئ|أنشئ|احفظ|تذكر|تذكّر).*(?:عني|ذاكرة|معلومة))/iu,
};

const asksForInstructionsOnly =
  /^\s*(?:(?:how|what|why|when|where)\b|(?:كيف|ما(?:ذا)?|لماذا|متى|أين)(?:\s|$))/iu;

function explicitlyRequestedToolNames(question) {
  const text = String(question ?? "");
  if (asksForInstructionsOnly.test(text)) return new Set();
  return new Set(
    Object.entries(explicitPatterns)
      .filter(([, pattern]) => pattern.test(text))
      .map(([name]) => name),
  );
}

export function assistantToolsForQuestion(question) {
  const allowedNames = explicitlyRequestedToolNames(question);
  return assistantTools.filter((tool) => allowedNames.has(tool.function.name));
}

function argumentsObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

export function executeAssistantTool(call, question, repository, options = {}) {
  const name = call?.function?.name;
  const args = argumentsObject(call?.function?.arguments);
  if (!explicitlyRequestedToolNames(question).has(name)) {
    return {
      result: { ok: false, error: "No action was taken because the user did not explicitly request this action." },
      action: null,
    };
  }

  try {
    if (name === "create_task") {
      const item = repository.addTask(args);
      return { result: { ok: true, item }, action: `Created task: ${item.title}` };
    }
    if (name === "create_goal") {
      const item = repository.addGoal(args);
      return { result: { ok: true, item }, action: `Created goal: ${item.title}` };
    }
    if (name === "log_learning") {
      const item = repository.addLearning(args);
      return { result: { ok: true, item }, action: `Logged learning: ${item.minutes} minutes — ${item.topic}` };
    }
    if (name === "propose_memory") {
      const item = repository.addMemory({ ...args, approved: false });
      return {
        result: { ok: true, item, approvalRequired: true },
        action: `Proposed memory for your approval: ${item.fact}`,
      };
    }
    if (name === "save_obsidian_note") {
      const item = saveObsidianNote(options.obsidianVaultDir, {
        title: args.title,
        content: args.content,
      });
      return {
        result: item,
        action: `Saved Obsidian note: ${item.path}`,
      };
    }
    return { result: { ok: false, error: "Unknown tool." }, action: null };
  } catch (error) {
    return { result: { ok: false, error: error.message }, action: null };
  }
}

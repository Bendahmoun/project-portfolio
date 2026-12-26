import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(here, "..");

export function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT ?? "8787", 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  return {
    host: env.HOST ?? "127.0.0.1",
    port,
    dataDir: path.resolve(
      env.AYOUB_OS_DATA_DIR ?? path.join(serverRoot, "data"),
    ),
    booksDir: path.resolve(
      env.AYOUB_OS_BOOKS_DIR ??
        path.join(env.AYOUB_OS_DATA_DIR ?? path.join(serverRoot, "data"), "books"),
    ),
    dashboardDir: path.resolve(path.join(serverRoot, "..", "dashboard")),
    mobileToken: env.MOBILE_API_TOKEN ?? "",
    ollamaUrl: env.OLLAMA_URL ?? "http://127.0.0.1:11434",
    ollamaModel: env.OLLAMA_MODEL ?? "qwen3:4b",
    includeJournalInAi: env.AI_INCLUDE_JOURNAL === "true",
    saveChatHistory: env.AI_SAVE_CHAT_HISTORY !== "false",
    obsidianVaultDir: env.AYOUB_OS_OBSIDIAN_VAULT_DIR
      ? path.resolve(env.AYOUB_OS_OBSIDIAN_VAULT_DIR)
      : "",
    courseBookPath: path.resolve(
      env.AI_COURSE_BOOK_PATH ??
        path.join(serverRoot, "..", "docs", "textbook_content.md"),
    ),
  };
}

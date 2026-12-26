import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  randomUUID } from "node:crypto";
import { answerWithLocalAi,
  suggestConversationTitle,
} from "./ai.js";
import {
  archiveIdentifierFromFilename,
  downloadPublicOcr,
} from "./archive-ocr.js";
import { InputError } from "./validation.js";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".gz": "application/gzip",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(value));
}

async function readJson(request, maxSize = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxSize) throw new InputError("Request is too large.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InputError("Request body must be valid JSON.");
  }
}

async function readBytes(request, maxSize = 60_000_000) {
  const declared = Number(request.headers["content-length"] ?? 0);
  if (declared > maxSize) throw new InputError("Book file is too large.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxSize) throw new InputError("Book file is too large.");
    chunks.push(chunk);
  }
  if (!size) throw new InputError("Book file is empty.");
  return Buffer.concat(chunks);
}

function bookFileType(filename, contentType) {
  const extension = path.extname(filename).toLowerCase();
  if (
    extension === ".pdf" &&
    ["", "application/octet-stream", "application/pdf"].includes(contentType)
  ) {
    return { extension, mimeType: "application/pdf" };
  }
  if (extension === ".md") {
    return { extension, mimeType: "text/markdown" };
  }
  if (extension === ".txt") {
    return { extension, mimeType: "text/plain" };
  }
  throw new InputError("Upload a PDF, TXT, or Markdown book.", "file");
}

function byteRange(value, size) {
  if (!value) return null;
  const match = String(value).match(/^bytes=(\d*)-(\d*)$/u);
  if (!match || (!match[1] && !match[2])) return { invalid: true };

  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength < 1) {
      return { invalid: true };
    }
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= size ||
    end < start
  ) {
    return { invalid: true };
  }
  return { start, end: Math.min(end, size - 1) };
}

function isLoopback(request) {
  const address = request.socket.remoteAddress ?? "";
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

function authorized(request, config) {
  if (isLoopback(request)) return true;
  if (!config.mobileToken) return false;
  return request.headers.authorization === `Bearer ${config.mobileToken}`;
}

function routeMatch(pathname, pattern) {
  const match = pathname.match(pattern);
  return match ? match.slice(1) : null;
}

export function createHttpServer({ repository, config, fetchImpl = fetch }) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(
        request.url,
        `http://${request.headers.host ?? "localhost"}`,
      );
      const { pathname } = url;

      if (pathname.startsWith("/api/") && !authorized(request, config)) {
        return sendJson(response, 401, {
          error: "This device is not authorized.",
        });
      }

      if (request.method === "GET" && pathname === "/api/health")
        return sendJson(response, 200, { ok: true, localFirst: true });
      if (request.method === "GET" && pathname === "/api/today")
        return sendJson(response, 200, repository.todaySummary());
      if (request.method === "GET" && pathname === "/api/tasks")
        return sendJson(response, 200, repository.listTasks());
      if (request.method === "POST" && pathname === "/api/tasks")
        return sendJson(
          response,
          201,
          repository.addTask(await readJson(request)),
        );
      let match = routeMatch(pathname, /^\/api\/tasks\/(\d+)$/);
      if (match && request.method === "PATCH") {
        const item = repository.updateTask(match[0], await readJson(request));
        return sendJson(
          response,
          item ? 200 : 404,
          item ?? { error: "Task not found." },
        );
      }
      if (match && request.method === "DELETE") {
        const deleted = repository.deleteTask(match[0]);
        return sendJson(response, deleted ? 200 : 404, { ok: deleted });
      }

      if (request.method === "GET" && pathname === "/api/goals")
        return sendJson(response, 200, repository.listGoals());
      if (request.method === "POST" && pathname === "/api/goals")
        return sendJson(
          response,
          201,
          repository.addGoal(await readJson(request)),
        );
      match = routeMatch(pathname, /^\/api\/goals\/(\d+)$/);
      if (match && request.method === "PATCH") {
        const item = repository.updateGoal(match[0], await readJson(request));
        return sendJson(
          response,
          item ? 200 : 404,
          item ?? { error: "Goal not found." },
        );
      }

      if (request.method === "GET" && pathname === "/api/habits")
        return sendJson(
          response,
          200,
          repository.listHabits(Number(url.searchParams.get("days") ?? 14)),
        );
      if (request.method === "POST" && pathname === "/api/habits")
        return sendJson(
          response,
          201,
          repository.addHabit(await readJson(request)),
        );
      match = routeMatch(pathname, /^\/api\/habits\/(\d+)\/check$/);
      if (match && request.method === "POST")
        return sendJson(
          response,
          200,
          repository.checkHabit(match[0], await readJson(request)) ?? {
            error: "Habit not found.",
          },
        );
      if (match && request.method === "DELETE")
        return sendJson(response, 200, {
          ok: repository.uncheckHabit(
            match[0],
            url.searchParams.get("day") ?? undefined,
          ),
        });

      if (request.method === "GET" && pathname === "/api/journal")
        return sendJson(
          response,
          200,
          repository.listJournal(url.searchParams.get("limit")),
        );
      if (request.method === "POST" && pathname === "/api/journal")
        return sendJson(
          response,
          201,
          repository.addJournal(await readJson(request)),
        );
      if (request.method === "GET" && pathname === "/api/learning")
        return sendJson(
          response,
          200,
          repository.listLearning(url.searchParams.get("limit")),
        );
      if (request.method === "POST" && pathname === "/api/learning")
        return sendJson(
          response,
          201,
          repository.addLearning(await readJson(request)),
        );
      if (request.method === "GET" && pathname === "/api/finances")
        return sendJson(
          response,
          200,
          repository.listFinances(url.searchParams.get("limit")),
        );
      if (request.method === "POST" && pathname === "/api/finances")
        return sendJson(
          response,
          201,
          repository.addFinance(await readJson(request)),
        );
      if (request.method === "GET" && pathname === "/api/wellbeing")
        return sendJson(
          response,
          200,
          repository.listWellbeing(url.searchParams.get("limit")),
        );
      if (request.method === "POST" && pathname === "/api/wellbeing")
        return sendJson(
          response,
          201,
          repository.addWellbeing(await readJson(request)),
        );

      if (request.method === "GET" && pathname === "/api/memories")
        return sendJson(response, 200, repository.listMemories(false));
      if (request.method === "POST" && pathname === "/api/memories")
        return sendJson(
          response,
          201,
          repository.addMemory(await readJson(request)),
        );
      match = routeMatch(pathname, /^\/api\/memories\/(\d+)\/approve$/);
      if (match && request.method === "PATCH")
        return sendJson(
          response,
          200,
          repository.approveMemory(
            match[0],
            (await readJson(request)).approved !== false,
          ),
        );
      match = routeMatch(pathname, /^\/api\/memories\/(\d+)$/);
      if (match && request.method === "DELETE") {
        const deleted = repository.deleteMemory(match[0]);
        return sendJson(response, deleted ? 200 : 404, { ok: deleted });
      }

      if (request.method === "GET" && pathname === "/api/captures")
        return sendJson(
          response,
          200,
          repository.listCaptures(url.searchParams.get("limit")),
        );
      if (request.method === "POST" && pathname === "/api/captures")
        return sendJson(
          response,
          201,
          repository.addCapture(await readJson(request)),
        );
      if (request.method === "GET" && pathname === "/api/books")
        return sendJson(response, 200, repository.listBooks());
      if (request.method === "POST" && pathname === "/api/books/upload") {
        const title = url.searchParams.get("title") ?? "";
        const originalFilename = url.searchParams.get("filename") ?? "";
        const contentType = String(request.headers["content-type"] ?? "")
          .split(";", 1)[0]
          .toLowerCase();
        const type = bookFileType(originalFilename, contentType);
        const bytes = await readBytes(request);
        if (
          type.mimeType === "application/pdf" &&
          !bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))
        ) {
          throw new InputError("The selected file is not a valid PDF.", "file");
        }
        const booksDir =
          config.booksDir ?? path.join(config.dataDir ?? process.cwd(), "books");
        fs.mkdirSync(booksDir, { recursive: true });
        const storedFilename = `${randomUUID()}${type.extension}`;
        const storedPath = path.join(booksDir, storedFilename);
        fs.writeFileSync(storedPath, bytes, { flag: "wx" });
        try {
          return sendJson(
            response,
            201,
            repository.addBook({
              title,
              originalFilename,
              storedFilename,
              mimeType: type.mimeType,
              totalPages: 0,
            }),
          );
        } catch (error) {
          fs.rmSync(storedPath, { force: true });
          throw error;
        }
      }
      match = routeMatch(pathname, /^\/api\/books\/(\d+)\/pages$/);
      if (match && request.method === "GET")
        return sendJson(
          response,
          200,
          repository.listBookPages(
            match[0],
            url.searchParams.get("start") ?? 1,
            url.searchParams.get("end") ?? 100000,
          ),
        );
      if (match && request.method === "POST") {
        const item = repository.upsertBookPages(
          match[0],
          await readJson(request, 2_500_000),
        );
        return sendJson(
          response,
          item ? 200 : 404,
          item ?? { error: "Book not found." },
        );
      }
      match = routeMatch(pathname, /^\/api\/books\/(\d+)\/public-ocr$/);
      if (match && request.method === "POST") {
        const book = repository.getBook(match[0]);
        if (!book) return sendJson(response, 404, { error: "Book not found." });
        const input = await readJson(request);
        const identifier =
          input.identifier || archiveIdentifierFromFilename(book.original_filename);
        const result = await downloadPublicOcr(identifier, fetchImpl);
        for (let start = 0; start < result.pages.length; start += 40) {
          repository.upsertBookPages(match[0], {
            source: "internet-archive",
            pages: result.pages.slice(start, start + 40),
          });
        }
        return sendJson(response, 200, {
          book: repository.getBook(match[0]),
          identifier: result.identifier,
          importedPages: result.pages.length,
        });
      }
      match = routeMatch(pathname, /^\/api\/books\/(\d+)\/file$/);
      if (match && (request.method === "GET" || request.method === "HEAD")) {
        const book = repository.getBook(match[0]);
        if (!book) return sendJson(response, 404, { error: "Book not found." });
        const booksDir =
          config.booksDir ?? path.join(config.dataDir ?? process.cwd(), "books");
        const filePath = path.join(booksDir, path.basename(book.stored_filename));
        if (!fs.existsSync(filePath))
          return sendJson(response, 404, { error: "Book file is missing." });
        const size = fs.statSync(filePath).size;
        const range = byteRange(request.headers.range, size);
        const headers = {
          "content-type": book.mime_type,
          "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(book.original_filename)}`,
          "cache-control": "private, no-store",
          "accept-ranges": "bytes",
          "x-content-type-options": "nosniff",
        };
        if (range?.invalid) {
          response.writeHead(416, {
            ...headers,
            "content-range": `bytes */${size}`,
          });
          return response.end();
        }
        if (range) {
          response.writeHead(206, {
            ...headers,
            "content-length": range.end - range.start + 1,
            "content-range": `bytes ${range.start}-${range.end}/${size}`,
          });
          if (request.method === "HEAD") return response.end();
          return fs
            .createReadStream(filePath, { start: range.start, end: range.end })
            .pipe(response);
        }
        response.writeHead(200, {
          ...headers,
          "content-length": size,
        });
        if (request.method === "HEAD") return response.end();
        return fs.createReadStream(filePath).pipe(response);
      }
      match = routeMatch(pathname, /^\/api\/books\/(\d+)$/);
      if (match && request.method === "PATCH") {
        const item = repository.updateBook(match[0], await readJson(request));
        return sendJson(
          response,
          item ? 200 : 404,
          item ?? { error: "Book not found." },
        );
      }
      if (match && request.method === "DELETE") {
        const book = repository.getBook(match[0]);
        if (!book) return sendJson(response, 404, { error: "Book not found." });

        const deleted = repository.deleteBook(match[0]);
        if (!deleted)
          return sendJson(response, 404, { error: "Book not found." });

        const booksDir =
          config.booksDir ?? path.join(config.dataDir ?? process.cwd(), "books");
        const filePath = path.join(booksDir, path.basename(book.stored_filename));
        fs.rmSync(filePath, { force: true });

        return sendJson(response, 200, { ok: true });
      }
      if (request.method === "POST" && pathname === "/api/conversations") {
        const input = await readJson(request);
        const conversation = repository.createConversation({
          title: input.title,
          bookId: input.bookId ?? null,
          mode: input.mode ?? "assistant",
        });
        return sendJson(response, 201, conversation);
      }

      if (request.method === "GET" && pathname === "/api/conversations") {
        const hasBookFilter = url.searchParams.has("bookId");

        if (!hasBookFilter) {
          return sendJson(
            response,
            200,
            repository.listConversations(),
          );
        }

        const rawBookId = url.searchParams.get("bookId");
        const bookId =
          rawBookId === null || rawBookId === ""
            ? null
            : rawBookId;

        if (bookId !== null && !repository.getBook(bookId)) {
          return sendJson(response, 404, {
            error: "Selected book not found.",
          });
        }

        return sendJson(
          response,
          200,
          repository.listConversations({ bookId }),
        );
      }

      const conversationMatch = pathname.match(
        /^\/api\/conversations\/(\d+)$/,
      );

      if (
        request.method === "PATCH" &&
        conversationMatch
      ) {
        const conversationId =
          conversationMatch[1];

        const input = await readJson(request);

        const conversation =
          repository.updateConversation(
            conversationId,
            {
              title: input.title,
              draft: input.draft,
              mode: input.mode,
              pinned: input.pinned,
              archived: input.archived,
            },
          );

        if (!conversation) {
          return sendJson(response, 404, {
            error: "Conversation not found.",
          });
        }

        return sendJson(
          response,
          200,
          conversation,
        );
      }

      const conversationExportMatch =
        pathname.match(
          /^\/api\/conversations\/(\d+)\/export$/,
        );

      if (
        request.method === "GET" &&
        conversationExportMatch
      ) {
        const exported =
          repository.exportConversation(
            conversationExportMatch[1],
          );

        if (!exported) {
          return sendJson(response, 404, {
            error: "Conversation not found.",
          });
        }

        return sendJson(
          response,
          200,
          exported,
        );
      }

      if (
        request.method === "DELETE" &&
        conversationMatch
      ) {
        const input = await readJson(request);

        const result =
          repository.deleteConversation(
            conversationMatch[1],
            {
              confirmTitle:
                input.confirmTitle,
            },
          );

        if (!result) {
          return sendJson(response, 404, {
            error: "Conversation not found.",
          });
        }

        return sendJson(
          response,
          200,
          result,
        );
      }

      const conversationMessagesMatch = pathname.match(
        /^\/api\/conversations\/(\d+)\/messages$/,
      );

      if (
        request.method === "GET" &&
        conversationMessagesMatch
      ) {
        const conversationId = conversationMessagesMatch[1];
        const conversation =
          repository.getConversation(conversationId);

        if (!conversation) {
          return sendJson(response, 404, {
            error: "Conversation not found.",
          });
        }

        return sendJson(
          response,
          200,
          repository.listConversationMessages(
            conversationId,
            url.searchParams.get("limit") ?? 50,
          ),
        );
      }

      if (
        request.method === "POST" &&
        pathname === "/api/assistant/title"
      ) {
        const input = await readJson(request);

        const result =
          await suggestConversationTitle(
            input,
            repository,
            config,
          );

        return sendJson(
          response,
          200,
          result,
        );
      }

      if (request.method === "POST" && pathname === "/api/assistant/chat") {
        const input = await readJson(request);
        return sendJson(
          response,
          200,
          await answerWithLocalAi(input.message, repository, config, fetchImpl, {
            bookId: input.bookId ?? null,
            conversationId: input.conversationId ?? null,
          }),
        );
      }
      if (request.method === "GET" && pathname === "/api/assistant/history") {
        const bookId = url.searchParams.get("bookId");
        if (bookId !== null && !repository.getBook(bookId)) {
          return sendJson(response, 404, { error: "Selected book not found." });
        }
        return sendJson(
          response,
          200,
          repository.listChatMessages(
            url.searchParams.get("limit") ?? 50,
            bookId,
          ),
        );
      }
      if (
        request.method === "DELETE" &&
        pathname === "/api/assistant/history"
      ) {
        const bookId = url.searchParams.get("bookId");
        if (bookId !== null && !repository.getBook(bookId)) {
          return sendJson(response, 404, { error: "Selected book not found." });
        }
        return sendJson(response, 200, {
          ok: true,
          deleted: repository.clearChatMessages(bookId),
        });
      }
      if (request.method === "GET" && pathname === "/api/export") {
        response.setHeader(
          "content-disposition",
          `attachment; filename=ayoub-os-export-${new Date().toISOString().slice(0, 10)}.json`,
        );
        return sendJson(response, 200, {
          exportedAt: new Date().toISOString(),
          version: 3,
          data: repository.exportAll(),
        });
      }

      if (request.method !== "GET" && request.method !== "HEAD")
        return sendJson(response, 405, { error: "Method not allowed." });
      const relative =
        pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const filePath = path.resolve(config.dashboardDir, relative);
      if (
        !filePath.startsWith(`${config.dashboardDir}${path.sep}`) &&
        filePath !== path.join(config.dashboardDir, "index.html")
      ) {
        return sendJson(response, 403, { error: "Forbidden." });
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile())
        return sendJson(response, 404, { error: "Not found." });
      response.writeHead(200, {
        "content-type":
          mimeTypes[path.extname(filePath)] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      if (request.method === "HEAD") return response.end();
      fs.createReadStream(filePath).pipe(response);
    } catch (error) {
      const status = error instanceof InputError ? 400 : 500;
      sendJson(response, status, {
        error:
          status === 500 ? "Unexpected local server error." : error.message,
        field: error.field ?? undefined,
      });
      if (status === 500) console.error(error);
    }
  });
}

import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient, normalizeLocalApiUrl } from "../src/api-client.js";

function jsonResponse(data, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => data };
}

test("the API client accepts only local loopback HTTP URLs", () => {
  assert.equal(
    normalizeLocalApiUrl("http://127.0.0.1:8787/"),
    "http://127.0.0.1:8787",
  );
  assert.equal(
    normalizeLocalApiUrl("http://localhost:8787"),
    "http://localhost:8787",
  );
  assert.throws(() => normalizeLocalApiUrl("https://127.0.0.1:8787"), /HTTP/u);
  assert.throws(() => normalizeLocalApiUrl("http://192.168.1.10:8787"), /loopback/u);
  assert.throws(() => normalizeLocalApiUrl("http://example.com"), /localhost/u);
  assert.throws(
    () => normalizeLocalApiUrl("http://user:password@localhost:8787"),
    /credentials/u,
  );
  assert.throws(
    () => normalizeLocalApiUrl("http://localhost:8787/private/path"),
    /path/u,
  );
});

test("the API client uses existing Ayoub OS routes and optional bearer auth", async () => {
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({ url, request });
    if (url.endsWith("/api/today")) return jsonResponse({ tasks: [] });
    if (url.endsWith("/api/tasks/7"))
      return jsonResponse({ id: 7, title: "Done", status: "done" });
    if (url.endsWith("/api/assistant/chat"))
      return jsonResponse({ answer: "Local answer", source: "ollama" });
    return jsonResponse({ id: 1 });
  };
  const api = createApiClient(
    "http://127.0.0.1:8787/",
    "private-test-token",
    fetchImpl,
  );

  await api.today();
  await api.capture("An idea", "idea");
  await api.completeTask(7);
  await api.ask("Question");

  assert.deepEqual(
    calls.map(({ url }) => url),
    [
      "http://127.0.0.1:8787/api/today",
      "http://127.0.0.1:8787/api/captures",
      "http://127.0.0.1:8787/api/tasks/7",
      "http://127.0.0.1:8787/api/assistant/chat",
    ],
  );
  assert.equal(calls[0].request.headers.authorization, "Bearer private-test-token");
  assert.deepEqual(JSON.parse(calls[1].request.body), {
    text: "An idea",
    kind: "idea",
  });
  assert.deepEqual(JSON.parse(calls[2].request.body), { status: "done" });
  assert.deepEqual(JSON.parse(calls[3].request.body), { message: "Question" });
});

test("a long task capture preserves all 500 characters in task notes", async () => {
  let request;
  const content = "a".repeat(500);
  const api = createApiClient("http://localhost:8787", "", async (url, options) => {
    request = { url, options };
    return jsonResponse({ id: 23, title: "Saved task" }, { status: 201 });
  });
  const task = await api.capture(content, "task");
  const body = JSON.parse(request.options.body);

  assert.equal(request.url, "http://localhost:8787/api/tasks");
  assert.equal(body.title.length, 160);
  assert.match(body.title, /\.\.\.$/u);
  assert.equal(body.notes, content);
  assert.equal(task.id, 23);
});

test("API failures do not include request credentials", async () => {
  const api = createApiClient(
    "http://localhost:8787",
    "do-not-leak-this-token",
    async () => jsonResponse({ error: "Task not found." }, { ok: false, status: 404 }),
  );
  await assert.rejects(api.completeTask(999), (error) => {
    assert.match(error.message, /Task not found/u);
    assert.doesNotMatch(error.message, /do-not-leak/u);
    return true;
  });
});

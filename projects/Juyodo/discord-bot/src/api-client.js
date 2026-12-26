const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function normalizeLocalApiUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("AYOUB_OS_URL must be a valid loopback HTTP URL.");
  }
  if (url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error("AYOUB_OS_URL must use HTTP on localhost or a loopback address.");
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "AYOUB_OS_URL must not contain credentials, a path, a query, or a fragment.",
    );
  }
  return url.toString().replace(/\/$/u, "");
}

function taskPayload(text) {
  if (text.length <= 160) return { title: text };
  return {
    title: `${text.slice(0, 157).trimEnd()}...`,
    notes: text,
  };
}

export function createApiClient(baseUrl, token = "", fetchImpl = fetch) {
  const localBaseUrl = normalizeLocalApiUrl(baseUrl);
  const request = async (path, options = {}) => {
    const response = await fetchImpl(`${localBaseUrl}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
      body:
        options.body && typeof options.body !== "string"
          ? JSON.stringify(options.body)
          : options.body,
      signal: AbortSignal.timeout(120000),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("Ayoub OS returned an unreadable response.");
    }
    if (!response.ok)
      throw new Error(data.error ?? `Ayoub OS returned ${response.status}`);
    return data;
  };
  return {
    today: () => request("/api/today"),
    capture: (text, kind) =>
      kind === "task"
        ? request("/api/tasks", { method: "POST", body: taskPayload(text) })
        : request("/api/captures", {
            method: "POST",
            body: { text, kind },
          }),
    completeTask: (id) =>
      request(`/api/tasks/${id}`, {
        method: "PATCH",
        body: { status: "done" },
      }),
    ask: (message) =>
      request("/api/assistant/chat", { method: "POST", body: { message } }),
  };
}

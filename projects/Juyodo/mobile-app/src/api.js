import { normalizeServerUrl } from "./utils/connection.js";

export function createApi(settings, fetchImpl = fetch) {
  const baseUrl = normalizeServerUrl(settings.serverUrl);
  async function request(path, options = {}) {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${settings.token}`,
        ...(options.headers ?? {}),
      },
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
  return {
    health: () => request("/api/health"),
    today: () => request("/api/today"),
    capture: (body) => request("/api/captures", { method: "POST", body }),
    completeTask: (id) =>
      request(`/api/tasks/${id}`, {
        method: "PATCH",
        body: { status: "done" },
      }),
    checkHabit: (id) =>
      request(`/api/habits/${id}/check`, { method: "POST", body: {} }),
    ask: (message) =>
      request("/api/assistant/chat", { method: "POST", body: { message } }),
    wellbeing: (body) => request("/api/wellbeing", { method: "POST", body }),
  };
}

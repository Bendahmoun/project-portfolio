const RESOURCE_MESSAGE =
  "Emma could not load the local model because the computer is low on available memory. Close another large app, wait a moment, and try again.";
const UNAVAILABLE_MESSAGE =
  "Emma could not finish that answer. Make sure Ollama is running, then try again.";

export function assistantFailureMessage(value) {
  if (value?.source === "local-fallback") {
    if (value.errorCode === "ollama-timeout" && value.answer) {
      return value.answer;
    }
    if (value.errorCode === "ollama-resource") return value.answer || RESOURCE_MESSAGE;
    return UNAVAILABLE_MESSAGE;
  }
  return UNAVAILABLE_MESSAGE;
}

export function createAssistantRequestController({
  send,
  onLock,
  onPending,
  onSuccess,
  onFailure,
}) {
  let pending = false;

  return {
    get pending() {
      return pending;
    },

    async submit(request) {
      if (pending) return { accepted: false, reason: "pending" };
      pending = true;
      onLock(true);
      let pendingView;
      try {
        pendingView = onPending(request);
        const response = await send(request);
        if (response?.source === "local-fallback") {
          await onFailure(
            assistantFailureMessage(response),
            pendingView,
            request,
            response,
          );
          return { accepted: true, ok: false, response };
        }
        await onSuccess(response, pendingView, request);
        return { accepted: true, ok: true, response };
      } catch (error) {
        await onFailure(
          assistantFailureMessage(error),
          pendingView,
          request,
          error,
        );
        return { accepted: true, ok: false, error };
      } finally {
        pending = false;
        onLock(false);
      }
    },
  };
}

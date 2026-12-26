export const GENERAL_CHAT_SCOPE = "general";

export function chatScopeKey(bookId) {
  const normalized = Number(bookId);
  return Number.isInteger(normalized) && normalized > 0
    ? `book:${normalized}`
    : GENERAL_CHAT_SCOPE;
}

export function storeScopedHistory(cache, bookId, messages) {
  const history = Array.isArray(messages) ? [...messages] : [];
  cache.set(chatScopeKey(bookId), history);
  return history;
}

export function restoreScopedHistory(cache, bookId) {
  const history = cache.get(chatScopeKey(bookId));
  return Array.isArray(history) ? [...history] : [];
}

export function removeBookConversation(cache, bookId) {
  return cache.delete(chatScopeKey(bookId));
}

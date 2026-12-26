function positiveBookId(value) {
  const text = String(value ?? "");
  if (!/^\d+$/u.test(text) || Number(text) < 1) {
    throw new Error("The selected book ID is invalid.");
  }
  return text;
}

export function bookFileUrl(bookId, origin = globalThis.location?.origin) {
  const base = new URL(origin);
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    throw new Error("Open Ayoub OS from its local web address first.");
  }
  return new URL(`/api/books/${positiveBookId(bookId)}/file`, base).href;
}

export function openBookInNewTab(
  bookId,
  {
    origin = globalThis.location?.origin,
    openWindow = (...args) => globalThis.open(...args),
  } = {},
) {
  const url = bookFileUrl(bookId, origin);
  const tab = openWindow("about:blank", "_blank");
  if (!tab) {
    throw new Error("The browser blocked the PDF tab. Allow pop-ups for Ayoub OS and try again.");
  }
  tab.opener = null;
  tab.location.replace(url);
  return url;
}

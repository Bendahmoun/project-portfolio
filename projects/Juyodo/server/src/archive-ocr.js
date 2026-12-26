import path from "node:path";
import { InputError } from "./validation.js";

const MAX_PUBLIC_OCR_BYTES = 80_000_000;

function decodeXmlText(value) {
  const named = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    quot: '"',
  };
  return String(value ?? "")
    .replace(/<[^>]+>/gu, " ")
    .replace(
      /&#(\d+);|&#x([0-9a-f]+);|&(amp|apos|gt|lt|quot);/giu,
      (match, decimal, hexadecimal, entity) => {
        if (decimal) return String.fromCodePoint(Number(decimal));
        if (hexadecimal)
          return String.fromCodePoint(Number.parseInt(hexadecimal, 16));
        return named[String(entity).toLowerCase()] ?? match;
      },
    )
    .replace(/\s+/gu, " ")
    .trim();
}

export function archiveIdentifierFromFilename(filename) {
  return path
    .basename(String(filename ?? ""), path.extname(String(filename ?? "")))
    .replace(/\s*\(\d+\)$/u, "")
    .trim();
}

export function parseDjvuXml(xml) {
  const pages = [];
  const objectPattern = /<OBJECT\b[^>]*>([\s\S]*?)<\/OBJECT>/giu;
  const wordPattern = /<WORD\b[^>]*>([\s\S]*?)<\/WORD>/giu;
  let objectMatch;
  let pageNumber = 0;

  while ((objectMatch = objectPattern.exec(String(xml ?? ""))) !== null) {
    pageNumber += 1;
    const words = [];
    let wordMatch;
    wordPattern.lastIndex = 0;
    while ((wordMatch = wordPattern.exec(objectMatch[1])) !== null) {
      const word = decodeXmlText(wordMatch[1]);
      if (word) words.push(word);
    }
    const content = words.join(" ").replace(/\s+/gu, " ").trim();
    if (content.length >= 10) pages.push({ pageNumber, content });
  }

  return pages;
}

export async function downloadPublicOcr(identifierValue, fetchImpl = fetch) {
  const identifier = String(identifierValue ?? "").trim();
  if (!/^[a-z0-9._-]+$/iu.test(identifier)) {
    throw new InputError(
      "Enter a valid Internet Archive identifier.",
      "identifier",
    );
  }
  const url = `https://archive.org/download/${identifier}/${identifier}_djvu.xml`;
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
  } catch (error) {
    throw new InputError(
      `The public OCR download could not connect: ${error.message}`,
      "identifier",
    );
  }
  if (!response.ok) {
    throw new InputError(
      `No public OCR companion was found (HTTP ${response.status}).`,
      "identifier",
    );
  }
  const declaredSize = Number(response.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_PUBLIC_OCR_BYTES) {
    throw new InputError("The public OCR companion is too large.", "identifier");
  }
  const xml = await response.text();
  if (Buffer.byteLength(xml, "utf8") > MAX_PUBLIC_OCR_BYTES) {
    throw new InputError("The public OCR companion is too large.", "identifier");
  }
  const pages = parseDjvuXml(xml);
  if (!pages.length) {
    throw new InputError(
      "The public OCR companion contained no readable pages.",
      "identifier",
    );
  }
  return { identifier, pages };
}

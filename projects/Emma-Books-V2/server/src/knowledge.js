import fs from "node:fs";

const stopWords = new Set([
  "about", "after", "again", "also", "and", "are", "book", "can",
  "chapter", "course", "did", "for", "from", "how", "into", "our",
  "that", "the", "this", "was", "what", "when", "where", "which",
  "with", "you", "your", "على", "عن", "في", "من", "ما", "ماذا",
  "كيف", "هذا", "هذه",
]);

function normalize(text) {
  return String(text ?? "").toLocaleLowerCase().normalize("NFKC");
}

export function tokenize(text) {
  return normalize(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !stopWords.has(word));
}

export function splitMarkdownIntoSections(markdown, maxChunkLength = 2600) {
  const sections = [];
  let heading = "Course introduction";
  let chapter = null;
  let paragraphs = [];

  const flush = () => {
    if (!paragraphs.length) return;
    const sectionText = paragraphs.join("\n\n").trim();
    for (let start = 0; start < sectionText.length; start += maxChunkLength) {
      sections.push({
        heading,
        chapter,
        text: sectionText.slice(start, start + maxChunkLength).trim(),
      });
    }
    paragraphs = [];
  };

  for (const block of String(markdown ?? "").split(/\n\s*\n/)) {
    const match = block.trim().match(/^(#{1,3})\s+(.+)$/);
    if (match) {
      flush();
      heading = match[2].trim();
      if (match[1].length <= 2) {
        chapter = /^chapter\s+\d+\b/i.test(heading) ? heading : null;
      }
    } else if (block.trim() && block.trim() !== "---PAGE---") {
      paragraphs.push(block.trim());
    }
  }
  flush();
  return sections;
}

function expandedQuestionTokens(question) {
  const normalized = normalize(question);
  const tokens = tokenize(normalized);
  if (/\bchapter\b|الفصل/u.test(normalized)) tokens.push("chapter");
  if (/\bgoal\b|أهداف?|هدف/u.test(normalized)) tokens.push("goal");
  if (/\btask\b|مهمة|مهام/u.test(normalized)) tokens.push("task");
  return [...new Set(tokens)];
}

export function retrieveCourseSections(
  question,
  courseBookPath,
  { limit = 3, maxTotalLength = 5600 } = {},
) {
  if (!courseBookPath || !fs.existsSync(courseBookPath)) return [];
  const tokens = expandedQuestionTokens(question);
  if (!tokens.length) return [];

  const markdown = fs.readFileSync(courseBookPath, "utf8");
  const normalizedQuestion = normalize(question);
  const chapterNumber =
    normalizedQuestion.match(/\bchapter\s+(\d+)\b/u)?.[1] ??
    normalizedQuestion.match(/الفصل\s+(\d+)/u)?.[1];
  const ranked = splitMarkdownIntoSections(markdown)
    .map((section, index) => {
      const title = normalize(section.heading);
      const text = normalize(section.text);
      const tokenScore = tokens.reduce(
        (total, token) =>
          total + (title.includes(token) ? 6 : 0) + (text.includes(token) ? 1 : 0),
        0,
      );
      const exactChapterScore =
        chapterNumber &&
        new RegExp(`\\bchapter\\s+${chapterNumber}\\b`, "u").test(
          normalize(section.chapter),
        )
          ? 100
          : 0;
      const score = tokenScore + exactChapterScore;
      return { ...section, index, score };
    })
    .filter((section) => section.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const exactChapterSections = chapterNumber
    ? ranked.filter((section) => section.score >= 100)
    : [];
  const candidates = exactChapterSections.length ? exactChapterSections : ranked;

  const selected = [];
  let used = 0;
  for (const section of candidates) {
    if (selected.length >= limit || used >= maxTotalLength) break;
    const excerpt = section.text.slice(0, maxTotalLength - used).trim();
    if (!excerpt) continue;
    selected.push({ heading: section.heading, excerpt });
    used += excerpt.length;
  }
  return selected;
}

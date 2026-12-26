import fs from "node:fs";
import path from "node:path";
import {
  splitMarkdownIntoSections,
  tokenize,
} from "./knowledge.js";

const ignoredDirectories = new Set([
  ".obsidian",
  ".trash",
  ".stfolder",
]);

function normalize(value) {
  return String(value ?? "").toLocaleLowerCase().normalize("NFKC");
}

function stripFrontmatter(markdown) {
  return String(markdown ?? "").replace(
    /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u,
    "",
  );
}

function relativeVaultPath(vaultDir, filePath) {
  return path
    .relative(path.resolve(vaultDir), filePath)
    .split(path.sep)
    .join("/");
}

export function listObsidianMarkdownFiles(
  vaultDir,
  { maxFiles = 2000 } = {},
) {
  if (!vaultDir) return [];

  const root = path.resolve(vaultDir);

  try {
    if (!fs.statSync(root).isDirectory()) return [];
  } catch {
    return [];
  }

  const files = [];

  const walk = (directory) => {
    if (files.length >= maxFiles) return;

    let entries;
    try {
      entries = fs
        .readdirSync(directory, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) break;

      const fullPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        if (ignoredDirectories.has(entry.name.toLowerCase())) continue;
        walk(fullPath);
        continue;
      }

      if (
        entry.isFile() &&
        path.extname(entry.name).toLowerCase() === ".md"
      ) {
        files.push(fullPath);
      }
    }
  };

  walk(root);
  return files;
}

export function retrieveObsidianSections(
  question,
  vaultDir,
  {
    limit = 4,
    maxTotalLength = 5000,
    maxFiles = 2000,
  } = {},
) {
  const tokens = tokenize(question);
  if (!tokens.length) return [];

  const candidates = [];

  for (const filePath of listObsidianMarkdownFiles(vaultDir, { maxFiles })) {
    let markdown;

    try {
      markdown = fs.readFileSync(filePath, "utf8");
      markdown = stripFrontmatter(markdown);
    } catch {
      continue;
    }

    const relativePath = relativeVaultPath(vaultDir, filePath);
    const noteTitle = path.basename(filePath, path.extname(filePath));
    const normalizedPath = normalize(relativePath);
    const normalizedTitle = normalize(noteTitle);

    const sections = splitMarkdownIntoSections(markdown);

    for (const [index, section] of sections.entries()) {
      const heading = normalize(section.heading);
      const text = normalize(section.text);

      const score = tokens.reduce(
        (total, token) =>
          total +
          (normalizedTitle.includes(token) ? 8 : 0) +
          (normalizedPath.includes(token) ? 5 : 0) +
          (heading.includes(token) ? 6 : 0) +
          (text.includes(token) ? 1 : 0),
        0,
      );

      if (score > 0) {
        candidates.push({
          path: relativePath,
          heading: section.heading,
          text: section.text,
          index,
          score,
        });
      }
    }
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.path.localeCompare(b.path) ||
      a.index - b.index,
  );

  const selected = [];
  let used = 0;

  for (const section of candidates) {
    if (selected.length >= limit || used >= maxTotalLength) break;

    const excerpt = section.text
      .slice(0, maxTotalLength - used)
      .trim();

    if (!excerpt) continue;

    selected.push({
      path: section.path,
      heading: section.heading,
      excerpt,
    });

    used += excerpt.length;
  }

  return selected;
}
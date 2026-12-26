import fs from "node:fs";
import path from "node:path";

const notesDirectoryName = "Emma Notes";
const windowsReservedName =
  /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/iu;

function requiredString(value, field, maxLength) {
  const text = String(value ?? "").trim();

  if (!text) {
    throw new Error(`${field} is required.`);
  }

  if (text.length > maxLength) {
    throw new Error(`${field} is too long.`);
  }

  return text;
}

function safeTitle(value) {
  const title = requiredString(value, "title", 120).normalize("NFKC");

  if (
    title.includes("..") ||
    /[<>:"/\\|?*\u0000-\u001F]/u.test(title)
  ) {
    throw new Error("The note title contains an unsafe path character.");
  }

  const cleaned = title
    .replace(/\s+/gu, " ")
    .replace(/[. ]+$/gu, "")
    .trim();

  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new Error("The note title is invalid.");
  }

  if (windowsReservedName.test(cleaned)) {
    throw new Error("The note title is reserved by Windows.");
  }

  return cleaned;
}

function existingRealVault(vaultDir) {
  const requested = requiredString(vaultDir, "Obsidian vault directory", 4096);
  const resolved = path.resolve(requested);

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new Error("The configured Obsidian vault does not exist.");
  }

  if (!stat.isDirectory()) {
    throw new Error("The configured Obsidian vault is not a directory.");
  }

  return fs.realpathSync(resolved);
}

function ensureSafeNotesDirectory(root) {
  const notesDirectory = path.join(root, notesDirectoryName);

  if (fs.existsSync(notesDirectory)) {
    const stat = fs.lstatSync(notesDirectory);

    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("The Emma Notes location is not a safe directory.");
    }
  } else {
    fs.mkdirSync(notesDirectory);
  }

  const realNotesDirectory = fs.realpathSync(notesDirectory);
  const relative = path.relative(root, realNotesDirectory);

  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error("The Emma Notes directory escapes the Obsidian vault.");
  }

  return realNotesDirectory;
}

export function saveObsidianNote(
  vaultDir,
  {
    title,
    content,
  } = {},
) {
  const root = existingRealVault(vaultDir);
  const noteTitle = safeTitle(title);
  const noteContent = requiredString(content, "content", 20000);

  const notesDirectory = ensureSafeNotesDirectory(root);
  const filename = `${noteTitle}.md`;
  const destination = path.join(notesDirectory, filename);

  const relativeDestination = path.relative(notesDirectory, destination);

  if (
    relativeDestination === ".." ||
    relativeDestination.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeDestination)
  ) {
    throw new Error("The requested note escapes the Emma Notes directory.");
  }

  const markdown = `# ${noteTitle}\n\n${noteContent}\n`;

  try {
    fs.writeFileSync(destination, markdown, {
      encoding: "utf8",
      flag: "wx",
    });
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new Error(
        "A note with this title already exists. Emma did not overwrite it.",
      );
    }

    throw error;
  }

  return {
    ok: true,
    title: noteTitle,
    path: `${notesDirectoryName}/${filename}`,
  };
}

import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { retrieveCourseSections } from "../src/knowledge.js";

const courseBookPath = fileURLToPath(
  new URL("../../docs/textbook_content.md", import.meta.url),
);

test("course retrieval chooses the requested chapter and its exercises", () => {
  const sections = retrieveCourseSections(
    "Teach me Chapter 1 step by step",
    courseBookPath,
  );
  assert.equal(sections[0].heading, "Chapter 1 - Programs, files, and running code");
  assert.ok(sections.some((section) => section.heading === "Your first experiment"));
  assert.ok(sections.every((section) => !section.heading.startsWith("Chapter 15")));
});

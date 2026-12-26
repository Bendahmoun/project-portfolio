import test from "node:test";
import assert from "node:assert/strict";
import {
  commandDefinitions,
  executeCommand,
  formatToday,
  isAllowedContext,
  isAllowedGuild,
  isAllowedUser,
  MAX_ASK_LENGTH,
  MAX_CAPTURE_LENGTH,
} from "../src/commands.js";

function options({ strings = {}, integers = {} } = {}) {
  return {
    getString: (name) => strings[name],
    getInteger: (name) => integers[name],
  };
}

test("the bot authorizes only the configured user and guild together", () => {
  assert.equal(isAllowedUser("123", "123"), true);
  assert.equal(isAllowedUser("999", "123"), false);
  assert.equal(isAllowedUser("123", ""), false);
  assert.equal(isAllowedGuild("456", "456"), true);
  assert.equal(isAllowedGuild(null, "456"), false);
  assert.equal(isAllowedContext("123", "456", "123", "456"), true);
  assert.equal(isAllowedContext("123", "999", "123", "456"), false);
});

test("slash command definitions enforce the capture and ask limits", () => {
  const capture = commandDefinitions.find((command) => command.name === "capture");
  const ask = commandDefinitions.find((command) => command.name === "ask");
  assert.equal(
    capture.options.find((option) => option.name === "text").max_length,
    MAX_CAPTURE_LENGTH,
  );
  assert.equal(
    ask.options.find((option) => option.name === "message").max_length,
    MAX_ASK_LENGTH,
  );
});

test("today formatting includes at most eight open tasks and their IDs", () => {
  const tasks = Array.from({ length: 10 }, (_, index) => ({
    id: index + 1,
    title: `Task ${index + 1}`,
    status: "open",
    due_date: index === 0 ? "2026-09-03" : null,
  }));
  tasks.splice(2, 0, { id: 99, title: "Already done", status: "done" });
  const output = formatToday({ tasks });
  assert.match(output, /#1 - Task 1 \(due 2026-09-03\)/u);
  assert.doesNotMatch(output, /Already done/u);
  assert.match(output, /#8 - Task 8/u);
  assert.doesNotMatch(output, /#9 - Task 9/u);
});

test("today formatting is gentle when there are no open tasks", () => {
  assert.match(formatToday({ tasks: [] }), /gentle/iu);
  assert.match(
    formatToday({ tasks: [{ id: 1, title: "Done", status: "done" }] }),
    /gentle/iu,
  );
});

test("capture validates kind and 500-character text before using the API", async () => {
  const calls = [];
  const api = {
    capture: async (...values) => {
      calls.push(values);
      return { id: 14 };
    },
  };
  const content = "x".repeat(MAX_CAPTURE_LENGTH);
  assert.equal(
    await executeCommand(
      "capture",
      options({ strings: { text: content, kind: "note" } }),
      api,
    ),
    "Capture saved with ID #14.",
  );
  assert.deepEqual(calls, [[content, "note"]]);

  await assert.rejects(
    executeCommand(
      "capture",
      options({
        strings: { text: "x".repeat(MAX_CAPTURE_LENGTH + 1), kind: "note" },
      }),
      api,
    ),
    /at most 500/u,
  );
  await assert.rejects(
    executeCommand(
      "capture",
      options({ strings: { text: "hello", kind: "journal" } }),
      api,
    ),
    /Invalid capture kind/u,
  );
  assert.equal(calls.length, 1);
});

test("done accepts only a positive numeric task ID", async () => {
  const api = {
    completeTask: async (id) => ({ id, title: "Study\nfunctions" }),
  };
  assert.equal(
    await executeCommand(
      "done",
      options({ integers: { id: 7 } }),
      api,
    ),
    "Completed: Study functions",
  );
  await assert.rejects(
    executeCommand("done", options({ integers: { id: 0 } }), api),
    /positive whole number/u,
  );
});

test("ask validates 1000-character input and returns the local answer", async () => {
  const calls = [];
  const api = {
    ask: async (message) => {
      calls.push(message);
      return { answer: "A local answer." };
    },
  };
  const message = "q".repeat(MAX_ASK_LENGTH);
  const result = await executeCommand(
    "ask",
    options({ strings: { message } }),
    api,
  );
  assert.match(result, /^A local answer\./u);
  assert.deepEqual(calls, [message]);
  await assert.rejects(
    executeCommand(
      "ask",
      options({ strings: { message: "q".repeat(MAX_ASK_LENGTH + 1) } }),
      api,
    ),
    /at most 1000/u,
  );
  assert.equal(calls.length, 1);
});

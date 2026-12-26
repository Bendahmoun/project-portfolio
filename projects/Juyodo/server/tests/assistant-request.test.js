import assert from "node:assert/strict";
import test from "node:test";
import {
  assistantFailureMessage,
  createAssistantRequestController,
} from "../../dashboard/assistant-request.js";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolveValue, rejectValue) => {
    resolve = resolveValue;
    reject = rejectValue;
  });
  return { promise, resolve, reject };
}

function controllerHarness(send) {
  const messages = [];
  const locks = [];
  const controller = createAssistantRequestController({
    send,
    onLock: (locked) => locks.push(locked),
    onPending: (request) => {
      const user = { type: "user", text: request.message };
      const pending = { type: "pending", text: "Emma is thinking…" };
      messages.push(user, pending);
      return { user, pending };
    },
    onSuccess: (response, view) => {
      view.pending.type = "assistant";
      view.pending.text = response.answer;
    },
    onFailure: (message, view) => {
      messages.splice(messages.indexOf(view.user), 1);
      view.pending.type = "error";
      view.pending.text = message;
    },
  });
  return { controller, messages, locks };
}

test("one Assistant submission produces one user message", async () => {
  const harness = controllerHarness(async () => ({
    source: "ollama",
    answer: "One answer",
  }));
  const result = await harness.controller.submit({ message: "One question" });
  assert.equal(result.ok, true);
  assert.equal(
    harness.messages.filter((message) => message.type === "user").length,
    1,
  );
  assert.equal(
    harness.messages.filter((message) => message.type === "assistant").length,
    1,
  );
});

test("Assistant pending state locks out duplicate submissions", async () => {
  const response = deferred();
  let sends = 0;
  const harness = controllerHarness(async () => {
    sends += 1;
    return response.promise;
  });

  const first = harness.controller.submit({ message: "First" });
  const duplicate = await harness.controller.submit({ message: "Duplicate" });
  assert.equal(duplicate.accepted, false);
  assert.equal(duplicate.reason, "pending");
  assert.equal(sends, 1);
  assert.equal(harness.controller.pending, true);
  assert.deepEqual(harness.locks, [true]);
  assert.deepEqual(
    harness.messages.map((message) => message.type),
    ["user", "pending"],
  );

  response.resolve({ source: "ollama", answer: "Done" });
  await first;
  assert.equal(harness.controller.pending, false);
  assert.deepEqual(harness.locks, [true, false]);
});

test("failed Assistant requests recover without leaving duplicate user messages", async () => {
  let attempt = 0;
  const harness = controllerHarness(async () => {
    attempt += 1;
    if (attempt === 1) throw new Error("network stopped");
    return { source: "ollama", answer: "Recovered answer" };
  });

  const failed = await harness.controller.submit({ message: "Try this" });
  assert.equal(failed.ok, false);
  assert.equal(harness.controller.pending, false);
  assert.deepEqual(
    harness.messages.map((message) => message.type),
    ["error"],
  );

  const recovered = await harness.controller.submit({ message: "Try this" });
  assert.equal(recovered.ok, true);
  assert.equal(attempt, 2);
  assert.equal(
    harness.messages.filter((message) => message.type === "user").length,
    1,
  );
  assert.equal(
    harness.messages.filter((message) => message.text === "Recovered answer")
      .length,
    1,
  );
  assert.deepEqual(harness.locks, [true, false, true, false]);
});

test("a successful second question is accepted after the first response", async () => {
  const asked = [];
  const harness = controllerHarness(async (request) => {
    asked.push(request.message);
    return { source: "ollama", answer: `Answer ${asked.length}` };
  });

  const first = await harness.controller.submit({ message: "Question one" });
  const second = await harness.controller.submit({ message: "Question two" });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(asked, ["Question one", "Question two"]);
  assert.equal(
    harness.messages.filter((message) => message.type === "assistant").length,
    2,
  );
});

test("a local fallback is presented as one understandable failure", async () => {
  const harness = controllerHarness(async () => ({
    source: "local-fallback",
    errorCode: "ollama-resource",
    answer: "Emma needs more available memory. Please try again.",
  }));
  const result = await harness.controller.submit({ message: "Question" });
  assert.equal(result.ok, false);
  assert.deepEqual(
    harness.messages.map((message) => message.type),
    ["error"],
  );
  assert.equal(
    harness.messages[0].text,
    "Emma needs more available memory. Please try again.",
  );
  assert.match(assistantFailureMessage(new Error("offline")), /Ollama/);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  createInteractionHandler,
  truncateDiscordContent,
} from "../src/interaction-handler.js";

const allowedUserId = "323456789012345678";
const guildId = "223456789012345678";

function makeInteraction(overrides = {}) {
  const calls = [];
  return {
    calls,
    deferred: false,
    replied: false,
    guildId,
    user: { id: allowedUserId },
    commandName: "today",
    options: {},
    isChatInputCommand: () => true,
    async reply(payload) {
      calls.push(["reply", payload]);
      this.replied = true;
    },
    async deferReply(payload) {
      calls.push(["deferReply", payload]);
      this.deferred = true;
    },
    async editReply(payload) {
      calls.push(["editReply", payload]);
    },
    ...overrides,
  };
}

test("wrong-user, wrong-guild, and DM commands are rejected before API access", async () => {
  let apiCalls = 0;
  const handler = createInteractionHandler({
    guildId,
    allowedUserId,
    api: { today: async () => apiCalls++ },
  });
  for (const candidate of [
    makeInteraction({ user: { id: "999999999999999999" } }),
    makeInteraction({ guildId: "999999999999999999" }),
    makeInteraction({ guildId: null }),
  ]) {
    await handler(candidate);
    assert.equal(candidate.calls.length, 1);
    assert.equal(candidate.calls[0][0], "reply");
    assert.equal(candidate.calls[0][1].ephemeral, true);
    assert.deepEqual(candidate.calls[0][1].allowedMentions, { parse: [] });
  }
  assert.equal(apiCalls, 0);
});

test("an authorized command is deferred privately and disables mentions", async () => {
  const candidate = makeInteraction();
  const handler = createInteractionHandler({
    guildId,
    allowedUserId,
    api: {
      today: async () => ({
        tasks: [{ id: 4, title: "Review @everyone", status: "open" }],
      }),
    },
  });
  await handler(candidate);

  assert.deepEqual(candidate.calls[0], ["deferReply", { ephemeral: true }]);
  assert.equal(candidate.calls[1][0], "editReply");
  assert.match(candidate.calls[1][1].content, /#4 - Review @everyone/u);
  assert.deepEqual(candidate.calls[1][1].allowedMentions, { parse: [] });
});

test("command failures return a generic message and do not leak error details", async () => {
  const candidate = makeInteraction();
  const logged = [];
  const handler = createInteractionHandler({
    guildId,
    allowedUserId,
    api: {
      today: async () => {
        throw new Error("private-test-token should not appear");
      },
    },
    logger: { error: (...values) => logged.push(values) },
  });
  await handler(candidate);

  const response = candidate.calls.at(-1)[1].content;
  assert.match(response, /could not complete/u);
  assert.doesNotMatch(response, /private-test-token/u);
  assert.doesNotMatch(JSON.stringify(logged), /private-test-token/u);
});

test("Discord output is bounded below the platform message limit", () => {
  const content = truncateDiscordContent("x".repeat(5000));
  assert.ok(content.length <= 1900);
  assert.match(content, /\[truncated\]/u);
});

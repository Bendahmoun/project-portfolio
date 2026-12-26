import test from "node:test";
import assert from "node:assert/strict";
import { registerGuildCommands } from "../src/registration.js";

test("registration uses only the guild-scoped application command route", async () => {
  const calls = [];
  const commands = [{ name: "today" }];
  const response = await registerGuildCommands({
    rest: {
      put: async (...values) => {
        calls.push(values);
        return { ok: true };
      },
    },
    applicationGuildCommands: (clientId, guildId) =>
      `/applications/${clientId}/guilds/${guildId}/commands`,
    clientId: "123456789012345678",
    guildId: "223456789012345678",
    commands,
  });

  assert.deepEqual(calls, [
    [
      "/applications/123456789012345678/guilds/223456789012345678/commands",
      { body: commands },
    ],
  ]);
  assert.deepEqual(response, { ok: true });
});

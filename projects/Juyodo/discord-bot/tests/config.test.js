import test from "node:test";
import assert from "node:assert/strict";
import { loadDiscordConfig } from "../src/config.js";

const validEnv = {
  DISCORD_TOKEN: "test-token-kept-private",
  DISCORD_CLIENT_ID: "123456789012345678",
  DISCORD_GUILD_ID: "223456789012345678",
  DISCORD_ALLOWED_USER_ID: "323456789012345678",
  AYOUB_OS_URL: "http://127.0.0.1:8787/",
  AYOUB_OS_TOKEN: "local-api-token",
};

test("Discord config validates IDs and normalizes the local API URL", () => {
  const config = loadDiscordConfig(validEnv);
  assert.equal(config.guildId, validEnv.DISCORD_GUILD_ID);
  assert.equal(config.allowedUserId, validEnv.DISCORD_ALLOWED_USER_ID);
  assert.equal(config.apiUrl, "http://127.0.0.1:8787");
  assert.equal(Object.isFrozen(config), true);
});

test("Discord config rejects missing, placeholder, and malformed private values", () => {
  assert.throws(
    () => loadDiscordConfig({ ...validEnv, DISCORD_TOKEN: "" }),
    /DISCORD_TOKEN/u,
  );
  assert.throws(
    () =>
      loadDiscordConfig({
        ...validEnv,
        DISCORD_TOKEN: "replace-with-your-private-bot-token",
      }),
    /example value/u,
  );
  assert.throws(
    () => loadDiscordConfig({ ...validEnv, DISCORD_GUILD_ID: "123" }),
    /17 to 20 digit/u,
  );
  assert.throws(
    () => loadDiscordConfig({ ...validEnv, AYOUB_OS_URL: "http://10.0.0.5:8787" }),
    /loopback/u,
  );
});

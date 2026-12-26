import { normalizeLocalApiUrl } from "./api-client.js";

const PLACEHOLDER = /^(?:paste|replace|your)(?:-|\b)/iu;
const SNOWFLAKE = /^\d{17,20}$/u;

function requiredValue(env, name) {
  const value = env[name]?.trim();
  if (!value || PLACEHOLDER.test(value)) {
    throw new Error(`${name} is missing or still contains an example value.`);
  }
  return value;
}

function snowflake(env, name) {
  const value = requiredValue(env, name);
  if (!SNOWFLAKE.test(value)) {
    throw new Error(`${name} must be a 17 to 20 digit Discord ID.`);
  }
  return value;
}

export function loadDiscordConfig(env = process.env) {
  return Object.freeze({
    token: requiredValue(env, "DISCORD_TOKEN"),
    clientId: snowflake(env, "DISCORD_CLIENT_ID"),
    guildId: snowflake(env, "DISCORD_GUILD_ID"),
    allowedUserId: snowflake(env, "DISCORD_ALLOWED_USER_ID"),
    apiUrl: normalizeLocalApiUrl(
      env.AYOUB_OS_URL?.trim() || "http://127.0.0.1:8787",
    ),
    apiToken: env.AYOUB_OS_TOKEN?.trim() ?? "",
  });
}

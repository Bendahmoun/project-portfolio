import { Client, Events, GatewayIntentBits } from "discord.js";
import { createApiClient } from "./api-client.js";
import { loadDiscordConfig } from "./config.js";
import { createInteractionHandler } from "./interaction-handler.js";

const config = loadDiscordConfig();
const api = createApiClient(config.apiUrl, config.apiToken);
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const handleInteraction = createInteractionHandler({
  guildId: config.guildId,
  allowedUserId: config.allowedUserId,
  api,
});

client.once(Events.ClientReady, () =>
  console.log("Ayoub OS bot is ready. Discord Gateway connected."),
);
client.on(Events.InteractionCreate, handleInteraction);

await client.login(config.token);

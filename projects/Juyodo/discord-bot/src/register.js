import { REST, Routes } from "discord.js";
import { loadDiscordConfig } from "./config.js";
import { registerGuildCommands } from "./registration.js";

const config = loadDiscordConfig();

const rest = new REST({ version: "10" }).setToken(config.token);
await registerGuildCommands({
  rest,
  applicationGuildCommands: Routes.applicationGuildCommands,
  clientId: config.clientId,
  guildId: config.guildId,
});
console.log("Ayoub OS slash commands were registered in the private server.");

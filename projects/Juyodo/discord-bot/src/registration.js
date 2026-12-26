import { commandDefinitions } from "./commands.js";

export async function registerGuildCommands({
  rest,
  applicationGuildCommands,
  clientId,
  guildId,
  commands = commandDefinitions,
}) {
  const route = applicationGuildCommands(clientId, guildId);
  return rest.put(route, { body: commands });
}

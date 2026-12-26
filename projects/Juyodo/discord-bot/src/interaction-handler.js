import { executeCommand, isAllowedContext } from "./commands.js";

const UNAUTHORIZED_MESSAGE = "This private bot is not authorized here.";
const FAILURE_MESSAGE =
  "Ayoub OS could not complete that command. Check that the local app is running, then try again.";

export function truncateDiscordContent(value, maximum = 1900) {
  const content = String(value ?? "");
  if (content.length <= maximum) return content;
  return `${content.slice(0, maximum - 16).trimEnd()}\n\n_[truncated]_`;
}

function replyPayload(content, includeEphemeral = false) {
  return {
    content: truncateDiscordContent(content),
    allowedMentions: { parse: [] },
    ...(includeEphemeral ? { ephemeral: true } : {}),
  };
}

export function createInteractionHandler({
  guildId,
  allowedUserId,
  api,
  logger = console,
}) {
  return async function handleInteraction(interaction) {
    if (!interaction.isChatInputCommand()) return;

    if (
      !isAllowedContext(
        interaction.user.id,
        interaction.guildId,
        allowedUserId,
        guildId,
      )
    ) {
      await interaction.reply(replyPayload(UNAUTHORIZED_MESSAGE, true));
      return;
    }

    try {
      await interaction.deferReply({ ephemeral: true });
      const answer = await executeCommand(
        interaction.commandName,
        interaction.options,
        api,
      );
      await interaction.editReply(replyPayload(answer));
    } catch (error) {
      logger.error?.("Ayoub OS Discord command failed.", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      const payload = replyPayload(FAILURE_MESSAGE);
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, ephemeral: true });
      }
    }
  };
}

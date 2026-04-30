// src/events/interactionCreate.js
import { Events, EmbedBuilder, MessageFlags } from 'discord.js';
import { config } from '../config.js';
import { canUseSlashCommands } from '../utils/Permissions.js';
import { PALETTE, GLYPH } from '../utils/Embeds.js';

export default {
  name: Events.InteractionCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Interaction} interaction
   */
  async execute(client, interaction) {
    if (!interaction.isChatInputCommand()) return;
    const cmd = client.commands.get(interaction.commandName);
    if (!cmd) return;

    // Commands are guild-scoped even if Discord also enforces InteractionContextType.
    // Double-check guild context for edge cases such as stale clients or invites.
    if (!interaction.inGuild() || !interaction.guild) {
      return safeReply(interaction, {
        title: 'Server only',
        description: 'These commands can only be used inside a server.',
        accent: PALETTE.warn,
      });
    }

    if (
      config.discord.commandAllowedUserIds.length > 0
      && !canUseSlashCommands(interaction.user.id, interaction.guild)
    ) {
      return safeReply(interaction, {
        title: 'Access denied',
        description: 'You are not authorized to use these commands.',
        accent: PALETTE.offline,
      });
    }

    const t0 = Date.now();
    try {
      await cmd.execute(client, interaction);
    } catch (err) {
      const ms = Date.now() - t0;
      client.log.error(`Command '${interaction.commandName}' failed after ${ms}ms`, err);
      await safeReply(interaction, {
        title: 'Unexpected error',
        description: 'Something went wrong while running this command. The incident has been logged.',
        accent: PALETTE.offline,
      });
    }
  },
};

/**
 * Safe reply accounting for interaction token TTL and replied/deferred state.
 *
 * @param {import('discord.js').ChatInputCommandInteraction|import('discord.js').BaseInteraction} interaction
 * @param {{ title: string, description: string, accent: number }} props
 */
async function safeReply(interaction, { title, description, accent }) {
  if (!interaction.isRepliable?.()) return;
  const embed = new EmbedBuilder()
    .setColor(accent)
    .setTitle(`${GLYPH.spark}  ${title}`)
    .setDescription(description);
  const payload = { embeds: [embed], flags: MessageFlags.Ephemeral };
  try {
    if (interaction.replied) {
      await interaction.followUp(payload);
    } else if (interaction.deferred) {
      await interaction.editReply({ embeds: [embed] });
    } else {
      await interaction.reply(payload);
    }
  } catch {
    // Token expired or already acknowledged — swallow.
  }
}

// src/commands/status.js
import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { GUARD_COLORS } from '../utils/AuditLogger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('status')
    .setDescription("Show this server's live guard status.")
    .setDMPermission(false),

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(client, interaction) {
    const settings = client.getSettings(interaction.guild.id);
    const wl = client.whitelist.get(interaction.guild.id) ?? new Map();
    const tally = { owner: 0, admin: 0, bypass: 0 };
    for (const tier of wl.values()) tally[tier] = (tally[tier] ?? 0) + 1;

    const ledgerSize = [...client.actionLedger.keys()].filter((k) => k.startsWith(`${interaction.guild.id}:`)).length;

    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(settings.guardEnabled ? GUARD_COLORS.ok : GUARD_COLORS.detect)
          .setTitle('🛡️ Guard Status')
          .setDescription(
            [
              `**Status:** ${settings.guardEnabled ? '🟢 active' : '🔴 disabled'}`,
              `**Lockdown:** ${settings.lockdownActive ? '🚨 ACTIVE' : 'inactive'}`,
              `**Punishment:** \`${settings.punishment}\``,
              `**Threshold:** \`${settings.actionLimit}\` / \`${settings.actionWindowMs / 1000}s\``,
              `**Whitelist:** owner=${tally.owner ?? 0} · admin=${tally.admin ?? 0} · bypass=${tally.bypass ?? 0}`,
              `**Live actors tracked:** ${ledgerSize}`,
              `**Ping:** \`${client.ws.ping}ms\``,
            ].join('\n'),
          ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};

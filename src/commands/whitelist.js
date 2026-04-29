// src/commands/whitelist.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  MessageFlags,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { GUARD_COLORS } from '../utils/AuditLogger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('whitelist')
    .setDescription('Tiered guard whitelist (owner/admin/bypass).')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Add or update a whitelist entry.')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('tier')
            .setDescription('Tier')
            .setRequired(true)
            .addChoices(
              { name: 'owner — full control', value: 'owner' },
              { name: 'admin — manage guard', value: 'admin' },
              { name: 'bypass — ignored by guard', value: 'bypass' },
            ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('Remove a whitelist entry.')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Show the whitelist.')),

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').ChatInputCommandInteraction} interaction
   */
  async execute(client, interaction) {
    if (!canManageGuard(client, interaction.guild, interaction.user.id)) {
      return interaction.reply({
        content: '❌ Bu komutu kullanma yetkiniz yok.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();

    if (sub === 'add') {
      const user = interaction.options.getUser('user', true);
      const tier = interaction.options.getString('tier', true);
      await client.addWhitelist(interaction.guild.id, user.id, tier, interaction.user.id);
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.ok)
            .setTitle('🛡️ Whitelist Updated')
            .setDescription(`<@${user.id}> → tier **${tier}**`),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'remove') {
      const user = interaction.options.getUser('user', true);
      await client.removeWhitelist(interaction.guild.id, user.id);
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.info)
            .setTitle('🛡️ Whitelist Updated')
            .setDescription(`<@${user.id}> kaldırıldı.`),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const map = client.whitelist.get(interaction.guild.id) ?? new Map();
    const lines = [...map.entries()].map(([uid, tier]) => `• <@${uid}> — \`${tier}\``);
    return interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(GUARD_COLORS.info)
          .setTitle('🛡️ Whitelist')
          .setDescription(lines.length ? lines.join('\n') : '_boş_'),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};

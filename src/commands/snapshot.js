// src/commands/snapshot.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  MessageFlags,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { captureSnapshot, restoreSnapshot } from '../utils/Snapshot.js';
import { GUARD_COLORS } from '../utils/AuditLogger.js';

export default {
  data: new SlashCommandBuilder()
    .setName('snapshot')
    .setDescription('Backup / restore role hierarchy and channel structure.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('create')
        .setDescription('Create a snapshot.')
        .addStringOption((o) => o.setName('name').setDescription('Label').setRequired(true).setMaxLength(64)),
    )
    .addSubcommand((s) => s.setName('list').setDescription('List recent snapshots.'))
    .addSubcommand((s) =>
      s
        .setName('restore')
        .setDescription('Restore a snapshot by id.')
        .addIntegerOption((o) => o.setName('id').setDescription('Snapshot id').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('delete')
        .setDescription('Delete a snapshot by id.')
        .addIntegerOption((o) => o.setName('id').setDescription('Snapshot id').setRequired(true)),
    ),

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
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'create') {
      const name = interaction.options.getString('name', true);
      const payload = await captureSnapshot(interaction.guild);
      const id = await client.db.insertSnapshot(interaction.guild.id, name, payload, interaction.user.id);
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.ok)
            .setTitle('🛡️ Snapshot Created')
            .setDescription(`**#${id}** \`${name}\``)
            .addFields(
              { name: 'Roles', value: `${payload.roles.length}`, inline: true },
              { name: 'Channels', value: `${payload.channels.length}`, inline: true },
            ),
        ],
      });
    }

    if (sub === 'list') {
      const rows = await client.db.listSnapshots(interaction.guild.id);
      const lines = rows.map((r) => `• **#${r.id}** \`${r.name}\` — <@${r.createdBy}> · <t:${Math.floor(r.createdAt.getTime() / 1000)}:R>`);
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.info)
            .setTitle('🛡️ Snapshots')
            .setDescription(lines.length ? lines.join('\n') : '_kayıt yok_'),
        ],
      });
    }

    if (sub === 'restore') {
      const id = interaction.options.getInteger('id', true);
      const snap = await client.db.getSnapshot(id, interaction.guild.id);
      if (!snap) {
        return interaction.editReply({ content: '❌ Snapshot bulunamadı.' });
      }
      const result = await restoreSnapshot(interaction.guild, snap.payload);
      return interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.ok)
            .setTitle('🛡️ Snapshot Restored')
            .setDescription(`Snapshot **#${snap.id}** \`${snap.name}\``)
            .addFields(
              { name: 'Roles created', value: `${result.rolesCreated}`, inline: true },
              { name: 'Channels created', value: `${result.channelsCreated}`, inline: true },
            ),
        ],
      });
    }

    if (sub === 'delete') {
      const id = interaction.options.getInteger('id', true);
      await client.db.deleteSnapshot(id, interaction.guild.id);
      return interaction.editReply({ content: `🗑️ Snapshot #${id} silindi.` });
    }
  },
};

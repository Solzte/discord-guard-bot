// src/commands/snapshot.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  InteractionContextType,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { captureSnapshot, restoreSnapshot } from '../utils/Snapshot.js';
import { PALETTE, GLYPH, baseEmbed, section } from '../utils/Embeds.js';

export default {
  data: new SlashCommandBuilder()
    .setName('snapshot')
    .setDescription('Backup / restore role hierarchy and channel structure.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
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
    if (!canManageGuard(interaction.guild, interaction.user.id)) {
      const denied = baseEmbed(interaction, { accent: PALETTE.offline })
        .setTitle(`${GLYPH.spark}  Access denied`)
        .setDescription('You do not have permission to manage snapshots on this server.');
      return interaction.reply({ embeds: [denied], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'create') {
      const name = interaction.options.getString('name', true);
      const payload = await captureSnapshot(interaction.guild);
      const id = await client.db.insertSnapshot(interaction.guild.id, name, payload, interaction.user.id);

      const embed = baseEmbed(interaction, { accent: PALETTE.online, withThumbnail: true })
        .setTitle(`${GLYPH.spark}  Snapshot captured`)
        .setDescription(`Reference \`#${id}\` ${GLYPH.bullet} \`${name}\``)
        .addFields(
          { name: section('Roles'), value: `\`${payload.roles.length}\` archived`, inline: true },
          { name: section('Channels'), value: `\`${payload.channels.length}\` archived`, inline: true },
          {
            name: section('Restore'),
            value: `Run \`/snapshot restore id:${id}\` to rebuild missing structure.`,
            inline: false,
          },
        );

      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'list') {
      const rows = await client.db.listSnapshots(interaction.guild.id);
      const embed = baseEmbed(interaction, { accent: PALETTE.info });

      if (!rows.length) {
        embed
          .setTitle(`${GLYPH.card}  Snapshots`)
          .setDescription(
            `_No snapshots stored yet._\nUse \`/snapshot create name:<label>\` to capture the current structure.`,
          );
        return interaction.editReply({ embeds: [embed] });
      }

      const lines = rows.map((r) => {
        const ts = Math.floor(r.createdAt.getTime() / 1000);
        return `\`#${String(r.id).padStart(3, '0')}\`  ${GLYPH.bullet}  **${r.name}**\n${GLYPH.divider} <@${r.createdBy}> ${GLYPH.bullet} <t:${ts}:R> ${GLYPH.bullet} <t:${ts}:f>`;
      });

      embed
        .setTitle(`${GLYPH.card}  Snapshots`)
        .setDescription(lines.join('\n\n'))
        .addFields({
          name: section('Total'),
          value: `\`${rows.length}\` saved`,
          inline: true,
        });

      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'restore') {
      const id = interaction.options.getInteger('id', true);
      const snap = await client.db.getSnapshot(id, interaction.guild.id);
      if (!snap) {
        const embed = baseEmbed(interaction, { accent: PALETTE.warn })
          .setTitle(`${GLYPH.spark}  Snapshot not found`)
          .setDescription(`No snapshot with id \`#${id}\` exists for this server.`);
        return interaction.editReply({ embeds: [embed] });
      }

      const result = await restoreSnapshot(interaction.guild, snap.payload);
      const success = result.errors === 0;
      const embed = baseEmbed(interaction, { accent: success ? PALETTE.online : PALETTE.warn })
        .setTitle(`${GLYPH.spark}  ${success ? 'Snapshot restored' : 'Snapshot restored with warnings'}`)
        .setDescription(`Reference \`#${snap.id}\` ${GLYPH.bullet} \`${snap.name}\``)
        .addFields(
          { name: section('Roles'), value: `\`${result.rolesCreated}\` created`, inline: true },
          { name: section('Channels'), value: `\`${result.channelsCreated}\` created`, inline: true },
          { name: section('Overwrites'), value: `\`${result.overwritesApplied}\` applied`, inline: true },
          { name: section('Errors'), value: `\`${result.errors}\``, inline: true },
        );

      return interaction.editReply({ embeds: [embed] });
    }

    if (sub === 'delete') {
      const id = interaction.options.getInteger('id', true);
      await client.db.deleteSnapshot(id, interaction.guild.id);
      const embed = baseEmbed(interaction, { accent: PALETTE.offline })
        .setTitle(`${GLYPH.spark}  Snapshot removed`)
        .setDescription(`Snapshot \`#${id}\` has been deleted from storage.`);
      return interaction.editReply({ embeds: [embed] });
    }
  },
};

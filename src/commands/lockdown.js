// src/commands/lockdown.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  PermissionsBitField,
  EmbedBuilder,
  ChannelType,
  MessageFlags,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { GUARD_COLORS, dispatchGuardLog, buildGuardEmbed } from '../utils/AuditLogger.js';

const TEXT_LIKE = new Set([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
]);

export default {
  data: new SlashCommandBuilder()
    .setName('lockdown')
    .setDescription('Emergency lockdown — disables @everyone messaging server-wide.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('engage').setDescription('Engage emergency lockdown.'))
    .addSubcommand((s) => s.setName('lift').setDescription('Lift emergency lockdown.')),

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

    const engage = interaction.options.getSubcommand() === 'engage';
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const everyoneId = interaction.guild.id;
    const reason = `Guard: lockdown ${engage ? 'engaged' : 'lifted'} by ${interaction.user.tag}`;

    let touched = 0;
    let failed = 0;

    const channels = interaction.guild.channels.cache.filter((c) => TEXT_LIKE.has(c.type));
    await Promise.all(
      [...channels.values()].map(async (ch) => {
        try {
          const allow = engage ? null : null;
          const denyBits = [
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.SendMessagesInThreads,
            PermissionsBitField.Flags.CreatePublicThreads,
            PermissionsBitField.Flags.CreatePrivateThreads,
            PermissionsBitField.Flags.AddReactions,
            PermissionsBitField.Flags.Speak,
          ];
          const overrides = engage
            ? Object.fromEntries(denyBits.map((b) => [b, false]))
            : Object.fromEntries(denyBits.map((b) => [b, null]));
          await ch.permissionOverwrites.edit(everyoneId, overrides, { reason });
          touched += 1;
        } catch {
          failed += 1;
        }
      }),
    );

    await client.patchSettings(interaction.guild.id, { lockdownActive: engage });

    await dispatchGuardLog(client, interaction.guild, {
      module: 'lockdown',
      action: engage ? 'engage' : 'lift',
      actorId: interaction.user.id,
      reverted: false,
      sanction: null,
      details: `touched=${touched} failed=${failed}`,
      embed: buildGuardEmbed({
        title: engage ? 'Lockdown Engaged' : 'Lockdown Lifted',
        color: engage ? GUARD_COLORS.sanction : GUARD_COLORS.ok,
        module: 'lockdown',
        actor: { id: interaction.user.id, tag: interaction.user.tag },
        fields: [
          { name: 'Channels affected', value: `${touched}`, inline: true },
          { name: 'Failed', value: `${failed}`, inline: true },
        ],
      }),
    });

    return interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setColor(engage ? GUARD_COLORS.sanction : GUARD_COLORS.ok)
          .setTitle(engage ? '🚨 Lockdown Engaged' : '✅ Lockdown Lifted')
          .setDescription(`Touched **${touched}** / failed **${failed}** channels.`),
      ],
    });
  },
};

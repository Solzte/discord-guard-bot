// src/commands/config.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { GUARD_COLORS } from '../utils/AuditLogger.js';

const MODULE_CHOICES = [
  { name: 'channels', value: 'channels' },
  { name: 'roles', value: 'roles' },
  { name: 'webhooks', value: 'webhooks' },
  { name: 'vanity', value: 'vanity' },
  { name: 'bots', value: 'bots' },
  { name: 'bans', value: 'bans' },
];

export default {
  data: new SlashCommandBuilder()
    .setName('config')
    .setDescription('Configure the guard for this server.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('show').setDescription('Show current configuration.'))
    .addSubcommand((s) =>
      s
        .setName('logchannel')
        .setDescription('Set the security log channel.')
        .addChannelOption((o) =>
          o
            .setName('channel')
            .setDescription('Text channel')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('toggle')
        .setDescription('Enable or disable a guard module.')
        .addStringOption((o) => o.setName('module').setDescription('Module').setRequired(true).addChoices(...MODULE_CHOICES))
        .addBooleanOption((o) => o.setName('enabled').setDescription('On/off').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('punishment')
        .setDescription('Set the default punishment for offenders.')
        .addStringOption((o) =>
          o
            .setName('mode')
            .setDescription('Punishment')
            .setRequired(true)
            .addChoices({ name: 'ban', value: 'ban' }, { name: 'kick', value: 'kick' }, { name: 'strip', value: 'strip' }),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('threshold')
        .setDescription('Set rapid-action threshold.')
        .addIntegerOption((o) => o.setName('limit').setDescription('Action count').setMinValue(1).setMaxValue(50).setRequired(true))
        .addIntegerOption((o) => o.setName('window').setDescription('Window in seconds').setMinValue(2).setMaxValue(300).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('enable')
        .setDescription('Master switch for the guard.')
        .addBooleanOption((o) => o.setName('on').setDescription('On/off').setRequired(true)),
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
    const settings = client.getSettings(interaction.guild.id);

    if (sub === 'show') {
      const mods = Object.entries(settings.modules)
        .map(([k, v]) => `${v ? '✅' : '❌'} \`${k}\``)
        .join(' · ');
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(GUARD_COLORS.info)
            .setTitle('🛡️ Guard Configuration')
            .setDescription(
              [
                `**Master:** ${settings.guardEnabled ? '🟢 enabled' : '🔴 disabled'}`,
                `**Lockdown:** ${settings.lockdownActive ? '🚨 ACTIVE' : 'inactive'}`,
                `**Log channel:** ${settings.logChannelId ? `<#${settings.logChannelId}>` : '_unset_'}`,
                `**Punishment:** \`${settings.punishment}\``,
                `**Threshold:** \`${settings.actionLimit}\` actions / \`${settings.actionWindowMs / 1000}s\``,
                `**Modules:** ${mods}`,
              ].join('\n'),
            ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'logchannel') {
      const channel = interaction.options.getChannel('channel', true);
      await client.patchSettings(interaction.guild.id, { logChannelId: channel.id });
      return interaction.reply({ content: `✅ Security log channel: <#${channel.id}>`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'toggle') {
      const mod = interaction.options.getString('module', true);
      const enabled = interaction.options.getBoolean('enabled', true);
      await client.patchSettings(interaction.guild.id, { modules: { [mod]: enabled } });
      return interaction.reply({ content: `✅ \`${mod}\` → ${enabled ? 'enabled' : 'disabled'}`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'punishment') {
      const mode = interaction.options.getString('mode', true);
      await client.patchSettings(interaction.guild.id, { punishment: mode });
      return interaction.reply({ content: `✅ Punishment → \`${mode}\``, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'threshold') {
      const limit = interaction.options.getInteger('limit', true);
      const window = interaction.options.getInteger('window', true);
      await client.patchSettings(interaction.guild.id, { actionLimit: limit, actionWindowMs: window * 1000 });
      return interaction.reply({ content: `✅ Threshold → \`${limit}\` / \`${window}s\``, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'enable') {
      const on = interaction.options.getBoolean('on', true);
      await client.patchSettings(interaction.guild.id, { guardEnabled: on });
      return interaction.reply({ content: `✅ Guard ${on ? 'enabled' : 'disabled'}`, flags: MessageFlags.Ephemeral });
    }
  },
};

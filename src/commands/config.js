// src/commands/config.js
import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  InteractionContextType,
} from 'discord.js';
import { canManageGuard } from '../utils/Permissions.js';
import { config } from '../config.js';
import {
  PALETTE,
  GLYPH,
  baseEmbed,
  statusEmbed,
  renderModules,
  section,
} from '../utils/Embeds.js';

const MODULE_CHOICES = [
  { name: 'channels', value: 'channels' },
  { name: 'roles', value: 'roles' },
  { name: 'webhooks', value: 'webhooks' },
  { name: 'vanity', value: 'vanity' },
  { name: 'bots', value: 'bots' },
  { name: 'bans', value: 'bans' },
];

const PUNISHMENT_CHOICES = [
  { name: 'ban', value: 'ban' },
  { name: 'kick', value: 'kick' },
  { name: 'strip', value: 'strip' },
];

export default {
  data: new SlashCommandBuilder()
    .setName('config')
    .setDescription('Configure the guard for this server.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('show').setDescription('Show current configuration.'))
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
          o.setName('mode').setDescription('Punishment').setRequired(true).addChoices(...PUNISHMENT_CHOICES),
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
    if (!canManageGuard(interaction.guild, interaction.user.id)) {
      const denied = statusEmbed(interaction, {
        title: 'Access denied',
        summary: 'You do not have permission to manage this configuration.',
        accent: PALETTE.offline,
      });
      return interaction.reply({ embeds: [denied], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();
    const settings = client.getSettings(interaction.guild.id);

    if (sub === 'show') {
      const trusted = config.discord.commandAllowedUserIds;
      const ledgerSize = [...client.actionLedger.keys()]
        .filter((k) => k.startsWith(`${interaction.guild.id}:`))
        .length;

      const accent = settings.guardEnabled ? PALETTE.online : PALETTE.offline;
      const masterLine = settings.guardEnabled
        ? `${GLYPH.on}  **Operational** — every active module is intercepting events.`
        : `${GLYPH.off}  **Standby** — every module is paused; nothing is being enforced.`;

      const embed = baseEmbed(interaction, { accent, withThumbnail: true })
        .setTitle('Server Console')
        .setDescription(masterLine)
        .addFields(
          {
            name: section('Enforcement'),
            value: [
              `Sanction \`${settings.punishment.toUpperCase()}\``,
              `Threshold \`${settings.actionLimit}\` ${GLYPH.arrow} \`${settings.actionWindowMs / 1000}s\` window`,
            ].join('\n'),
            inline: true,
          },
          {
            name: section('Telemetry'),
            value: [
              `Gateway \`${client.ws.ping}ms\``,
              `Ledger \`${ledgerSize}\` actor${ledgerSize === 1 ? '' : 's'}`,
            ].join('\n'),
            inline: true,
          },
          {
            name: section('Modules'),
            value: '```\n' + renderModules(settings.modules) + '\n```',
            inline: false,
          },
          {
            name: section('Access'),
            value: trusted.length
              ? `${GLYPH.bullet} \`${trusted.length}\` operator${trusted.length === 1 ? '' : 's'} via \`COMMAND_ALLOWED_USER_IDS\`\n${GLYPH.bullet} \`OWNER_ID\` and the guild owner are always trusted`
              : `${GLYPH.bullet} \`COMMAND_ALLOWED_USER_IDS\` is empty\n${GLYPH.bullet} Trusted operators: \`OWNER_ID\` and the guild owner only`,
            inline: false,
          },
        );

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'toggle') {
      const mod = interaction.options.getString('module', true);
      const enabled = interaction.options.getBoolean('enabled', true);
      await client.patchSettings(interaction.guild.id, { modules: { [mod]: enabled } });
      const embed = statusEmbed(interaction, {
        title: enabled ? 'Module enabled' : 'Module disabled',
        summary: `${enabled ? GLYPH.on : GLYPH.off}  \`${mod}\` is now **${enabled ? 'enabled' : 'disabled'}**.`,
        accent: enabled ? PALETTE.online : PALETTE.offline,
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'punishment') {
      const mode = interaction.options.getString('mode', true);
      await client.patchSettings(interaction.guild.id, { punishment: mode });
      const embed = statusEmbed(interaction, {
        title: 'Sanction updated',
        summary: `Default sanction set to \`${mode.toUpperCase()}\`.`,
        accent: PALETTE.brand,
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'threshold') {
      const limit = interaction.options.getInteger('limit', true);
      const window = interaction.options.getInteger('window', true);
      await client.patchSettings(interaction.guild.id, { actionLimit: limit, actionWindowMs: window * 1000 });
      const embed = statusEmbed(interaction, {
        title: 'Threshold updated',
        summary: `Trigger after \`${limit}\` actions inside a \`${window}s\` window.`,
        accent: PALETTE.brand,
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'enable') {
      const on = interaction.options.getBoolean('on', true);
      await client.patchSettings(interaction.guild.id, { guardEnabled: on });
      const embed = statusEmbed(interaction, {
        title: on ? 'Protection online' : 'Protection paused',
        summary: on
          ? `${GLYPH.on}  Master switch **enabled** — modules will start intercepting events again.`
          : `${GLYPH.off}  Master switch **disabled** — every module is now standby.`,
        accent: on ? PALETTE.online : PALETTE.offline,
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  },
};

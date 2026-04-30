// src/utils/Embeds.js
import { EmbedBuilder } from 'discord.js';

/**
 * Premium-feeling palette. Discord blurple as the brand spine, with status colors
 * picked to align with Discord's own design language.
 */
export const PALETTE = Object.freeze({
  brand: 0x5865F2,
  online: 0x57F287,
  offline: 0xED4245,
  warn: 0xFEE75C,
  carbon: 0x2B2D31,
  info: 0x4F8FF7,
  pending: 0xB5B9C0,
});

/** Subtle glyphs used across embeds for a refined feel. */
export const GLYPH = Object.freeze({
  on: '🟢',
  off: '🔴',
  bullet: '•',
  divider: '▎',
  arrow: '→',
  spark: '✦',
  card: '◈',
});

/**
 * Foundation embed: brand color, server-aware author block, optional thumbnail.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ accent?: number, withGuild?: boolean, withThumbnail?: boolean }} [opts]
 */
export function baseEmbed(interaction, opts = {}) {
  const { accent = PALETTE.brand, withGuild = true, withThumbnail = false } = opts;
  const embed = new EmbedBuilder()
    .setColor(accent)
    .setTimestamp();

  if (withGuild && interaction.guild) {
    embed.setAuthor({
      name: interaction.guild.name,
      iconURL: interaction.guild.iconURL({ size: 128 }) ?? undefined,
    });
  }

  if (interaction.user) {
    embed.setFooter({
      text: `Requested by ${interaction.user.username}`,
      iconURL: interaction.user.displayAvatarURL({ size: 64 }),
    });
  }

  if (withThumbnail && interaction.guild) {
    const url = interaction.guild.iconURL({ size: 256 });
    if (url) embed.setThumbnail(url);
  }

  return embed;
}

/**
 * Compact "action confirmed" card used by setting toggles.
 *
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {{ title: string, summary: string, accent?: number }} props
 */
export function statusEmbed(interaction, { title, summary, accent }) {
  return baseEmbed(interaction, { accent: accent ?? PALETTE.brand })
    .setTitle(`${GLYPH.spark}  ${title}`)
    .setDescription(summary);
}

/**
 * Pads a label/value pair into a fixed-width "key · value" layout, monospace.
 *
 * @param {Array<[string, string]>} rows
 */
export function padTable(rows) {
  const width = Math.max(...rows.map(([k]) => k.length));
  return rows
    .map(([k, v]) => `${k.padEnd(width)}  ${GLYPH.bullet}  ${v}`)
    .join('\n');
}

/**
 * Renders the module on/off matrix as an aligned monospace block.
 *
 * @param {Record<string, boolean>} modules
 */
export function renderModules(modules) {
  const entries = Object.entries(modules);
  const COLS = 3;
  const labelWidth = Math.max(...entries.map(([k]) => k.length));
  const lines = [];
  for (let i = 0; i < entries.length; i += COLS) {
    const slice = entries.slice(i, i + COLS);
    lines.push(
      slice
        .map(([name, on]) => `${on ? GLYPH.on : GLYPH.off}  ${name.padEnd(labelWidth)}`)
        .join('   '),
    );
  }
  return lines.join('\n');
}

/**
 * Heading marker used inside field names so each section feels like a card row.
 *
 * @param {string} label
 */
export function section(label) {
  return `${GLYPH.divider}  ${label.toUpperCase()}`;
}

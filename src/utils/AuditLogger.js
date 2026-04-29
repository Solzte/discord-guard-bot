// src/utils/AuditLogger.js
import { EmbedBuilder } from 'discord.js';

/**
 * Color palette for guard audit embeds.
 */
export const GUARD_COLORS = Object.freeze({
  detect: 0xff3838,
  revert: 0xffa502,
  sanction: 0xb33939,
  ok: 0x2ed573,
  info: 0x70a1ff,
});

/**
 * Build a rich Embed for a guard interception.
 * @param {{
 *  title:string,
 *  description?:string,
 *  color?:number,
 *  module:string,
 *  actor?:{id:string,tag?:string}|null,
 *  target?:{id:string,tag?:string}|null,
 *  fields?:Array<{name:string,value:string,inline?:boolean}>,
 *  reverted?:boolean,
 *  sanction?:?string,
 * }} opts
 * @returns {EmbedBuilder}
 */
export function buildGuardEmbed(opts) {
  const e = new EmbedBuilder()
    .setTitle(`🛡️ ${opts.title}`)
    .setColor(opts.color ?? GUARD_COLORS.detect)
    .setTimestamp();

  if (opts.description) e.setDescription(opts.description);

  const lines = [];
  if (opts.actor) {
    lines.push(`**Actor:** ${opts.actor.tag ?? '?'} \`${opts.actor.id}\` <@${opts.actor.id}>`);
  }
  if (opts.target) {
    lines.push(`**Target:** ${opts.target.tag ?? '?'} \`${opts.target.id}\``);
  }
  lines.push(`**Module:** \`${opts.module}\``);
  if (opts.reverted !== undefined) {
    lines.push(`**Reverted:** ${opts.reverted ? '✅' : '❌'}`);
  }
  if (opts.sanction) lines.push(`**Sanction:** \`${opts.sanction}\``);
  e.addFields({ name: 'Details', value: lines.join('\n') });

  if (opts.fields?.length) e.addFields(opts.fields);
  return e;
}

/**
 * Send a guard event to the configured Security Log channel and DB.
 * Crash-safe: never throws.
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {{
 *   module:string,
 *   action:string,
 *   embed:EmbedBuilder,
 *   actorId?:?string,
 *   targetId?:?string,
 *   reverted?:boolean,
 *   sanction?:?string,
 *   details?:?string,
 * }} entry
 */
export async function dispatchGuardLog(client, guild, entry) {
  const settings = client.getSettings(guild.id);

  if (settings.logChannelId) {
    try {
      const ch = await guild.channels.fetch(settings.logChannelId).catch(() => null);
      if (ch?.isTextBased()) {
        await ch.send({ embeds: [entry.embed] });
      }
    } catch (err) {
      client.log.warn('Failed to write to security log channel', err);
    }
  }

  await client.db.insertLog({
    guildId: guild.id,
    module: entry.module,
    action: entry.action,
    actorId: entry.actorId ?? null,
    targetId: entry.targetId ?? null,
    reverted: !!entry.reverted,
    sanction: entry.sanction ?? null,
    details: entry.details ?? null,
  });
}

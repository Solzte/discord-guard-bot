// src/utils/AuditLogger.js

/**
 * Color palette for slash-command embeds.
 */
export const GUARD_COLORS = Object.freeze({
  detect: 0xff3838,
  revert: 0xffa502,
  sanction: 0xb33939,
  ok: 0x2ed573,
  info: 0x70a1ff,
});

/**
 * Enqueues a guard event for persistence. Synchronous from the caller's perspective;
 * async fsync latency does not block the hot path.
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {{
 *   module:string,
 *   action:string,
 *   actorId?:?string,
 *   targetId?:?string,
 *   reverted?:boolean,
 *   sanction?:?string,
 *   details?:?string,
 * }} entry
 */
export function dispatchGuardLog(client, guild, entry) {
  client.logQueue.enqueue({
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

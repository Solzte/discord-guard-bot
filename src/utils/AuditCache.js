// src/utils/AuditCache.js
import { config } from '../config.js';

/**
 * Per-guild, per-audit-type micro-cache. During mass raids, many resource handlers
 * may call `fetchAuditLogs`; this collapses simultaneous same-type requests into one
 * REST round trip and distributes the same entry list to each predicate.
 *
 *   const entry = await findAuditEntry(guild, type, (e) => e.target?.id === id);
 *
 * Each caller’s `predicate` runs independently; upstream fetch happens once per TTL slice.
 */

/** @type {Map<string, { ts:number, promise: Promise<any[]> }>} */
const cache = new Map();

/**
 * @param {import('discord.js').Guild} guild
 * @param {number} type Audit log event type (AuditLogEvent enum number).
 * @param {number} [limit]
 */
function fetch(guild, type, limit = 5) {
  const key = `${guild.id}:${type}`;
  const now = Date.now();
  const ttl = config.guard.auditCacheMs;
  const cached = cache.get(key);
  if (cached && now - cached.ts < ttl) return cached.promise;

  const promise = guild.fetchAuditLogs({ type, limit })
    .then((logs) => [...logs.entries.values()])
    .catch(() => []);

  cache.set(key, { ts: now, promise });
  return promise;
}

/**
 * Gather recent audit entries (cached) of a given type.
 *
 * @param {import('discord.js').Guild} guild
 * @param {number} type
 * @param {number} [limit]
 * @returns {Promise<import('discord.js').GuildAuditLogsEntry[]>}
 */
export async function getAuditEntries(guild, type, limit = 5) {
  return fetch(guild, type, limit);
}

/**
 * Find the most recent entry that satisfies `predicate` AND was emitted within
 * `auditWindowMs`. Returns null when no such entry exists.
 *
 * @param {import('discord.js').Guild} guild
 * @param {number} type
 * @param {(entry: import('discord.js').GuildAuditLogsEntry) => boolean} predicate
 * @param {number} [limit]
 */
export async function findAuditEntry(guild, type, predicate, limit = 5) {
  const entries = await fetch(guild, type, limit);
  const now = Date.now();
  const window = config.guard.auditWindowMs;
  for (const entry of entries) {
    if (now - entry.createdTimestamp > window) continue;
    if (predicate(entry)) return entry;
  }
  return null;
}

/**
 * Periodic cleanup. Called by GuardClient sweepers.
 */
export function sweepAuditCache() {
  const cutoff = Date.now() - Math.max(config.guard.auditCacheMs * 2, 5000);
  for (const [k, v] of cache) {
    if (v.ts < cutoff) cache.delete(k);
  }
}

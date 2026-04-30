// src/utils/SanctionTracker.js
import { config } from '../config.js';

/**
 * Prevents applying two sanctions to the same actor within a short window — e.g.
 * `IntegrationCreate` plus `GuildMemberAdd` firing close together, or back-to-back
 * events during a raid.
 *
 *   if (!shouldSanction(guildId, actorId)) return;
 *
 * When `shouldSanction` returns true it also records a timestamp; the next call
 * inside the dedup window returns false.
 */

/** @type {Map<string, number>} */
const recent = new Map();

/**
 * @param {string} guildId
 * @param {string} actorId
 * @returns {boolean} true → caller may sanction; false → skip (recently handled)
 */
export function shouldSanction(guildId, actorId) {
  if (!actorId) return false;
  const key = `${guildId}:${actorId}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < config.guard.sanctionDedupMs) return false;
  recent.set(key, now);
  return true;
}

/** Optional manual clear (e.g. after unban / intentional re-admit). */
export function clearSanction(guildId, actorId) {
  recent.delete(`${guildId}:${actorId}`);
}

/** Invoked periodically from GuardClient sweepers. */
export function sweepSanctionTracker() {
  const cutoff = Date.now() - config.guard.sanctionDedupMs * 2;
  for (const [k, ts] of recent) {
    if (ts < cutoff) recent.delete(k);
  }
}

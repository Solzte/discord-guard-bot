// src/utils/Sanction.js
import { canAct } from './Permissions.js';

/**
 * @typedef {'banned'|'kicked'|'stripped'|'protected'|'not_in_guild'|'forbidden'|'failed'} SanctionResult
 */

/**
 * Apply the configured punishment. Returns granular outcomes instead of only `failed`,
 * so incidents are easier to diagnose.
 *
 * Flow:
 *   1. Fetch member. `ban` works by user id even if they left; `kick`/`strip` need presence.
 *   2. If the member is above the bot in the hierarchy → `protected`.
 *   3. Strip removable roles (excluding @everyone and managed roles).
 *   4. Apply ban/kick. Discord 50013/50001 → `forbidden`; other errors → `failed`.
 *
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 * @param {'ban'|'kick'|'strip'} punishment
 * @param {string} reason
 * @returns {Promise<SanctionResult>}
 */
export async function applySanction(guild, userId, punishment, reason) {
  if (!userId) return 'failed';

  const member = await guild.members.fetch(userId).catch(() => null);

  if (member && !canAct(guild, member)) return 'protected';

  if (member) {
    const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed);
    if (removable.size > 0) {
      await member.roles.remove(removable, reason).catch(() => { /* ignored; ban/kick may still run */ });
    }
  }

  try {
    if (punishment === 'ban') {
      await guild.members.ban(userId, { reason, deleteMessageSeconds: 0 });
      return 'banned';
    }
    if (punishment === 'kick') {
      if (!member) return 'not_in_guild';
      await member.kick(reason);
      return 'kicked';
    }
    return member ? 'stripped' : 'not_in_guild';
  } catch (err) {
    if (err && typeof err === 'object') {
      const code = /** @type {any} */ (err).code;
      if (code === 50013 || code === 50001) return 'forbidden';
    }
    return 'failed';
  }
}

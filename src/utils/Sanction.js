// src/utils/Sanction.js
import { canAct } from './Permissions.js';

/**
 * Apply the configured punishment to a user. Returns a tag describing the
 * action actually performed so callers can include it in the security log.
 *
 * Order of operations:
 *   1. Strip every non-@everyone role (zero-trust).
 *   2. If punishment is `ban`, ban with a 0s message-delete window.
 *   3. If punishment is `kick`, kick.
 *   4. If punishment is `strip`, no further action — roles already gone.
 *
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 * @param {'ban'|'kick'|'strip'} punishment
 * @param {string} reason
 * @returns {Promise<'banned'|'kicked'|'stripped'|'failed'|'protected'>}
 */
export async function applySanction(guild, userId, punishment, reason) {
  const member = await guild.members.fetch(userId).catch(() => null);

  if (member && !canAct(guild, member)) return 'protected';

  if (member) {
    try {
      const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed);
      if (removable.size > 0) {
        await member.roles.remove(removable, reason).catch(() => {});
      }
    } catch {
      // ignore — we still try to ban/kick below
    }
  }

  try {
    if (punishment === 'ban') {
      await guild.members.ban(userId, { reason, deleteMessageSeconds: 0 });
      return 'banned';
    }
    if (punishment === 'kick' && member) {
      await member.kick(reason);
      return 'kicked';
    }
    return member ? 'stripped' : 'failed';
  } catch {
    return 'failed';
  }
}

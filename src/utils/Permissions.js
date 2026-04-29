// src/utils/Permissions.js
import { config } from '../config.js';

/**
 * Whitelist tier rank. Higher number = more privileged.
 * @type {Record<'bypass'|'admin'|'owner', number>}
 */
export const TIER_RANK = { bypass: 1, admin: 2, owner: 3 };

/**
 * Determine whether a user is exempt from guard interception.
 *
 * Always exempt:
 *   - The bot itself
 *   - The configured global OWNER_ID
 *   - The Discord guild owner
 *   - Anyone whitelisted at any tier
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {?string} userId
 * @returns {boolean}
 */
export function isImmune(client, guild, userId) {
  if (!userId) return false;
  if (userId === client.user?.id) return true;
  if (userId === config.discord.ownerId) return true;
  if (userId === guild.ownerId) return true;
  if (client.getWhitelistTier(guild.id, userId)) return true;
  return false;
}

/**
 * Whether a user is allowed to invoke `/guard` administration commands.
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 * @returns {boolean}
 */
export function canManageGuard(client, guild, userId) {
  if (userId === config.discord.ownerId) return true;
  if (userId === guild.ownerId) return true;
  const tier = client.getWhitelistTier(guild.id, userId);
  return tier === 'owner' || tier === 'admin';
}

/**
 * Whether the guard's bot member can act on a target member.
 * Returns false when the target is positioned higher in the role hierarchy.
 * @param {import('discord.js').Guild} guild
 * @param {?import('discord.js').GuildMember} member
 * @returns {boolean}
 */
export function canAct(guild, member) {
  const me = guild.members.me;
  if (!me) return false;
  if (!member) return true;
  if (member.id === guild.ownerId) return false;
  return me.roles.highest.comparePositionTo(member.roles.highest) > 0;
}

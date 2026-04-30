// src/utils/Permissions.js
import { config } from '../config.js';

/**
 * Whether this user bypasses destructive-action interception.
 *
 * Immune:
 *   - The bot itself
 *   - .env OWNER_ID
 *   - Discord guild owner
 *   - Entries in COMMAND_ALLOWED_USER_IDS when that list is non-empty
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {string|null|undefined} userId
 */
export function isImmune(client, guild, userId) {
  if (!userId) return false;
  if (client.user && userId === client.user.id) return true;
  if (userId === config.discord.ownerId) return true;
  if (userId === guild.ownerId) return true;
  return config.discord.commandAllowedUserIds.includes(userId);
}

/**
 * Who may run management slash commands (e.g. /config, /snapshot).
 *
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 */
export function canManageGuard(guild, userId) {
  if (!userId) return false;
  if (userId === config.discord.ownerId) return true;
  if (userId === guild.ownerId) return true;
  return config.discord.commandAllowedUserIds.includes(userId);
}

/**
 * Slash command eligibility when COMMAND_ALLOWED_USER_IDS is non-empty.
 * Empty list delegates visibility to Discord's own permission UX.
 *
 * @param {string|null|undefined} userId
 * @param {import('discord.js').Guild} guild
 */
export function canUseSlashCommands(userId, guild) {
  if (!userId) return false;
  if (config.discord.commandAllowedUserIds.length === 0) return true;
  if (userId === config.discord.ownerId) return true;
  if (userId === guild.ownerId) return true;
  return config.discord.commandAllowedUserIds.includes(userId);
}

/**
 * Whether the bot’s member may act on a target member (role hierarchy + owner protection).
 *
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildMember} member
 */
export function canAct(guild, member) {
  const me = guild.members.me;
  if (!me) return false;
  if (!member) return true;
  if (member.id === guild.ownerId) return false;
  return me.roles.highest.comparePositionTo(member.roles.highest) > 0;
}

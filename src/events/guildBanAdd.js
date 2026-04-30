// src/events/guildBanAdd.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { dispatchGuardLog } from '../utils/AuditLogger.js';
import { findAuditEntry } from '../utils/AuditCache.js';
import { shouldSanction } from '../utils/SanctionTracker.js';

/**
 * Detect mass-banning above `actionLimit` inside `actionWindowMs`. Normal single bans are allowed.
 * Custom inline handler (not the factory) because gating relies on ledger counts; still uses AuditCache + SanctionTracker.
 */
export default {
  name: Events.GuildBanAdd,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildBan} ban
   */
  async execute(client, ban) {
    const guild = ban.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.bans) return;

    const entry = await findAuditEntry(
      guild,
      AuditLogEvent.MemberBanAdd,
      (e) => e.target?.id === ban.user.id,
    );
    if (!entry || !entry.executorId) return;

    const executorId = entry.executorId;
    if (isImmune(client, guild, executorId)) return;

    const count = client.trackAction(guild.id, executorId, 'ban');
    if (count < settings.actionLimit) return;

    let unbanned = false;
    try {
      await guild.members.unban(ban.user.id, 'Guard: revert mass-ban target');
      unbanned = true;
    } catch { /* user may stay banned */ }

    let sanction = 'skipped';
    if (shouldSanction(guild.id, executorId)) {
      sanction = await applySanction(
        guild, executorId, settings.punishment,
        `Guard: ${count} bans within ${settings.actionWindowMs}ms`,
      );
    }
    client.clearActions(guild.id, executorId);

    dispatchGuardLog(client, guild, {
      module: 'bans',
      action: 'massBan',
      actorId: executorId,
      targetId: ban.user.id,
      reverted: unbanned,
      sanction,
      details: `count=${count} window=${settings.actionWindowMs}ms`,
    });
  },
};

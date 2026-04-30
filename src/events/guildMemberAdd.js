// src/events/guildMemberAdd.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { dispatchGuardLog } from '../utils/AuditLogger.js';
import { findAuditEntry } from '../utils/AuditCache.js';
import { shouldSanction } from '../utils/SanctionTracker.js';

/**
 * Remove unauthorized bots and sanction the installer. Shares dedup timing with the
 * integration audit-path so IntegrationCreate plus member add yields one sanction.
 */
export default {
  name: Events.GuildMemberAdd,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildMember} member
   */
  async execute(client, member) {
    if (!member.user.bot) return;
    const guild = member.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.bots) return;

    const entry = await findAuditEntry(
      guild,
      AuditLogEvent.BotAdd,
      (e) => e.target?.id === member.id,
    );
    if (!entry || !entry.executorId) return;

    const executorId = entry.executorId;
    if (isImmune(client, guild, executorId)) return;

    let removed = false;
    try {
      await member.kick('Guard: bot added by untrusted user');
      removed = true;
    } catch {
      try {
        await guild.members.ban(member.id, { reason: 'Guard: bot added by untrusted user' });
        removed = true;
      } catch (err) {
        client.log.warn('Failed to remove unauthorized bot', err);
      }
    }

    client.trackAction(guild.id, executorId, 'botAdd');

    let sanction = 'skipped';
    if (shouldSanction(guild.id, executorId)) {
      sanction = await applySanction(
        guild, executorId, settings.punishment,
        'Guard: added bot (actor not trusted)',
      );
    }

    dispatchGuardLog(client, guild, {
      module: 'bots',
      action: 'botAdd',
      actorId: executorId,
      targetId: member.id,
      reverted: removed,
      sanction,
      details: `Bot: ${member.user.tag} (${member.id})`,
    });
  },
};

// src/events/guildMemberAdd.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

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

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== member.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let kicked = false;
    try {
      await member.kick('Guard: bot added by non-whitelisted user');
      kicked = true;
    } catch (err) {
      try {
        await guild.members.ban(member.id, { reason: 'Guard: bot added by non-whitelisted user' });
        kicked = true;
      } catch (err2) {
        client.log.warn('Failed to remove unauthorized bot', err2);
      }
    }

    const sanction = await applySanction(
      guild,
      executor.id,
      settings.punishment,
      'Guard: added unauthorized bot',
    );

    await dispatchGuardLog(client, guild, {
      module: 'bots',
      action: 'botAdd',
      actorId: executor.id,
      targetId: member.id,
      reverted: kicked,
      sanction,
      details: `Bot: ${member.user.tag} (${member.id})`,
      embed: buildGuardEmbed({
        title: 'Unauthorized Bot Intercepted',
        color: GUARD_COLORS.detect,
        module: 'bots',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: member.id, tag: member.user.tag },
        reverted: kicked,
        sanction,
      }),
    });
  },
};

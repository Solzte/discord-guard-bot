// src/events/guildBanAdd.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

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

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== ban.user.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    const count = client.trackAction(guild.id, executor.id, 'ban');
    if (count < settings.actionLimit) return;

    let unbanned = false;
    try {
      await guild.members.unban(ban.user.id, 'Guard: revert mass-ban target').catch(() => {});
      unbanned = true;
    } catch {
      // ignore
    }

    const sanction = await applySanction(
      guild,
      executor.id,
      settings.punishment,
      `Guard: ${count} bans within ${settings.actionWindowMs}ms`,
    );
    client.clearActions(guild.id, executor.id);

    await dispatchGuardLog(client, guild, {
      module: 'bans',
      action: 'massBan',
      actorId: executor.id,
      targetId: ban.user.id,
      reverted: unbanned,
      sanction,
      details: `count=${count} window=${settings.actionWindowMs}ms`,
      embed: buildGuardEmbed({
        title: 'Mass-Ban Intercepted',
        color: GUARD_COLORS.sanction,
        module: 'bans',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: ban.user.id, tag: ban.user.tag },
        reverted: unbanned,
        sanction,
        fields: [
          { name: 'Action Count', value: `${count}`, inline: true },
          { name: 'Window', value: `${settings.actionWindowMs / 1000}s`, inline: true },
        ],
      }),
    });
  },
};

// src/events/roleDelete.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

export default {
  name: Events.GuildRoleDelete,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Role} role
   */
  async execute(client, role) {
    const guild = role.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.roles) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.RoleDelete, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== role.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let restored = null;
    try {
      restored = await guild.roles.create({
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions,
        reason: `Guard: re-create role deleted by ${executor.tag} (${executor.id})`,
      });
    } catch (err) {
      client.log.warn('Failed to re-create role', err);
    }

    client.trackAction(guild.id, executor.id, 'roleDelete');
    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: unauthorized role delete');

    await dispatchGuardLog(client, guild, {
      module: 'roles',
      action: 'roleDelete',
      actorId: executor.id,
      targetId: role.id,
      reverted: !!restored,
      sanction,
      details: `${role.name} (${role.id})`,
      embed: buildGuardEmbed({
        title: 'Role Delete Intercepted',
        color: GUARD_COLORS.detect,
        module: 'roles',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: role.id, tag: role.name },
        reverted: !!restored,
        sanction,
      }),
    });
  },
};

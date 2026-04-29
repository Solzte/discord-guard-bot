// src/events/roleCreate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

export default {
  name: Events.GuildRoleCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Role} role
   */
  async execute(client, role) {
    const guild = role.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.roles) return;

    const isDangerous = role.permissions.has(PermissionFlagsBits.Administrator)
      || role.permissions.has(PermissionFlagsBits.ManageGuild)
      || role.permissions.has(PermissionFlagsBits.ManageRoles);

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.RoleCreate, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== role.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    if (!isDangerous && client.trackAction(guild.id, executor.id, 'roleCreate') < settings.actionLimit) {
      return;
    }

    let reverted = false;
    try {
      await role.delete(`Guard: unauthorized role create by ${executor.tag} (${executor.id})`);
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to delete unauthorized role', err);
    }

    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: unauthorized role create');

    await dispatchGuardLog(client, guild, {
      module: 'roles',
      action: 'roleCreate',
      actorId: executor.id,
      targetId: role.id,
      reverted,
      sanction,
      details: `${role.name} (${role.id})`,
      embed: buildGuardEmbed({
        title: 'Role Create Intercepted',
        color: GUARD_COLORS.detect,
        module: 'roles',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: role.id, tag: role.name },
        reverted,
        sanction,
      }),
    });
  },
};

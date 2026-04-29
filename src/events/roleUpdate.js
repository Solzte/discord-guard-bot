// src/events/roleUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
];

export default {
  name: Events.GuildRoleUpdate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Role} oldRole
   * @param {import('discord.js').Role} newRole
   */
  async execute(client, oldRole, newRole) {
    const guild = newRole.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.roles) return;

    const added = newRole.permissions.bitfield & ~oldRole.permissions.bitfield;
    const escalated = DANGEROUS.some((b) => (added & b) === b);
    if (!escalated) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.RoleUpdate, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== newRole.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let reverted = false;
    try {
      await newRole.setPermissions(oldRole.permissions, 'Guard: revert role permission escalation');
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to revert role permissions', err);
    }

    client.trackAction(guild.id, executor.id, 'roleUpdate');
    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: role permission escalation');

    await dispatchGuardLog(client, guild, {
      module: 'roles',
      action: 'roleUpdate',
      actorId: executor.id,
      targetId: newRole.id,
      reverted,
      sanction,
      details: `Role: ${newRole.name} (${newRole.id})`,
      embed: buildGuardEmbed({
        title: 'Role Permission Escalation Intercepted',
        color: GUARD_COLORS.revert,
        module: 'roles',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: newRole.id, tag: newRole.name },
        reverted,
        sanction,
      }),
    });
  },
};

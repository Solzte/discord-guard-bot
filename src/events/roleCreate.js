// src/events/roleCreate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
];

export default createGuardHandler({
  name: 'roleCreate',
  eventName: Events.GuildRoleCreate,
  module: 'roles',
  action: 'roleCreate',
  auditType: AuditLogEvent.RoleCreate,
  resolveGuild: (role) => role?.guild ?? null,
  resolveTarget: (role) => role?.id ?? null,
  thresholdGate({ client, guild, executorId, settings, args }) {
    const [role] = args;
    const dangerous = DANGEROUS.some((b) => role.permissions.has(b));
    if (dangerous) return true;
    // Non-dangerous role spam counts toward ACTION_LIMIT thresholds.
    return client.trackAction(guild.id, executorId, 'roleCreate') >= settings.actionLimit;
  },
  async revert({ args }) {
    const [role] = args;
    try {
      await role.delete('Guard: unauthorized role create');
      return { reverted: true, details: `${role.name} (${role.id})` };
    } catch {
      return { reverted: false, details: `${role.name} (${role.id})` };
    }
  },
  sanctionReason: 'Guard: unauthorized role create',
});

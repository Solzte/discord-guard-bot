// src/events/roleDelete.js
import { AuditLogEvent, Events } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

export default createGuardHandler({
  name: 'roleDelete',
  eventName: Events.GuildRoleDelete,
  module: 'roles',
  action: 'roleDelete',
  auditType: AuditLogEvent.RoleDelete,
  resolveGuild: (role) => role?.guild ?? null,
  resolveTarget: (role) => role?.id ?? null,
  async revert({ args, guild }) {
    const [role] = args;
    try {
      await guild.roles.create({
        name: role.name,
        ...(role.color ? { colors: { primaryColor: role.color } } : {}),
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: role.permissions,
        reason: 'Guard: re-create role deleted by untrusted user',
      });
      return { reverted: true, details: `${role.name} (${role.id})` };
    } catch {
      return { reverted: false, details: `${role.name} (${role.id})` };
    }
  },
  sanctionReason: 'Guard: unauthorized role delete',
});

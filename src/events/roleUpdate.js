// src/events/roleUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
];

export default createGuardHandler({
  name: 'roleUpdate',
  eventName: Events.GuildRoleUpdate,
  module: 'roles',
  action: 'roleUpdate',
  auditType: AuditLogEvent.RoleUpdate,
  resolveGuild: (_old, neu) => neu?.guild ?? null,
  resolveTarget: (_old, neu) => neu?.id ?? null,
  precheck({ args }) {
    const [oldRole, newRole] = args;
    const added = newRole.permissions.bitfield & ~oldRole.permissions.bitfield;
    return DANGEROUS.some((b) => (added & b) === b);
  },
  async revert({ args }) {
    const [oldRole, newRole] = args;
    try {
      await newRole.setPermissions(oldRole.permissions, 'Guard: revert role permission escalation');
      return { reverted: true, details: `Role: ${newRole.name} (${newRole.id})` };
    } catch {
      return { reverted: false, details: `Role: ${newRole.name} (${newRole.id})` };
    }
  },
  sanctionReason: 'Guard: role permission escalation',
});

// src/events/guildMemberUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { dispatchGuardLog } from '../utils/AuditLogger.js';
import { findAuditEntry } from '../utils/AuditCache.js';
import { shouldSanction } from '../utils/SanctionTracker.js';

const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageWebhooks,
];

/**
 * When privileged roles are granted:
 *   1. Remove the risky roles again.
 *   2. Sanction grantor + recipient independently (each has its own dedup window).
 */
export default {
  name: Events.GuildMemberUpdate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildMember} oldMember
   * @param {import('discord.js').GuildMember} newMember
   */
  async execute(client, oldMember, newMember) {
    const guild = newMember.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.roles) return;

    const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
    if (added.size === 0) return;

    const dangerous = added.filter((r) => DANGEROUS.some((b) => r.permissions.has(b)));
    if (dangerous.size === 0) return;

    const entry = await findAuditEntry(
      guild,
      AuditLogEvent.MemberRoleUpdate,
      (e) => e.target?.id === newMember.id,
    );
    if (!entry || !entry.executorId) return;

    const executorId = entry.executorId;
    if (isImmune(client, guild, executorId)) return;
    if (isImmune(client, guild, newMember.id)) return;

    let reverted = false;
    try {
      await newMember.roles.remove(dangerous, 'Guard: revoke unauthorized privilege role grant');
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to remove dangerous roles', err);
    }

    client.trackAction(guild.id, executorId, 'memberRoleUpdate');

    const sanctionGiver = shouldSanction(guild.id, executorId)
      ? await applySanction(guild, executorId, settings.punishment, 'Guard: gave privileged role')
      : 'skipped';
    const sanctionReceiver = shouldSanction(guild.id, newMember.id)
      ? await applySanction(guild, newMember.id, settings.punishment, 'Guard: received privileged role')
      : 'skipped';

    dispatchGuardLog(client, guild, {
      module: 'roles',
      action: 'memberRoleUpdate',
      actorId: executorId,
      targetId: newMember.id,
      reverted,
      sanction: `${sanctionGiver}|${sanctionReceiver}`,
      details: `Granted: ${dangerous.map((r) => r.name).join(', ')}`,
    });
  },
};

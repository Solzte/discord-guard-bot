// src/events/guildMemberUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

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

    const dangerous = added.filter((r) =>
      r.permissions.has(PermissionFlagsBits.Administrator)
      || r.permissions.has(PermissionFlagsBits.ManageGuild)
      || r.permissions.has(PermissionFlagsBits.ManageRoles)
      || r.permissions.has(PermissionFlagsBits.ManageWebhooks),
    );
    if (dangerous.size === 0) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 5 }).catch(() => null);
    const entry = logs?.entries.find((e) =>
      e.target?.id === newMember.id && Date.now() - e.createdTimestamp < config.guard.auditWindowMs,
    );
    if (!entry) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;
    if (isImmune(client, guild, newMember.id)) return;

    let reverted = false;
    try {
      await newMember.roles.remove(dangerous, 'Guard: revoke unauthorized privilege role grant');
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to remove dangerous roles', err);
    }

    client.trackAction(guild.id, executor.id, 'memberRoleUpdate');
    const sanctionGiver = await applySanction(guild, executor.id, settings.punishment, 'Guard: gave privileged role');
    const sanctionReceiver = await applySanction(guild, newMember.id, settings.punishment, 'Guard: received privileged role');

    await dispatchGuardLog(client, guild, {
      module: 'roles',
      action: 'memberRoleUpdate',
      actorId: executor.id,
      targetId: newMember.id,
      reverted,
      sanction: `${sanctionGiver}|${sanctionReceiver}`,
      details: `Granted: ${dangerous.map((r) => r.name).join(', ')}`,
      embed: buildGuardEmbed({
        title: 'Privileged Role Transfer Intercepted',
        color: GUARD_COLORS.sanction,
        module: 'roles',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: newMember.id, tag: newMember.user.tag },
        reverted,
        sanction: `giver=${sanctionGiver} receiver=${sanctionReceiver}`,
        fields: [{ name: 'Granted Roles', value: dangerous.map((r) => `\`${r.name}\``).join(', ') }],
      }),
    });
  },
};

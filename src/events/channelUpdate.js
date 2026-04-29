// src/events/channelUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

const DANGEROUS_BITS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageWebhooks,
];

/**
 * @param {bigint} allowOrDeny
 */
function isDangerous(bits) {
  return DANGEROUS_BITS.some((b) => (bits & b) === b);
}

export default {
  name: Events.ChannelUpdate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildChannel} oldCh
   * @param {import('discord.js').GuildChannel} newCh
   */
  async execute(client, oldCh, newCh) {
    if (!newCh.guild) return;
    const guild = newCh.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.channels) return;

    let dangerous = false;
    if ('permissionOverwrites' in oldCh && 'permissionOverwrites' in newCh) {
      for (const [id, ow] of newCh.permissionOverwrites.cache) {
        const before = oldCh.permissionOverwrites.cache.get(id);
        const newAllow = ow.allow.bitfield;
        const oldAllow = before?.allow.bitfield ?? 0n;
        const added = newAllow & ~oldAllow;
        if (isDangerous(added)) {
          dangerous = true;
          break;
        }
      }
    }
    if (!dangerous) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.ChannelOverwriteUpdate, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let reverted = false;
    try {
      const ows = oldCh.permissionOverwrites.cache.map((o) => ({
        id: o.id,
        type: o.type,
        allow: o.allow.bitfield,
        deny: o.deny.bitfield,
      }));
      await newCh.permissionOverwrites.set(ows, 'Guard: revert dangerous channel permission update');
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to revert channel overwrites', err);
    }

    client.trackAction(guild.id, executor.id, 'channelUpdate');
    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: dangerous channel permission update');

    await dispatchGuardLog(client, guild, {
      module: 'channels',
      action: 'channelUpdate',
      actorId: executor.id,
      targetId: newCh.id,
      reverted,
      sanction,
      details: `#${newCh.name} (${newCh.id})`,
      embed: buildGuardEmbed({
        title: 'Channel Permission Tampering Intercepted',
        color: GUARD_COLORS.revert,
        module: 'channels',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: newCh.id, tag: `#${newCh.name}` },
        reverted,
        sanction,
      }),
    });
  },
};

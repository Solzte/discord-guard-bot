// src/events/channelUpdate.js
import { AuditLogEvent, Events, PermissionFlagsBits } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

const DANGEROUS_BITS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageWebhooks,
];

/** @param {bigint} bits */
function isDangerous(bits) {
  return DANGEROUS_BITS.some((b) => (bits & b) === b);
}

export default createGuardHandler({
  name: 'channelUpdate',
  eventName: Events.ChannelUpdate,
  module: 'channels',
  action: 'channelUpdate',
  auditType: AuditLogEvent.ChannelOverwriteUpdate,
  resolveGuild: (_old, neu) => neu?.guild ?? null,
  resolveTarget: (_old, neu) => neu?.id ?? null,
  precheck({ args }) {
    const [oldCh, newCh] = args;
    if (!('permissionOverwrites' in oldCh) || !('permissionOverwrites' in newCh)) return false;
    for (const [id, ow] of newCh.permissionOverwrites.cache) {
      const before = oldCh.permissionOverwrites.cache.get(id);
      const newAllow = ow.allow.bitfield;
      const oldAllow = before?.allow.bitfield ?? 0n;
      const added = newAllow & ~oldAllow;
      if (isDangerous(added)) return true;
    }
    return false;
  },
  async revert({ args }) {
    const [oldCh, newCh] = args;
    try {
      const ows = oldCh.permissionOverwrites.cache.map((o) => ({
        id: o.id,
        type: o.type,
        allow: o.allow.bitfield,
        deny: o.deny.bitfield,
      }));
      await newCh.permissionOverwrites.set(ows, 'Guard: revert dangerous channel permission update');
      return { reverted: true, details: `#${newCh.name} (${newCh.id})` };
    } catch {
      return { reverted: false, details: `#${newCh.name} (${newCh.id})` };
    }
  },
  sanctionReason: 'Guard: dangerous channel permission update',
});

// src/events/channelCreate.js
import { AuditLogEvent, Events } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

export default createGuardHandler({
  name: 'channelCreate',
  eventName: Events.ChannelCreate,
  module: 'channels',
  action: 'channelCreate',
  auditType: AuditLogEvent.ChannelCreate,
  resolveGuild: (channel) => channel?.guild ?? null,
  resolveTarget: (channel) => channel?.id ?? null,
  async revert({ args }) {
    const [channel] = args;
    try {
      await channel.delete('Guard: unauthorized channel create');
      return { reverted: true, details: `#${channel.name} (${channel.id})` };
    } catch {
      return { reverted: false, details: `#${channel.name} (${channel.id})` };
    }
  },
  sanctionReason: 'Guard: unauthorized channel create',
});

// src/events/channelDelete.js
import { AuditLogEvent, ChannelType, Events } from 'discord.js';
import { createGuardHandler } from '../utils/GuardHandler.js';

export default createGuardHandler({
  name: 'channelDelete',
  eventName: Events.ChannelDelete,
  module: 'channels',
  action: 'channelDelete',
  auditType: AuditLogEvent.ChannelDelete,
  resolveGuild: (channel) => (channel && 'guild' in channel ? channel.guild : null),
  resolveTarget: (channel) => channel?.id ?? null,
  async revert({ args, guild }) {
    const [channel] = args;
    try {
      await guild.channels.create({
        name: channel.name,
        type: channel.type,
        parent: channel.parentId ?? undefined,
        topic: 'topic' in channel ? channel.topic ?? undefined : undefined,
        nsfw: 'nsfw' in channel ? !!channel.nsfw : false,
        bitrate: channel.type === ChannelType.GuildVoice ? channel.bitrate : undefined,
        userLimit: channel.type === ChannelType.GuildVoice ? channel.userLimit : undefined,
        permissionOverwrites: 'permissionOverwrites' in channel
          ? channel.permissionOverwrites.cache.map((o) => ({
              id: o.id,
              type: o.type,
              allow: o.allow.bitfield,
              deny: o.deny.bitfield,
            }))
          : undefined,
        reason: 'Guard: re-create channel deleted by untrusted user',
      });
      return { reverted: true, details: `#${channel.name} (${channel.id})` };
    } catch {
      return { reverted: false, details: `#${channel.name} (${channel.id})` };
    }
  },
  sanctionReason: 'Guard: unauthorized channel delete',
});

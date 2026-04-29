// src/events/channelDelete.js
import { AuditLogEvent, ChannelType, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

export default {
  name: Events.ChannelDelete,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildChannel|import('discord.js').DMChannel} channel
   */
  async execute(client, channel) {
    if (!('guild' in channel) || !channel.guild) return;
    const guild = channel.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.channels) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.ChannelDelete, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry) return;
    if (Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== channel.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let restored = null;
    try {
      restored = await guild.channels.create({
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
        reason: `Guard: re-create channel deleted by ${executor.tag} (${executor.id})`,
      });
    } catch (err) {
      client.log.warn('Failed to re-create channel', err);
    }

    client.trackAction(guild.id, executor.id, 'channelDelete');
    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: unauthorized channel delete');

    await dispatchGuardLog(client, guild, {
      module: 'channels',
      action: 'channelDelete',
      actorId: executor.id,
      targetId: channel.id,
      reverted: !!restored,
      sanction,
      details: `#${channel.name} (${channel.id})`,
      embed: buildGuardEmbed({
        title: 'Channel Delete Intercepted',
        color: GUARD_COLORS.detect,
        module: 'channels',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: channel.id, tag: `#${channel.name}` },
        reverted: !!restored,
        sanction,
        fields: restored ? [{ name: 'Restored as', value: `<#${restored.id}>` }] : [],
      }),
    });
  },
};

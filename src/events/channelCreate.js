// src/events/channelCreate.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

export default {
  name: Events.ChannelCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildChannel} channel
   */
  async execute(client, channel) {
    if (!channel.guild) return;
    const guild = channel.guild;
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled || !settings.modules.channels) return;

    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.ChannelCreate, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry) return;
    if (Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;
    if (entry.target?.id !== channel.id) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, guild, executor.id)) return;

    let reverted = false;
    try {
      await channel.delete(`Guard: unauthorized channel create by ${executor.tag} (${executor.id})`);
      reverted = true;
    } catch (err) {
      client.log.warn('Failed to delete unauthorized channel', err);
    }

    client.trackAction(guild.id, executor.id, 'channelCreate');
    const sanction = await applySanction(guild, executor.id, settings.punishment, 'Guard: unauthorized channel create');

    await dispatchGuardLog(client, guild, {
      module: 'channels',
      action: 'channelCreate',
      actorId: executor.id,
      targetId: channel.id,
      reverted,
      sanction,
      details: `#${channel.name} (${channel.id})`,
      embed: buildGuardEmbed({
        title: 'Channel Create Intercepted',
        color: GUARD_COLORS.detect,
        module: 'channels',
        actor: { id: executor.id, tag: executor.tag },
        target: { id: channel.id, tag: `#${channel.name}` },
        reverted,
        sanction,
      }),
    });
  },
};

// src/events/guildUpdate.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';
import { config } from '../config.js';

export default {
  name: Events.GuildUpdate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Guild} oldGuild
   * @param {import('discord.js').Guild} newGuild
   */
  async execute(client, oldGuild, newGuild) {
    const settings = client.getSettings(newGuild.id);
    if (!settings.guardEnabled || !settings.modules.vanity) return;

    const changedName = oldGuild.name !== newGuild.name;
    const changedVanity = oldGuild.vanityURLCode !== newGuild.vanityURLCode;
    const changedIcon = oldGuild.icon !== newGuild.icon;
    if (!changedName && !changedVanity && !changedIcon) return;

    const logs = await newGuild.fetchAuditLogs({ type: AuditLogEvent.GuildUpdate, limit: 1 }).catch(() => null);
    const entry = logs?.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > config.guard.auditWindowMs) return;

    const executor = entry.executor;
    if (!executor || isImmune(client, newGuild, executor.id)) return;

    const reverts = [];
    try {
      if (changedName && settings.protectedName && settings.protectedName !== newGuild.name) {
        await newGuild.setName(settings.protectedName, 'Guard: revert unauthorized server name change');
        reverts.push('name');
      }
      if (changedVanity && settings.protectedVanity != null) {
        await newGuild.setVanityURL(settings.protectedVanity, 'Guard: revert vanity URL change').catch(() => {});
        reverts.push('vanity');
      }
      if (changedIcon && settings.protectedIconUrl) {
        await newGuild.setIcon(settings.protectedIconUrl, 'Guard: revert icon change').catch(() => {});
        reverts.push('icon');
      }
    } catch (err) {
      client.log.warn('Guild revert failed', err);
    }

    client.trackAction(newGuild.id, executor.id, 'guildUpdate');
    const sanction = await applySanction(newGuild, executor.id, settings.punishment, 'Guard: server settings tamper');

    await dispatchGuardLog(client, newGuild, {
      module: 'vanity',
      action: 'guildUpdate',
      actorId: executor.id,
      targetId: newGuild.id,
      reverted: reverts.length > 0,
      sanction,
      details: `changed=${reverts.join(',') || 'none'}`,
      embed: buildGuardEmbed({
        title: 'Server Settings Tamper Intercepted',
        color: GUARD_COLORS.revert,
        module: 'vanity',
        actor: { id: executor.id, tag: executor.tag },
        reverted: reverts.length > 0,
        sanction,
        fields: [{ name: 'Reverted', value: reverts.length ? reverts.join(', ') : 'failed' }],
      }),
    });
  },
};

// src/events/guildUpdate.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { dispatchGuardLog } from '../utils/AuditLogger.js';
import { findAuditEntry } from '../utils/AuditCache.js';
import { shouldSanction } from '../utils/SanctionTracker.js';

/**
 * Handles guild name, vanity invite code and icon edits.
 *
 *   - Vanity code: ONLY the Discord guild owner may change it without enforcement.
 *     OWNER_ID and COMMAND_ALLOWED_USER_IDS are NOT exempt from vanity rollback.
 *   - Owner edits update `protectedVanity` so the baseline follows legitimate changes.
 *   - Other fields respect `isImmune` as usual.
 */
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

    const entry = await findAuditEntry(
      newGuild,
      AuditLogEvent.GuildUpdate,
      () => true,
      1,
    );
    if (!entry || !entry.executorId) return;

    const executorId = entry.executorId;
    const isGuildOwner = executorId === newGuild.ownerId;

    if (changedVanity && isGuildOwner) {
      try {
        await client.patchSettings(newGuild.id, { protectedVanity: newGuild.vanityURLCode ?? null });
      } catch (err) {
        client.log.warn('Failed to sync protectedVanity', err);
      }
      if (!changedName && !changedIcon) return;
    }

    const vanityTamperByNonOwner = changedVanity && !isGuildOwner;

    if (!vanityTamperByNonOwner && isImmune(client, newGuild, executorId)) return;

    /** @type {string[]} */
    const reverts = [];

    if (changedName && settings.protectedName && settings.protectedName !== newGuild.name) {
      const ok = await newGuild.setName(settings.protectedName, 'Guard: revert unauthorized server name change')
        .then(() => true)
        .catch(() => false);
      if (ok) reverts.push('name');
    }

    if (vanityTamperByNonOwner && settings.protectedVanity != null) {
      const ok = await newGuild.setVanityURL(settings.protectedVanity, 'Guard: revert vanity URL change')
        .then(() => true)
        .catch(() => false);
      if (ok) reverts.push('vanity');
    }

    if (changedIcon && settings.protectedIconUrl) {
      const ok = await newGuild.setIcon(settings.protectedIconUrl, 'Guard: revert icon change')
        .then(() => true)
        .catch(() => false);
      if (ok) reverts.push('icon');
    }

    client.trackAction(newGuild.id, executorId, 'guildUpdate');

    const sanction = shouldSanction(newGuild.id, executorId)
      ? await applySanction(newGuild, executorId, settings.punishment, 'Guard: server settings tamper')
      : 'skipped';

    dispatchGuardLog(client, newGuild, {
      module: 'vanity',
      action: 'guildUpdate',
      actorId: executorId,
      targetId: newGuild.id,
      reverted: reverts.length > 0,
      sanction,
      details: `changed=${reverts.join(',') || 'none'}`,
    });
  },
};

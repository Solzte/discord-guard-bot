// src/events/guildAuditLogEntryCreate.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { dispatchGuardLog } from '../utils/AuditLogger.js';
import { shouldSanction } from '../utils/SanctionTracker.js';

/**
 * Zero-latency router: fires as soon as Discord publishes an audit log entry — ideal for webhook
 * and integration events that lack executor context on websocket-only events like `webhooksUpdate`.
 *
 * Channels, roles, bans and guild/profile updates remain in their dedicated gateway handlers where
 * AuditCache + SanctionTracker already tame REST spikes.
 */
export default {
  name: Events.GuildAuditLogEntryCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').GuildAuditLogsEntry} entry
   * @param {import('discord.js').Guild} guild
   */
  async execute(client, entry, guild) {
    const settings = client.getSettings(guild.id);
    if (!settings.guardEnabled) return;

    const executorId = entry.executorId;
    if (!executorId || isImmune(client, guild, executorId)) return;

    switch (entry.action) {
      case AuditLogEvent.WebhookCreate:
      case AuditLogEvent.WebhookUpdate:
        if (!settings.modules.webhooks) return;
        return handleWebhook(client, guild, entry, settings);

      case AuditLogEvent.IntegrationCreate:
        if (!settings.modules.bots) return;
        return handleIntegration(client, guild, entry, settings);

      default:
        return;
    }
  },
};

/**
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildAuditLogsEntry} entry
 * @param {import('../structures/Database.js').GuildSettings} settings
 */
async function handleWebhook(client, guild, entry, settings) {
  let deleted = false;
  if (entry.targetId) {
    try {
      const wh = await client.fetchWebhook?.(entry.targetId).catch(() => null);
      if (wh) {
        await wh.delete('Guard: unauthorized webhook');
        deleted = true;
      } else {
        const all = await guild.fetchWebhooks().catch(() => null);
        const found = all?.get(entry.targetId);
        if (found) {
          await found.delete('Guard: unauthorized webhook');
          deleted = true;
        }
      }
    } catch (err) {
      client.log.warn('Failed to delete unauthorized webhook', err);
    }
  }

  client.trackAction(guild.id, entry.executorId, 'webhookCreate');

  const sanction = shouldSanction(guild.id, entry.executorId)
    ? await applySanction(guild, entry.executorId, settings.punishment, 'Guard: unauthorized webhook')
    : 'skipped';

  dispatchGuardLog(client, guild, {
    module: 'webhooks',
    action: 'webhookCreate',
    actorId: entry.executorId,
    targetId: entry.targetId ?? null,
    reverted: deleted,
    sanction,
    details: entry.changes?.find((c) => c.key === 'name')?.new ?? null,
  });
}

/**
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildAuditLogsEntry} entry
 * @param {import('../structures/Database.js').GuildSettings} settings
 */
async function handleIntegration(client, guild, entry, settings) {
  // Actual bot removal happens in guildMemberAdd (member object exists there). Dedup prevents double-fire.
  client.trackAction(guild.id, entry.executorId, 'integrationCreate');

  const sanction = shouldSanction(guild.id, entry.executorId)
    ? await applySanction(guild, entry.executorId, settings.punishment, 'Guard: unauthorized integration/bot install')
    : 'skipped';

  dispatchGuardLog(client, guild, {
    module: 'bots',
    action: 'integrationCreate',
    actorId: entry.executorId,
    targetId: entry.targetId ?? null,
    reverted: false,
    sanction,
    details: 'Integration created by untrusted user',
  });
}

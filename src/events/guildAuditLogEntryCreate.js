// src/events/guildAuditLogEntryCreate.js
import { AuditLogEvent, Events } from 'discord.js';
import { isImmune } from '../utils/Permissions.js';
import { applySanction } from '../utils/Sanction.js';
import { buildGuardEmbed, dispatchGuardLog, GUARD_COLORS } from '../utils/AuditLogger.js';

/**
 * Zero-latency router. discord.js fires this the instant Discord publishes
 * the audit log entry, even before the resource-specific event arrives.
 *
 * We use it to handle:
 *   - Webhook create / update / delete (no executor on `webhooksUpdate`)
 *   - Integration (bot) creates that bypass `guildMemberAdd` race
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
  try {
    if (entry.targetId) {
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
    }
  } catch (err) {
    client.log.warn('Failed to delete unauthorized webhook', err);
  }

  client.trackAction(guild.id, entry.executorId, 'webhookCreate');
  const sanction = await applySanction(guild, entry.executorId, settings.punishment, 'Guard: unauthorized webhook');

  await dispatchGuardLog(client, guild, {
    module: 'webhooks',
    action: 'webhookCreate',
    actorId: entry.executorId,
    targetId: entry.targetId ?? null,
    reverted: deleted,
    sanction,
    details: entry.changes?.find((c) => c.key === 'name')?.new ?? null,
    embed: buildGuardEmbed({
      title: 'Webhook Intercepted',
      color: GUARD_COLORS.detect,
      module: 'webhooks',
      actor: { id: entry.executorId, tag: '?' },
      target: entry.targetId ? { id: entry.targetId, tag: 'webhook' } : null,
      reverted: deleted,
      sanction,
    }),
  });
}

/**
 * @param {import('../structures/GuardClient.js').GuardClient} client
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildAuditLogsEntry} entry
 * @param {import('../structures/Database.js').GuildSettings} settings
 */
async function handleIntegration(client, guild, entry, settings) {
  const sanction = await applySanction(
    guild,
    entry.executorId,
    settings.punishment,
    'Guard: unauthorized integration/bot install',
  );

  await dispatchGuardLog(client, guild, {
    module: 'bots',
    action: 'integrationCreate',
    actorId: entry.executorId,
    targetId: entry.targetId ?? null,
    reverted: false,
    sanction,
    details: 'Integration created by non-whitelisted user',
    embed: buildGuardEmbed({
      title: 'Integration Install Intercepted',
      color: GUARD_COLORS.sanction,
      module: 'bots',
      actor: { id: entry.executorId, tag: '?' },
      reverted: false,
      sanction,
    }),
  });
}

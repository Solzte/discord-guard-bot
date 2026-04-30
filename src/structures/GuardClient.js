// src/structures/GuardClient.js
import { Client, Collection, GatewayIntentBits, Options, Partials } from 'discord.js';
import { config } from '../config.js';
import { Database } from './Database.js';
import { rootLogger } from '../utils/Logger.js';
import { LogQueue } from '../utils/LogQueue.js';
import { sweepAuditCache } from '../utils/AuditCache.js';
import { sweepSanctionTracker } from '../utils/SanctionTracker.js';

/**
 * @typedef {import('./Database.js').GuildSettings} GuildSettings
 */

/**
 * GuardClient extends discord.js Client with:
 *  - In-memory caches (settings, deleted-resource snapshot, action ledger)
 *  - Database access + batched log queue
 *  - Slash command Collection
 *  - Cache-first hydration on startup
 *  - Per-guild patchSettings mutex (no lost updates)
 *  - Bounded discord.js cache size (RAM ceiling)
 *  - Sweepers with try/catch isolation
 *
 * Trusted user ids are configured via COMMAND_ALLOWED_USER_IDS in .env; no DB whitelist.
 */
export class GuardClient extends Client {
  constructor() {
    super({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildWebhooks,
        GatewayIntentBits.GuildIntegrations,
      ],
      partials: [Partials.GuildMember, Partials.User],
      // Cap discord.js caches — treat like a bot that does not need reactions/messages in memory.
      makeCache: Options.cacheWithLimits({
        ...Options.DefaultMakeCacheSettings,
        MessageManager: 0,
        ReactionManager: 0,
        ReactionUserManager: 0,
        PresenceManager: 0,
        StageInstanceManager: 0,
        ThreadManager: 50,
        ThreadMemberManager: 0,
        VoiceStateManager: 0,
        GuildScheduledEventManager: 0,
        ApplicationCommandManager: 0,
        BaseGuildEmojiManager: 0,
        GuildBanManager: 0,
        GuildEmojiManager: 0,
        GuildInviteManager: 0,
        GuildStickerManager: 0,
      }),
      sweepers: {
        ...Options.DefaultSweeperSettings,
        threads: { interval: 3600, lifetime: 1800 },
      },
    });

    this.log = rootLogger;
    this.db = new Database();
    this.logQueue = new LogQueue(this.db, { flushMs: 1000, maxBatch: 100 });
    this.commands = new Collection();

    /** @type {Map<string, GuildSettings>} */
    this.settings = new Map();

    /**
     * @type {Map<string, {kind:string,data:any,expiresAt:number}>}
     */
    this.resourceCache = new Map();

    /**
     * Per-actor ledger of recent destructive actions.
     * Map<`${guildId}:${userId}`, Array<{ts:number,kind:string}>>
     * @type {Map<string, Array<{ts:number,kind:string}>>}
     */
    this.actionLedger = new Map();

    /** Per-guild settings mutex chain — serializes concurrent `patchSettings` calls. */
    /** @type {Map<string, Promise<unknown>>} */
    this._settingsLocks = new Map();

    /** @type {NodeJS.Timeout[]} */
    this._sweepers = [];
  }

  /**
   * @param {string} guildId
   * @returns {GuildSettings}
   */
  getSettings(guildId) {
    let s = this.settings.get(guildId);
    if (s) return s;
    s = {
      guildId,
      guardEnabled: true,
      modules: { channels: true, roles: true, webhooks: true, vanity: true, bots: true, bans: true },
      punishment: config.guard.defaultPunishment,
      actionLimit: config.guard.actionLimit,
      actionWindowMs: config.guard.actionWindowMs,
      protectedName: null,
      protectedVanity: null,
      protectedIconUrl: null,
    };
    this.settings.set(guildId, s);
    return s;
  }

  /**
   * Write cache + DB. Serialized per guild via a promise chain to avoid lost updates.
   *
   * @param {string} guildId
   * @param {Partial<GuildSettings & {modules: Partial<GuildSettings['modules']>}>} patch
   */
  async patchSettings(guildId, patch) {
    const prev = this._settingsLocks.get(guildId) ?? Promise.resolve();
    const next = prev.then(() => this._applySettingsPatch(guildId, patch));
    const tail = next.catch(() => null);
    this._settingsLocks.set(guildId, tail);
    // When the queue drains, remove the map entry to avoid unbounded growth.
    tail.then(() => {
      if (this._settingsLocks.get(guildId) === tail) {
        this._settingsLocks.delete(guildId);
      }
    });
    return next;
  }

  /** @private */
  async _applySettingsPatch(guildId, patch) {
    const cur = this.getSettings(guildId);
    const merged = {
      ...cur,
      ...patch,
      modules: { ...cur.modules, ...(patch.modules || {}) },
    };
    this.settings.set(guildId, merged);
    try {
      await this.db.updateSettings(guildId, patch);
    } catch (err) {
      this.log.error('patchSettings DB write failed; cache rolled back', err);
      this.settings.set(guildId, cur);
      throw err;
    }
    return merged;
  }

  /** @param {string} key @param {string} kind @param {any} data */
  stashResource(key, kind, data) {
    this.resourceCache.set(key, { kind, data, expiresAt: Date.now() + 5 * 60 * 1000 });
  }

  /** @param {string} key */
  popResource(key) {
    const v = this.resourceCache.get(key);
    if (!v) return null;
    this.resourceCache.delete(key);
    return v;
  }

  /**
   * @param {string} guildId
   * @param {string} userId
   * @param {string} kind
   */
  trackAction(guildId, userId, kind) {
    const key = `${guildId}:${userId}`;
    const settings = this.getSettings(guildId);
    const window = settings.actionWindowMs;
    const now = Date.now();
    const list = (this.actionLedger.get(key) ?? []).filter((e) => now - e.ts < window);
    list.push({ ts: now, kind });
    this.actionLedger.set(key, list);
    return list.length;
  }

  /** @param {string} guildId @param {string} userId */
  clearActions(guildId, userId) {
    this.actionLedger.delete(`${guildId}:${userId}`);
  }

  async hydrate() {
    const settings = await this.db.loadAllSettings();
    for (const s of settings) this.settings.set(s.guildId, s);
    this.log.info('Cache hydrated', { guilds: this.settings.size });
  }

  startSweepers() {
    const safeSweep = () => {
      try {
        const now = Date.now();
        for (const [k, v] of this.resourceCache) {
          if (v.expiresAt <= now) this.resourceCache.delete(k);
        }
        for (const [k, list] of this.actionLedger) {
          const fresh = list.filter((e) => now - e.ts < 60_000);
          if (fresh.length === 0) this.actionLedger.delete(k);
          else this.actionLedger.set(k, fresh);
        }
        sweepAuditCache();
        sweepSanctionTracker();
      } catch (err) {
        this.log.warn('Sweeper threw', err);
      }
    };
    const t = setInterval(safeSweep, 30_000);
    t.unref?.();
    this._sweepers.push(t);
  }

  async shutdown() {
    for (const t of this._sweepers) clearInterval(t);
    this._sweepers = [];
    try { this.removeAllListeners(); } catch { /* noop */ }
    try { await this.logQueue.stop(); } catch { /* noop */ }
    try { await this.destroy(); } catch { /* noop */ }
    await this.db.disconnect();
  }
}

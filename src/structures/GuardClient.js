// src/structures/GuardClient.js
import { Client, Collection, GatewayIntentBits, Partials } from 'discord.js';
import { config } from '../config.js';
import { Database } from './Database.js';
import { rootLogger } from '../utils/Logger.js';

/**
 * @typedef {import('./Database.js').GuildSettings} GuildSettings
 * @typedef {import('./Database.js').WhitelistEntry} WhitelistEntry
 */

/**
 * GuardClient extends discord.js Client with:
 *  - In-memory caches (settings, whitelist, deleted-resource snapshot, action ledger)
 *  - Database access
 *  - Slash command Collection
 *  - Cache-first hydration on startup
 *
 * The runtime hot-path NEVER hits the DB during a raid; everything is
 * served from Maps for sub-millisecond reaction times.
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
    });

    /** Logger root for the client. */
    this.log = rootLogger;

    /** MariaDB pool + repos. */
    this.db = new Database();

    /** Slash command Collection<commandName, command>. */
    this.commands = new Collection();

    /**
     * Per-guild cached settings. Mutated by handlers; persisted async to DB.
     * @type {Map<string, GuildSettings>}
     */
    this.settings = new Map();

    /**
     * Per-guild whitelist. Map<guildId, Map<userId, tier>>
     * @type {Map<string, Map<string, 'owner'|'admin'|'bypass'>>}
     */
    this.whitelist = new Map();

    /**
     * Short-term cache of recently deleted/changed resources, used to
     * restore (re-create) on guard interception. Auto-expires after 5 min.
     * @type {Map<string, {kind:string,data:any,expiresAt:number}>}
     */
    this.resourceCache = new Map();

    /**
     * Per-actor ledger of recent destructive actions.
     * Map<`${guildId}:${userId}`, Array<{ts:number,kind:string}>>
     * @type {Map<string, Array<{ts:number,kind:string}>>}
     */
    this.actionLedger = new Map();

    /** Sweepers. */
    this._sweepers = [];
  }

  /**
   * Get cached settings for a guild, falling back to defaults if absent.
   * @param {string} guildId
   * @returns {GuildSettings}
   */
  getSettings(guildId) {
    let s = this.settings.get(guildId);
    if (s) return s;
    s = {
      guildId,
      logChannelId: null,
      guardEnabled: true,
      modules: { channels: true, roles: true, webhooks: true, vanity: true, bots: true, bans: true },
      punishment: config.guard.defaultPunishment,
      actionLimit: config.guard.actionLimit,
      actionWindowMs: config.guard.actionWindowMs,
      protectedName: null,
      protectedVanity: null,
      protectedIconUrl: null,
      lockdownActive: false,
    };
    this.settings.set(guildId, s);
    return s;
  }

  /**
   * Update cached settings + write through to the database.
   * @param {string} guildId
   * @param {Partial<GuildSettings & {modules: Partial<GuildSettings['modules']>}>} patch
   */
  async patchSettings(guildId, patch) {
    const cur = this.getSettings(guildId);
    const next = {
      ...cur,
      ...patch,
      modules: { ...cur.modules, ...(patch.modules || {}) },
    };
    this.settings.set(guildId, next);
    await this.db.updateSettings(guildId, patch);
    return next;
  }

  /**
   * @param {string} guildId
   * @param {string} userId
   * @returns {?'owner'|'admin'|'bypass'}
   */
  getWhitelistTier(guildId, userId) {
    return this.whitelist.get(guildId)?.get(userId) ?? null;
  }

  /**
   * @param {string} guildId
   * @param {string} userId
   * @param {'owner'|'admin'|'bypass'} tier
   * @param {string} addedBy
   */
  async addWhitelist(guildId, userId, tier, addedBy) {
    let g = this.whitelist.get(guildId);
    if (!g) {
      g = new Map();
      this.whitelist.set(guildId, g);
    }
    g.set(userId, tier);
    await this.db.upsertWhitelist(guildId, userId, tier, addedBy);
  }

  /**
   * @param {string} guildId
   * @param {string} userId
   */
  async removeWhitelist(guildId, userId) {
    this.whitelist.get(guildId)?.delete(userId);
    await this.db.deleteWhitelist(guildId, userId);
  }

  /**
   * Stash a soon-to-be-restored resource for up to 5 minutes.
   * @param {string} key
   * @param {string} kind
   * @param {any} data
   */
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
   * Track a destructive action for an actor. Returns the count of actions
   * within the configured window so the caller can decide whether to escalate.
   * @param {string} guildId
   * @param {string} userId
   * @param {string} kind
   * @returns {number}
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

  /** Hydrate every cache from MariaDB before connecting to the gateway. */
  async hydrate() {
    const [settings, whitelist] = await Promise.all([
      this.db.loadAllSettings(),
      this.db.loadAllWhitelist(),
    ]);

    for (const s of settings) this.settings.set(s.guildId, s);

    for (const w of whitelist) {
      let g = this.whitelist.get(w.guildId);
      if (!g) {
        g = new Map();
        this.whitelist.set(w.guildId, g);
      }
      g.set(w.userId, w.tier);
    }

    this.log.info('Cache hydrated', {
      guilds: this.settings.size,
      whitelistEntries: whitelist.length,
    });
  }

  /** Start periodic cleanup of expired in-memory caches. */
  startSweepers() {
    const sweep = () => {
      const now = Date.now();
      for (const [k, v] of this.resourceCache) {
        if (v.expiresAt <= now) this.resourceCache.delete(k);
      }
      for (const [k, list] of this.actionLedger) {
        const fresh = list.filter((e) => now - e.ts < 60_000);
        if (fresh.length === 0) this.actionLedger.delete(k);
        else this.actionLedger.set(k, fresh);
      }
    };
    this._sweepers.push(setInterval(sweep, 30_000).unref());
  }

  /** Cleanly stop the bot. */
  async shutdown() {
    for (const t of this._sweepers) clearInterval(t);
    this._sweepers = [];
    try { this.removeAllListeners(); } catch {}
    try { await this.destroy(); } catch {}
    await this.db.disconnect();
  }
}

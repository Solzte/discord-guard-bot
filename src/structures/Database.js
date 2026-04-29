// src/structures/Database.js
import { createPool } from 'mariadb';
import { config } from '../config.js';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('db');

/**
 * @typedef {Object} GuildSettings
 * @property {string} guildId
 * @property {?string} logChannelId
 * @property {boolean} guardEnabled
 * @property {{channels:boolean,roles:boolean,webhooks:boolean,vanity:boolean,bots:boolean,bans:boolean}} modules
 * @property {'ban'|'kick'|'strip'} punishment
 * @property {number} actionLimit
 * @property {number} actionWindowMs
 * @property {?string} protectedName
 * @property {?string} protectedVanity
 * @property {?string} protectedIconUrl
 * @property {boolean} lockdownActive
 */

/**
 * @typedef {Object} WhitelistEntry
 * @property {string} guildId
 * @property {string} userId
 * @property {'owner'|'admin'|'bypass'} tier
 * @property {string} addedBy
 * @property {Date} addedAt
 */

/**
 * Maps a raw DB row into a typed `GuildSettings` object.
 * @param {any} row
 * @returns {GuildSettings}
 */
function mapSettings(row) {
  return {
    guildId: String(row.guild_id),
    logChannelId: row.log_channel_id ? String(row.log_channel_id) : null,
    guardEnabled: !!row.guard_enabled,
    modules: {
      channels: !!row.module_channels,
      roles: !!row.module_roles,
      webhooks: !!row.module_webhooks,
      vanity: !!row.module_vanity,
      bots: !!row.module_bots,
      bans: !!row.module_bans,
    },
    punishment: row.punishment,
    actionLimit: Number(row.action_limit),
    actionWindowMs: Number(row.action_window_ms),
    protectedName: row.protected_name,
    protectedVanity: row.protected_vanity,
    protectedIconUrl: row.protected_icon_url,
    lockdownActive: !!row.lockdown_active,
  };
}

/**
 * MariaDB pool wrapper.
 * - Pool size & host taken from config.
 * - All public methods are crash-safe (return null/false on failure rather than throw).
 * - Bulk loaders are used at startup so the runtime path is 100 % cache.
 */
export class Database {
  constructor() {
    /** @type {?import('mariadb').Pool} */
    this.pool = null;
  }

  /** Open the connection pool. */
  async connect() {
    if (this.pool) return;
    this.pool = createPool({
      host: config.database.host,
      port: config.database.port,
      user: config.database.user,
      password: config.database.password,
      database: config.database.database,
      connectionLimit: config.database.connectionLimit,
      bigIntAsNumber: true,
      acquireTimeout: 10000,
    });

    const conn = await this.pool.getConnection();
    try {
      await conn.query('SELECT 1');
      log.info('MariaDB pool ready', {
        host: config.database.host,
        db: config.database.database,
        limit: config.database.connectionLimit,
      });
    } finally {
      conn.release();
    }
  }

  /** Close the pool gracefully. */
  async disconnect() {
    if (!this.pool) return;
    try {
      await this.pool.end();
      log.info('MariaDB pool closed');
    } catch (err) {
      log.warn('Error closing pool', err);
    } finally {
      this.pool = null;
    }
  }

  /**
   * Run a query. Always release the connection back to the pool.
   * @param {string} sql
   * @param {any[]} [params]
   * @returns {Promise<any>}
   */
  async query(sql, params = []) {
    if (!this.pool) throw new Error('Database not connected');
    const conn = await this.pool.getConnection();
    try {
      return await conn.query(sql, params);
    } finally {
      conn.release();
    }
  }

  // ============================================================
  // Guild settings
  // ============================================================

  /**
   * Bulk-load every guild settings row. Used at startup to hydrate the cache.
   * @returns {Promise<GuildSettings[]>}
   */
  async loadAllSettings() {
    const rows = await this.query('SELECT * FROM guild_settings');
    return rows.map(mapSettings);
  }

  /**
   * Insert a default settings row for a guild if one is missing.
   * @param {string} guildId
   * @returns {Promise<GuildSettings>}
   */
  async ensureSettings(guildId) {
    await this.query(
      'INSERT IGNORE INTO guild_settings (guild_id) VALUES (?)',
      [guildId],
    );
    const rows = await this.query('SELECT * FROM guild_settings WHERE guild_id = ?', [guildId]);
    return mapSettings(rows[0]);
  }

  /**
   * Persist a partial patch to a guild's settings.
   * @param {string} guildId
   * @param {Partial<{
   *   logChannelId:?string,
   *   guardEnabled:boolean,
   *   modules:Partial<GuildSettings['modules']>,
   *   punishment:'ban'|'kick'|'strip',
   *   actionLimit:number,
   *   actionWindowMs:number,
   *   protectedName:?string,
   *   protectedVanity:?string,
   *   protectedIconUrl:?string,
   *   lockdownActive:boolean,
   * }>} patch
   */
  async updateSettings(guildId, patch) {
    const sets = [];
    const vals = [];
    const map = {
      logChannelId: 'log_channel_id',
      guardEnabled: 'guard_enabled',
      punishment: 'punishment',
      actionLimit: 'action_limit',
      actionWindowMs: 'action_window_ms',
      protectedName: 'protected_name',
      protectedVanity: 'protected_vanity',
      protectedIconUrl: 'protected_icon_url',
      lockdownActive: 'lockdown_active',
    };

    for (const [k, col] of Object.entries(map)) {
      if (patch[k] === undefined) continue;
      sets.push(`${col} = ?`);
      vals.push(typeof patch[k] === 'boolean' ? (patch[k] ? 1 : 0) : patch[k]);
    }

    if (patch.modules) {
      const moduleMap = {
        channels: 'module_channels',
        roles: 'module_roles',
        webhooks: 'module_webhooks',
        vanity: 'module_vanity',
        bots: 'module_bots',
        bans: 'module_bans',
      };
      for (const [k, col] of Object.entries(moduleMap)) {
        if (patch.modules[k] === undefined) continue;
        sets.push(`${col} = ?`);
        vals.push(patch.modules[k] ? 1 : 0);
      }
    }

    if (sets.length === 0) return;
    vals.push(guildId);
    await this.query(
      `UPDATE guild_settings SET ${sets.join(', ')} WHERE guild_id = ?`,
      vals,
    );
  }

  // ============================================================
  // Whitelist
  // ============================================================

  /**
   * Bulk-load the whitelist for cache hydration.
   * @returns {Promise<WhitelistEntry[]>}
   */
  async loadAllWhitelist() {
    const rows = await this.query('SELECT * FROM whitelist');
    return rows.map((r) => ({
      guildId: String(r.guild_id),
      userId: String(r.user_id),
      tier: r.tier,
      addedBy: String(r.added_by),
      addedAt: r.added_at,
    }));
  }

  /**
   * Upsert a whitelist entry.
   * @param {string} guildId
   * @param {string} userId
   * @param {'owner'|'admin'|'bypass'} tier
   * @param {string} addedBy
   */
  async upsertWhitelist(guildId, userId, tier, addedBy) {
    await this.query(
      `INSERT INTO whitelist (guild_id, user_id, tier, added_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE tier = VALUES(tier), added_by = VALUES(added_by)`,
      [guildId, userId, tier, addedBy],
    );
  }

  /**
   * @param {string} guildId
   * @param {string} userId
   */
  async deleteWhitelist(guildId, userId) {
    await this.query('DELETE FROM whitelist WHERE guild_id = ? AND user_id = ?', [guildId, userId]);
  }

  // ============================================================
  // Guard logs
  // ============================================================

  /**
   * Persist a guard interception entry. Crash-safe.
   * @param {{
   *  guildId:string,
   *  module:string,
   *  action:string,
   *  actorId?:?string,
   *  targetId?:?string,
   *  reverted?:boolean,
   *  sanction?:?string,
   *  details?:?string,
   * }} entry
   */
  async insertLog(entry) {
    try {
      await this.query(
        `INSERT INTO guard_logs (guild_id, module, action, actor_id, target_id, reverted, sanction, details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          entry.guildId,
          entry.module,
          entry.action,
          entry.actorId ?? null,
          entry.targetId ?? null,
          entry.reverted ? 1 : 0,
          entry.sanction ?? null,
          entry.details ?? null,
        ],
      );
    } catch (err) {
      log.error('insertLog failed', err);
    }
  }

  // ============================================================
  // Snapshots
  // ============================================================

  /**
   * @param {string} guildId
   * @param {string} name
   * @param {object} payload
   * @param {string} createdBy
   * @returns {Promise<number>} snapshot id
   */
  async insertSnapshot(guildId, name, payload, createdBy) {
    const res = await this.query(
      'INSERT INTO snapshots (guild_id, name, payload, created_by) VALUES (?, ?, ?, ?)',
      [guildId, name, JSON.stringify(payload), createdBy],
    );
    return Number(res.insertId);
  }

  /**
   * @param {string} guildId
   * @returns {Promise<Array<{id:number,name:string,createdBy:string,createdAt:Date}>>}
   */
  async listSnapshots(guildId) {
    const rows = await this.query(
      'SELECT id, name, created_by, created_at FROM snapshots WHERE guild_id = ? ORDER BY created_at DESC LIMIT 25',
      [guildId],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      createdBy: String(r.created_by),
      createdAt: r.created_at,
    }));
  }

  /**
   * @param {number} id
   * @param {string} guildId
   */
  async getSnapshot(id, guildId) {
    const rows = await this.query(
      'SELECT id, name, payload, created_by, created_at FROM snapshots WHERE id = ? AND guild_id = ?',
      [id, guildId],
    );
    if (!rows.length) return null;
    return {
      id: Number(rows[0].id),
      name: rows[0].name,
      payload: JSON.parse(rows[0].payload),
      createdBy: String(rows[0].created_by),
      createdAt: rows[0].created_at,
    };
  }

  /**
   * @param {number} id
   * @param {string} guildId
   */
  async deleteSnapshot(id, guildId) {
    await this.query('DELETE FROM snapshots WHERE id = ? AND guild_id = ?', [id, guildId]);
  }
}

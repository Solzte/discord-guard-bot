// src/config.js
import 'dotenv/config';

const SNOWFLAKE_RE = /^\d{17,20}$/;
const PUNISHMENT_VALUES = Object.freeze(['ban', 'kick', 'strip']);

/**
 * Pulls a required string env var or throws with a helpful message.
 * @param {string} key
 * @returns {string}
 */
function required(key) {
  const value = process.env[key];
  if (!value || !value.trim()) {
    throw new Error(`[config] Missing required env var: ${key}`);
  }
  return value.trim();
}

/**
 * Pulls a required snowflake env var (17–20 digit numeric Discord ID).
 * @param {string} key
 * @returns {string}
 */
function requiredSnowflake(key) {
  const value = required(key);
  if (!SNOWFLAKE_RE.test(value)) {
    throw new Error(
      `[config] ${key} is not a valid Discord snowflake (17–20 digits). Got: "${value}"`,
    );
  }
  return value;
}

/**
 * Pulls an optional integer env var with a fallback + min/max clamping.
 * @param {string} key
 * @param {number} fallback
 * @param {{ min?: number, max?: number }} [opts]
 * @returns {number}
 */
function intOr(key, fallback, opts = {}) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  if (opts.min !== undefined && n < opts.min) return opts.min;
  if (opts.max !== undefined && n > opts.max) return opts.max;
  return n;
}

/**
 * Optional snowflake — if set but invalid we throw (silent failure would mute the guard).
 * @param {string} key
 * @returns {string}
 */
function optionalSnowflake(key) {
  const raw = process.env[key]?.trim();
  if (!raw) return '';
  if (!SNOWFLAKE_RE.test(raw)) {
    throw new Error(`[config] ${key} is not a valid Discord snowflake. Got: "${raw}"`);
  }
  return raw;
}

/**
 * @param {string | undefined} raw
 * @returns {readonly string[]}
 */
function parseSnowflakeList(raw) {
  /** @type {string[]} */
  const out = [];
  if (!raw?.trim()) return Object.freeze(out);
  for (const part of raw.split(/[,;\s]+/)) {
    const s = part.trim();
    if (SNOWFLAKE_RE.test(s)) out.push(s);
    else if (s.length > 0) {
      // Fail fast on invalid IDs instead of silently skipping them (safer ops).
      throw new Error(`[config] COMMAND_ALLOWED_USER_IDS invalid snowflake: "${s}"`);
    }
  }
  return Object.freeze(out);
}

/**
 * Validate punishment enum.
 * @param {string | undefined} raw
 * @returns {'ban'|'kick'|'strip'}
 */
function parsePunishment(raw) {
  const v = (raw || 'ban').toLowerCase();
  if (!PUNISHMENT_VALUES.includes(v)) {
    throw new Error(`[config] DEFAULT_PUNISHMENT must be one of ${PUNISHMENT_VALUES.join('|')}, got: "${raw}"`);
  }
  return /** @type {'ban'|'kick'|'strip'} */ (v);
}

const VALID_LOG_LEVELS = Object.freeze(['trace', 'debug', 'info', 'warn', 'error', 'fatal']);

function parseLogLevel(raw) {
  const v = (raw || 'info').toLowerCase();
  return VALID_LOG_LEVELS.includes(v) ? v : 'info';
}

const dbPassword = process.env.DB_PASSWORD ?? '';
if (!dbPassword) {
  // Logger is not initialized yet — write warning directly.
  process.stderr.write(
    '[config] WARNING: DB_PASSWORD is empty. Production deployments must use a real password.\n',
  );
}

export const config = Object.freeze({
  discord: Object.freeze({
    token: required('DISCORD_TOKEN'),
    clientId: requiredSnowflake('CLIENT_ID'),
    ownerId: requiredSnowflake('OWNER_ID'),
    /**
     * Extra trusted user IDs (comma-separated in .env).
     * Non-empty: these users may run slash commands and are immune; plus OWNER_ID and guild owner.
     * Empty: slash visibility follows Discord’s UI; immunity is only OWNER_ID and guild owner.
     */
    commandAllowedUserIds: parseSnowflakeList(process.env.COMMAND_ALLOWED_USER_IDS),
    /** When set, prefer `npm run deploy` guild-only registration via this guild id. */
    deployGuildId: optionalSnowflake('DEPLOY_GUILD_ID'),
  }),
  database: Object.freeze({
    host: process.env.DB_HOST?.trim() || '127.0.0.1',
    port: intOr('DB_PORT', 3306, { min: 1, max: 65535 }),
    user: process.env.DB_USER?.trim() || 'guardbot',
    password: dbPassword,
    database: process.env.DB_NAME?.trim() || 'guardbot',
    connectionLimit: intOr('DB_POOL_LIMIT', 10, { min: 1, max: 100 }),
  }),
  guard: Object.freeze({
    auditWindowMs: intOr('AUDIT_WINDOW_MS', 5000, { min: 1000, max: 60_000 }),
    actionLimit: intOr('ACTION_LIMIT', 4, { min: 1, max: 50 }),
    actionWindowMs: intOr('ACTION_WINDOW_MS', 60_000, { min: 2000, max: 300_000 }),
    defaultPunishment: parsePunishment(process.env.DEFAULT_PUNISHMENT),
    /** Prevents sanctioning the same executor twice inside this window (ms). */
    sanctionDedupMs: intOr('SANCTION_DEDUP_MS', 8000, { min: 1000, max: 60_000 }),
    /** Audit-log REST cache TTL (ms); coalesces duplicate fetches during bursts. */
    auditCacheMs: intOr('AUDIT_CACHE_MS', 1500, { min: 0, max: 10_000 }),
  }),
  logging: Object.freeze({
    level: parseLogLevel(process.env.LOG_LEVEL),
  }),
});

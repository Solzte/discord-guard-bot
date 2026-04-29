// src/config.js
import 'dotenv/config';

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
 * Pulls an optional integer env var with a fallback.
 * @param {string} key
 * @param {number} fallback
 * @returns {number}
 */
function intOr(key, fallback) {
  const raw = process.env[key];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = Object.freeze({
  discord: Object.freeze({
    token: required('DISCORD_TOKEN'),
    clientId: required('CLIENT_ID'),
    ownerId: required('OWNER_ID'),
  }),
  database: Object.freeze({
    host: process.env.DB_HOST?.trim() || '127.0.0.1',
    port: intOr('DB_PORT', 3306),
    user: process.env.DB_USER?.trim() || 'guardbot',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME?.trim() || 'guardbot',
    connectionLimit: intOr('DB_POOL_LIMIT', 10),
  }),
  guard: Object.freeze({
    auditWindowMs: intOr('AUDIT_WINDOW_MS', 5000),
    actionLimit: intOr('ACTION_LIMIT', 4),
    actionWindowMs: intOr('ACTION_WINDOW_MS', 10000),
    defaultPunishment: (process.env.DEFAULT_PUNISHMENT || 'ban').toLowerCase(),
  }),
  logging: Object.freeze({
    level: (process.env.LOG_LEVEL || 'info').toLowerCase(),
  }),
});

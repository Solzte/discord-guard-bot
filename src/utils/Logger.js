// src/utils/Logger.js
import { config } from '../config.js';

const LEVELS = Object.freeze({ trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 });

const ANSI = Object.freeze({
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  trace: '\x1b[90m',
  debug: '\x1b[36m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
  fatal: '\x1b[41m\x1b[97m',
});

const COLOR_ENABLED = (() => {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return true;
  return Boolean(process.stdout?.isTTY);
})();

const STRUCTURED = (process.env.LOG_FORMAT || '').toLowerCase() === 'json';
const threshold = LEVELS[config.logging.level] ?? LEVELS.info;

/**
 * BigInt + circular safe stringifier. Returns '' on hard failure.
 * @param {unknown} value
 */
function safeStringify(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack ?? value.message;
  try {
    const seen = new WeakSet();
    return JSON.stringify(value, (_k, v) => {
      if (typeof v === 'bigint') return v.toString();
      if (v && typeof v === 'object') {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    });
  } catch {
    try { return String(value); } catch { return ''; }
  }
}

/** @param {string} level @param {string} scope @param {string} message @param {unknown} [meta] */
function formatHuman(level, scope, message, meta) {
  const ts = new Date().toISOString();
  const head = COLOR_ENABLED
    ? `${ANSI.dim}${ts}${ANSI.reset} ${ANSI[level]}${level.toUpperCase().padEnd(5)}${ANSI.reset}`
    : `${ts} ${level.toUpperCase().padEnd(5)}`;
  const tag = scope ? (COLOR_ENABLED ? ` ${ANSI.dim}[${scope}]${ANSI.reset}` : ` [${scope}]`) : '';
  const tail = meta !== undefined
    ? (COLOR_ENABLED ? ` ${ANSI.dim}${safeStringify(meta)}${ANSI.reset}` : ` ${safeStringify(meta)}`)
    : '';
  return `${head}${tag} ${message}${tail}`;
}

/** @param {string} level @param {string} scope @param {string} message @param {unknown} [meta] */
function formatJson(level, scope, message, meta) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    scope: scope || undefined,
    msg: message,
  };
  if (meta !== undefined) {
    if (meta instanceof Error) {
      payload.err = { name: meta.name, message: meta.message, stack: meta.stack };
    } else {
      payload.meta = meta;
    }
  }
  try {
    return JSON.stringify(payload, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  } catch {
    return JSON.stringify({ ts: payload.ts, level, scope, msg: 'log-format-error' });
  }
}

/**
 * Lightweight, dependency-free structured logger. Honors LOG_LEVEL + LOG_FORMAT env.
 * - LOG_LEVEL=trace|debug|info|warn|error|fatal (default: info)
 * - LOG_FORMAT=json => one JSON object per line (Datadog / Loki ready)
 */
export class Logger {
  /** @param {string} [scope] */
  constructor(scope = '') {
    this.scope = scope;
  }

  /** @param {string} sub */
  child(sub) {
    return new Logger(this.scope ? `${this.scope}:${sub}` : sub);
  }

  /**
   * @param {keyof typeof LEVELS} level
   * @param {string} message
   * @param {unknown} [meta]
   */
  _emit(level, message, meta) {
    if ((LEVELS[level] ?? 0) < threshold) return;
    const line = STRUCTURED
      ? formatJson(level, this.scope, message, meta)
      : formatHuman(level, this.scope, message, meta);
    if (level === 'error' || level === 'fatal') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  trace(msg, meta) { this._emit('trace', msg, meta); }
  debug(msg, meta) { this._emit('debug', msg, meta); }
  info(msg, meta)  { this._emit('info', msg, meta); }
  warn(msg, meta)  { this._emit('warn', msg, meta); }
  error(msg, meta) { this._emit('error', msg, meta); }
  fatal(msg, meta) { this._emit('fatal', msg, meta); }
}

export const rootLogger = new Logger('guard');

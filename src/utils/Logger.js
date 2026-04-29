// src/utils/Logger.js
import { config } from '../config.js';

const LEVELS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 };
const COLORS = {
  trace: '\x1b[90m',
  debug: '\x1b[36m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
  fatal: '\x1b[41m\x1b[97m',
};
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';

const threshold = LEVELS[config.logging.level] ?? LEVELS.info;

function fmt(level, scope, message, meta) {
  const ts = new Date().toISOString();
  const head = `${DIM}${ts}${RESET} ${COLORS[level]}${level.toUpperCase().padEnd(5)}${RESET}`;
  const tag = scope ? ` ${DIM}[${scope}]${RESET}` : '';
  const tail = meta ? ` ${DIM}${safe(meta)}${RESET}` : '';
  return `${head}${tag} ${message}${tail}`;
}

function safe(value) {
  try {
    if (value instanceof Error) return value.stack ?? value.message;
    if (typeof value === 'string') return value;
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Lightweight, dependency-free structured logger. Honors LOG_LEVEL env.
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

  /** @param {keyof typeof LEVELS} level */
  _emit(level, message, meta) {
    if ((LEVELS[level] ?? 0) < threshold) return;
    const line = fmt(level, this.scope, message, meta);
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

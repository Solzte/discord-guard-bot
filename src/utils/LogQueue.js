// src/utils/LogQueue.js
import { rootLogger } from './Logger.js';

const log = rootLogger.child('logqueue');

/**
 * Buffers guard log INSERT rows and flushes them as batch INSERTs every FLUSH_MS.
 * During bursts this replaces N statements with one multi-row INSERT. On process
 * shutdown, `stop()` invokes `flush()`.
 */
export class LogQueue {
  /**
   * @param {import('../structures/Database.js').Database} db
   * @param {{ flushMs?: number, maxBatch?: number }} [opts]
   */
  constructor(db, opts = {}) {
    this.db = db;
    this.flushMs = opts.flushMs ?? 1000;
    this.maxBatch = opts.maxBatch ?? 100;
    /** @type {Array<Record<string, any>>} */
    this.buffer = [];
    /** @type {?NodeJS.Timeout} */
    this.timer = null;
    this.stopped = false;
  }

  /**
   * @param {{
   *  guildId:string, module:string, action:string,
   *  actorId?:?string, targetId?:?string,
   *  reverted?:boolean, sanction?:?string, details?:?string
   * }} entry
   */
  enqueue(entry) {
    if (this.stopped) return;
    this.buffer.push(entry);
    if (this.buffer.length >= this.maxBatch) {
      this.flush().catch((err) => log.warn('flush burst failed', err));
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush().catch((err) => log.warn('flush failed', err));
      }, this.flushMs);
      this.timer.unref?.();
    }
  }

  async flush() {
    if (this.buffer.length === 0) return;
    const batch = this.buffer.splice(0);
    try {
      await this.db.insertLogsBatch(batch);
    } catch (err) {
      log.error('Batch log insert failed; falling back to per-row', err);
      for (const e of batch) {
        try { await this.db.insertLog(e); }
        catch (err2) { log.error('Per-row log insert failed', err2); }
      }
    }
  }

  async stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.flush();
  }
}

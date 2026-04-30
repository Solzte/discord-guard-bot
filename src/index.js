// src/index.js
import { GuardClient } from './structures/GuardClient.js';
import { loadEvents } from './handlers/EventHandler.js';
import { loadCommands } from './handlers/CommandHandler.js';
import { config } from './config.js';
import { rootLogger } from './utils/Logger.js';

const log = rootLogger.child('boot');

/**
 * Application bootstrap.
 *  1. Connect MariaDB pool.
 *  2. Hydrate caches (cache-first hot path).
 *  3. Load events + commands.
 *  4. Start the cache sweepers.
 *  5. Login to the gateway.
 *
 * Process safety:
 *   - `unhandledRejection`: logged with a counter; above threshold triggers graceful shutdown.
 *   - `uncaughtException`: treated as corrupt state → graceful shutdown + exit(1) (pm2/docker restart).
 *   - SIGINT / SIGTERM: graceful shutdown.
 */
async function main() {
  const client = new GuardClient();

  let unhandledRejections = 0;
  const REJECTION_THRESHOLD = 25;

  let shuttingDown = false;
  /** @param {string} signal @param {number} [code] */
  const shutdown = async (signal, code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.warn(`Received ${signal}, shutting down...`);
    const timeout = setTimeout(() => {
      log.error('Graceful shutdown timed out (10s); forcing exit');
      process.exit(code || 1);
    }, 10_000);
    timeout.unref?.();
    try {
      await client.shutdown();
    } catch (err) {
      log.error('Shutdown error', err);
    } finally {
      clearTimeout(timeout);
      process.exit(code);
    }
  };

  process.on('unhandledRejection', (err) => {
    unhandledRejections += 1;
    log.error(`unhandledRejection #${unhandledRejections}`, err);
    if (unhandledRejections >= REJECTION_THRESHOLD) {
      log.fatal(`Too many unhandled rejections (${unhandledRejections}); shutting down`);
      shutdown('rejection-threshold', 1);
    }
  });
  process.on('uncaughtException', (err) => {
    log.fatal('uncaughtException — process state may be corrupted', err);
    shutdown('uncaughtException', 1);
  });
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await client.db.connect();
    await client.hydrate();
    await loadCommands(client);
    await loadEvents(client);
    client.startSweepers();
    await client.login(config.discord.token);
  } catch (err) {
    log.fatal('Boot sequence failed', err);
    await client.shutdown().catch(() => null);
    process.exit(1);
  }
}

main();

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
 * Any unrecoverable error during boot is fatal and exits the process so the
 * process manager (pm2 / systemd / docker) restarts the bot cleanly.
 */
async function main() {
  const client = new GuardClient();

  process.on('unhandledRejection', (err) => log.error('unhandledRejection', err));
  process.on('uncaughtException', (err) => log.error('uncaughtException', err));

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.warn(`Received ${signal}, shutting down…`);
    try {
      await client.shutdown();
    } finally {
      process.exit(0);
    }
  };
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
    process.exit(1);
  }
}

main();

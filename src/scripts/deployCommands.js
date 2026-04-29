// src/scripts/deployCommands.js
import { GuardClient } from '../structures/GuardClient.js';
import { loadCommands, deployCommands } from '../handlers/CommandHandler.js';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('deploy');

/**
 * Stand-alone helper that pushes the local slash-command registry to Discord.
 * Run with `npm run deploy`. Does NOT touch the database or the gateway.
 */
async function main() {
  const client = new GuardClient();
  try {
    await loadCommands(client);
    await deployCommands(client);
    log.info('Deploy complete.');
  } catch (err) {
    log.fatal('Deploy failed', err);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

main();

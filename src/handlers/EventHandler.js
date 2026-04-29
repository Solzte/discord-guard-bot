// src/handlers/EventHandler.js
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('events');

/**
 * Discover and register every event module under `src/events/`.
 * Each module must `export default { name, once?, execute(client, ...args) }`.
 *
 * Errors thrown by an individual handler are caught and logged so a single
 * misbehaving event cannot crash the entire process during a raid.
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 */
export async function loadEvents(client) {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = join(here, '..', 'events');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js'));

  let count = 0;
  for (const file of files) {
    const mod = await import(pathToFileURL(join(dir, file)).href);
    const evt = mod.default;
    if (!evt?.name || typeof evt.execute !== 'function') {
      log.warn(`Skipping malformed event file: ${file}`);
      continue;
    }

    const wrapped = async (...args) => {
      try {
        await evt.execute(client, ...args);
      } catch (err) {
        log.error(`Event handler '${evt.name}' threw`, err);
      }
    };

    if (evt.once) client.once(evt.name, wrapped);
    else client.on(evt.name, wrapped);

    count += 1;
  }

  log.info(`Loaded ${count} event handler(s)`);
}

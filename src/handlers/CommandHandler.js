// src/handlers/CommandHandler.js
import { readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { REST, Routes } from 'discord.js';
import { config } from '../config.js';
import { rootLogger } from '../utils/Logger.js';

const log = rootLogger.child('commands');

/**
 * Discover and register every slash command under `src/commands/`.
 * Each module must `export default { data: SlashCommandBuilder, execute(client, interaction) }`.
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 */
export async function loadCommands(client) {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = join(here, '..', 'commands');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js'));

  for (const file of files) {
    const mod = await import(pathToFileURL(join(dir, file)).href);
    const cmd = mod.default;
    if (!cmd?.data || typeof cmd.execute !== 'function') {
      log.warn(`Skipping malformed command file: ${file}`);
      continue;
    }
    client.commands.set(cmd.data.name, cmd);
  }

  log.info(`Loaded ${client.commands.size} command(s)`);
}

/**
 * Push the in-memory command registry to Discord (global). Idempotent.
 * @param {import('../structures/GuardClient.js').GuardClient} client
 */
export async function deployCommands(client) {
  const body = [...client.commands.values()].map((c) => c.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(config.discord.token);
  await rest.put(Routes.applicationCommands(config.discord.clientId), { body });
  log.info(`Deployed ${body.length} slash command(s) globally`);
}

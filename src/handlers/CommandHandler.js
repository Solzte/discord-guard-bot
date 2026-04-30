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

  // When COMMAND_ALLOWED_USER_IDS is set, hide commands from @everyone by default.
  // setDefaultMemberPermissions('0') means "no member role sees it by default";
  // guild owner and users granted per-command access in Integrations still can.
  // Runtime still enforces canUseSlashCommands() so manual permission tweaks cannot bypass the list.
  if (config.discord.commandAllowedUserIds.length > 0) {
    for (const cmd of client.commands.values()) {
      cmd.data.setDefaultMemberPermissions('0');
    }
    log.info(
      'COMMAND_ALLOWED_USER_IDS active: slash commands hidden from @everyone. '
        + 'Run `npm run deploy` with DEPLOY_GUILD_ID to register only that guild; '
        + 'manage visibility under Server Settings > Integrations > Your bot.',
    );
  }

  log.info(`Loaded ${client.commands.size} command(s)`);
}

/**
 * Push the in-memory command registry to Discord (global or guild). Idempotent.
 *
 * Note: per-command permission routes (Routes.applicationCommandPermissions) require
 * an OAuth2 bearer token, not a bot token, so we do not call them here. Instead:
 *   - With DEPLOY_GUILD_ID: clear global commands, then register guild commands only.
 *   - With COMMAND_ALLOWED_USER_IDS: loadCommands() sets setDefaultMemberPermissions('0').
 *   - Runtime filter: canUseSlashCommands().
 *
 * @param {import('../structures/GuardClient.js').GuardClient} client
 */
export async function deployCommands(client) {
  const body = [...client.commands.values()].map((c) => c.data.toJSON());
  const rest = new REST({ version: '10' }).setToken(config.discord.token);
  const guildId = config.discord.deployGuildId;
  const allowIds = config.discord.commandAllowedUserIds;

  if (guildId) {
    await rest.put(Routes.applicationCommands(config.discord.clientId), { body: [] });
    log.info('Cleared global slash commands (guild-only deploy via DEPLOY_GUILD_ID)');

    const cmds = /** @type {Array<{ id: string; name: string }>} */ (
      await rest.put(
        Routes.applicationGuildCommands(config.discord.clientId, guildId),
        { body },
      )
    );
    log.info(`Deployed ${cmds.length} guild slash command(s) -> ${guildId}`);

    if (allowIds.length > 0) {
      log.info(
        'Slash commands loaded hidden from @everyone. Grant visibility per user or role '
          + 'under Server Settings > Integrations > Bot name > select command > add user/role. '
          + 'Runtime enforcement still honors COMMAND_ALLOWED_USER_IDS.',
      );
    }
    return;
  }

  await rest.put(Routes.applicationCommands(config.discord.clientId), { body });
  log.info(`Deployed ${body.length} slash command(s) globally`);
  if (allowIds.length > 0) {
    log.warn(
      'COMMAND_ALLOWED_USER_IDS set but DEPLOY_GUILD_ID missing — deployed globally. '
        + 'Commands may appear on other guilds; set DEPLOY_GUILD_ID and re-run `npm run deploy`.',
    );
  }
}

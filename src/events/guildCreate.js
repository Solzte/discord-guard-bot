// src/events/guildCreate.js
import { Events } from 'discord.js';

export default {
  name: Events.GuildCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Guild} guild
   */
  async execute(client, guild) {
    client.log.info(`Joined guild ${guild.name} (${guild.id})`);
    try {
      const fresh = await client.db.ensureSettings(guild.id);
      client.settings.set(guild.id, fresh);
      await client.patchSettings(guild.id, {
        protectedName: guild.name,
        protectedVanity: guild.vanityURLCode ?? null,
        protectedIconUrl: guild.iconURL({ size: 512 }) ?? null,
      });
    } catch (err) {
      client.log.error('guildCreate setup failed', err);
    }
  },
};

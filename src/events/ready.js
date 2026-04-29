// src/events/ready.js
import { Events, ActivityType } from 'discord.js';

export default {
  name: Events.ClientReady,
  once: true,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   */
  async execute(client) {
    client.log.info(`Logged in as ${client.user.tag}`, {
      guilds: client.guilds.cache.size,
    });

    client.user.setPresence({
      activities: [{ name: 'protecting your server 🛡️', type: ActivityType.Watching }],
      status: 'online',
    });

    for (const [, guild] of client.guilds.cache) {
      try {
        const cached = client.settings.get(guild.id);
        if (!cached) {
          const fresh = await client.db.ensureSettings(guild.id);
          client.settings.set(guild.id, fresh);
        }
        const s = client.getSettings(guild.id);
        if (s.guardEnabled && (s.protectedName == null || s.protectedVanity === undefined)) {
          await client.patchSettings(guild.id, {
            protectedName: s.protectedName ?? guild.name,
            protectedVanity: s.protectedVanity ?? guild.vanityURLCode ?? null,
            protectedIconUrl: s.protectedIconUrl ?? guild.iconURL({ size: 512 }) ?? null,
          });
        }
      } catch (err) {
        client.log.warn(`Settings hydration failed for guild ${guild.id}`, err);
      }
    }
  },
};

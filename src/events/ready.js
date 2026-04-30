// src/events/ready.js
import { Events } from 'discord.js';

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

    // Offline appearance (invisible) while staying connected to the gateway — no presence text.
    await client.user.setPresence({
      activities: [],
      status: 'invisible',
    });

    for (const [, guild] of client.guilds.cache) {
      try {
        const cached = client.settings.get(guild.id);
        if (!cached) {
          const fresh = await client.db.ensureSettings(guild.id);
          client.settings.set(guild.id, fresh);
        }
        const s = client.getSettings(guild.id);
        // Seed protected guild identity only when DB has never set a name yet
        // (admins might intentionally store null later). Vanity stays null if the guild has none.
        if (s.guardEnabled && s.protectedName == null) {
          await client.patchSettings(guild.id, {
            protectedName: guild.name,
            protectedVanity: guild.vanityURLCode ?? null,
            protectedIconUrl: guild.iconURL({ size: 512 }) ?? null,
          });
        }
      } catch (err) {
        client.log.warn(`Settings hydration failed for guild ${guild.id}`, err);
      }
    }
  },
};

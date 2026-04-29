// src/events/interactionCreate.js
import { Events, MessageFlags } from 'discord.js';

export default {
  name: Events.InteractionCreate,

  /**
   * @param {import('../structures/GuardClient.js').GuardClient} client
   * @param {import('discord.js').Interaction} interaction
   */
  async execute(client, interaction) {
    if (!interaction.isChatInputCommand()) return;
    const cmd = client.commands.get(interaction.commandName);
    if (!cmd) return;

    try {
      await cmd.execute(client, interaction);
    } catch (err) {
      client.log.error(`Command '${interaction.commandName}' failed`, err);
      const payload = {
        content: '⚠️ Bu komut çalıştırılırken bir hata oluştu.',
        flags: MessageFlags.Ephemeral,
      };
      try {
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
      } catch {
        // ignore
      }
    }
  },
};

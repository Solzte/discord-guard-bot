// src/utils/Snapshot.js
import { ChannelType, PermissionsBitField } from 'discord.js';

/**
 * Serialise an entire guild's role hierarchy and channel structure into a
 * JSON-friendly payload that can later be fed to `restoreSnapshot`.
 *
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<object>}
 */
export async function captureSnapshot(guild) {
  const roles = guild.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position,
    }));

  const channels = guild.channels.cache.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    parentId: c.parentId,
    position: 'rawPosition' in c ? c.rawPosition : 0,
    topic: 'topic' in c ? c.topic ?? null : null,
    nsfw: 'nsfw' in c ? !!c.nsfw : false,
    overwrites:
      'permissionOverwrites' in c
        ? c.permissionOverwrites.cache.map((o) => ({
            id: o.id,
            type: o.type,
            allow: o.allow.bitfield.toString(),
            deny: o.deny.bitfield.toString(),
          }))
        : [],
  }));

  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    guild: { id: guild.id, name: guild.name },
    roles,
    channels,
  };
}

/**
 * Best-effort restore. Recreates *missing* roles and channels from the snapshot.
 * Existing resources are left untouched to avoid destructive merges.
 *
 * @param {import('discord.js').Guild} guild
 * @param {object} payload
 * @returns {Promise<{rolesCreated:number,channelsCreated:number}>}
 */
export async function restoreSnapshot(guild, payload) {
  let rolesCreated = 0;
  let channelsCreated = 0;

  for (const r of payload.roles ?? []) {
    if (guild.roles.cache.has(r.id) || guild.roles.cache.find((x) => x.name === r.name)) continue;
    try {
      await guild.roles.create({
        name: r.name,
        color: r.color,
        hoist: r.hoist,
        mentionable: r.mentionable,
        permissions: new PermissionsBitField(BigInt(r.permissions)),
        reason: 'Guard snapshot restore',
      });
      rolesCreated += 1;
    } catch {
      // skip
    }
  }

  const categoryByOldId = new Map();

  const categories = (payload.channels ?? []).filter((c) => c.type === ChannelType.GuildCategory);
  for (const c of categories) {
    const existing = guild.channels.cache.find((x) => x.name === c.name && x.type === ChannelType.GuildCategory);
    if (existing) {
      categoryByOldId.set(c.id, existing.id);
      continue;
    }
    try {
      const created = await guild.channels.create({
        name: c.name,
        type: ChannelType.GuildCategory,
        reason: 'Guard snapshot restore',
      });
      categoryByOldId.set(c.id, created.id);
      channelsCreated += 1;
    } catch {
      // skip
    }
  }

  for (const c of (payload.channels ?? []).filter((x) => x.type !== ChannelType.GuildCategory)) {
    if (guild.channels.cache.find((x) => x.name === c.name && x.type === c.type)) continue;
    try {
      await guild.channels.create({
        name: c.name,
        type: c.type,
        topic: c.topic ?? undefined,
        nsfw: !!c.nsfw,
        parent: c.parentId ? categoryByOldId.get(c.parentId) ?? undefined : undefined,
        reason: 'Guard snapshot restore',
      });
      channelsCreated += 1;
    } catch {
      // skip
    }
  }

  return { rolesCreated, channelsCreated };
}

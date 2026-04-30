// src/utils/Snapshot.js
import { ChannelType, OverwriteType, PermissionsBitField } from 'discord.js';

/**
 * Channel kinds we know how to recreate via `guild.channels.create`. Threads,
 * forum threads and unknown future types are intentionally excluded.
 */
const RESTORABLE_CHANNEL_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildCategory,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildStageVoice,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
]);

/**
 * Serialize the guild role hierarchy and channel layout into JSON for snapshots.
 * Captures full per-channel permission overwrites so restore can rebuild them.
 *
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<object>}
 */
export async function captureSnapshot(guild) {
  const roles = guild.roles.cache
    .filter((r) => !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position,
      isEveryone: r.id === guild.id,
    }));

  const channels = guild.channels.cache
    .filter((c) => !c.isThread?.() && RESTORABLE_CHANNEL_TYPES.has(c.type))
    .sort((a, b) => {
      const pa = 'rawPosition' in a ? a.rawPosition : 0;
      const pb = 'rawPosition' in b ? b.rawPosition : 0;
      return pa - pb;
    })
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId,
      position: 'rawPosition' in c ? c.rawPosition : 0,
      topic: 'topic' in c ? c.topic ?? null : null,
      nsfw: 'nsfw' in c ? !!c.nsfw : false,
      bitrate: c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? c.bitrate : undefined,
      userLimit: c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice ? c.userLimit : undefined,
      rateLimitPerUser: 'rateLimitPerUser' in c ? c.rateLimitPerUser ?? 0 : 0,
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
    version: 3,
    capturedAt: new Date().toISOString(),
    guild: { id: guild.id, name: guild.name },
    roles,
    channels,
  };
}

/**
 * Best-effort restore: recreates snapshot resources that no longer exist; never
 * deletes or merges existing ones. Steps:
 *   1) Roles first (so overwrites can reference them) — builds oldRoleId → newRoleId map.
 *   2) Categories with mapped overwrites — builds oldCategoryId → newCategoryId map.
 *   3) Child channels with mapped overwrites + parent reference.
 *
 * @param {import('discord.js').Guild} guild
 * @param {object} payload
 * @returns {Promise<{rolesCreated:number, channelsCreated:number, overwritesApplied:number, errors:number}>}
 */
export async function restoreSnapshot(guild, payload) {
  let rolesCreated = 0;
  let channelsCreated = 0;
  let overwritesApplied = 0;
  let errors = 0;

  /** @type {Map<string,string>} oldRoleId → newRoleId (always includes @everyone). */
  const roleIdMap = new Map();
  roleIdMap.set(guild.id, guild.id);

  // ---------- 1) Roles ----------
  // Sort top-down so the highest role goes in first; Discord stacks new ones from the bottom.
  const roles = (payload.roles ?? [])
    .filter((r) => !r.isEveryone && r.id !== guild.id)
    .slice()
    .sort((a, b) => b.position - a.position);

  for (const r of roles) {
    const existingById = guild.roles.cache.get(r.id);
    if (existingById) {
      roleIdMap.set(r.id, existingById.id);
      continue;
    }
    const existingByName = guild.roles.cache.find((x) => x.name === r.name && !x.managed);
    if (existingByName) {
      roleIdMap.set(r.id, existingByName.id);
      continue;
    }
    try {
      const created = await guild.roles.create({
        name: r.name,
        ...(typeof r.color === 'number' && r.color > 0 ? { colors: { primaryColor: r.color } } : {}),
        hoist: r.hoist,
        mentionable: r.mentionable,
        permissions: new PermissionsBitField(BigInt(r.permissions)),
        reason: 'Guard snapshot restore',
      });
      roleIdMap.set(r.id, created.id);
      rolesCreated += 1;
      await sleep(80);
    } catch {
      errors += 1;
    }
  }

  /**
   * Translate a captured overwrites array into a discord.js create-time payload,
   * mapping role IDs through `roleIdMap`. Overwrites whose role could not be
   * recreated are silently dropped instead of failing the whole channel.
   *
   * @param {Array<{id:string,type:number,allow:string,deny:string}>|undefined} list
   */
  const mapOverwrites = (list) => {
    if (!list?.length) return undefined;
    const out = [];
    for (const o of list) {
      const isRole = o.type === OverwriteType.Role;
      let id = o.id;
      if (isRole) {
        const mapped = roleIdMap.get(o.id);
        if (!mapped) continue;
        id = mapped;
      }
      out.push({
        id,
        type: isRole ? OverwriteType.Role : OverwriteType.Member,
        allow: BigInt(o.allow ?? '0'),
        deny: BigInt(o.deny ?? '0'),
      });
    }
    return out.length ? out : undefined;
  };

  // ---------- 2) Categories ----------
  /** @type {Map<string,string>} */
  const categoryByOldId = new Map();
  const categories = (payload.channels ?? [])
    .filter((c) => c.type === ChannelType.GuildCategory)
    .sort((a, b) => a.position - b.position);

  for (const c of categories) {
    const existing = guild.channels.cache.find(
      (x) => x.name === c.name && x.type === ChannelType.GuildCategory,
    );
    if (existing) {
      categoryByOldId.set(c.id, existing.id);
      continue;
    }
    const overwrites = mapOverwrites(c.overwrites);
    try {
      const created = await guild.channels.create({
        name: c.name,
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites,
        reason: 'Guard snapshot restore',
      });
      categoryByOldId.set(c.id, created.id);
      channelsCreated += 1;
      if (overwrites) overwritesApplied += overwrites.length;
      await sleep(80);
    } catch {
      errors += 1;
    }
  }

  // ---------- 3) Other channels ----------
  const others = (payload.channels ?? [])
    .filter((c) => RESTORABLE_CHANNEL_TYPES.has(c.type) && c.type !== ChannelType.GuildCategory)
    .sort((a, b) => a.position - b.position);

  for (const c of others) {
    if (guild.channels.cache.find((x) => x.name === c.name && x.type === c.type)) continue;
    const overwrites = mapOverwrites(c.overwrites);
    const isVoiceLike = c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice;
    try {
      await guild.channels.create({
        name: c.name,
        type: c.type,
        topic: c.topic ?? undefined,
        nsfw: !!c.nsfw,
        bitrate: isVoiceLike ? c.bitrate ?? undefined : undefined,
        userLimit: isVoiceLike ? c.userLimit ?? undefined : undefined,
        rateLimitPerUser: typeof c.rateLimitPerUser === 'number' ? c.rateLimitPerUser : undefined,
        parent: c.parentId ? categoryByOldId.get(c.parentId) ?? undefined : undefined,
        permissionOverwrites: overwrites,
        reason: 'Guard snapshot restore',
      });
      channelsCreated += 1;
      if (overwrites) overwritesApplied += overwrites.length;
      await sleep(80);
    } catch {
      errors += 1;
    }
  }

  return { rolesCreated, channelsCreated, overwritesApplied, errors };
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((r) => { setTimeout(r, ms).unref?.(); });
}

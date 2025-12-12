require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  AuditLogEvent,
  PermissionFlagsBits,
  EmbedBuilder,
} = require("discord.js");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildBans,
    GatewayIntentBits.GuildModeration,
  ],
});

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
if (!DISCORD_TOKEN) {
  console.error("HATA: .env dosyasında DISCORD_TOKEN tanımlı değil!");
  process.exit(1);
}

const OWNER_ID = process.env.OWNER_ID;
if (!OWNER_ID) {
  console.error("HATA: .env dosyasında OWNER_ID tanımlı değil!");
  process.exit(1);
}

const banTracker = new Map();
const BAN_TIME_WINDOW = 60 * 1000;
const BAN_LIMIT = 5;

setInterval(() => {
  const now = Date.now();
  for (const [userId, bans] of banTracker.entries()) {
    const recent = bans.filter((b) => now - b.timestamp < BAN_TIME_WINDOW);
    if (recent.length === 0) banTracker.delete(userId);
    else banTracker.set(userId, recent);
  }
}, 60000);

async function sendOwnerDM(embed) {
  try {
    const owner = await client.users.fetch(OWNER_ID);
    await owner.send({ embeds: [embed] });
  } catch (error) {
    console.error("DM gönderilemedi:", error.message);
  }
}

async function punishUser(guild, userId, reason) {
  try {
    const member = await guild.members.fetch(userId).catch(() => null);

    if (member) {
      const botMember = guild.members.me;
      if (member.roles.highest.position >= botMember.roles.highest.position) {
        console.log(`${userId} kullanıcısı bottan yüksek role sahip, cezalandırılamıyor.`);
        return false;
      }

      const roles = member.roles.cache.filter((r) => r.id !== guild.id);
      await member.roles.remove(roles, reason);
    }

    await guild.members.ban(userId, { reason, deleteMessageSeconds: 0 });
    return true;
  } catch (error) {
    console.error(`Kullanıcı cezalandırılamadı (${userId}):`, error.message);
    return false;
  }
}

function createLogEmbed(title, description, color, fields = []) {
  const embed = new EmbedBuilder()
    .setTitle(`🛡️ Guard - ${title}`)
    .setDescription(description)
    .setColor(color)
    .setTimestamp();

  if (fields.length > 0) {
    embed.addFields(fields);
  }

  return embed;
}

client.once("ready", () => {
  console.log(`✅ ${client.user.tag} olarak giriş yapıldı!`);
  console.log(`📊 ${client.guilds.cache.size} sunucuda aktif`);
});

client.on("channelDelete", async (channel) => {
  if (!channel.guild) return;
  const guild = channel.guild;

  try {
    const auditLogs = await guild.fetchAuditLogs({
      type: AuditLogEvent.ChannelDelete,
      limit: 1,
    });

    const log = auditLogs.entries.first();
    if (!log) return;

    const { executor, target, createdTimestamp } = log;
    if (!executor || !target) return;

    if (Date.now() - createdTimestamp > 5000) return;
    if (target.id !== channel.id) return;
    if (executor.id === client.user.id) return;
    if (executor.id === OWNER_ID) return;
    if (executor.id === guild.ownerId) return;

    console.log(`⚠️ ${executor.tag} bir kanal sildi: #${channel.name}`);

    const reason = `Guard: Kanal silme tespit edildi (#${channel.name})`;
    const punished = await punishUser(guild, executor.id, reason);

    const embed = createLogEmbed(
      "Kanal Silme Tespit Edildi",
      `Bir kullanıcı kanal sildiği için cezalandırıldı.`,
      0xff0000,
      [
        { name: "👤 Kullanıcı", value: `${executor.tag} (${executor.id})`, inline: true },
        { name: "📁 Silinen Kanal", value: `#${channel.name}`, inline: true },
        { name: "🏠 Sunucu", value: guild.name, inline: true },
        { name: "⚖️ İşlem", value: punished ? "✅ Roller çekildi ve banlandı" : "❌ Cezalandırılamadı", inline: false },
      ]
    );

    await sendOwnerDM(embed);
  } catch (error) {
    console.error("Kanal silme işlemi hatası:", error);
  }
});

client.on("guildBanAdd", async (ban) => {
  const guild = ban.guild;

  try {
    const auditLogs = await guild.fetchAuditLogs({
      type: AuditLogEvent.MemberBanAdd,
      limit: 1,
    });

    const log = auditLogs.entries.first();
    if (!log) return;

    const { executor, target, createdTimestamp } = log;
    if (!executor || !target) return;

    if (Date.now() - createdTimestamp > 5000) return;
    if (target.id !== ban.user.id) return;
    if (executor.id === client.user.id) return;
    if (executor.id === OWNER_ID) return;
    if (executor.id === guild.ownerId) return;

    console.log(`⚠️ ${executor.tag} bir kişiyi banladı: ${target.tag}`);

    if (!banTracker.has(executor.id)) {
      banTracker.set(executor.id, []);
    }

    const userBans = banTracker.get(executor.id);
    const now = Date.now();

    const recentBans = userBans.filter((b) => now - b.timestamp < BAN_TIME_WINDOW);
    recentBans.push({ timestamp: now, targetId: target.id });
    banTracker.set(executor.id, recentBans);

    if (recentBans.length >= BAN_LIMIT) {
      console.log(`🚨 ${executor.tag} 1 dakikada ${recentBans.length} kişiyi banladı!`);

      const reason = `Guard: 1 dakikada ${recentBans.length} kişiyi banladı`;
      const punished = await punishUser(guild, executor.id, reason);
      banTracker.delete(executor.id);

      const embed = createLogEmbed(
        "Toplu Ban Tespit Edildi",
        `Bir kullanıcı kısa sürede çok fazla kişiyi banladığı için cezalandırıldı.`,
        0xff0000,
        [
          { name: "👤 Kullanıcı", value: `${executor.tag} (${executor.id})`, inline: true },
          { name: "⏱️ Süre", value: "1 dakika içinde", inline: true },
          { name: "🔢 Ban Sayısı", value: `${recentBans.length} kişi`, inline: true },
          { name: "🏠 Sunucu", value: guild.name, inline: true },
          { name: "⚖️ İşlem", value: punished ? "✅ Roller çekildi ve banlandı" : "❌ Cezalandırılamadı", inline: false },
        ]
      );

      await sendOwnerDM(embed);
    }
  } catch (error) {
    console.error("Ban takip hatası:", error);
  }
});

client.on("guildMemberUpdate", async (oldMember, newMember) => {
  const guild = newMember.guild;

  const addedRoles = newMember.roles.cache.filter(
    (role) => !oldMember.roles.cache.has(role.id)
  );

  if (addedRoles.size === 0) return;

  const adminRoles = addedRoles.filter((role) =>
    role.permissions.has(PermissionFlagsBits.Administrator)
  );

  if (adminRoles.size === 0) return;

  try {
    const auditLogs = await guild.fetchAuditLogs({
      type: AuditLogEvent.MemberRoleUpdate,
      limit: 5,
    });

    const log = auditLogs.entries.find(
      (entry) =>
        entry.target.id === newMember.id &&
        Date.now() - entry.createdTimestamp < 5000
    );

    if (!log) return;

    const { executor } = log;
    if (!executor) return;

    if (executor.id === client.user.id) return;
    if (executor.id === OWNER_ID) return;
    if (executor.id === guild.ownerId) return;
    if (newMember.id === OWNER_ID) return;

    const adminRoleNames = adminRoles.map((r) => r.name).join(", ");

    console.log(
      `🚨 ${executor.tag}, ${newMember.user.tag} kullanıcısına yönetici rolü verdi: ${adminRoleNames}`
    );

    const reason = `Guard: Yönetici rolü transferi tespit edildi (${adminRoleNames})`;

    const punishedGiver = await punishUser(guild, executor.id, reason + " - Rolü veren");
    const punishedReceiver = await punishUser(guild, newMember.id, reason + " - Rolü alan");

    const embed = createLogEmbed(
      "Yönetici Rolü Transferi Tespit Edildi",
      `Bir kullanıcı başka birine yönetici rolü verdiği için her iki taraf da cezalandırıldı.`,
      0xff0000,
      [
        { name: "👤 Rolü Veren", value: `${executor.tag} (${executor.id})`, inline: true },
        { name: "👤 Rolü Alan", value: `${newMember.user.tag} (${newMember.id})`, inline: true },
        { name: "🎭 Verilen Rol(ler)", value: adminRoleNames, inline: true },
        { name: "🏠 Sunucu", value: guild.name, inline: true },
        { name: "⚖️ Rolü Veren", value: punishedGiver ? "✅ Banlandı" : "❌ Cezalandırılamadı", inline: true },
        { name: "⚖️ Rolü Alan", value: punishedReceiver ? "✅ Banlandı" : "❌ Cezalandırılamadı", inline: true },
      ]
    );

    await sendOwnerDM(embed);
  } catch (error) {
    console.error("Rol güncelleme hatası:", error);
  }
});

client.on("error", console.error);
process.on("unhandledRejection", console.error);

client.login(DISCORD_TOKEN);

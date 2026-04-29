# Discord Guard Bot — v2.0.0

Yüksek performanslı, sıfır-gecikmeli, MariaDB destekli Discord güvenlik botu.
Sunucunuzu yetkisiz kanal/rol silme, mass-ban, webhook/integration enjeksiyonu,
yetkisiz bot ekleme ve sunucu kimliği değişiklikleri (vanity, isim, ikon)
gibi saldırı vektörlerine karşı korur.

> Eski v1, tek dosyalık `src/index.js` üzerine kuruluydu. v2; modüler mimari,
> cache-first state, slash command sistemi, snapshot ve emergency lockdown
> ile sıfırdan yeniden yazıldı.

---

## Mimari

```
discord-guard-bot/
├── schema.sql                  # MariaDB şeması
├── package.json                # ESM, discord.js v14, mariadb pool
├── .env.example
└── src/
    ├── index.js                # Entry point — bootstrap
    ├── config.js               # Donmuş, env-doğrulamalı config
    ├── structures/
    │   ├── Database.js         # MariaDB connection pool + repos
    │   └── GuardClient.js      # Genişletilmiş Client + cache (Map-tabanlı)
    ├── utils/
    │   ├── Logger.js           # Yapılandırılmış, renkli logger
    │   ├── Permissions.js      # Tier/immunity yardımcıları
    │   ├── Sanction.js         # "Strip + ban/kick" yaptırım çekirdeği
    │   ├── AuditLogger.js      # Embed builder + güvenlik log dispatcher
    │   └── Snapshot.js         # Rol & kanal yedek/restore
    ├── handlers/
    │   ├── EventHandler.js     # /events otomatik yükleyici
    │   └── CommandHandler.js   # Slash command yükleyici + deploy
    ├── events/                 # Olay dinleyicileri (her biri tek modül)
    │   ├── ready.js
    │   ├── guildCreate.js
    │   ├── interactionCreate.js
    │   ├── guildAuditLogEntryCreate.js   # Sıfır-gecikme webhook & integration
    │   ├── channelCreate.js / channelDelete.js / channelUpdate.js
    │   ├── roleCreate.js / roleDelete.js / roleUpdate.js
    │   ├── guildMemberUpdate.js          # Privileged role transfer guard
    │   ├── guildMemberAdd.js             # Bot-entry guard
    │   ├── guildBanAdd.js                # Mass-ban tracker
    │   └── guildUpdate.js                # Vanity / isim / ikon guard
    ├── commands/               # Slash komutlar
    │   ├── whitelist.js
    │   ├── lockdown.js
    │   ├── snapshot.js
    │   ├── config.js
    │   └── status.js
    └── scripts/
        ├── deployCommands.js   # Slash command deploy
        └── initDatabase.js     # schema.sql uygulayıcı
```

### Cache-First strateji

Saldırı sırasında bot DB'ye gitmek için bekleyemez. Bu yüzden:

* `client.settings: Map<guildId, GuildSettings>`
* `client.whitelist: Map<guildId, Map<userId, tier>>`
* `client.actionLedger: Map<guildId:userId, Array<{ts,kind}>>`

Tüm hot-path okumalar Map'lerden gelir. Yazmalar (config update,
whitelist add/remove) hem cache'i günceller hem de async olarak DB'ye gider.
Açılışta `client.hydrate()` her şeyi tek seferde yükler.

---

## Güvenlik Modülleri

| Modül       | Tetikleyici                                      | Aksiyon                                                |
| ----------- | ------------------------------------------------ | ------------------------------------------------------ |
| `channels`  | Kanal silme/oluşturma/perm değişimi              | Kanalı yeniden oluştur veya sil, izinleri geri al      |
| `roles`     | Rol silme/oluşturma/perm yükseltme               | Rolü yeniden oluştur veya sil, perm'leri geri al       |
| `roles`     | Üyeye Admin/ManageGuild/ManageRoles rolü vermek  | Rolü geri al, hem **veren** hem **alan** cezalandır    |
| `webhooks`  | Webhook oluşturma/güncelleme                     | Webhook'u sil                                          |
| `bots`      | Yeni bot eklenmesi (BotAdd / IntegrationCreate)  | Botu kick/ban et                                       |
| `bans`      | Aynı kullanıcının kısa sürede çoklu ban'ları     | Son ban'ı geri al, faili cezalandır                    |
| `vanity`    | Sunucu ismi/vanity URL/ikon değişimi             | Korumalı değerlere geri al                             |
| `lockdown`  | `/lockdown engage`                               | Tüm text/voice kanallarda @everyone yazma izni kapatır |

Tüm bu modüller `/config toggle` ile ayrı ayrı açılıp kapanabilir.

### Tiered Whitelist

| Tier     | Guard'tan muaf? | Guard ayarlarını yönetebilir? | Notlar                       |
| -------- | --------------- | ----------------------------- | ---------------------------- |
| `owner`  | ✅              | ✅                            | Sunucu sahibi seviyesi       |
| `admin`  | ✅              | ✅                            | Komutları kullanabilir       |
| `bypass` | ✅              | ❌                            | Sadece guard tarafından göz ardı edilir |

Sunucu sahibi (`guild.ownerId`) ve `OWNER_ID` env değişkeni her zaman muaftır.

### Sıfır-Gecikme

* `guildAuditLogEntryCreate` Discord audit log entry yayımlar yayımlamaz
  tetiklenir; webhook ve integration olayları için kaynak event'ten
  daha hızlıdır.
* Diğer event'lerde audit log fetch'i `AUDIT_WINDOW_MS` (varsayılan 5s)
  içinde sınırlandırılır — ban-after-fact yanlış pozitiflerini engeller.
* Action ledger her actor için sadece son `ACTION_WINDOW_MS` içindeki
  destructive işlemleri tutar; eşik aşıldığında otomatik eskalasyon
  yapılır.

---

## Slash Komutları

| Komut                                     | Açıklama                                            |
| ----------------------------------------- | --------------------------------------------------- |
| `/status`                                 | Canlı guard durumu                                  |
| `/config show`                            | Aktif yapılandırmayı listele                        |
| `/config logchannel <channel>`            | Güvenlik log kanalını ayarla                        |
| `/config toggle <module> <on/off>`        | Modül aç/kapa                                       |
| `/config punishment <ban/kick/strip>`     | Varsayılan cezayı ayarla                            |
| `/config threshold <limit> <window>`      | Hızlı-aksiyon eşiğini ayarla                        |
| `/config enable <true/false>`             | Master switch                                       |
| `/whitelist add <user> <tier>`            | Whitelist'e ekle                                    |
| `/whitelist remove <user>`                | Whitelist'ten sil                                   |
| `/whitelist list`                         | Listele                                             |
| `/lockdown engage` / `/lockdown lift`     | Acil kilitleme aç/kapa                              |
| `/snapshot create <name>`                 | Sunucu yapısını yedekle                             |
| `/snapshot list`                          | Snapshot'ları listele                               |
| `/snapshot restore <id>`                  | Eksik rol/kanalları yeniden oluştur                 |
| `/snapshot delete <id>`                   | Snapshot'ı sil                                      |

---

## Kurulum

### 1. Gereksinimler

* Node.js **20+** (ESM ve `node --watch` için)
* MariaDB **10.5+** veya MySQL 8.x
* Discord Application + Bot Token
* Bot için gereken intents (Developer Portal'da açılmalı):
  * `Server Members Intent` (gerekli)
* Bot izinleri: `Administrator` (önerilir) veya en az
  `Manage Channels`, `Manage Roles`, `Manage Webhooks`, `Ban Members`,
  `Kick Members`, `View Audit Log`.

### 2. Kurulum

```bash
git clone https://github.com/Solzte/discord-guard-bot.git
cd discord-guard-bot
npm install
cp .env.example .env
# .env'i doldur (token, owner id, DB)
```

### 3. Veritabanı

```bash
npm run db:init
```

Bu komut `schema.sql` içindeki tabloları oluşturur. Manuel olarak da
çalıştırabilirsin:

```bash
mysql -u root -p < schema.sql
```

### 4. Slash Komutları Deploy

```bash
npm run deploy
```

Komutlar global olarak deploy edilir; Discord'un cache'lemesi 1 saate
kadar sürebilir. Geliştirme için guild-scope deploy yapmak istersen
`Routes.applicationGuildCommands` kullanan bir script ekle.

### 5. Botu Çalıştır

```bash
npm start          # production
npm run dev        # node --watch ile geliştirme
```

---

## Yapılandırma (.env)

| Değişken               | Açıklama                                            |
| ---------------------- | --------------------------------------------------- |
| `DISCORD_TOKEN`        | Bot token                                           |
| `CLIENT_ID`            | Application ID (slash command deploy için gerekli)  |
| `OWNER_ID`             | Bot sahibi — her zaman guard'tan muaf               |
| `DB_HOST` / `DB_PORT`  | MariaDB host/port                                   |
| `DB_USER` / `DB_PASSWORD` | DB kimlik bilgileri                              |
| `DB_NAME`              | Veritabanı adı (varsayılan `guardbot`)              |
| `DB_POOL_LIMIT`        | Connection pool boyutu (varsayılan 10)              |
| `AUDIT_WINDOW_MS`      | Audit log tazelik penceresi (ms)                    |
| `ACTION_LIMIT`         | Aktör başına eşik aksiyon sayısı                    |
| `ACTION_WINDOW_MS`     | Eşik için zaman penceresi (ms)                      |
| `DEFAULT_PUNISHMENT`   | `ban` \| `kick` \| `strip`                          |
| `LOG_LEVEL`            | `trace` \| `debug` \| `info` \| `warn` \| `error`   |

Per-guild ayarlar `/config` komutuyla canlı olarak güncellenir; bu env
değerleri sadece **yeni** sunucular için varsayılan olarak kullanılır.

---

## Hata Yönetimi

* Her event handler `EventHandler` içinde `try/catch` ile sarmalanır;
  bir handler'ın çökmesi diğerlerini etkilemez.
* DB write metotları (`insertLog` gibi) hata fırlatmak yerine sessizce
  loglar — saldırı sırasında DB outage guard'ı durduramaz.
* `unhandledRejection` ve `uncaughtException` root logger'a yazılır.
* `SIGINT`/`SIGTERM` alındığında pool kapatılır, sweeper'lar durdurulur,
  client temiz şekilde destroy edilir.

---

## Lisans

MIT — bkz. [LICENSE](./LICENSE).

## Sorumluluk Reddi

Hiçbir guard bot %100 koruma sağlayamaz. 2FA-Required, role hierarchy
disiplini ve düzenli snapshot alma alışkanlıklarıyla birlikte kullanın.

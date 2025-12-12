# 🛡️ Discord Guard Bot

Discord sunucunuzu yetkisiz işlemlere karşı koruyan güvenlik botu.

## ✨ Özellikler

### 🔒 Kanal Koruma

- Kanal silme işlemlerini tespit eder
- Kanal silen kullanıcıyı otomatik olarak cezalandırır (roller alınır + ban)

### 🚫 Toplu Ban Koruması

- 1 dakika içinde 5+ ban atan kullanıcıları tespit eder
- Toplu ban yapan kullanıcıyı otomatik olarak cezalandırır

### 👑 Yönetici Rolü Koruması

- Yönetici yetkisi içeren rol transferlerini tespit eder
- Hem rolü veren hem de alan kişiyi cezalandırır

### 📬 Anlık Bildirimler

- Tüm güvenlik olayları için sunucu sahibine DM ile detaylı bildirim gönderir

## 📋 Gereksinimler

- Node.js 18.0.0 veya üzeri
- Discord Bot Token
- Bot için gerekli izinler:
  - `Administrator` veya
  - `Manage Roles`, `Ban Members`, `View Audit Log`

## 🚀 Kurulum

### 1. Projeyi klonlayın

```bash
git clone https://github.com/kullanici/discord-guard-bot.git
cd discord-guard-bot
```

### 2. Bağımlılıkları yükleyin

```bash
npm install
```

### 3. Ortam değişkenlerini ayarlayın

`.env.example` dosyasını `.env` olarak kopyalayın ve değerleri doldurun:

```bash
cp .env.example .env
```

```env
DISCORD_TOKEN=bot_tokeniniz
OWNER_ID=discord_kullanici_id
```

### 4. Botu başlatın

```bash
# Normal başlatma
npm start

# Geliştirme modu (otomatik yeniden başlatma)
npm run dev
```

## ⚙️ Yapılandırma

| Değişken        | Açıklama                                              |
| --------------- | ----------------------------------------------------- |
| `DISCORD_TOKEN` | Discord Developer Portal'dan alınan bot token         |
| `OWNER_ID`      | Botun bildirim göndereceği kullanıcının Discord ID'si |

### Varsayılan Limitler

- **Ban Limiti:** 1 dakikada 5 ban
- **Zaman Penceresi:** 60 saniye

## 🔐 Güvenlik Notları

- Bot, sunucu sahibini ve belirtilen `OWNER_ID`'yi cezalandırmaz
- Bot kendisini cezalandırmaz
- Bottan yüksek role sahip kullanıcılar cezalandırılamaz
- Audit log kayıtları 5 saniye içinde kontrol edilir

## 📁 Proje Yapısı

```
discord-guard-bot/
├── src/
│   └── index.js      # Ana bot kodu
├── .env.example      # Örnek ortam değişkenleri
├── .gitignore
├── package.json
└── README.md
```

## 🤝 Katkıda Bulunma

1. Bu repoyu fork edin
2. Feature branch oluşturun (`git checkout -b feature/yeni-ozellik`)
3. Değişikliklerinizi commit edin (`git commit -m 'Yeni özellik eklendi'`)
4. Branch'inizi push edin (`git push origin feature/yeni-ozellik`)
5. Pull Request açın

## 📄 Lisans

Bu proje MIT lisansı altında lisanslanmıştır.

## ⚠️ Sorumluluk Reddi

Bu bot, Discord sunucunuzun güvenliğini artırmak için tasarlanmıştır. Ancak, botun tüm tehditleri engelleyeceğini garanti etmez. Sunucu güvenliği için ek önlemler almanız önerilir.

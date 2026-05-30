# 🔴 ADI FIX MERAH WEBSET V12

Bot Telegram + WhatsApp Multi-Session + Web Dashboard

## ✅ Fitur Lengkap (60+ Fitur)

### 📱 WhatsApp
- Multi-Session (setiap user Telegram bisa hubungkan WA sendiri)
- QR Code Login & Pairing Code Login
- Auto Reconnect & Auto Restore Session
- WhatsApp Business Checker

### 🔍 Cek Nomor
- Cek Bio WhatsApp (max 200 nomor)
- Cek Bio dari File TXT/CSV/XLSX (max 300 nomor)
- Cek Nomor Terdaftar (max 300 nomor)
- Cek Range Nomor
- Cek Repe Number
- Cek Meta Business
- Persentase Anti Jam
- Export Hasil ke TXT

### 📩 Fix & Banding
- Fix Nomor WhatsApp via Email SMTP
- Banding dengan pesan multi-bahasa (8 bahasa)
- Multi Template MT
- Multi Email SMTP

### 🌐 Web Dashboard
- Login & Register
- Statistik lengkap
- Management MT & Email
- History aktivitas
- Export CSV

---

## 🚀 Cara Setup

### 1. Install Dependencies
```bash
npm install
```

### 2. Konfigurasi .env
```bash
cp .env.example .env
```
Edit file `.env` dan isi:
- `TELEGRAM_BOT_TOKEN` — dari @BotFather
- `OWNER_ID` — Telegram user ID kamu
- `VERIFICATION_GROUP_ID` — ID grup verifikasi (negatif)
- `EMAIL_SENDER` & `EMAIL_PASSWORD` — Gmail + App Password
- `ADMIN_USERNAME` & `ADMIN_PASSWORD` — untuk login web dashboard

### 3. Jalankan Bot Telegram
```bash
node app.js
```

### 4. Jalankan Web Dashboard
```bash
node server.js
```
Akses: http://localhost:3000

---

## 📋 Perintah Telegram Bot

| Perintah | Fungsi |
|---|---|
| `/start` | Menu utama |
| `/cekbio 628xxx` | Cek bio nomor (max 200) |
| `/cekbiofile` | Cek bio dari file (reply file) |
| `/ceknomorterdaftar 628xxx` | Cek status terdaftar (max 300) |
| `/cekrange 628 001 100` | Cek range nomor |
| `/cekrepe 628xxx` | Cek nomor repe |
| `/banding 628xxx` | Generate pesan banding |
| `/fix 628xxx` | Fix via email (limit 10x) |
| `/getqr` | Dapatkan QR Code (owner) |
| `/getpairing 628xxx` | Pairing code login |
| `/wastatus` | Status semua sesi WA (admin) |
| `/setdelay 1000` | Atur delay cek (300-5000ms) |
| `/setmt email\|subjek\|isi` | Tambah template email (owner) |
| `/setactivemt <id>` | Aktifkan MT (owner) |
| `/addadmin <id>` | Tambah admin (owner) |
| `/addkacung <id>` | Tambah user allowed (admin) |
| `/addpremium <id>` | Set premium (owner) |

---

## 📁 Struktur Folder

```
adi-fix-merah/
├── app.js          ← Bot Telegram utama
├── server.js       ← Web Dashboard (Express)
├── config.js       ← Konfigurasi
├── .env            ← Environment variables
├── database/       ← JSON database
├── sessions/       ← Session WhatsApp per user
├── exports/        ← File hasil export
├── uploads/        ← File upload dari user
├── public/         ← Assets web (CSS/JS)
├── views/          ← Halaman HTML
└── logs/           ← Log aplikasi
```

---

## ⚙️ Persyaratan

- Node.js v18+
- Akun Telegram + Bot Token dari @BotFather
- Akun Gmail + App Password untuk fitur Fix/Banding
- WhatsApp aktif (untuk scan QR / pairing)

---

## 🔐 Keamanan

- Semua credential disimpan di `.env` (jangan di-share/commit)
- Session WhatsApp dienkripsi oleh Baileys
- Web dashboard dilindungi session login
- Sistem cooldown anti-spam

---

Made with ❤️ by ADI FIX MERAH TEAM - V12.0 Multi-Session

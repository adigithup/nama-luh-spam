import { Telegraf, Markup } from 'telegraf';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from "@whiskeysockets/baileys";
import P from "pino";
import qrcode from 'qrcode';
import fs from 'fs';
import nodemailer from 'nodemailer';
import csv from 'csv-parser';
import XLSX from 'xlsx';
import { PassThrough } from 'stream';
import axios from 'axios';

import {
  TELEGRAM_BOT_TOKEN,
  OWNER_ID,
  GROUP_LINK,
  VERIFICATION_GROUP_ID,
  WHATSAPP_EMAIL,
  EMAIL_SENDER,
  EMAIL_PASSWORD,
  COOLDOWN_DURATION,
  COOLDOWN_TIME,
  MAX_RECONNECT_ATTEMPTS,
  MT_FILE,
  PREMIUM_FILE,
  USER_DB,
  HISTORY_DB,
  BANNED_GROUP_DB,
  SETTINGS_DB,
  ALLOWED_FILE,
  ADMIN_FILE,
  RANDOM_NAMES,
  APPEAL_MESSAGES
} from './config.js';

// Pastikan folder database ada
if (!fs.existsSync('database')) fs.mkdirSync('database', { recursive: true });
if (!fs.existsSync('sessions')) fs.mkdirSync('sessions', { recursive: true });

const bot = new Telegraf(TELEGRAM_BOT_TOKEN);
const waSessions = new Map();
let allowedIds = [];
let adminIds   = [];
const userCooldowns = new Map();

// ─── UTILITAS ───
function initDbFile(filePath, defaultData) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultData, null, 4), 'utf8');
  }
}
function loadData() {
  try { allowedIds = JSON.parse(fs.readFileSync(ALLOWED_FILE, 'utf8')); } catch { allowedIds = []; }
  try { adminIds   = JSON.parse(fs.readFileSync(ADMIN_FILE,   'utf8')); } catch { adminIds   = []; }
  console.log(`✅ Loaded ${allowedIds.length} allowed, ${adminIds.length} admin`);
}
function saveAllowed() { try { fs.writeFileSync(ALLOWED_FILE, JSON.stringify(allowedIds, null, 2), 'utf8'); } catch (e) { console.error('❌ Gagal simpan allowed', e); } }
function saveAdmin()   { try { fs.writeFileSync(ADMIN_FILE,   JSON.stringify(adminIds,   null, 2), 'utf8'); } catch (e) { console.error('❌ Gagal simpan admin',   e); } }

const isOwner   = (id) => id === OWNER_ID;
const isAdmin   = (id) => isOwner(id) || adminIds.includes(id);
const isAllowed = (id) => isAdmin(id) || allowedIds.includes(id);

function getSettings()  { return readDb(SETTINGS_DB); }
function getCheckDelay(){ const s = getSettings(); return typeof s.check_delay === 'number' ? s.check_delay : 1000; }

function checkCooldown(userId) {
  if (isAdmin(userId)) return { allowed: true, remaining: 0 };
  const now = Date.now(), lastUsed = userCooldowns.get(userId);
  if (lastUsed) {
    const passed = now - lastUsed;
    if (passed < COOLDOWN_TIME) return { allowed: false, remaining: Math.ceil((COOLDOWN_TIME - passed) / 1000) };
  }
  userCooldowns.set(userId, now);
  return { allowed: true, remaining: 0 };
}

function readDb(file)        { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } }
function writeDb(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 4), 'utf8'); }

function getMtTexts()      { return readDb(MT_FILE); }
function getMtTextById(id) { return getMtTexts().find(mt => mt.id === id); }
function getActiveMt()     { const s = readDb(SETTINGS_DB); return getMtTextById(s.active_mt_id || 0); }

function setupTransporter() {
  const settings = readDb(SETTINGS_DB);
  const emails   = readDb('database/emails.json');
  let emailUser  = EMAIL_SENDER, emailPass = EMAIL_PASSWORD;
  if (settings.active_email_id !== 0) {
    const ae = emails.find ? emails.find(e => e.id === settings.active_email_id) : null;
    if (ae) { emailUser = ae.email; emailPass = ae.app_pass; }
  }
  return nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 587, secure: false, requireTLS: true,
    auth: { user: emailUser, pass: emailPass },
    timeout: 30000, connectionTimeout: 30000, socketTimeout: 30000,
    tls: { rejectUnauthorized: false }
  });
}

function getUser(userId) {
  const users = readDb(USER_DB);
  const def = { id: userId, username: 'N/A', status: isOwner(userId) ? 'owner' : 'free', is_banned: 0, last_fix: 0, fix_limit: 10, referral_points: 0, referred_by: null, referred_users: [] };
  return users[userId] ? { ...def, ...users[userId] } : def;
}
function saveUser(user)   { const users = readDb(USER_DB); users[user.id] = user; writeDb(USER_DB, users); }
function saveHistory(data){ const h = readDb(HISTORY_DB); const id = h.length > 0 ? h[h.length-1].id+1 : 1; h.push({ id, ...data, timestamp: new Date().toISOString() }); writeDb(HISTORY_DB, h); }

function initAllDb() {
  initDbFile(MT_FILE,           []);
  initDbFile(PREMIUM_FILE,      []);
  initDbFile(USER_DB,           {});
  initDbFile(HISTORY_DB,        []);
  initDbFile(BANNED_GROUP_DB,   []);
  initDbFile('database/groups.json', {});
  initDbFile('database/owners.json', [OWNER_ID]);
  initDbFile('database/emails.json', []);
  initDbFile(SETTINGS_DB, { cooldown_duration: 60000, global_cooldown: 0, active_mt_id: 0, active_email_id: 0, check_delay: 1000 });
}

// ─── HELPER NOMOR ───
function getRandomName()  { return RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)]; }
function getRandomAppealMessage(name, number) {
  const idx = Math.floor(Math.random() * APPEAL_MESSAGES.length);
  return APPEAL_MESSAGES[idx].replace('(NAME)', name).replace('+NUMBER', '+' + number);
}
function isRepeNumber(number) {
  const s = number.toString();
  if (/(\d)\1{2,}/.test(s)) return true;
  const d = s.split('').map(Number);
  let up = true, down = true;
  for (let i = 1; i < d.length; i++) {
    if (d[i] !== d[i-1]+1) up   = false;
    if (d[i] !== d[i-1]-1) down = false;
  }
  if (up || down) return true;
  if (s === s.split('').reverse().join('')) return true;
  if (s.length % 2 === 0 && s.slice(0, s.length/2) === s.slice(s.length/2)) return true;
  return false;
}
function getVerificationPercentage(number) {
  const s = number.toString();
  if (isRepeNumber(number)) return 99;
  if (/(\d)\1{3,}/.test(s)) return 95;
  if (/(\d)\1{2,}/.test(s)) return 90;
  const d = s.split('').map(Number);
  let up = true, down = true;
  for (let i = 1; i < d.length; i++) {
    if (d[i] !== d[i-1]+1) up   = false;
    if (d[i] !== d[i-1]-1) down = false;
  }
  if (up || down) return 85;
  if (s.length >= 6) {
    if (s.length % 2 === 0 && s.slice(0, s.length/2) === s.slice(s.length/2)) return 80;
    if (/(\d)\1(\d)\2(\d)\3/.test(s)) return 75;
  }
  if (s.length >= 12) return 70;
  if (s.length >= 10) return 60;
  if (s.length >= 8)  return 50;
  return 40;
}
function getJamPercentage(bio, setAt, metaBusiness) {
  let base = 50;
  if (bio && bio.length > 0) {
    if      (bio.length > 100) base -= 20;
    else if (bio.length > 50)  base -= 15;
    else if (bio.length > 20)  base -= 10;
    else                       base -= 5;
  } else { base += 15; }
  if (setAt) {
    const diff = Math.ceil(Math.abs(new Date() - new Date(setAt)) / 86400000);
    if      (diff < 30)  base -= 20;
    else if (diff < 90)  base -= 10;
    else if (diff > 730) base += 25;
    else if (diff > 365) base += 15;
  } else { base += 10; }
  if (metaBusiness) base -= 25;
  return Math.round(Math.max(10, Math.min(90, base)) / 10) * 10;
}
function createProgressBar(current, total, length = 5) {
  const filled = Math.round(length * (current / total));
  return `[${'█'.repeat(filled)}${'░'.repeat(length - filled)}]`;
}
function getEstimatedTimeMinutes(count, maxMinutes = 3) {
  if (count <= 0) return 0;
  return Math.min(maxMinutes, Math.ceil(count / 100));
}

// ─── MULTI-SESSION WHATSAPP ───
async function getOrCreateSession(userId) {
  if (!waSessions.has(userId)) {
    waSessions.set(userId, { sock: null, isConnected: false, reconnectAttempts: 0, qrString: '' });
  }
  return waSessions.get(userId);
}

async function startWhatsAppForUser(userId) {
  const session = await getOrCreateSession(userId);
  if (session.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.log(`❌ [WA-${userId}] Gagal reconnect setelah ${MAX_RECONNECT_ATTEMPTS} percobaan.`);
    return;
  }
  session.reconnectAttempts++;
  console.log(`🔄 [WA-${userId}] Menghubungkan... (percobaan ${session.reconnectAttempts})`);

  const authDir = `./sessions/auth_${userId}`;
  if (!fs.existsSync(authDir)) fs.mkdirSync(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  session.sock = makeWASocket({
    version, auth: state, printQRInTerminal: false,
    logger: P({ level: 'silent' }),
    connectTimeoutMs: 60000, keepAliveIntervalMs: 10000,
    browser: ['Ubuntu', 'Chrome', '20.0.04'],
    generateHighQualityLinkPreview: true
  });

  session.sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      session.qrString = qr;
      try {
        const qrImage = await qrcode.toBuffer(qr, { width: 300, margin: 2 });
        await bot.telegram.sendPhoto(userId, { source: qrImage }, {
          caption: '📱 *QR Code WhatsApp Anda*\n\nScan dengan WhatsApp di ponsel Anda.\nQR berubah setiap 30 detik.',
          parse_mode: 'Markdown'
        });
      } catch (e) { console.log(`Gagal kirim QR ke ${userId}:`, e.message); }
    }
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      session.isConnected = false;
      if (shouldReconnect) {
        setTimeout(() => startWhatsAppForUser(userId), 5000);
      } else {
        if (fs.existsSync(authDir)) fs.rmSync(authDir, { recursive: true });
        session.reconnectAttempts = 0;
        setTimeout(() => startWhatsAppForUser(userId), 3000);
      }
    } else if (connection === 'open') {
      session.isConnected = true;
      session.reconnectAttempts = 0;
      session.qrString = '';
      console.log(`✅ [WA-${userId}] Terhubung sebagai ${session.sock.user.id}`);
      try {
        await bot.telegram.sendMessage(userId,
          `✅ *WhatsApp Berhasil Terhubung!*\n\n📱 *Nomor:* ${session.sock.user.id}\n👤 *Nama:* ${session.sock.user.name || '-'}\n\nBot siap digunakan!`,
          { parse_mode: 'Markdown' }
        );
      } catch {}
    }
  });
  session.sock.ev.on('creds.update', saveCreds);
}

async function getActiveSock(userId) {
  const session = waSessions.get(userId);
  if (session && session.isConnected && session.sock) return session.sock;
  return null;
}

// ─── CEK META BUSINESS ───
async function checkMetaBusiness(sock, jid) {
  try {
    const bp = await sock.getBusinessProfile(jid);
    return bp ? { isBusiness: true, businessData: bp } : { isBusiness: false, businessData: null };
  } catch { return { isBusiness: false, businessData: null }; }
}

// ─── PEMBUAT FILE HASIL ───
function createBioResultFile(results, totalNumbers, sourceType = 'Input Manual') {
  const filename = `exports/txt/hasil_cekbio_${Date.now()}.txt`;
  const withBio       = results.filter(r =>  r.registered && r.bio && r.bio.length > 0);
  const withoutBio    = results.filter(r =>  r.registered && (!r.bio || r.bio.length === 0));
  const notRegistered = results.filter(r => !r.registered);
  let c = `HASIL CEK BIO SEMUA USER\n\n`;
  c += `✅ Total dicek   : ${totalNumbers}\n`;
  c += `📳 Dengan Bio    : ${withBio.length}\n`;
  c += `📵 Tanpa Bio     : ${withoutBio.length}\n`;
  c += `🚫 Tdk Terdaftar : ${notRegistered.length}\n`;
  c += `📁 Sumber        : ${sourceType}\n\n`;
  c += '----------------------------------------\n\n';
  if (withBio.length > 0) {
    c += `✅ NOMOR YANG ADA BIO NYA (${withBio.length})\n\n`;
    const byYear = {};
    withBio.forEach(r => {
      const year = r.setAt ? new Date(r.setAt).getFullYear() : 'Tidak Diketahui';
      if (!byYear[year]) byYear[year] = [];
      byYear[year].push(r);
    });
    const sortedYears = Object.keys(byYear).sort((a,b) => {
      if (a === 'Tidak Diketahui') return 1;
      if (b === 'Tidak Diketahui') return -1;
      return parseInt(a) - parseInt(b);
    });
    sortedYears.forEach(year => {
      c += `Tahun ${year}\n\n`;
      byYear[year].forEach(r => {
        c += `└─ 📅 ${r.number}\n`;
        c += `   └─ 📝 "${r.bio}"\n`;
        if (r.setAt) { const d = new Date(r.setAt); c += `   └─ ⏰ ${d.toLocaleDateString('id-ID')}, ${d.toLocaleTimeString('id-ID')}\n`; }
        c += r.metaBusiness ? `   └─ ✅ Nomor Ini Terdaftar Meta Business\n` : `   └─ ❌ Nomor Ini Tidak Ada Meta Businesses\n`;
        const jp = r.jamPercentage || getJamPercentage(r.bio, r.setAt, r.metaBusiness);
        c += `   └─ Untuk Nomor Ini 📮 ${jp}% Tidak Ngejam\n\n`;
      });
    });
    c += '----------------------------------------\n\n';
  }
  if (withoutBio.length > 0) {
    c += `📵 NOMOR TANPA BIO / PRIVASI (${withoutBio.length})\n\n`;
    withoutBio.forEach(r => {
      c += `${r.number}\n`;
      c += r.metaBusiness ? `└─ ✅ Meta Business\n` : `└─ ❌ Tidak Ada Meta Business\n`;
      const jp = r.jamPercentage || getJamPercentage(r.bio, r.setAt, r.metaBusiness);
      c += `└─ Untuk Nomor Ini 📮 ${jp}% Tidak Ngejam\n\n`;
    });
    c += '\n----------------------------------------\n\n';
  }
  if (notRegistered.length > 0) {
    c += `🚫 NOMOR TIDAK TERDAFTAR (${notRegistered.length})\n\n`;
    notRegistered.forEach(r => { c += `${r.number}\n`; });
  }
  fs.writeFileSync(filename, c, 'utf8');
  return filename;
}

function createRepeResultFile(registeredRepe, notRegisteredRepe, notRepeNumbers) {
  const filename = `exports/txt/repe_result_${Date.now()}.txt`;
  let c = `📚 Hasil cek repe\n\n`;
  if (registeredRepe.length)    { c += `Nokos Repe yang terdaftar\n`;       registeredRepe.forEach((item,i) => { c += `✅ ${i+1}. ${item.number}\n`; }); c += '\n'; }
  if (notRegisteredRepe.length) { c += `Nokos Repe yang tidak terdaftar\n`; notRegisteredRepe.forEach((n,i)  => { c += `❌ ${i+1}. ${n}\n`; });          c += '\n'; }
  if (notRepeNumbers.registered.length)    { c += `Nomor biasa yang terdaftar\n`;     notRepeNumbers.registered.forEach((n,i)    => { c += `📱 ${i+1}. ${n}\n`; }); c += '\n'; }
  if (notRepeNumbers.notRegistered.length) { c += `Nomor biasa yang tidak terdaftar\n`; notRepeNumbers.notRegistered.forEach((n,i) => { c += `🚫 ${i+1}. ${n}\n`; }); }
  fs.writeFileSync(filename, c, 'utf8');
  return filename;
}

// ─── FILE READER ───
async function readTxtFile(buf)  { return buf.toString('utf8').split(/[\r\n]+/).filter(l => l.trim()); }
async function readCsvFile(buf)  {
  return new Promise((res, rej) => {
    const nums = [];
    const s = new PassThrough();
    s.end(buf);
    s.pipe(csv()).on('data', row => { Object.values(row).forEach(v => { if (v && v.toString().trim()) nums.push(v.toString().trim()); }); })
     .on('end', () => res(nums)).on('error', rej);
  });
}
async function readXlsxFile(buf) {
  const wb = XLSX.read(buf, { type: 'buffer' });
  const nums = [];
  wb.SheetNames.forEach(sn => {
    XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1 }).flat().forEach(v => { if (v && v.toString().trim()) nums.push(v.toString().trim()); });
  });
  return nums;
}
async function processFile(buf, name) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'txt')  return readTxtFile(buf);
  if (ext === 'csv')  return readCsvFile(buf);
  if (ext === 'xlsx') return readXlsxFile(buf);
  throw new Error(`Format ${ext} tidak didukung.`);
}
function getFileSourceType(name) {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'txt' ? 'File TXT' : ext === 'csv' ? 'File CSV' : ext === 'xlsx' ? 'File XLSX' : 'File';
}
async function downloadTelegramFile(fileId) {
  const link = await bot.telegram.getFileLink(fileId);
  const res  = await axios({ method: 'GET', url: link.href, responseType: 'arraybuffer' });
  return Buffer.from(res.data);
}

// ─── FORMAT NOMOR ───
function formatNumber(raw) {
  let n = raw.replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.substring(1);
  else if (n.startsWith('8')) n = '62' + n;
  return n;
}
function isValidNumber(n) { return n.length >= 10 && n.length <= 15; }

// ─── KEYBOARDS ───
const mainMenuKeyboard = (userId) => {
  const allowed = isAllowed(userId), admin = isAdmin(userId), owner = isOwner(userId);
  const rows = [];
  if (allowed) {
    rows.push([ Markup.button.callback('🔍 Cek Bio', 'menu_cekbio'), Markup.button.callback('📁 Cek Bio File', 'menu_cekbiofile') ]);
    rows.push([ Markup.button.callback('📱 Cek Terdaftar', 'menu_ceknomor'), Markup.button.callback('🔢 Cek Range', 'menu_cekrange') ]);
    rows.push([ Markup.button.callback('⭐ Cek Repe', 'menu_cekrepe'), Markup.button.callback('📩 Banding', 'menu_banding') ]);
    rows.push([ Markup.button.callback('🛠 Fix Nomor', 'menu_fix'), Markup.button.callback('📱 WA Saya', 'menu_wastatus') ]);
  } else {
    rows.push([ Markup.button.url('✅ Join untuk Akses Bot', GROUP_LINK) ]);
    rows.push([ Markup.button.callback('🔍 Cek Verifikasi', 'check_verification') ]);
  }
  if (admin) {
    rows.push([ Markup.button.callback('👥 Kelola User', 'menu_admin'), Markup.button.callback('📋 List MT', 'menu_listmt') ]);
  }
  if (owner) {
    rows.push([ Markup.button.callback('⚙️ Settings', 'menu_settings'), Markup.button.callback('👑 Panel Owner', 'menu_owner') ]);
  }
  return Markup.inlineKeyboard(rows);
};

const backToMainKeyboard = () => Markup.inlineKeyboard([[ Markup.button.callback('🏠 Menu Utama', 'back_main') ]]);
const cancelKeyboard = () => Markup.inlineKeyboard([[ Markup.button.callback('❌ Batal', 'back_main') ]]);
const waSessionKeyboard = (userId) => {
  const session = waSessions.get(userId);
  const rows = [];
  if (session && session.isConnected) {
    rows.push([ Markup.button.callback('🔗 Status Terhubung ✅', 'wa_status') ]);
    rows.push([ Markup.button.callback('🔌 Putuskan Koneksi', 'wa_disconnect') ]);
  } else {
    rows.push([ Markup.button.callback('📱 Hubungkan via QR', 'wa_connect_qr') ]);
    rows.push([ Markup.button.callback('🔢 Hubungkan via Pairing Code', 'wa_connect_pairing') ]);
  }
  rows.push([ Markup.button.callback('🏠 Menu Utama', 'back_main') ]);
  return Markup.inlineKeyboard(rows);
};

// ─── COMMAND /start ───
bot.command('start', async (ctx) => {
  const userId = ctx.message.from.id;
  const user   = getUser(userId);
  const ownerSt = isOwner(userId);
  const adminSt = isAdmin(userId) && !ownerSt;
  const premium = user.status === 'premium';
  const session = waSessions.get(userId);
  const waStatus = session?.isConnected ? '✅ Terhubung' : '❌ Tidak Terhubung';
  const text =
    `╭───── ⧼ 𝑰𝒏𝒇𝒐-𝑩𝒐𝒕𝒔 ⧽\n` +
    `│ᴄʀᴇᴀᴛᴏʀ : ADI X BOT CEK BIO👾\n` +
    `│ᴠᴇʀsɪ   : ᴠ12.0 Multi-Session\n` +
    `│ᴛʏᴘᴇ    : Case\n` +
    `╰─────\n\n` +
    `╭───── ⧼ 𝑺𝒕𝒂𝒕𝒖𝒔-𝑼𝒔𝒆𝒓 ⧽\n` +
    `┃ *𖠂* *Owner*   : ${ownerSt ? '✅' : '❌'}\n` +
    `┃ *𖠂* *Admin*   : ${adminSt ? '✅' : '❌'}\n` +
    `┃ *𖠂* *Premium* : ${premium ? '✅' : '❌'}\n` +
    `┃ *𖠂* *WA*      : ${waStatus}\n` +
    `╰─────\n\nPilih menu di bawah ini 👇`;
  const typingMsg = await ctx.reply('🔄 Sedang memuat...');
  setTimeout(async () => {
    try { await ctx.telegram.editMessageText(ctx.chat.id, typingMsg.message_id, null, text, { parse_mode: 'Markdown', ...mainMenuKeyboard(userId) }); }
    catch { await ctx.reply(text, { parse_mode: 'Markdown', ...mainMenuKeyboard(userId) }); }
  }, 800);
});

// ─── CALLBACKS NAVIGASI ───
bot.action('back_main', async (ctx) => {
  await ctx.answerCbQuery();
  const userId = ctx.from.id;
  const session= waSessions.get(userId);
  const waStatus = session?.isConnected ? '✅ Terhubung' : '❌ Tidak Terhubung';
  const text = `╭───── ⧼ 𝑴𝒆𝒏𝒖 𝑼𝒕𝒂𝒎𝒂 ⧽\n┃ *𖠂* *WA* : ${waStatus}\n╰─────\n\nPilih menu di bawah ini 👇`;
  try { await ctx.editMessageText(text, { parse_mode: 'Markdown', ...mainMenuKeyboard(userId) }); }
  catch { await ctx.reply(text, { parse_mode: 'Markdown', ...mainMenuKeyboard(userId) }); }
});

bot.action('menu_wastatus', async (ctx) => {
  await ctx.answerCbQuery();
  const userId = ctx.from.id, session = waSessions.get(userId);
  let text = `📱 *WhatsApp Sesi Anda*\n\n`;
  if (session?.isConnected) {
    text += `✅ *Status:* Terhubung\n📞 *Nomor:* ${session.sock?.user?.id || '-'}\n👤 *Nama:*  ${session.sock?.user?.name || '-'}`;
  } else if (session?.qrString) { text += `📱 *Status:* Menunggu Scan QR`; }
  else { text += `❌ *Status:* Belum Terhubung\n\nTekan tombol di bawah untuk menghubungkan WhatsApp Anda.`; }
  await ctx.editMessageText(text, { parse_mode: 'Markdown', ...waSessionKeyboard(userId) });
});

bot.action('wa_connect_qr', async (ctx) => {
  await ctx.answerCbQuery('Memulai sesi WA...');
  const userId = ctx.from.id;
  await ctx.editMessageText('🔄 *Memulai koneksi WhatsApp...*\n\nQR Code akan dikirim otomatis ke chat ini dalam beberapa detik.', { parse_mode: 'Markdown', ...backToMainKeyboard() });
  await startWhatsAppForUser(userId);
});

bot.action('wa_connect_pairing', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText('📲 *Hubungkan via Pairing Code*\n\nKirim nomor WhatsApp Anda:\n`/getpairing 628xxxxxxxxxx`', { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('wa_disconnect', async (ctx) => {
  await ctx.answerCbQuery('Memutus koneksi...');
  const userId = ctx.from.id, session = waSessions.get(userId);
  if (session?.sock) { try { session.sock.end(); } catch {} session.isConnected = false; }
  await ctx.editMessageText('🔌 *WhatsApp Anda telah diputus.*\nTekan "WA Saya" untuk menghubungkan kembali.', { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('wa_status', async (ctx) => {
  const userId = ctx.from.id, session = waSessions.get(userId);
  let text = session?.isConnected ? `✅ Terhubung\n📞 ${session.sock?.user?.id || '-'}\n👤 ${session.sock?.user?.name || '-'}` : `❌ Tidak terhubung`;
  await ctx.answerCbQuery(text.replace(/[*_]/g, ''), { show_alert: true });
});

const menuHelp = {
  menu_cekbio:     '📋 *Cara Cek Bio*\n\nKetik:\n`/cekbio 628xxx 628yyy`\n\nMaksimal 200 nomor.',
  menu_cekbiofile: '📋 *Cara Cek Bio File*\n\nKirim file TXT/CSV/XLSX berisi nomor,\nlalu reply file tersebut dengan:\n`/cekbiofile`\n\nMaksimal 300 nomor.',
  menu_ceknomor:   '📋 *Cara Cek Nomor Terdaftar*\n\nKetik:\n`/ceknomorterdaftar 628xxx 628yyy`\n\nMaksimal 300 nomor.',
  menu_cekrange:   '📋 *Cara Cek Range*\n\nKetik:\n`/cekrange <prefix> <start> <end>`\nContoh: `/cekrange 628 1234 1250`\n\nMaksimal 300 nomor.',
  menu_cekrepe:    '📋 *Cara Cek Repe*\n\nKetik:\n`/cekrepe 628xxx 628yyy`\n\nMaksimal 300 nomor.',
  menu_banding:    '📋 *Cara Banding*\n\nKetik:\n`/banding 628xxxxxxxxxx`',
  menu_fix:        '📋 *Cara Fix Nomor*\n\nKetik:\n`/fix 628xxxxxxxxxx`'
};
Object.entries(menuHelp).forEach(([action, text]) => {
  bot.action(action, async (ctx) => {
    await ctx.answerCbQuery();
    if (!isAllowed(ctx.from.id)) return ctx.answerCbQuery('❌ Kamu belum terverifikasi!', { show_alert: true });
    try { await ctx.editMessageText(text, { parse_mode: 'Markdown', ...backToMainKeyboard() }); }
    catch { await ctx.reply(text, { parse_mode: 'Markdown', ...backToMainKeyboard() }); }
  });
});

bot.action('menu_admin', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('❌ Bukan admin', { show_alert: true });
  const text = `👥 *Panel Admin*\n\n/addkacung <id>\n/addkacungall <id1 id2...>\n/delkacung <id>\n/listkacungid\n/addpremium <id>\n/userinfo <id>`;
  await ctx.editMessageText(text, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('menu_listmt', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('❌ Bukan admin', { show_alert: true });
  const mts = getMtTexts(), settings = readDb(SETTINGS_DB);
  if (!mts.length) return ctx.editMessageText('📋 Belum ada MT.', { ...backToMainKeyboard() });
  let text = `📋 *Daftar MT*\n\n`;
  mts.forEach(mt => { text += `ID: ${mt.id} ${mt.id === settings.active_mt_id ? '✅' : ''}\nSubjek: ${mt.subject}\nEmail: ${mt.to_email}\n---\n`; });
  await ctx.editMessageText(text, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('menu_owner', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isOwner(ctx.from.id)) return ctx.answerCbQuery('❌ Bukan owner', { show_alert: true });
  const text = `👑 *Panel Owner*\n\n/addadmin <id>\n/unadmin <id>\n/listadmin\n/setmt <email>|<subjek>|<isi>\n/setactivemt <id>\n/wastatus\n/getqr\n/getpairing <nomor>`;
  await ctx.editMessageText(text, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('menu_settings', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isOwner(ctx.from.id)) return ctx.answerCbQuery('❌ Bukan owner', { show_alert: true });
  const s = getSettings();
  const text = `⚙️ *Settings Bot*\n\n🕐 Cooldown User : ${COOLDOWN_TIME/1000} detik\n⏱ Delay Cek Bio : ${s.check_delay || 1000} ms\n\nUbah delay:\n\`/setdelay <milliseconds>\`\nContoh: \`/setdelay 800\`\n\nMin: 300 ms | Max: 5000 ms`;
  await ctx.editMessageText(text, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.action('check_verification', async (ctx) => {
  const userId = ctx.from.id;
  try { await ctx.answerCbQuery(); } catch {}
  try {
    const member = await ctx.telegram.getChatMember(VERIFICATION_GROUP_ID, userId);
    if (['member','administrator','creator'].includes(member.status)) {
      if (!allowedIds.includes(userId)) { allowedIds.push(userId); saveAllowed(); }
      await ctx.reply('✅ Verifikasi berhasil! Kamu sekarang bisa menggunakan semua fitur bot.');
      try { await ctx.editMessageReplyMarkup({ inline_keyboard: [] }); } catch {}
    } else { await ctx.reply('❌ Kamu belum join grup verifikasi.'); }
  } catch { await ctx.reply('❌ Gagal memverifikasi. Coba lagi.'); }
});

// ─── COMMANDS ───
bot.command('setdelay', async (ctx) => {
  const userId = ctx.message.from.id;
  if (!isAdmin(userId)) return ctx.reply('❌ Hanya owner/admin yang bisa mengatur delay.');
  const ms = parseInt(ctx.message.text.split(' ').slice(1)[0]);
  if (isNaN(ms) || ms < 300 || ms > 5000) return ctx.reply('❌ Format: `/setdelay <ms>`\n\nMin: 300 ms | Max: 5000 ms', { parse_mode: 'Markdown', ...backToMainKeyboard() });
  const s = readDb(SETTINGS_DB); s.check_delay = ms; writeDb(SETTINGS_DB, s);
  await ctx.reply(`✅ *Delay cek bio berhasil diubah!*\n\n⏱ Delay baru: *${ms} ms* per nomor`, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

bot.command('getqr', async (ctx) => {
  const userId = ctx.message.from.id;
  if (!isOwner(userId)) return ctx.reply('❌ Hanya owner yang bisa mendapatkan QR Code.');
  const session = waSessions.get(userId);
  if (session?.isConnected) return ctx.reply('✅ WhatsApp sudah terhubung.');
  if (!session?.qrString)   return ctx.reply('❌ QR belum tersedia. Hubungkan dulu via /start → WA Saya.');
  try {
    const qrImage = await qrcode.toBuffer(session.qrString, { width: 300, margin: 2 });
    await ctx.replyWithPhoto({ source: qrImage }, { caption: '📱 *Scan QR ini untuk menghubungkan WhatsApp*', parse_mode: 'Markdown', ...backToMainKeyboard() });
  } catch { await ctx.reply('❌ Gagal generate QR Code.'); }
});

bot.command('getpairing', async (ctx) => {
  const userId = ctx.message.from.id;
  const session = waSessions.get(userId);
  if (session?.isConnected) return ctx.reply('✅ WhatsApp sudah terhubung.');
  const phoneNumber = ctx.message.text.split(' ')[1];
  if (!phoneNumber) return ctx.reply('❌ Format: `/getpairing 628xxxxxxxxxx`', { parse_mode: 'Markdown' });
  if (!session?.sock) {
    await ctx.reply('🔄 Memulai sesi WhatsApp, tunggu sebentar...');
    await startWhatsAppForUser(userId);
    await new Promise(r => setTimeout(r, 5000));
  }
  const s = waSessions.get(userId);
  if (!s?.sock) return ctx.reply('❌ Sesi belum siap. Coba lagi dalam beberapa detik.');
  try {
    const code = await s.sock.requestPairingCode(phoneNumber);
    const formatted = code.match(/.{1,4}/g)?.join('-') || code;
    await ctx.reply(
      `📱 *Pairing Code WhatsApp*\n\n📞 Nomor: ${phoneNumber}\n🔢 Kode: \`${formatted}\`\n\n*Cara:*\n1. Buka WhatsApp\n2. Settings → Linked Devices → Link a Device\n3. Pilih "Link with Phone Number"\n4. Masukkan kode di atas\n\n⚠️ Segera gunakan!`,
      { parse_mode: 'Markdown', ...backToMainKeyboard() }
    );
  } catch (e) { await ctx.reply(`❌ Gagal mendapatkan pairing code: ${e.message}`); }
});

bot.command('wastatus', async (ctx) => {
  const userId = ctx.message.from.id;
  if (!isAdmin(userId)) return ctx.reply('❌ Hanya admin.');
  let text = `📱 *Status WhatsApp Semua Sesi*\n\n`;
  if (waSessions.size === 0) { text += 'Belum ada sesi aktif.'; }
  else {
    waSessions.forEach((session, uid) => {
      text += `👤 UID: ${uid}\n   Status : ${session.isConnected ? '✅ Terhubung' : '❌ Tidak'}\n`;
      if (session.isConnected) text += `   Nomor  : ${session.sock?.user?.id || '-'}\n`;
      text += '\n';
    });
  }
  await ctx.reply(text, { parse_mode: 'Markdown', ...backToMainKeyboard() });
});

async function requireSock(ctx) {
  const userId = ctx.message?.from?.id || ctx.from?.id;
  const sock = await getActiveSock(userId);
  if (!sock) {
    await ctx.reply('❌ *WhatsApp kamu belum terhubung!*\n\nTekan tombol di bawah untuk menghubungkan.', { parse_mode: 'Markdown', ...waSessionKeyboard(userId) });
    return null;
  }
  return sock;
}

async function checkSingleNumber(sock, num) {
  try {
    const jid = num + '@s.whatsapp.net';
    const [check] = await sock.onWhatsApp(jid);
    if (!check?.exists) return { number: num, registered: false, bio: null, setAt: null, metaBusiness: false };
    let bioData = '', setAt = null, metaBusiness = false;
    try {
      await new Promise(r => setTimeout(r, 300));
      const sr = await sock.fetchStatus(jid);
      if (sr?.[0]?.status) { bioData = sr[0].status.status || ''; setAt = sr[0].status.setAt ? new Date(sr[0].status.setAt) : null; }
    } catch {}
    try { const bc = await checkMetaBusiness(sock, jid); metaBusiness = bc.isBusiness; } catch {}
    return { number: num, registered: true, bio: bioData, setAt, metaBusiness, jamPercentage: getJamPercentage(bioData, setAt, metaBusiness) };
  } catch { return { number: num, registered: false, bio: null, setAt: null, metaBusiness: false, error: true }; }
}

// ─── /cekbio ───
bot.command('cekbio', async (ctx) => {
  const userId = ctx.message.from.id, chatId = ctx.message.chat.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId);
  if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const sock = await requireSock(ctx); if (!sock) return;
  const numbers = ctx.message.text.replace('/cekbio','').trim().split(/[\s,\n]+/).filter(Boolean);
  if (!numbers.length) return ctx.reply('❌ Format: `/cekbio 628xxx 628yyy`\n\nMaks 200 nomor.', { parse_mode: 'Markdown' });
  if (numbers.length > 200) return ctx.reply(`❌ Maks 200 nomor. Kamu kirim ${numbers.length}.`);
  const valid = numbers.map(formatNumber).filter(isValidNumber);
  if (!valid.length) return ctx.reply('❌ Tidak ada nomor valid.');
  const delay = getCheckDelay();
  await ctx.reply(`📊 Nomor valid: *${valid.length}*\n⏱ Perkiraan: *±${getEstimatedTimeMinutes(valid.length, 2)} menit*\n🔧 Delay per nomor: *${delay}ms*`, { parse_mode: 'Markdown' });
  const progressMsg = await ctx.reply(`⏳ Memulai 0/${valid.length}...`);
  const results = [];
  for (let i = 0; i < valid.length; i += 5) {
    const batch = valid.slice(i, i+5);
    const batchRes = await Promise.all(batch.map(num => checkSingleNumber(sock, num)));
    results.push(...batchRes);
    const bar = createProgressBar(Math.min(i+5, valid.length), valid.length);
    try { await ctx.telegram.editMessageText(chatId, progressMsg.message_id, null, `⏳ ${bar} ${Math.min(i+5, valid.length)}/${valid.length}\n📱 ${batch[0]}\n📁 Input Manual`); } catch {}
    if (i+5 < valid.length) await new Promise(r => setTimeout(r, delay));
  }
  await ctx.telegram.editMessageText(chatId, progressMsg.message_id, null, '📊 Menyusun hasil...');
  const filename = createBioResultFile(results, valid.length);
  await ctx.replyWithDocument({ source: filename }, {
    caption: `📋 *HASIL CEK BIO*\n\n📊 Total: ${valid.length}\n✅ Terdaftar: ${results.filter(r=>r.registered).length}\n❌ Tidak: ${results.filter(r=>!r.registered).length}\n📝 Dengan bio: ${results.filter(r=>r.registered && r.bio?.length).length}\n🏢 Meta Business: ${results.filter(r=>r.metaBusiness).length}\n\n🕒 ${new Date().toLocaleString('id-ID')}`,
    parse_mode: 'Markdown', ...backToMainKeyboard()
  });
  try { await ctx.telegram.deleteMessage(chatId, progressMsg.message_id); } catch {}
  setTimeout(() => { try { fs.unlinkSync(filename); } catch {} }, 5000);
});

// ─── /cekbiofile ───
bot.command('cekbiofile', async (ctx) => {
  const userId = ctx.message.from.id, chatId = ctx.message.chat.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId);
  if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const sock = await requireSock(ctx); if (!sock) return;
  if (!ctx.message.reply_to_message?.document) return ctx.reply('❌ Reply file TXT/CSV/XLSX dengan `/cekbiofile`\n\nMaks 300 nomor.', { parse_mode: 'Markdown', ...cancelKeyboard() });
  const doc = ctx.message.reply_to_message.document, name = doc.file_name || '';
  const ext = name.toLowerCase().split('.').pop();
  if (!['txt','csv','xlsx'].includes(ext)) return ctx.reply('❌ Hanya TXT, CSV, atau XLSX.');
  try {
    const buf = await downloadTelegramFile(doc.file_id);
    const numbers = await processFile(buf, name);
    if (!numbers.length) return ctx.reply('❌ File kosong / tidak ada nomor.');
    const valid = numbers.map(formatNumber).filter(isValidNumber);
    if (valid.length > 300) return ctx.reply(`❌ Maks 300 nomor. File punya ${valid.length}.`);
    if (!valid.length) return ctx.reply('❌ Tidak ada nomor valid.');
    const delay = getCheckDelay(), sourceType = getFileSourceType(name);
    await ctx.reply(`📊 Nomor valid: *${valid.length}*\n⏱ Perkiraan: *±${getEstimatedTimeMinutes(valid.length, 3)} menit*\n🔧 Delay: *${delay}ms*`, { parse_mode: 'Markdown' });
    const progressMsg = await ctx.reply(`⏳ Memulai 0/${valid.length}...`);
    const results = [];
    for (let i = 0; i < valid.length; i += 2) {
      const batch = valid.slice(i, i+2);
      const batchRes = await Promise.all(batch.map(n => checkSingleNumber(sock, n)));
      results.push(...batchRes);
      const bar = createProgressBar(Math.min(i+2, valid.length), valid.length);
      try { await ctx.telegram.editMessageText(chatId, progressMsg.message_id, null, `⏳ ${bar} ${Math.min(i+2, valid.length)}/${valid.length}\n📱 ${batch[0]}\n📁 ${sourceType}`); } catch {}
      if (i+2 < valid.length) await new Promise(r => setTimeout(r, delay));
    }
    await ctx.telegram.editMessageText(chatId, progressMsg.message_id, null, '📊 Menyusun...');
    const filename = createBioResultFile(results, valid.length, sourceType);
    await ctx.replyWithDocument({ source: filename }, {
      caption: `📋 *HASIL CEK BIO DARI ${sourceType.toUpperCase()}*\n\n📊 Total: ${valid.length}\n✅ Terdaftar: ${results.filter(r=>r.registered).length}\n❌ Tidak: ${results.filter(r=>!r.registered).length}\n📝 Dengan bio: ${results.filter(r=>r.registered && r.bio?.length).length}\n🏢 Meta Business: ${results.filter(r=>r.metaBusiness).length}\n\n📁 File: ${name}\n🕒 ${new Date().toLocaleString('id-ID')}`,
      parse_mode: 'Markdown', ...backToMainKeyboard()
    });
    try { await ctx.telegram.deleteMessage(chatId, progressMsg.message_id); } catch {}
    setTimeout(() => { try { fs.unlinkSync(filename); } catch {} }, 5000);
  } catch (e) { ctx.reply(`❌ Kesalahan: ${e.message}`); }
});

// ─── /ceknomorterdaftar ───
bot.command('ceknomorterdaftar', async (ctx) => {
  const userId = ctx.message.from.id, chatId = ctx.message.chat.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId); if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const sock = await requireSock(ctx); if (!sock) return;
  const nums  = ctx.message.text.replace('/ceknomorterdaftar','').trim().split(/[\s,\n]+/).filter(Boolean);
  const valid = nums.slice(0,300).map(formatNumber).filter(isValidNumber);
  if (!valid.length) return ctx.reply('❌ Tidak ada nomor valid. Maks 300.');
  const progress = await ctx.reply(`⏳ Memeriksa 0/${valid.length}...`);
  const registered = [], notRegistered = [], delay = getCheckDelay();
  for (let i = 0; i < valid.length; i += 20) {
    const batch = valid.slice(i, i+20);
    const res = await Promise.all(batch.map(async n => { try { const [chk] = await sock.onWhatsApp(n + '@s.whatsapp.net'); return { n, ok: !!(chk?.exists) }; } catch { return { n, ok: false }; } }));
    res.forEach(r => (r.ok ? registered : notRegistered).push(r.n));
    try { await ctx.telegram.editMessageText(chatId, progress.message_id, null, `⏳ Memeriksa ${Math.min(i+20, valid.length)}/${valid.length}...`); } catch {}
    if (i+20 < valid.length) await new Promise(r => setTimeout(r, delay));
  }
  let content = `📊 Hasil cek ${valid.length} nomor\n\n`;
  if (registered.length)    content += `✅ Terdaftar (${registered.length}):\n`    + registered.map((n,i)    => `${i+1}. ${n}`).join('\n') + '\n\n';
  if (notRegistered.length) content += `❌ Tidak terdaftar (${notRegistered.length}):\n` + notRegistered.map((n,i) => `${i+1}. ${n}`).join('\n');
  const filename = `exports/txt/status_result_${Date.now()}.txt`;
  fs.writeFileSync(filename, content);
  await ctx.replyWithDocument({ source: filename }, { caption: `📊 Selesai! ✅ ${registered.length} | ❌ ${notRegistered.length}`, ...backToMainKeyboard() });
  try { await ctx.telegram.deleteMessage(chatId, progress.message_id); } catch {}
  setTimeout(() => { try { fs.unlinkSync(filename); } catch {} }, 5000);
});

// ─── /cekrange ───
bot.command('cekrange', async (ctx) => {
  const userId = ctx.message.from.id, chatId = ctx.message.chat.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId); if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const sock = await requireSock(ctx); if (!sock) return;
  const args = ctx.message.text.replace('/cekrange','').trim().split(/\s+/);
  if (args.length < 3) return ctx.reply('❌ Format: `/cekrange <prefix> <start> <end>`\nContoh: `/cekrange 628 1234 1250`', { parse_mode: 'Markdown' });
  const [rawPrefix, rawStart, rawEnd] = args;
  const start = parseInt(rawStart), end = parseInt(rawEnd);
  if (isNaN(start) || isNaN(end) || end < start) return ctx.reply('❌ Range tidak valid.');
  if (end - start + 1 > 300) return ctx.reply('❌ Maks 300 nomor per range.');
  const prefix = formatNumber(rawPrefix);
  const numbers = Array.from({ length: end - start + 1 }, (_, i) => prefix + (start + i));
  const delay = getCheckDelay();
  const progress = await ctx.reply(`⏳ Range 0/${numbers.length}...`);
  const registered = [], notRegistered = [];
  for (let i = 0; i < numbers.length; i += 5) {
    const batch = numbers.slice(i, i+5);
    const res = await Promise.all(batch.map(async n => { try { const [chk] = await sock.onWhatsApp(n + '@s.whatsapp.net'); return { n, ok: !!(chk?.exists) }; } catch { return { n, ok: false }; } }));
    res.forEach(r => (r.ok ? registered : notRegistered).push(r.n));
    try { await ctx.telegram.editMessageText(chatId, progress.message_id, null, `⏳ ${Math.min(i+5, numbers.length)}/${numbers.length}...`); } catch {}
    if (i+5 < numbers.length) await new Promise(r => setTimeout(r, delay));
  }
  let content = `📊 Hasil range ${start}-${end} (prefix ${prefix})\n\n`;
  if (registered.length)    content += `✅ Terdaftar:\n`    + registered.map((n,i) => `${i+1}. ${n}`).join('\n') + '\n\n';
  if (notRegistered.length) content += `❌ Tidak terdaftar:\n` + notRegistered.map((n,i) => `${i+1}. ${n}`).join('\n');
  const filename = `exports/txt/range_result_${Date.now()}.txt`;
  fs.writeFileSync(filename, content);
  await ctx.replyWithDocument({ source: filename }, { caption: `✅ ${registered.length} | ❌ ${notRegistered.length}\n🔢 ${prefix}${start} → ${prefix}${end}`, ...backToMainKeyboard() });
  try { await ctx.telegram.deleteMessage(chatId, progress.message_id); } catch {}
  setTimeout(() => { try { fs.unlinkSync(filename); } catch {} }, 5000);
});

// ─── /banding ───
bot.command('banding', async (ctx) => {
  const userId = ctx.message.from.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId); if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const raw = ctx.message.text.replace('/banding','').trim().split(/\s+/)[0];
  if (!raw) return ctx.reply('❌ Format: `/banding 628xxxxxxxxxx`', { parse_mode: 'Markdown' });
  const number = formatNumber(raw);
  if (!isValidNumber(number)) return ctx.reply('❌ Format nomor tidak valid.');
  const randomName = getRandomName(), appealMsg = getRandomAppealMessage(randomName, number), percentage = getVerificationPercentage(number);
  await ctx.reply(
    `📋 *HASIL BANDING WHATSAPP*\n\n📱 Nomor: +${number}\n👤 Nama: ${randomName}\n📊 Persentase Verifikasi: ${percentage}%\n\n📝 *Pesan Banding:*\n${appealMsg}\n\n📧 *Email WhatsApp:*\n${WHATSAPP_EMAIL}\n\n💡 Kirim pesan di atas ke email WhatsApp untuk proses banding.`,
    { parse_mode: 'Markdown', ...backToMainKeyboard() }
  );
});

// ─── /cekrepe ───
bot.command('cekrepe', async (ctx) => {
  const userId = ctx.message.from.id, chatId = ctx.message.chat.id;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId); if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const sock = await requireSock(ctx); if (!sock) return;
  const nums  = ctx.message.text.replace('/cekrepe','').trim().split(/[\s,\n]+/).filter(Boolean);
  const valid = nums.slice(0,300).map(formatNumber).filter(isValidNumber);
  if (!valid.length) return ctx.reply('❌ Tidak ada nomor valid.');
  const delay = getCheckDelay();
  const progress = await ctx.reply(`⏳ Cek repe 0/${valid.length}...`);
  const registeredRepe = [], notRegisteredRepe = [], notRepe = { registered: [], notRegistered: [] };
  for (let i = 0; i < valid.length; i += 5) {
    const batch = valid.slice(i, i+5);
    const res = await Promise.all(batch.map(async n => { try { const [chk] = await sock.onWhatsApp(n + '@s.whatsapp.net'); return { n, ok: !!(chk?.exists) }; } catch { return { n, ok: false }; } }));
    res.forEach(({ n, ok }) => {
      const repe = isRepeNumber(n);
      if (ok) { repe ? registeredRepe.push({ number: n, percentage: getVerificationPercentage(n) }) : notRepe.registered.push(n); }
      else    { repe ? notRegisteredRepe.push(n) : notRepe.notRegistered.push(n); }
    });
    try { await ctx.telegram.editMessageText(chatId, progress.message_id, null, `⏳ ${Math.min(i+5, valid.length)}/${valid.length}...`); } catch {}
    if (i+5 < valid.length) await new Promise(r => setTimeout(r, delay));
  }
  const filename = createRepeResultFile(registeredRepe, notRegisteredRepe, notRepe);
  await ctx.replyWithDocument({ source: filename }, {
    caption: `📋 *HASIL CEK NOKOS REPE*\n\n🔢 Repe Terdaftar: ${registeredRepe.length}\n🔢 Repe Tidak Terdaftar: ${notRegisteredRepe.length}\n📱 Biasa Terdaftar: ${notRepe.registered.length}\n📱 Biasa Tidak: ${notRepe.notRegistered.length}\n\n🕒 ${new Date().toLocaleString('id-ID')}`,
    parse_mode: 'Markdown', ...backToMainKeyboard()
  });
  try { await ctx.telegram.deleteMessage(chatId, progress.message_id); } catch {}
  setTimeout(() => { try { fs.unlinkSync(filename); } catch {} }, 5000);
});

// ─── /fix ───
bot.command('fix', async (ctx) => {
  const userId = ctx.message.from.id, username = ctx.message.from.username || ctx.message.from.first_name;
  if (!isAllowed(userId)) return ctx.reply('❌ Belum terverifikasi!');
  const cooldown = checkCooldown(userId); if (!cooldown.allowed) return ctx.reply(`⏰ Tunggu ${cooldown.remaining} detik lagi.`);
  const raw = ctx.message.text.replace('/fix','').trim().split(/\s+/)[0];
  if (!raw) return ctx.reply('❌ Format: `/fix 628xxxxxxxxxx`', { parse_mode: 'Markdown' });
  const number = formatNumber(raw);
  if (!isValidNumber(number)) return ctx.reply('❌ Format nomor tidak valid.');
  const user = getUser(userId);
  if (!isAdmin(userId) && user.fix_limit <= 0) return ctx.reply('❌ Limit /fix habis. Hubungi admin.');
  const tpl = getActiveMt();
  if (!tpl) return ctx.reply('❌ Tidak ada template aktif. Hubungi admin.');
  try {
    const transporter = setupTransporter();
    const body = tpl.body.replace(/{nomor}/g, number);
    await transporter.sendMail({ from: transporter.options.auth.user, to: tpl.to_email, subject: tpl.subject, text: body });
    if (!isAdmin(userId)) { user.fix_limit -= 1; user.last_fix = Date.now(); saveUser(user); }
    saveHistory({ user_id: userId, username, command: `/fix ${number}`, number_fixed: number, email_used: transporter.options.auth.user, details: `MT ID ${tpl.id}` });
    await ctx.reply(`✅ Nomor ${number} berhasil dibandinkan!\n\n*Template:* ${tpl.subject}\n*Limit tersisa:* ${user.fix_limit}x`, { parse_mode: 'Markdown', ...backToMainKeyboard() });
  } catch (e) {
    await ctx.reply(`❌ Gagal: ${e.message}`, backToMainKeyboard());
    saveHistory({ user_id: userId, username, command: `/fix ${number}`, number_fixed: number, email_used: 'Gagal', details: e.message });
  }
});

// ─── MT MANAGEMENT ───
bot.command('setmt', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const parts = ctx.message.text.replace('/setmt','').trim().split('|').map(p=>p.trim());
  if (parts.length < 3) return ctx.reply('❌ Format: /setmt <email>|<subject>|<body>\n\nBody harus ada `{nomor}`');
  const [to_email, subject, body] = parts;
  if (!body.includes('{nomor}')) return ctx.reply('❌ Body wajib mengandung `{nomor}`');
  const mts = getMtTexts(), newId = mts.length ? mts[mts.length-1].id+1 : 1;
  mts.push({ id: newId, to_email, subject, body }); writeDb(MT_FILE, mts);
  await ctx.reply(`✅ MT ID ${newId} ditambahkan.`, backToMainKeyboard());
});

bot.command('setactivemt', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!getMtTextById(id)) return ctx.reply(`❌ MT ID ${id} tidak ditemukan.`);
  const s = readDb(SETTINGS_DB); s.active_mt_id = id; writeDb(SETTINGS_DB, s);
  await ctx.reply(`✅ MT aktif → ID ${id}`, backToMainKeyboard());
});

bot.command('listmt', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const mts = getMtTexts(), s = readDb(SETTINGS_DB);
  if (!mts.length) return ctx.reply('📋 Belum ada MT.', backToMainKeyboard());
  let text = `📋 Daftar MT:\n\n`;
  mts.forEach(mt => { text += `ID: ${mt.id} ${mt.id === s.active_mt_id ? '✅' : ''}\nSubjek: ${mt.subject}\nEmail: ${mt.to_email}\n---\n`; });
  await ctx.reply(text, backToMainKeyboard());
});

// ─── USER MANAGEMENT ───
bot.command('addpremium', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!id) return ctx.reply('❌ Format: /addpremium <id>');
  const prem = readDb(PREMIUM_FILE);
  const premArr = Array.isArray(prem) ? prem : [];
  if (premArr.includes(id)) return ctx.reply(`ℹ️ ID ${id} sudah premium.`);
  premArr.push(id); writeDb(PREMIUM_FILE, premArr);
  const u = getUser(id); u.status = 'premium'; saveUser(u);
  await ctx.reply(`✅ ID ${id} → premium.`, backToMainKeyboard());
});

bot.command('userinfo', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!id) return ctx.reply('❌ Format: /userinfo <id>');
  const u = getUser(id);
  await ctx.reply(
    `👤 *User ${id}*\n\nUsername: @${u.username}\nStatus: ${u.status.toUpperCase()}\nBanned: ${u.is_banned ? 'YA':'TIDAK'}\nLimit /fix: ${u.fix_limit}x\nTerakhir /fix: ${u.last_fix ? new Date(u.last_fix).toLocaleString('id-ID') : 'Belum'}`,
    { parse_mode: 'Markdown', ...backToMainKeyboard() }
  );
});

bot.command('addadmin', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!id) return ctx.reply('❌ Format: /addadmin <id>');
  if (!adminIds.includes(id)) { adminIds.push(id); saveAdmin(); await ctx.reply(`✅ ID ${id} → admin.`, backToMainKeyboard()); }
  else await ctx.reply(`ℹ️ ID ${id} sudah admin.`);
});

bot.command('unadmin', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!adminIds.includes(id)) return ctx.reply(`ℹ️ ID ${id} bukan admin.`);
  adminIds = adminIds.filter(x => x !== id); saveAdmin();
  await ctx.reply(`✅ ID ${id} dihapus dari admin.`, backToMainKeyboard());
});

bot.command('listadmin', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  let text = `📋 Admin:\n👑 Owner: ${OWNER_ID}\n\n`;
  adminIds.forEach((id,i) => { text += `${i+1}. ${id}\n`; });
  await ctx.reply(text, backToMainKeyboard());
});

bot.command('addkacung', async (ctx) => {
  if (!isAdmin(ctx.message.from.id)) return ctx.reply('❌ Admin only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!id) return ctx.reply('❌ Format: /addkacung <id>');
  if (!allowedIds.includes(id)) { allowedIds.push(id); saveAllowed(); await ctx.reply(`✅ ID ${id} ditambahkan.`, backToMainKeyboard()); }
  else await ctx.reply(`ℹ️ ID ${id} sudah ada.`);
});

bot.command('addkacungall', async (ctx) => {
  if (!isAdmin(ctx.message.from.id)) return ctx.reply('❌ Admin only.');
  const args = ctx.message.text.replace('/addkacungall','').trim().split(/[\s,\n]+/).filter(Boolean);
  const ids = args.map(Number).filter(n => !isNaN(n));
  if (!ids.length) return ctx.reply('❌ Tidak ada ID valid.');
  let added = 0, already = 0;
  ids.forEach(id => { if (!allowedIds.includes(id)) { allowedIds.push(id); added++; } else { already++; } });
  saveAllowed();
  await ctx.reply(`✅ Ditambahkan: ${added} | Sudah ada: ${already}`, backToMainKeyboard());
});

bot.command('listkacungid', async (ctx) => {
  if (!isAdmin(ctx.message.from.id)) return ctx.reply('❌ Admin only.');
  if (!allowedIds.length) return ctx.reply('📋 Kosong.', backToMainKeyboard());
  let text = `📋 Allowed (${allowedIds.length}):\n\n`;
  allowedIds.forEach((id,i) => { text += `${i+1}. ${id}\n`; });
  if (text.length > 4096) text = text.slice(0, 4090) + '...';
  await ctx.reply(text, backToMainKeyboard());
});

bot.command('delkacung', async (ctx) => {
  if (!isOwner(ctx.message.from.id)) return ctx.reply('❌ Owner only.');
  const id = parseInt(ctx.message.text.split(' ')[1]);
  if (!allowedIds.includes(id)) return ctx.reply(`ℹ️ ID ${id} tidak ada.`);
  allowedIds = allowedIds.filter(x => x !== id); saveAllowed();
  await ctx.reply(`✅ ID ${id} dihapus.`, backToMainKeyboard());
});

// ─── WELCOME ───
bot.on('new_chat_members', async (ctx) => {
  if (ctx.message.chat.id !== VERIFICATION_GROUP_ID) return;
  for (const member of ctx.message.new_chat_members) {
    const id = member.id;
    if (!allowedIds.includes(id) && !isAdmin(id)) {
      allowedIds.push(id); saveAllowed();
      try { await ctx.reply(`🎉 Selamat datang @${member.username || member.first_name}! Kamu sudah terverifikasi.`); } catch {}
    }
  }
});

// ─── ERROR HANDLER ───
bot.catch((err, ctx) => {
  console.error('❌ Bot Error:', err);
  try { ctx.reply('❌ Terjadi kesalahan. Coba lagi.').catch(() => {}); } catch {}
});

// ─── EXPORT untuk digunakan oleh server.js ───
export { bot, waSessions, allowedIds, adminIds };

// ─── START ───
async function startBot() {
  try {
    console.log('🚀 Starting Bot (Multi-Session)...');
    initAllDb();
    loadData();
    await bot.launch();
    console.log('✅ Telegram Bot aktif');
    try {
      await bot.telegram.sendMessage(OWNER_ID,
        `🤖 *BOT ACTIVE* ✅\n\n📅 ${new Date().toLocaleString('id-ID')}\n⚡ Multi-Session Mode\n🔧 Setiap user bisa hubungkan WA sendiri via /start → WA Saya`,
        { parse_mode: 'Markdown' }
      );
    } catch {}
    console.log('\n📋 BOT INFO:');
    console.log('• Mode: Multi-Session WA');
    console.log('• Delay default: 1000ms');
    console.log('• Cooldown:', COOLDOWN_TIME/1000, 'detik');
    console.log('• Admin count:', adminIds.length);
    console.log('• Allowed users:', allowedIds.length);
  } catch (e) { console.error('❌ Gagal start:', e); process.exit(1); }
}

process.once('SIGINT',  () => { bot.stop(); waSessions.forEach(s => { try { s.sock?.end(); } catch {} }); process.exit(0); });
process.once('SIGTERM', () => { bot.stop(); waSessions.forEach(s => { try { s.sock?.end(); } catch {} }); process.exit(0); });

// Jalankan bot langsung jika file ini dieksekusi langsung
startBot();

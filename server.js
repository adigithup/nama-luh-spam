import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import session from 'express-session';
import fileUpload from 'express-fileupload';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const app  = express();
const http = createServer(app);
const io   = new Server(http, { cors: { origin: '*' } });

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'adi_fix_merah_v12';

// ── Middleware ──
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(fileUpload({ limits: { fileSize: 50 * 1024 * 1024 }, useTempFiles: true, tempFileDir: '/tmp/' }));
app.use(session({ secret: SESSION_SECRET, resave: false, saveUninitialized: false, cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 } }));

// ── Helpers ──
function readDb(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } }
function writeDb(file, data) { try { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); } catch(e) { console.error(e); } }

const DB = {
  users:    'database/users.json',
  settings: 'database/settings.json',
  history:  'database/history.json',
  allowed:  'database/allowed.json',
  admin:    'database/admin.json',
  mt:       'database/mt_texts.json',
  premium:  'database/premium_users.json',
  emails:   'database/emails.json',
};

// ── Auth Middleware ──
function requireLogin(req, res, next) {
  if (req.session?.user) return next();
  res.redirect('/login');
}

// ── Routes ──
app.get('/', requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/dashboard.html')));
app.get('/login', (req, res) => {
  if (req.session?.user) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'views/login.html'));
});
app.get('/register', (req, res) => res.sendFile(path.join(__dirname, 'views/register.html')));
app.get('/whatsapp',  requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/whatsapp.html')));
app.get('/cekbio',    requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/cekbio.html')));
app.get('/ceknomor',  requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/ceknomor.html')));
app.get('/cekrepe',   requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/cekrepe.html')));
app.get('/banding',   requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/banding.html')));
app.get('/history',   requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/history.html')));
app.get('/settings',  requireLogin, (req, res) => res.sendFile(path.join(__dirname, 'views/settings.html')));

// ── Auth API ──
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const users = readDb(DB.users);
  const adminUser = process.env.ADMIN_USERNAME || 'admin';
  const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
  if (username === adminUser && password === adminPass) {
    req.session.user = { id: 0, username: 'admin', role: 'owner' };
    return res.json({ success: true, message: 'Login berhasil', redirect: '/' });
  }
  const userList = Object.values(users);
  const user = userList.find(u => u.username === username && u.password === password);
  if (user) {
    req.session.user = { id: user.id, username: user.username, role: user.status || 'free' };
    return res.json({ success: true, message: 'Login berhasil', redirect: '/' });
  }
  res.status(401).json({ success: false, message: 'Username atau password salah' });
});

app.post('/api/register', (req, res) => {
  const { username, password, email } = req.body;
  if (!username || !password) return res.status(400).json({ success: false, message: 'Username dan password wajib diisi' });
  const users = readDb(DB.users);
  const exists = Object.values(users).find(u => u.username === username);
  if (exists) return res.status(409).json({ success: false, message: 'Username sudah digunakan' });
  const id = Date.now();
  users[id] = { id, username, password, email: email || '', status: 'free', fix_limit: 10, is_banned: 0, created_at: new Date().toISOString() };
  writeDb(DB.users, users);
  res.json({ success: true, message: 'Registrasi berhasil! Silakan login.', redirect: '/login' });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true, redirect: '/login' });
});

// ── Dashboard API ──
app.get('/api/stats', requireLogin, (req, res) => {
  const users    = readDb(DB.users);
  const history  = readDb(DB.history);
  const allowed  = readDb(DB.allowed);
  const premium  = readDb(DB.premium);
  const histArr  = Array.isArray(history) ? history : [];
  const allowArr = Array.isArray(allowed) ? allowed : [];
  const premArr  = Array.isArray(premium) ? premium : [];
  const today    = new Date().toISOString().split('T')[0];
  const todayHist= histArr.filter(h => h.timestamp && h.timestamp.startsWith(today));
  res.json({
    totalUsers:    Object.keys(users).length,
    allowedUsers:  allowArr.length,
    premiumUsers:  premArr.length,
    totalHistory:  histArr.length,
    todayActivity: todayHist.length,
    lastActivity:  histArr.length > 0 ? histArr[histArr.length - 1] : null,
  });
});

app.get('/api/history', requireLogin, (req, res) => {
  const history = readDb(DB.history);
  const arr = Array.isArray(history) ? history : [];
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const start = (page - 1) * limit;
  const sorted = arr.sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));
  res.json({ data: sorted.slice(start, start + limit), total: arr.length, page, limit });
});

// ── Settings API ──
app.get('/api/settings', requireLogin, (req, res) => {
  res.json(readDb(DB.settings));
});
app.post('/api/settings', requireLogin, (req, res) => {
  const s = readDb(DB.settings);
  if (req.body.check_delay !== undefined) s.check_delay = parseInt(req.body.check_delay) || 1000;
  if (req.body.active_mt_id !== undefined) s.active_mt_id = parseInt(req.body.active_mt_id) || 0;
  writeDb(DB.settings, s);
  res.json({ success: true, message: 'Settings berhasil disimpan', data: s });
});

// ── MT API ──
app.get('/api/mt', requireLogin, (req, res) => { res.json(readDb(DB.mt)); });
app.post('/api/mt', requireLogin, (req, res) => {
  const { to_email, subject, body } = req.body;
  if (!to_email || !subject || !body) return res.status(400).json({ success: false, message: 'Semua field wajib diisi' });
  if (!body.includes('{nomor}')) return res.status(400).json({ success: false, message: 'Body harus mengandung {nomor}' });
  const mts = readDb(DB.mt), arr = Array.isArray(mts) ? mts : [];
  const newId = arr.length ? arr[arr.length-1].id + 1 : 1;
  arr.push({ id: newId, to_email, subject, body, created_at: new Date().toISOString() });
  writeDb(DB.mt, arr);
  res.json({ success: true, message: `MT ID ${newId} ditambahkan`, id: newId });
});
app.delete('/api/mt/:id', requireLogin, (req, res) => {
  const id = parseInt(req.params.id);
  const mts = readDb(DB.mt), arr = Array.isArray(mts) ? mts : [];
  const filtered = arr.filter(m => m.id !== id);
  writeDb(DB.mt, filtered);
  res.json({ success: true, message: `MT ID ${id} dihapus` });
});

// ── Email API ──
app.get('/api/emails', requireLogin, (req, res) => { res.json(readDb(DB.emails)); });
app.post('/api/emails', requireLogin, (req, res) => {
  const { email, app_pass } = req.body;
  if (!email || !app_pass) return res.status(400).json({ success: false, message: 'Email dan app_pass wajib' });
  const emails = readDb(DB.emails), arr = Array.isArray(emails) ? emails : [];
  const newId = arr.length ? arr[arr.length-1].id + 1 : 1;
  arr.push({ id: newId, email, app_pass, created_at: new Date().toISOString() });
  writeDb(DB.emails, arr);
  res.json({ success: true, message: 'Email ditambahkan', id: newId });
});
app.delete('/api/emails/:id', requireLogin, (req, res) => {
  const id = parseInt(req.params.id);
  const emails = readDb(DB.emails), arr = Array.isArray(emails) ? emails : [];
  writeDb(DB.emails, arr.filter(e => e.id !== id));
  res.json({ success: true, message: 'Email dihapus' });
});

// ── User Management API ──
app.get('/api/users', requireLogin, (req, res) => {
  const users = readDb(DB.users);
  const allowed = readDb(DB.allowed);
  const arr = Array.isArray(allowed) ? allowed : [];
  const list = Object.values(users).map(u => ({ ...u, password: undefined, is_allowed: arr.includes(u.id) }));
  res.json(list);
});
app.post('/api/users/addallowed', requireLogin, (req, res) => {
  const { id } = req.body;
  const allowed = readDb(DB.allowed);
  const arr = Array.isArray(allowed) ? allowed : [];
  if (!arr.includes(id)) { arr.push(id); writeDb(DB.allowed, arr); }
  res.json({ success: true });
});
app.post('/api/users/removeallowed', requireLogin, (req, res) => {
  const { id } = req.body;
  const allowed = readDb(DB.allowed);
  const arr = Array.isArray(allowed) ? allowed : [];
  writeDb(DB.allowed, arr.filter(x => x !== id));
  res.json({ success: true });
});
app.post('/api/users/setpremium', requireLogin, (req, res) => {
  const { id } = req.body;
  const premium = readDb(DB.premium);
  const arr = Array.isArray(premium) ? premium : [];
  if (!arr.includes(id)) { arr.push(id); writeDb(DB.premium, arr); }
  const users = readDb(DB.users);
  if (users[id]) { users[id].status = 'premium'; writeDb(DB.users, users); }
  res.json({ success: true });
});

// ── Export API ──
app.get('/api/export/history', requireLogin, (req, res) => {
  const history = readDb(DB.history);
  const arr = Array.isArray(history) ? history : [];
  const csv = ['ID,User ID,Command,Number,Email,Timestamp', ...arr.map(h => `${h.id},${h.user_id},"${h.command || ''}","${h.number_fixed || ''}","${h.email_used || ''}",${h.timestamp}`)].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="history_${Date.now()}.csv"`);
  res.send(csv);
});

// ── Socket.IO ──
io.on('connection', (socket) => {
  console.log('🔌 Dashboard client connected');
  socket.on('disconnect', () => console.log('🔌 Dashboard client disconnected'));
  socket.emit('stats', readDb(DB.settings));
});

// ── Start Server ──
http.listen(PORT, () => {
  console.log(`\n🌐 ╔══════════════════════════════════╗`);
  console.log(`   ║  ADI FIX MERAH WEBSET V12       ║`);
  console.log(`   ║  Dashboard: http://localhost:${PORT}  ║`);
  console.log(`   ╚══════════════════════════════════╝\n`);
});

export { io };

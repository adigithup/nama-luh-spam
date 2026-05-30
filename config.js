// ========== KONFIGURASI BOT ==========
import dotenv from 'dotenv';
dotenv.config();

// Konfigurasi Telegram
export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '8621698745:AAEZ1Qj9EKXMX7yurIIu0OiV4lmLTY-qzc4';
export const OWNER_ID = parseInt(process.env.OWNER_ID) || 7567536569;
export const GROUP_LINK = process.env.GROUP_LINK || "https://t.me/ADifixred";
export const VERIFICATION_GROUP_ID = parseInt(process.env.VERIFICATION_GROUP_ID) || -1003910162099;

// Konfigurasi WhatsApp
export const WHATSAPP_EMAIL = process.env.WHATSAPP_EMAIL || "android@support.whatsapp.com";

// Konfigurasi Email
export const EMAIL_SENDER = process.env.EMAIL_SENDER || 'your_email@gmail.com';
export const EMAIL_PASSWORD = process.env.EMAIL_PASSWORD || 'your_app_password';

// Konfigurasi Cooldown & Limits
export const COOLDOWN_DURATION = parseInt(process.env.COOLDOWN_DURATION) || 2000;
export const COOLDOWN_TIME = parseInt(process.env.COOLDOWN_TIME) || 10000;
export const MAX_RECONNECT_ATTEMPTS = parseInt(process.env.MAX_RECONNECT_ATTEMPTS) || 10;

// Konfigurasi File Database
export const MT_FILE = 'database/mt_texts.json';
export const PREMIUM_FILE = 'database/premium_users.json';
export const USER_DB = 'database/users.json';
export const HISTORY_DB = 'database/history.json';
export const BANNED_GROUP_DB = 'database/banned_groups.json';
export const SETTINGS_DB = 'database/settings.json';
export const ALLOWED_FILE = 'database/allowed.json';
export const ADMIN_FILE = 'database/admin.json';

// Daftar nama acak untuk fitur banding
export const RANDOM_NAMES = [
  "Luai", "Ahmad", "Rizky", "Budi", "Sari", "Dewi", "Putra", "Indra", "Rina", "Fajar",
  "Nadia", "Hendra", "Rama", "Sinta", "Doni", "Lina", "Rizki", "Ayu", "Feri", "Dian",
  "Eko", "Fitri", "Gunawan", "Hani", "Ivan", "Jasmine", "Kevin", "Lisa", "Mario", "Nina"
];

// Daftar pesan banding acak dalam berbagai bahasa
export const APPEAL_MESSAGES = [
  "Hello WhatsApp team, my name is (NAME). I'm having trouble registering my phone number (+NUMBER). I keep getting a 'login unavailable' error. Please help me resolve this issue. Thank you.",
  "Hola equipo de WhatsApp, me llamo (NAME). Estoy teniendo problemas para registrar mi número de teléfono (+NUMBER). Aparece el mensaje 'inicio de sesión no disponible'. Por favor, ayúdenme a resolver este problema.",
  "Bonjour l'équipe WhatsApp, je m'appelle (NAME). J'ai des difficultés à enregistrer mon numéro de téléphone (+NUMBER). Le message 'connexion non disponible' apparaît. Aidez-moi à résoudre ce problème, s'il vous plaît.",
  "Hallo WhatsApp-Team, mein Name ist (NAME). Ich habe Probleme bei der Registrierung meiner Telefonnummer (+NUMBER). Die Meldung 'Anmeldung nicht verfügbar' erscheint. Bitte helfen Sie mir, dieses Problem zu lösen.",
  "Ciao team WhatsApp, mi chiamo (NAME). Ho difficoltà a registrare il mio numero di telefono (+NUMBER). Appare il messaggio 'accesso non disponibile'. Per favore aiutatemi a risolvere questo problema.",
  "Olá equipa WhatsApp, meu nome é (NAME). Estou com problemas ao registar o meu número de telefone (+NUMBER). Aparece a mensagem 'login não disponível'. Por favor ajudem-me a resolver este problema.",
  "مرحبا فريق واتساب، اسمي (NAME). أواجه صعوبة في تسجيل رقم هاتفي (+NUMBER). تظهر رسالة 'تسجيل الدخول غير متاح'. يرجى مساعدتي في حل هذه المشكلة.",
  "안녕하세요 WhatsApp 팀, 저는 (NAME)입니다. 전화번호 (+NUMBER) 등록에 어려움을 겪고 있습니다. '로그인할 수 없음' 오류가 계속 발생합니다. 이 문제를 해결하는 데 도움을 주세요."
];

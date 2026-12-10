import 'dotenv/config';
import crypto from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT) || 3002;
// Di Vercel, disk fungsi bersifat read-only kecuali /tmp.
const UPLOAD_DIR = process.env.VERCEL
  ? path.join('/tmp', 'uploads')
  : path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || 'uploads');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_UPLOAD_URL = String(process.env.PUBLIC_UPLOAD_URL || '').replace(/\/+$/, '');
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const MAX_UPLOAD_MB = Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 10);
const MAX_FILE_SIZE = MAX_UPLOAD_MB * 1000 * 1000;
const MAX_FILES = Math.max(1, Number(process.env.MAX_UPLOAD_FILES) || 5);

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

let supabase = null;
if (SUPABASE_URL && SUPABASE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
}

/* --------------------------------- Auth ---------------------------------- */
// Login diperiksa di server. Password disimpan sebagai hash scrypt di env
// (buat dengan: node scripts/hashPassword.js "password-baru"), sesi disimpan
// di cookie httpOnly yang ditandatangani HMAC, sehingga tidak bisa dipalsukan
// dari browser dan tidak terbaca JavaScript.
// Toleran terhadap kesalahan salin yang umum di dashboard Vercel:
// spasi di ujung, tanda kutip pembungkus, atau ikut menyalin "NAMA_VARIABEL=".
function cleanEnv(name) {
  let value = String(process.env[name] ?? '').trim();
  if (value.startsWith(`${name}=`)) value = value.slice(name.length + 1).trim();
  const quoted =
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")));
  if (quoted) value = value.slice(1, -1).trim();
  return value;
}

const ADMIN_USERNAME = cleanEnv('ADMIN_USERNAME');
const ADMIN_PASSWORD_HASH = cleanEnv('ADMIN_PASSWORD_HASH');
const AUTH_SECRET = cleanEnv('AUTH_SECRET');
const HASH_FORMAT_VALID = /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/i.test(ADMIN_PASSWORD_HASH);
const AUTH_CONFIGURED = Boolean(ADMIN_USERNAME && ADMIN_PASSWORD_HASH && AUTH_SECRET.length >= 32);
const SESSION_COOKIE = 'itwl_session';
const SESSION_TTL_SECONDS = Math.max(
  300,
  Number(process.env.SESSION_TTL_HOURS || 12) * 60 * 60,
);
const SECURE_COOKIE = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
// Catatan: di Vercel setiap instance punya memori sendiri, jadi batas ini
// bersifat per instance. Cukup untuk memperlambat tebakan password sederhana.
const loginFailures = new Map();

if (ADMIN_PASSWORD_HASH && !HASH_FORMAT_VALID) {
  console.warn(
    'ADMIN_PASSWORD_HASH tidak berformat scrypt$<salt>$<hash>. Salin ulang hasil scripts/hashPassword.js secara utuh.',
  );
}

if (!AUTH_CONFIGURED) {
  console.warn(
    'Auth belum dikonfigurasi: isi ADMIN_USERNAME, ADMIN_PASSWORD_HASH, dan AUTH_SECRET (min. 32 karakter). Semua endpoint tulis akan ditolak.',
  );
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function verifyPassword(password, stored) {
  // Format: scrypt$<salt-hex>$<hash-hex>
  // Hanya terima hash utuh (salt 16 byte, hash 64 byte). Hash terpotong
  // akan tetap "cocok" untuk sebagian byte, jadi harus ditolak.
  if (!HASH_FORMAT_VALID) return false;
  const [, saltHex, hashHex] = String(stored).split('$');

  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return expected.length > 0 && crypto.timingSafeEqual(actual, expected);
}

function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', AUTH_SECRET).update(body).digest('base64url');
  return `${body}.${signature}`;
}

function readSession(token) {
  if (!AUTH_CONFIGURED || !token) return null;

  const [body, signature] = String(token).split('.');
  if (!body || !signature) return null;

  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(body).digest('base64url');
  if (!safeEqual(signature, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload?.sub || typeof payload.exp !== 'number') return null;
    if (payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}

function sessionCookie(value, maxAgeSeconds) {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
    SECURE_COOKIE ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
}

function clientKey(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(key) {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > LOGIN_WINDOW_MS) {
    loginFailures.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordFailure(key) {
  const entry = loginFailures.get(key);
  if (!entry || Date.now() - entry.first > LOGIN_WINDOW_MS) {
    loginFailures.set(key, { count: 1, first: Date.now() });
    return;
  }
  entry.count += 1;
}

function requireAuth(req, res, next) {
  if (!AUTH_CONFIGURED) {
    res.status(503).json({ message: 'Login admin belum dikonfigurasi di server.' });
    return;
  }

  const session = readSession(readCookie(req, SESSION_COOKIE));
  if (!session) {
    res.status(401).json({ message: 'Sesi login berakhir. Silakan login kembali.' });
    return;
  }

  req.session = session;
  next();
}

const ALLOWED_TYPES = new Map([
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/webp', ['.webp']],
  ['image/gif', ['.gif']],
  ['application/pdf', ['.pdf']],
  ['application/msword', ['.doc']],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ['.docx']],
]);

try {
  mkdirSync(UPLOAD_DIR, { recursive: true });
} catch (error) {
  console.warn(`Folder upload tidak bisa dibuat (${UPLOAD_DIR}):`, error.message);
}

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, UPLOAD_DIR),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname || '').toLowerCase();
    callback(null, `${crypto.randomUUID()}${extension}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_FILES,
  },
  fileFilter: (_req, file, callback) => {
    const extensions = ALLOWED_TYPES.get(file.mimetype);
    const extension = path.extname(file.originalname || '').toLowerCase();

    if (!extensions || !extensions.includes(extension)) {
      callback(
        new Error('Tipe file tidak didukung. Gunakan gambar JPG/PNG/WEBP/GIF, PDF, atau Word (DOC/DOCX).'),
      );
      return;
    }

    callback(null, true);
  },
});

async function removeFiles(files) {
  if (!Array.isArray(files)) return;

  await Promise.all(
    files.map((file) =>
      unlink(file.path).catch(() => {
        // File mungkin belum sempat tersimpan; abaikan kegagalan pembersihan.
      }),
    ),
  );
}

function uploadErrorMessage(error) {
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return `Ukuran file maksimal ${MAX_UPLOAD_MB} MB.`;
  }

  if (error?.code === 'LIMIT_FILE_COUNT') {
    return `Maksimal ${MAX_FILES} file sekali upload.`;
  }

  if (error?.code === 'LIMIT_UNEXPECTED_FILE') {
    return 'Jumlah file melebihi batas upload.';
  }

  return error?.message || 'Upload file gagal.';
}

const app = express();

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});
app.use(express.json({ limit: '1mb' }));

// Auth Routes
app.post('/api/auth/login', (req, res) => {
  if (!AUTH_CONFIGURED) {
    return res.status(503).json({ message: 'Login admin belum dikonfigurasi di server.' });
  }

  const key = clientKey(req);
  if (isRateLimited(key)) {
    return res
      .status(429)
      .json({ message: 'Terlalu banyak percobaan login. Coba lagi 15 menit lagi.' });
  }

  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  // Selalu jalankan scrypt agar waktu respons tidak membocorkan username yang benar.
  const passwordOk = verifyPassword(password, ADMIN_PASSWORD_HASH);
  const userOk = safeEqual(username.toLowerCase(), ADMIN_USERNAME.toLowerCase());

  if (!userOk || !passwordOk) {
    recordFailure(key);
    return res.status(401).json({ message: 'Username atau password salah.' });
  }

  loginFailures.delete(key);
  const now = Math.floor(Date.now() / 1000);
  const token = signSession({ sub: ADMIN_USERNAME, iat: now, exp: now + SESSION_TTL_SECONDS });
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_SECONDS));
  return res.json({ authenticated: true, user: ADMIN_USERNAME });
});

app.post('/api/auth/logout', (_req, res) => {
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  res.status(204).end();
});

app.get('/api/auth/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const session = readSession(readCookie(req, SESSION_COOKIE));
  res.json({ authenticated: Boolean(session), user: session?.sub ?? null });
});

// Semua perubahan data wajib login. GET tetap publik untuk halaman read-only.
app.post('/api/requests', requireAuth);
app.put('/api/requests/:id', requireAuth);
app.delete('/api/requests/:id', requireAuth);
app.post('/api/pics', requireAuth);
app.put('/api/pics/:id', requireAuth);
app.delete('/api/pics/:id', requireAuth);
app.post('/api/uploads', requireAuth);

// Supabase API Routes
app.get('/api/requests', async (_req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { data, error } = await supabase.from('requests').select('*').order('urutan', { ascending: true, nullsLast: true });
  if (error) return res.status(500).json({ message: error.message });
  res.json(data);
});

app.get('/api/requests/:id', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { data, error } = await supabase.from('requests').select('*').eq('id', req.params.id).single();
  if (error) return res.status(404).json({ message: 'Request tidak ditemukan.' });
  res.json(data);
});

// Halaman share read-only: cari satu request berdasarkan token.
app.get('/api/share/:token', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const token = String(req.params.token || '').trim();
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(token)) {
    return res.status(404).json({ message: 'Tautan share tidak valid.' });
  }
  const { data, error } = await supabase
    .from('requests')
    .select('*')
    .eq('shareToken', token)
    .maybeSingle();
  if (error) return res.status(500).json({ message: error.message });
  if (!data) return res.status(404).json({ message: 'Tautan share tidak valid.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json(data);
});

app.post('/api/requests', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const payload = req.body;
  const { data, error } = await supabase.from('requests').insert([payload]).select().single();
  if (error) return res.status(500).json({ message: error.message });
  res.status(201).json(data);
});

app.put('/api/requests/:id', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const payload = req.body;
  delete payload.id; // jangan timpa primary key
  const { data, error } = await supabase.from('requests').update({ ...payload, updatedAt: new Date().toISOString() }).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ message: error.message });
  res.json(data);
});

app.delete('/api/requests/:id', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { error } = await supabase.from('requests').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ message: error.message });
  res.status(204).end();
});

app.get('/api/pics', async (_req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { data, error } = await supabase.from('pics').select('*');
  if (error) return res.status(500).json({ message: error.message });
  res.json(data);
});

app.post('/api/pics', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { data, error } = await supabase.from('pics').insert([req.body]).select().single();
  if (error) return res.status(500).json({ message: error.message });
  res.status(201).json(data);
});

app.put('/api/pics/:id', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { data, error } = await supabase.from('pics').update(req.body).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ message: error.message });
  res.json(data);
});

app.delete('/api/pics/:id', async (req, res) => {
  if (!supabase) return res.status(500).json({ message: 'Supabase belum dikonfigurasi.' });
  const { error } = await supabase.from('pics').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ message: error.message });
  res.status(204).end();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, supabaseConnected: !!supabase, authConfigured: AUTH_CONFIGURED,
    // Hanya true/false, tidak membocorkan nilai rahasia.
    authDiagnostics: {
      usernameSet: Boolean(ADMIN_USERNAME),
      passwordHashFormatValid: HASH_FORMAT_VALID,
      secretLongEnough: AUTH_SECRET.length >= 32,
    },
    maxFileSizeMb: MAX_UPLOAD_MB, maxFiles: MAX_FILES });
});

app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    index: false,
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }),
);
app.use('/uploads', (_req, res) => {
  res.status(404).json({ message: 'File tidak ditemukan.' });
});

app.post('/api/uploads', (req, res) => {
  if (process.env.VERCEL) {
    // Disk Vercel (/tmp) tidak permanen dan tidak dibagi antar instance, jadi
    // file yang disimpan di sini akan hilang. Lampiran harus ke Supabase Storage.
    res.status(501).json({
      message:
        'Upload ke server tidak didukung di Vercel. Set VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY agar lampiran disimpan di Supabase Storage.',
    });
    return;
  }

  upload.array('files', MAX_FILES)(req, res, async (error) => {
    if (error) {
      await removeFiles(req.files);
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      res.status(status).json({ message: uploadErrorMessage(error) });
      return;
    }

    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      res.status(400).json({ message: 'Pilih minimal satu file untuk diunggah.' });
      return;
    }

    const uploaded = files.map((file) => ({
      id: file.filename,
      name: file.originalname,
      type: file.mimetype,
      size: file.size,
      url: `${PUBLIC_UPLOAD_URL}/uploads/${encodeURIComponent(file.filename)}`,
    }));

    res.status(201).json(uploaded);
  });
});

app.use(express.static(DIST_DIR, { index: 'index.html' }));

app.use((req, res, next) => {
  if (req.method !== 'GET') {
    next();
    return;
  }

  if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
    next();
    return;
  }

  const indexFile = path.join(DIST_DIR, 'index.html');
  if (!existsSync(indexFile)) {
    res.status(404).json({
      message: 'Build frontend belum tersedia. Jalankan npm run build terlebih dahulu.',
    });
    return;
  }

  res.sendFile(indexFile);
});

app.use((_req, res) => {
  res.status(404).json({ message: 'Endpoint tidak ditemukan.' });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: 'Terjadi kesalahan pada server upload.' });
});

if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
  });
}

export default app;

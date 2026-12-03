// Membuat hash password admin dan secret sesi untuk environment variable.
// Pemakaian:  node scripts/hashPassword.js "password-baru-yang-kuat"
// Salin hasilnya ke .env lokal dan ke Vercel -> Settings -> Environment Variables.
import crypto from 'node:crypto';

const password = process.argv[2];

if (!password || password.length < 12) {
  console.error('Gunakan password minimal 12 karakter: node scripts/hashPassword.js "password-baru"');
  process.exit(1);
}

const salt = crypto.randomBytes(16);
const hash = crypto.scryptSync(password, salt, 64);

console.log(`ADMIN_PASSWORD_HASH=scrypt$${salt.toString('hex')}$${hash.toString('hex')}`);
console.log(`AUTH_SECRET=${crypto.randomBytes(48).toString('base64url')}`);

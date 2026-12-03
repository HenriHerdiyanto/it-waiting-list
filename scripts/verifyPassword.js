// Mengecek apakah sebuah password cocok dengan ADMIN_PASSWORD_HASH.
// Pemakaian (tempel hash yang sama persis dengan yang ada di Vercel):
//   node scripts/verifyPassword.js "password-anda" "scrypt$...$..."
// Tanpa argumen kedua, hash dibaca dari environment variable ADMIN_PASSWORD_HASH.
import crypto from 'node:crypto';

const password = process.argv[2];
let stored = String(process.argv[3] ?? process.env.ADMIN_PASSWORD_HASH ?? '').trim();

if (!password || !stored) {
  console.error('Pemakaian: node scripts/verifyPassword.js "password" "scrypt$<salt>$<hash>"');
  process.exit(1);
}

if (stored.startsWith('ADMIN_PASSWORD_HASH=')) stored = stored.slice('ADMIN_PASSWORD_HASH='.length);
stored = stored.replace(/^["']|["']$/g, '');

const [scheme, saltHex, hashHex] = stored.split('$');
if (scheme !== 'scrypt' || !/^[0-9a-f]{32}$/i.test(saltHex ?? '') || !/^[0-9a-f]{128}$/i.test(hashHex ?? '')) {
  console.log('FORMAT HASH SALAH. Harus scrypt$<32 karakter hex>$<128 karakter hex>.');
  console.log('Penyebab umum: hash terpotong saat disalin, atau tanda $ hilang karena terminal.');
  process.exit(2);
}

const expected = Buffer.from(hashHex, 'hex');
const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
const match = crypto.timingSafeEqual(actual, expected);

console.log(match ? 'COCOK: password sesuai dengan hash.' : 'TIDAK COCOK: password berbeda dengan yang dipakai saat membuat hash.');
process.exit(match ? 0 : 3);

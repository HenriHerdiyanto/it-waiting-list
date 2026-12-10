/**
 * Utilitas untuk fitur berbagi (share) waiting list ke orang lain.
 * Membuat link publik read-only yang dikunci oleh token acak sulit ditebak.
 */

const TOKEN_LENGTH = 22;

/**
 * Menghasilkan token acak aman untuk URL (base64url tanpa padding).
 * Digunakan sebagai kunci halaman share agar tidak mudah ditebak.
 */
export function generateShareToken() {
  try {
    const cryptoObj = window.crypto || window.msCrypto;
    if (!cryptoObj) throw new Error('Crypto API tidak didukung');
    const bytes = new Uint8Array(Math.ceil((TOKEN_LENGTH * 6) / 8));
    cryptoObj.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes))
      .replaceAll(/\+/g, '-')
      .replaceAll(/\//g, '_')
      .replaceAll(/=+$/, '')
      .slice(0, TOKEN_LENGTH);
  } catch (e) {
    console.error('Gagal generate token, fallback ke Math.random:', e);
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  }
}

/**
 * Membangun URL lengkap halaman share dari token.
 */
export function buildShareUrl(token) {
  if (!token) return '';
  return `${window.location.origin}/share/${encodeURIComponent(token)}`;
}

/**
 * Menyalin teks ke clipboard dengan fallback untuk browser lama.
 * Mengembalikan true jika berhasil.
 */
export async function copyToClipboard(text) {
  if (!text) return false;

  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback di bawah.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

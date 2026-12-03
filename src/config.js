export const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:3001/requests';

function derivePicsUrl(url) {
  const clean = String(url ?? '').replace(/\/+$/, '');
  if (/\/requests$/i.test(clean)) return clean.replace(/\/requests$/i, '/pics');
  return `${clean}/pics`;
}

export const PICS_API_URL =
  import.meta.env.VITE_PIC_API_URL || derivePicsUrl(API_URL);

// Endpoint login di server. Kredensial admin TIDAK lagi disimpan di frontend.
export const AUTH_URL = String(import.meta.env.VITE_AUTH_URL || '/api/auth').replace(/\/+$/, '');

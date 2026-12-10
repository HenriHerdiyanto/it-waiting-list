import { API_URL, AUTH_URL, PICS_API_URL } from './config';

export const UNAUTHORIZED_EVENT = 'itwl:unauthorized';

function errorMessage(detail, status) {
  if (!detail) return `Permintaan ke server gagal (${status}).`;
  try {
    const parsed = JSON.parse(detail);
    if (parsed && typeof parsed.message === 'string') return parsed.message;
  } catch {
    // Body bukan JSON; pakai teks apa adanya.
  }
  return detail;
}

async function request(url, options = {}) {
  const config = {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  };

  const response = await fetch(url, config);

  if (!response.ok) {
    let detail = '';
    try {
      detail = await response.text();
    } catch {
      // Abaikan kegagalan membaca body error.
    }
    if (response.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    const error = new Error(errorMessage(detail, response.status));
    error.status = response.status;
    throw error;
  }

  if (response.status === 204) return null;

  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export const fetchRequests = () => request(API_URL);

// Endpoint share hanya mengembalikan satu request yang cocok dengan token.
const SHARE_URL = String(import.meta.env.VITE_SHARE_API_URL || '/api/share').replace(/\/+$/, '');

export const fetchSharedRequest = (token) =>
  request(`${SHARE_URL}/${encodeURIComponent(token)}`, { cache: 'no-store' });

export const createRequest = (payload) =>
  request(API_URL, { method: 'POST', body: JSON.stringify(payload) });

export const updateRequest = (id, payload) =>
  request(`${API_URL}/${id}`, { method: 'PUT', body: JSON.stringify(payload) });

export const deleteRequest = (id) =>
  request(`${API_URL}/${id}`, { method: 'DELETE' });

/**
 * Menyimpan banyak perubahan sekaligus (urutan dan penambahan keterangan bentrok).
 * Error dilempar jika ada satu saja yang gagal agar UI bisa melakukan rollback.
 */
export async function saveBatch(items) {
  if (items.length === 0) return;

  const results = await Promise.allSettled(
    items.map((item) => updateRequest(item.id, item)),
  );

  const failed = results.filter((result) => result.status === 'rejected');
  if (failed.length > 0) {
    const reason = failed[0].reason;
    throw new Error(reason instanceof Error ? reason.message : 'Sebagian data gagal disimpan.');
  }
}

// Alias lama agar pemanggil yang sudah ada tetap berjalan.
export const saveOrderChanges = saveBatch;

/* ------------------------------- Master PIC ------------------------------- */

export const fetchPics = () => request(PICS_API_URL);

export const createPic = (payload) =>
  request(PICS_API_URL, { method: 'POST', body: JSON.stringify(payload) });

export const updatePic = (id, payload) =>
  request(`${PICS_API_URL}/${id}`, { method: 'PUT', body: JSON.stringify(payload) });

export const deletePic = (id) =>
  request(`${PICS_API_URL}/${id}`, { method: 'DELETE' });

/* ---------------------------------- Auth --------------------------------- */

export const loginAdmin = (username, password) =>
  request(`${AUTH_URL}/login`, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

export const logoutAdmin = () => request(`${AUTH_URL}/logout`, { method: 'POST' });

export const fetchSession = () => request(`${AUTH_URL}/me`, { cache: 'no-store' });

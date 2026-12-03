import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { fetchSession, loginAdmin, logoutAdmin, UNAUTHORIZED_EVENT } from '../api';

// Penanda lama dari versi yang login-nya hanya di browser. Dihapus agar tidak dipakai lagi.
const LEGACY_AUTH_KEY = 'isAuth';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // 'checking' | 'in' | 'out'. Status login sekarang ditentukan oleh cookie sesi di server.
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    let active = true;

    try {
      localStorage.removeItem(LEGACY_AUTH_KEY);
    } catch {
      // localStorage diblokir: tidak masalah, status login tidak lagi disimpan di sana.
    }

    fetchSession()
      .then((session) => {
        if (active) setStatus(session?.authenticated ? 'in' : 'out');
      })
      .catch(() => {
        if (active) setStatus('out');
      });

    const handleUnauthorized = () => setStatus('out');
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);

    return () => {
      active = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, []);

  /** Melempar Error berisi pesan dari server jika login gagal. */
  const login = useCallback(async (username, password) => {
    await loginAdmin(username, password);
    setStatus('in');
    return true;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutAdmin();
    } finally {
      setStatus('out');
    }
  }, []);

  const value = useMemo(
    () => ({
      isLoggedIn: status === 'in',
      checking: status === 'checking',
      login,
      logout,
    }),
    [status, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth harus dipakai di dalam AuthProvider.');
  return context;
}

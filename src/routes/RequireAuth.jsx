import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export default function RequireAuth() {
  const { isLoggedIn, checking } = useAuth();
  const location = useLocation();

  if (checking) {
    return (
      <div className="container">
        <p className="hint">Memeriksa sesi login...</p>
      </div>
    );
  }

  if (!isLoggedIn) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  return <Outlet />;
}

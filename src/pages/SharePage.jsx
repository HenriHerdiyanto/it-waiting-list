import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { fetchRequests } from '../api';
import { LoadingState, ErrorState } from '../components/Feedback';
import RequestDetail from '../components/RequestDetail';

export default function SharePage() {
  const { token } = useParams();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const data = (await fetchRequests()) || [];
        if (!active) return;
        setRequests(Array.isArray(data) ? data : []);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Gagal memuat data request.');
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [token]);

  const request = token
    ? requests.find((item) => String(item.shareToken ?? '') === String(token))
    : null;

  if (loading) {
    return (
      <div className="container public-page">
        <LoadingState />
      </div>
    );
  }

  if (error) {
    return (
      <div className="container public-page">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  if (!request) {
    return (
      <div className="container public-page">
        <div className="state-card">
          <h3>Tautan share tidak valid</h3>
          <p>Request dengan tautan ini tidak ditemukan atau telah dihapus.</p>
          <Link to="/" className="btn btn-primary">
            Kembali ke Daftar Request
          </Link>
        </div>
      </div>
    );
  }

  return (
    <RequestDetail
      request={request}
      busy={false}
      isLoggedIn={false}
      onToggleStep={() => {}}
    />
  );
}

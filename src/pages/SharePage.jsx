import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { fetchRequests, fetchSharedRequest } from '../api';
import { LoadingState, ErrorState } from '../components/Feedback';
import { PriorityBadge } from '../components/ScheduleBadge';
import { STATUS } from '../constants';
import {
  formatDate,
  formatDateRange,
  formatDateTime,
  formatFileSize,
  getDisplayDescription,
} from '../utils/format';
import {
  attachmentKindLabel,
  getAttachmentViewUrl,
  isImageAttachment,
  isSafeAttachmentUrl,
} from '../utils/attachments';
import { formatLinkLabel, isValidLinkUrl } from '../utils/links';
import { formatPicNames } from '../utils/pic';
import { getOverdueDays, getScheduleStatus } from '../utils/schedule';
import { roadmapProgress } from '../utils/roadmap';
import { normalizeRequest } from '../utils/order';

const HISTORY_LABEL = {
  keterangan: 'Keterangan bentrok',
  digeser: 'Digeser',
  dipulihkan: 'Dipulihkan',
  manual: 'Perubahan manual',
};

const STEP_STATUS_LABEL = {
  todo: 'Belum',
  progress: 'On Progress',
  done: 'Selesai',
  skipped: 'Dilewati',
};

async function loadSharedRequest(token) {
  try {
    return await fetchSharedRequest(token);
  } catch (error) {
    if (error.status === 404 && /share/i.test(error.message)) return null;
    const data = (await fetchRequests()) || [];
    const list = Array.isArray(data) ? data : [];
    return list.find((item) => String(item.shareToken ?? '') === String(token)) ?? null;
  }
}

export default function SharePage() {
  const { token } = useParams();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const found = token ? await loadSharedRequest(token) : null;
        if (!active) return;
        setRequest(found ? normalizeRequest(found, 0) : null);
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

  if (loading) {
    return (
      <div className="container share-page-container">
        <LoadingState />
      </div>
    );
  }

  if (error) {
    return (
      <div className="container share-page-container">
        <ErrorState message={error} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  if (!request) {
    return (
      <div className="container share-page-container">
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

  const progress = roadmapProgress(request.roadmap);
  const scheduleStatus = getScheduleStatus(request);
  const overdueDays = getOverdueDays(request);
  const isRevisi = request.status === STATUS.REVISI;
  const displayDescription = getDisplayDescription(request);
  const picLabel = formatPicNames(request.PIC);
  const links = Array.isArray(request.links) ? request.links : [];
  const attachments = Array.isArray(request.attachments) ? request.attachments : [];
  const hasDifferentOriginal =
    isRevisi && String(request.deskripsi ?? '').trim() !== displayDescription.trim();

  return (
    <div className="container share-page-container">
      <div className="share-page-header">
        <div>
          <span className="eyebrow">IT Request Waiting List</span>
          <h1>{request.nama_orang_req || '(tanpa nama)'}</h1>
          <p className="share-meta-sub">
            {request.divisi.length > 0 ? request.divisi.join(', ') : 'Management'}
            {picLabel ? ` · PIC ${picLabel}` : ''}
          </p>
        </div>
        <Link to="/" className="btn btn-ghost">
          ← Lihat Daftar Utama
        </Link>
      </div>

      <div className="share-card">
        <div className="detail-badges">
          <PriorityBadge value={request.prioritas} />
          <span className="badge">{request.status}</span>
          <span className="schedule-badge">{scheduleStatus}</span>
          {overdueDays > 0 && (
            <span className="schedule-badge schedule-overdue">Terlambat {overdueDays} hari</span>
          )}
          {request.jumlahTergeser > 0 && (
            <span
              className="schedule-badge schedule-shifted"
              title={request.alasanTergeser || 'Jadwal pernah ditandai tergeser'}
            >
              Tergeser
            </span>
          )}
          {request.jadwalTerkunci && (
            <span className="schedule-badge schedule-locked">🔒 Terkunci</span>
          )}
        </div>

        <section className="detail-section">
          <h4>{isRevisi ? 'Deskripsi Revisi' : 'Deskripsi Pekerjaan'}</h4>
          <p className="detail-text">{displayDescription || '—'}</p>
          {hasDifferentOriginal && (
            <details className="detail-original">
              <summary>Deskripsi awal (sebelum revisi)</summary>
              <p className="detail-text">{request.deskripsi}</p>
            </details>
          )}
        </section>

        {links.length > 0 && (
          <section className="detail-section">
            <h4>Link Tambahan</h4>
            <ul className="detail-links">
              {links.map((link) => (
                <li key={link.id}>
                  {isValidLinkUrl(link.url) ? (
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={link.url}
                    >
                      {formatLinkLabel(link)} <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <span className="detail-link-invalid">{formatLinkLabel(link)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {attachments.length > 0 && (
          <section className="detail-section">
            <h4>Lampiran</h4>
            <div className="detail-attachments">
              {attachments.map((attachment) => {
                const safeUrl = isSafeAttachmentUrl(attachment.url) ? attachment.url : '';
                const viewUrl = getAttachmentViewUrl(attachment);
                const isImage = isImageAttachment(attachment);
                const meta = `${formatFileSize(attachment.size)} · ${attachmentKindLabel(
                  attachment,
                )}`;

                const content = (
                  <>
                    {isImage && safeUrl ? (
                      <img
                        className="detail-attachment-image-preview"
                        src={safeUrl}
                        alt={attachment.name}
                        loading="lazy"
                      />
                    ) : (
                      <span className="attachment-icon" aria-hidden="true">
                        📄
                      </span>
                    )}
                    <span className="detail-attachment-body">
                      <strong className="detail-attachment-name">{attachment.name}</strong>
                      <small className="detail-attachment-meta">{meta}</small>
                    </span>
                  </>
                );

                if (!safeUrl) {
                  return (
                    <div className="detail-attachment detail-attachment-file" key={attachment.id}>
                      {content}
                    </div>
                  );
                }

                return (
                  <a
                    className={`detail-attachment ${
                      isImage ? 'detail-attachment-image' : 'detail-attachment-file'
                    }`}
                    href={viewUrl || safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    key={attachment.id}
                    title={`Buka ${attachment.name}`}
                  >
                    {content}
                  </a>
                );
              })}
            </div>
          </section>
        )}

        {request.alasanPrioritas && (
          <section className="detail-section">
            <h4>Alasan Prioritas</h4>
            <p className="detail-text">{request.alasanPrioritas}</p>
          </section>
        )}

        <section className="detail-section">
          <h4>Timeline</h4>
          <dl className="detail-grid">
            <dt>Mulai</dt>
            <dd>{formatDate(request.mulai)}</dd>
            <dt>Estimasi Selesai</dt>
            <dd>{formatDate(request.estimasiSelesai)}</dd>
            <dt>Durasi</dt>
            <dd>{request.durasiHari} hari</dd>
            <dt>Realisasi Mulai</dt>
            <dd>{formatDateTime(request.actualStart)}</dd>
            <dt>{request.status === STATUS.REVISI ? 'Selesai (sebelum revisi)' : 'Selesai'}</dt>
            <dd>{formatDateTime(request.doneAt)}</dd>
          </dl>

          {request.jadwalAsli &&
            (request.jadwalAsli.mulai !== request.mulai ||
              request.jadwalAsli.estimasiSelesai !== request.estimasiSelesai) && (
              <p className="detail-note">
                Jadwal asli sebelum tergeser:{' '}
                <strong>
                  {formatDateRange(request.jadwalAsli.mulai, request.jadwalAsli.estimasiSelesai)}
                </strong>
              </p>
            )}

          {request.alasanTergeser && (
            <p className="detail-note">
              Keterangan jadwal: <strong>{request.alasanTergeser}</strong>
            </p>
          )}
        </section>

        <section className="detail-section">
          <div className="detail-section-head">
            <h4>Agenda per Tanggal (Roadmap)</h4>
            <span className="hint">
              {progress.total > 0
                ? `${progress.completed} dari ${progress.total} task Selesai · ${progress.percent}%`
                : 'Belum ada agenda'}
            </span>
          </div>

          <div className="progress-track" aria-hidden="true" style={{ marginBottom: '16px' }}>
            <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
          </div>

          {request.roadmap.length === 0 ? (
            <p className="hint">Belum ada rincian kegiatan per tanggal.</p>
          ) : (
            <ol className="detail-roadmap">
              {request.roadmap.map((step, index) => (
                <li key={step.id} className={`detail-roadmap-item status-${step.status}`}>
                  <span className="detail-step-marker" aria-hidden="true">
                    {index + 1}
                  </span>

                  <div className="detail-step-body">
                    <div className="detail-step-head">
                      <strong>{step.judul || `Langkah ${index + 1}`}</strong>
                      <span className={`step-status step-status-${step.status}`}>
                        {STEP_STATUS_LABEL[step.status] ?? 'Belum'}
                      </span>
                    </div>
                    {step.deskripsi && <p className="detail-step-desc">{step.deskripsi}</p>}
                    <span className="detail-step-date">
                      📅 {formatDateRange(step.mulai, step.selesai)} · {step.durasiHari} hari
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="detail-section">
          <h4>Riwayat Jadwal</h4>
          {request.riwayatJadwal.length === 0 ? (
            <p className="hint">Belum ada perubahan jadwal.</p>
          ) : (
            <ul className="history-list">
              {[...request.riwayatJadwal].reverse().map((entry, index) => (
                <li key={`${entry.at ?? 'history'}-${index}`}>
                  <div className="history-head">
                    <strong>{HISTORY_LABEL[entry.tipe] ?? entry.tipe}</strong>
                    <span className="hint">{formatDateTime(entry.at)}</span>
                  </div>
                  {/* HistoryDates subcomponent inline */}
                  {(entry.dari || entry.ke) && (
                    <span className="history-dates">
                      {entry.dari ? formatDateRange(entry.dari.mulai, entry.dari.estimasiSelesai) : '—'}
                      <span className="shift-arrow">→</span>
                      {entry.ke ? formatDateRange(entry.ke.mulai, entry.ke.estimasiSelesai) : '—'}
                    </span>
                  )}
                  {entry.alasan && <p className="detail-step-desc">{entry.alasan}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

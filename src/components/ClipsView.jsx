import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Heart, Info, Play, Plus, Send, Youtube } from 'lucide-react';
import { api } from '../lib/api.js';

const FILTERS = [
  { id: '', label: 'Todos' },
  { id: 'movie', label: 'Películas' },
  { id: 'tv', label: 'Series' },
  { id: 'cdrama', label: 'Mini C-Dramas' },
];

function itemKey(item) {
  return `${item?.media || 'movie'}:${item?.tmdb_id || item?.id || ''}`;
}

export default function ClipsView({
  library,
  onOpenTitle,
  onPlayTitle,
  onLibraryChange,
}) {
  const [mediaFilter, setMediaFilter] = useState('');
  const [clips, setClips] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [activeKey, setActiveKey] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [wlOverrides, setWlOverrides] = useState({});
  const [likeOverrides, setLikeOverrides] = useState({});
  const [busyKeys, setBusyKeys] = useState({});

  const watchlistKeys = useMemo(
    () => new Set((library?.watchlist || []).map(itemKey)),
    [library?.watchlist]
  );

  const likeKeys = useMemo(
    () => new Set((library?.likes || []).map(itemKey)),
    [library?.likes]
  );

  useEffect(() => {
    setWlOverrides({});
    setLikeOverrides({});
  }, [library]);

  const fetchPage = useCallback(async (targetPage, targetMedia, append) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await api.clips(targetPage, targetMedia);
      setConfigured(res?.tmdb_configured !== false);
      setPage(Number(res?.page || targetPage));
      setTotalPages(Number(res?.total_pages || 1));
      const next = Array.isArray(res?.clips) ? res.clips : [];
      setClips((prev) => {
        if (!append) return next;
        const seen = new Set(prev.map(itemKey));
        return [...prev, ...next.filter((c) => !seen.has(itemKey(c)))];
      });
    } catch {
      if (!append) setClips([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    setActiveKey('');
    fetchPage(1, mediaFilter, false);
  }, [mediaFilter, fetchPage]);

  const buildPayload = (clip) => ({
    media: clip.media,
    tmdb_id: clip.tmdb_id || clip.id,
    title: clip.title,
    poster_path: clip.poster_path,
    backdrop_path: clip.backdrop_path,
    year: clip.year,
    vote_average: clip.vote_average,
  });

  const handleToggleWatchlist = async (clip) => {
    const key = itemKey(clip);
    const busyId = `wl:${key}`;
    if (busyKeys[busyId]) return;
    setBusyKeys((prev) => ({ ...prev, [busyId]: true }));
    try {
      const res = await api.toggleWatchlist(buildPayload(clip));
      setWlOverrides((prev) => ({ ...prev, [key]: Boolean(res?.saved) }));
      onLibraryChange?.();
    } catch {
      /* noop */
    } finally {
      setBusyKeys((prev) => ({ ...prev, [busyId]: false }));
    }
  };

  const handleToggleLike = async (clip) => {
    const key = itemKey(clip);
    const busyId = `lk:${key}`;
    if (busyKeys[busyId] || typeof api.toggleLike !== 'function') return;
    setBusyKeys((prev) => ({ ...prev, [busyId]: true }));
    try {
      const res = await api.toggleLike(buildPayload(clip));
      const liked = Boolean(res?.saved ?? res?.liked);
      setLikeOverrides((prev) => ({ ...prev, [key]: liked }));
      onLibraryChange?.();
    } catch {
      /* noop */
    } finally {
      setBusyKeys((prev) => ({ ...prev, [busyId]: false }));
    }
  };

  const handleShare = async (clip) => {
    const key = itemKey(clip);
    const shareText = `${clip.title} — ${clip.trailer_name || 'Tráiler oficial'}`;
    const shareUrl = `https://www.youtube.com/watch?v=${clip.trailer_key}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: clip.title, text: shareText, url: shareUrl });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} · ${shareUrl}`);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(''), 2200);
      }
    } catch {
      /* noop */
    }
  };

  return (
    <div className="page-pad clips-page">
      <div className="page-header clips-header">
        <div>
          <h1 className="page-title">Clips y tráilers</h1>
          <p className="page-subtitle">
            Avances oficiales de películas, series y miniseries chinas. Toca para reproducir aquí mismo.
          </p>
        </div>

        <div className="filters-bar" style={{ marginBottom: 0 }}>
          {FILTERS.map((f) => (
            <button
              key={f.id || 'all'}
              type="button"
              className={`chip ${mediaFilter === f.id ? 'active' : ''}`}
              onClick={() => setMediaFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div style={{ padding: 72, display: 'flex', justifyContent: 'center' }}>
          <div className="spinner" />
        </div>
      ) : !configured ? (
        <div className="empty-state">
          Configura <code>TMDB_API_KEY</code> en <code>.env</code> para cargar los tráilers oficiales.
        </div>
      ) : clips.length === 0 ? (
        <div className="empty-state">
          No encontramos tráilers disponibles en esta categoría por ahora.
        </div>
      ) : (
        <>
          <div className="clips-feed">
            {clips.map((clip) => {
              const key = itemKey(clip);
              const isPlaying = activeKey === key;
              const inWatchlist = Object.prototype.hasOwnProperty.call(wlOverrides, key)
                ? wlOverrides[key]
                : watchlistKeys.has(key);
              const isLiked = Object.prototype.hasOwnProperty.call(likeOverrides, key)
                ? likeOverrides[key]
                : likeKeys.has(key);
              const mediaLabel = mediaFilter === 'cdrama'
                ? 'Mini C-Drama'
                : clip.media === 'tv'
                ? 'Serie'
                : 'Película';
              const tagText = clip.badge || `${clip.trailer_type || 'Tráiler'}${clip.trailer_lang ? ` · ${clip.trailer_lang}` : ''}`;

              return (
                <article key={key} className="clip-card">
                  <div className="clip-stage">
                    {isPlaying ? (
                      <>
                        <iframe
                          className="clip-iframe"
                          src={`https://www.youtube-nocookie.com/embed/${clip.trailer_key}?autoplay=1&rel=0&modestbranding=1`}
                          title={`Tráiler de ${clip.title}`}
                          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                          allowFullScreen
                        />
                        <button
                          type="button"
                          className="detail-trailer-back"
                          onClick={() => setActiveKey('')}
                        >
                          Cerrar tráiler
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="clip-preview-btn"
                        onClick={() => setActiveKey(key)}
                        aria-label={`Reproducir tráiler de ${clip.title}`}
                      >
                        <img
                          src={clip.thumbnail || clip.backdrop_path || clip.poster_path}
                          alt={clip.title}
                          loading="lazy"
                        />
                        <div className="clip-stage-scrim" />
                        <span className="clip-tag">{tagText}</span>
                        <span className="clip-play-circle">
                          <Play size={26} fill="currentColor" style={{ marginLeft: 3 }} />
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="clip-body">
                    <div className="clip-head">
                      {clip.poster_path && (
                        <button
                          type="button"
                          className="clip-poster-btn"
                          onClick={() => onOpenTitle?.(clip)}
                          aria-label={`Ver ficha de ${clip.title}`}
                        >
                          <img src={clip.poster_path} alt="" loading="lazy" />
                        </button>
                      )}
                      <div className="clip-info">
                        <div className="clip-kicker">
                          <span>{mediaLabel}</span>
                          {clip.year && <span>· {clip.year}</span>}
                          {clip.vote_average > 0 && <span>· ★ {clip.vote_average.toFixed(1)}</span>}
                        </div>
                        <h2 className="clip-title">{clip.title}</h2>
                        {clip.trailer_name && (
                          <div className="clip-trailer-name">{clip.trailer_name}</div>
                        )}
                      </div>
                    </div>

                    {clip.overview && <p className="clip-overview">{clip.overview}</p>}

                    <div className="clip-actions">
                      <button
                        type="button"
                        className="btn btn-hero-play btn-sm"
                        onClick={() => onPlayTitle?.(clip)}
                      >
                        <Play size={15} fill="currentColor" />
                        Ver ahora
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenTitle?.(clip)}
                      >
                        <Info size={15} />
                        Detalles
                      </button>

                      <button
                        type="button"
                        className={`clip-icon-action ${inWatchlist ? 'active' : ''}`}
                        aria-pressed={inWatchlist}
                        onClick={() => handleToggleWatchlist(clip)}
                        aria-label={inWatchlist ? 'Quitar de Mi lista' : 'Agregar a Mi lista'}
                      >
                        {inWatchlist ? <Check size={19} /> : <Plus size={19} />}
                      </button>

                      <button
                        type="button"
                        className={`clip-icon-action is-like ${isLiked ? 'active' : ''}`}
                        aria-pressed={isLiked}
                        onClick={() => handleToggleLike(clip)}
                        aria-label={isLiked ? 'Quitar Me gusta' : 'Dar Me gusta'}
                      >
                        <Heart size={19} fill={isLiked ? 'currentColor' : 'none'} />
                      </button>

                      <button
                        type="button"
                        className="clip-icon-action"
                        onClick={() => handleShare(clip)}
                        aria-label={`Compartir tráiler de ${clip.title}`}
                      >
                        {copiedKey === key ? <Check size={18} /> : <Send size={18} />}
                      </button>

                      <a
                        className="clip-icon-action"
                        href={`https://www.youtube.com/watch?v=${clip.trailer_key}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Abrir tráiler de ${clip.title} en YouTube`}
                      >
                        <Youtube size={19} />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {page < totalPages && (
            <div className="pagination">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loadingMore}
                onClick={() => fetchPage(page + 1, mediaFilter, true)}
              >
                {loadingMore ? 'Cargando tráilers…' : 'Cargar más tráilers'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}


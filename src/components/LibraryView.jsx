import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  ChevronRight,
  Clock,
  Heart,
  Pencil,
  Play,
  Plus,
  Settings,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import PosterCard from './PosterCard.jsx';

const AVATAR_STORAGE_KEY = 'alden_profile_avatar_v1';
const BANNER_STORAGE_KEY = 'alden_profile_banner_v1';
const BRAND_MARK_PRIMARY = '/alden-mark.png';
const BRAND_MARK_FALLBACK = '/alden-mark.svg';
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function readStoredValue(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function saveStoredValue(key, value) {
  try {
    if (value) {
      localStorage.setItem(key, value);
    } else {
      localStorage.removeItem(key);
    }
    return true;
  } catch {
    return false;
  }
}

function sanitizeAvatarUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return value;
    }
  } catch {
    /* noop */
  }
  return '';
}

function sanitizeColor(raw) {
  const value = String(raw || '').trim();
  return HEX_COLOR_RE.test(value) ? value : '#e50914';
}

function getContrastText(hex) {
  const raw = hex.slice(1);
  const full =
    raw.length === 3 || raw.length === 4
      ? raw
          .slice(0, 3)
          .split('')
          .map((c) => c + c)
          .join('')
      : raw.slice(0, 6);
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 160 ? '#111113' : '#ffffff';
}

function compressImageToDataUrl(file, targetW, targetH, quality, onDone, onError) {
  if (!file || !file.type?.startsWith('image/')) {
    onError?.('Selecciona un archivo de imagen válido.');
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => onError?.('No se pudo leer la imagen.');
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => onError?.('No se pudo procesar la imagen.');
    img.onload = () => {
      if (!img.width || !img.height) {
        onError?.('La imagen no tiene dimensiones válidas.');
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        onError?.('El navegador no pudo comprimir la imagen.');
        return;
      }

      const imgRatio = img.width / img.height;
      const targetRatio = targetW / targetH;
      let sx = 0;
      let sy = 0;
      let sw = img.width;
      let sh = img.height;

      if (imgRatio > targetRatio) {
        sw = img.height * targetRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / targetRatio;
        sy = (img.height - sh) / 2;
      }

      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
      onDone(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = typeof reader.result === 'string' ? reader.result : '';
  };
  reader.readAsDataURL(file);
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function LibraryView({
  library,
  profile,
  onOpenTitle,
  onClearHistory,
  onNavigate,
}) {
  const history = Array.isArray(library?.history) ? library.history : [];
  const likes = Array.isArray(library?.likes) ? library.likes : [];
  const watchlist = Array.isArray(library?.watchlist) ? library.watchlist : [];

  const displayName = String(profile?.display_name || '').trim() || 'Alden';
  const bio = String(profile?.bio || '').trim();
  const remoteAvatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const avatarColor = sanitizeColor(profile?.avatar_color);
  const initialColor = getContrastText(avatarColor);
  const initial = Array.from(displayName)[0]?.toUpperCase() || 'A';

  const avatarInputRef = useRef(null);
  const bannerInputRef = useRef(null);
  const clearTimerRef = useRef(null);
  const noticeTimerRef = useRef(null);

  const [brandMark, setBrandMark] = useState(BRAND_MARK_PRIMARY);
  const [localAvatarUrl, setLocalAvatarUrl] = useState(() => readStoredValue(AVATAR_STORAGE_KEY));
  const [localAvatarFailed, setLocalAvatarFailed] = useState(false);
  const [remoteAvatarFailed, setRemoteAvatarFailed] = useState(false);
  const [bannerUrl, setBannerUrl] = useState(() => readStoredValue(BANNER_STORAGE_KEY));
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState({
    history: false,
    likes: false,
    watchlist: false,
  });

  useEffect(() => {
    document.body.classList.add('is-profile-view');
    return () => {
      document.body.classList.remove('is-profile-view');
      clearTimeout(clearTimerRef.current);
      clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setLocalAvatarFailed(false);
  }, [localAvatarUrl]);

  useEffect(() => {
    setRemoteAvatarFailed(false);
  }, [remoteAvatarUrl]);

  useEffect(() => {
    if (history.length === 0 && confirmingClear) {
      clearTimeout(clearTimerRef.current);
      setConfirmingClear(false);
    }
  }, [history.length, confirmingClear]);

  const showNotice = (message) => {
    clearTimeout(noticeTimerRef.current);
    setNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      setNotice('');
    }, 3500);
  };

  const handleBrandMarkError = () => {
    setBrandMark((prev) => (prev === BRAND_MARK_FALLBACK ? prev : BRAND_MARK_FALLBACK));
  };

  const activeAvatarSrc =
    localAvatarUrl && !localAvatarFailed
      ? localAvatarUrl
      : remoteAvatarUrl && !remoteAvatarFailed
        ? remoteAvatarUrl
        : '';

  const handleActiveAvatarError = () => {
    if (localAvatarUrl && !localAvatarFailed) {
      setLocalAvatarFailed(true);
    } else if (remoteAvatarUrl && !remoteAvatarFailed) {
      setRemoteAvatarFailed(true);
    }
  };

  const toggleExpand = (key) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      compressImageToDataUrl(
        file,
        256,
        256,
        0.85,
        (compressed) => {
          setLocalAvatarUrl(compressed);
          setLocalAvatarFailed(false);
          const persisted = saveStoredValue(AVATAR_STORAGE_KEY, compressed);
          if (!persisted) {
            showNotice('Foto aplicada en esta sesión (sin espacio en el almacenamiento local).');
          }
        },
        showNotice
      );
    }
    e.target.value = '';
  };

  const handleBannerChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      compressImageToDataUrl(
        file,
        960,
        480,
        0.82,
        (compressed) => {
          setBannerUrl(compressed);
          const persisted = saveStoredValue(BANNER_STORAGE_KEY, compressed);
          if (!persisted) {
            showNotice('Portada aplicada en esta sesión (sin espacio en el almacenamiento local).');
          }
        },
        showNotice
      );
    }
    e.target.value = '';
  };

  const handleResetAvatar = (e) => {
    e.stopPropagation();
    setLocalAvatarUrl('');
    setLocalAvatarFailed(false);
    saveStoredValue(AVATAR_STORAGE_KEY, '');
  };

  const handleResetBanner = (e) => {
    e.stopPropagation();
    setBannerUrl('');
    saveStoredValue(BANNER_STORAGE_KEY, '');
  };

  const handleRequestClearHistory = () => {
    clearTimeout(clearTimerRef.current);
    setConfirmingClear(true);
    clearTimerRef.current = setTimeout(() => {
      setConfirmingClear(false);
    }, 4500);
  };

  const handleCancelClearHistory = () => {
    clearTimeout(clearTimerRef.current);
    setConfirmingClear(false);
  };

  const handleConfirmClearHistory = () => {
    clearTimeout(clearTimerRef.current);
    setConfirmingClear(false);
    onClearHistory?.();
  };
  return (
    <div className="profile-v3-page">
      {/* Portada (banner) estilo TikTok */}
      <div className={`profile-v3-banner ${bannerUrl ? 'has-custom' : ''}`}>
        {bannerUrl ? (
          <img
            src={bannerUrl}
            alt="Portada del perfil"
            className="profile-v3-banner-img"
            decoding="async"
            onError={() => {
              setBannerUrl('');
              saveStoredValue(BANNER_STORAGE_KEY, '');
            }}
          />
        ) : (
          <div className="profile-v3-banner-lights" aria-hidden="true" />
        )}
        <div className="profile-v3-banner-scrim" aria-hidden="true" />

        <div className="profile-v3-topbar">
          <div className="profile-v3-banner-controls">
            <div className="profile-v3-circle-btn profile-v3-edit-wrap" title="Cambiar portada">
              <Pencil size={18} aria-hidden="true" />
              <input
                ref={bannerInputRef}
                type="file"
                accept="image/*"
                onChange={handleBannerChange}
                aria-label="Cambiar portada del perfil"
                className="profile-v3-file-overlay"
              />
            </div>

            {bannerUrl && (
              <button
                type="button"
                className="profile-v3-circle-btn is-mini"
                onClick={handleResetBanner}
                aria-label="Quitar portada"
                title="Volver a la portada de Alden"
              >
                <X size={15} />
              </button>
            )}
          </div>

          {onNavigate && (
            <div className="profile-v3-top-actions">
              <button
                type="button"
                className="profile-v3-circle-btn"
                onClick={() => onNavigate('live')}
                aria-label="Ir a TV en vivo"
                title="TV en vivo"
              >
                <Tv size={19} />
              </button>
              <button
                type="button"
                className="profile-v3-circle-btn"
                onClick={() => onNavigate('settings')}
                aria-label="Abrir ajustes"
                title="Ajustes y motor de streams"
              >
                <Settings size={19} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Contenido principal */}
      <div className="profile-v3-body">
        {/* Cabecera: identidad sincronizada a la izquierda y foto/avatar a la derecha */}
        <header className="profile-v3-hero">
          <div className="profile-v3-identity" style={{ minWidth: 0 }}>
            <div className="profile-v3-brand-row">
              <img
                src={brandMark}
                alt=""
                className="profile-v3-brand-mark"
                onError={handleBrandMarkError}
              />
              <h1
                className="profile-v3-name"
                style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}
              >
                {displayName}
              </h1>
            </div>

            {bio && (
              <p
                className="profile-v3-bio"
                style={{
                  margin: '6px 0 10px',
                  fontSize: '0.88rem',
                  lineHeight: 1.4,
                  color: 'var(--ink-secondary)',
                  maxWidth: 420,
                  overflowWrap: 'anywhere',
                }}
              >
                {bio}
              </p>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: bio ? 2 : 6 }}>
              <button
                type="button"
                className="profile-v3-change-pill"
                onClick={() => avatarInputRef.current?.click()}
              >
                Cambiar foto
              </button>

              {onNavigate && (
                <button
                  type="button"
                  className="profile-v3-change-pill"
                  onClick={() => onNavigate('settings')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Pencil size={13} aria-hidden="true" />
                  <span>Editar perfil</span>
                </button>
              )}
            </div>

            {notice && (
              <div
                role="status"
                style={{
                  marginTop: 8,
                  fontSize: '0.8rem',
                  color: 'var(--accent-bright)',
                }}
              >
                {notice}
              </div>
            )}
          </div>

          <div className="profile-v3-avatar-wrap">
            <span className="profile-v3-plus-bubble" aria-hidden="true">
              <Plus size={16} strokeWidth={2.3} />
            </span>

            <div
              className="profile-v3-avatar-ring"
              aria-hidden="true"
              style={
                activeAvatarSrc
                  ? undefined
                  : {
                      backgroundColor: avatarColor,
                      color: initialColor,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }
              }
            >
              {activeAvatarSrc ? (
                <img
                  src={activeAvatarSrc}
                  alt="Foto de perfil"
                  className="is-photo"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={handleActiveAvatarError}
                />
              ) : (
                <span
                  style={{
                    fontSize: '2.15rem',
                    fontWeight: 700,
                    lineHeight: 1,
                    letterSpacing: '-0.02em',
                    userSelect: 'none',
                  }}
                >
                  {initial}
                </span>
              )}
            </div>

            <span className="profile-v3-camera-badge" aria-hidden="true">
              <Camera size={13} />
            </span>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              aria-label="Cambiar foto de perfil"
              className="profile-v3-avatar-input"
            />

            {localAvatarUrl && (
              <button
                type="button"
                className="profile-v3-avatar-reset"
                onClick={handleResetAvatar}
                aria-label="Quitar foto local"
                title="Usar avatar guardado en tu perfil"
              >
                <X size={11} />
              </button>
            )}
          </div>
        </header>

        {/* Contadores en una sola barra con divisores verticales */}
        <div className="profile-v3-stats-row">
          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Clock size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{history.length}</span>
            </div>
            <div className="profile-v3-stat-label">Viendo</div>
          </div>

          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Heart size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{likes.length}</span>
            </div>
            <div className="profile-v3-stat-label">Me gusta</div>
          </div>

          <div className="profile-v3-stat-item">
            <div className="profile-v3-stat-top">
              <Bookmark size={17} className="profile-v3-stat-icon" aria-hidden="true" />
              <span className="profile-v3-stat-num">{watchlist.length}</span>
            </div>
            <div className="profile-v3-stat-label">En mi lista</div>
          </div>
        </div>

        {/* Continuar viendo */}
        <section className="profile-v3-section">
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">Continuar viendo</h2>

            <div className="profile-v3-section-actions">
              {history.length > 2 && (
                <button
                  type="button"
                  className="profile-v3-link-btn"
                  aria-expanded={expanded.history}
                  onClick={() => toggleExpand('history')}
                >
                  <span>{expanded.history ? 'Ver menos' : 'Ver todo'}</span>
                  <ChevronRight
                    size={15}
                    style={{
                      transform: expanded.history ? 'rotate(90deg)' : 'none',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>
              )}

              {history.length > 0 && onClearHistory && (
                confirmingClear ? (
                  <div
                    role="group"
                    aria-label="Confirmar borrado del historial"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <button
                      type="button"
                      className="profile-v3-clear-pill"
                      onClick={handleConfirmClearHistory}
                      style={{
                        background: 'rgba(229, 9, 20, 0.22)',
                        borderColor: 'rgba(229, 9, 20, 0.65)',
                        color: '#fff',
                      }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Confirmar</span>
                    </button>
                    <button
                      type="button"
                      className="profile-v3-clear-pill"
                      onClick={handleCancelClearHistory}
                    >
                      <span>Cancelar</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="profile-v3-clear-pill"
                    onClick={handleRequestClearHistory}
                    title="Borrar historial"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Borrar historial</span>
                  </button>
                )
              )}
            </div>
          </div>

          {history.length === 0 ? (
            <div className="empty-state profile-empty">
              <p style={{ margin: 0 }}>
                Aún no has empezado ningún título. Lo que vayas viendo aparecerá aquí para retomarlo donde te quedaste.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() => onNavigate('home')}
                >
                  Explorar catálogo
                </button>
              )}
            </div>
          ) : (
            <div className={expanded.history ? 'profile-v3-history-grid' : 'profile-v3-history-row'}>
              {history.map((item) => {
                const pct =
                  item.duration > 0
                    ? Math.min(100, Math.max(0, Math.round((item.position / item.duration) * 100)))
                    : 0;
                const thumb = item.backdrop_path || item.poster_path || '';
                const timeLabel = item.position > 0 ? formatTime(item.position) : '';
                const hasSeason =
                  item.media === 'tv' &&
                  item.season !== undefined &&
                  item.season !== null &&
                  item.season !== '';
                const sn = Number(item.season ?? 0);
                const ep = Number(item.episode || 1);
                const isFinished = pct >= 92;
                const sub = hasSeason
                  ? `${sn === 0 ? `ESP E${ep}` : `T${sn}:E${ep}`}${isFinished ? ' · Visto' : timeLabel ? ` · ${timeLabel}` : ''}`
                  : isFinished
                    ? 'Visto'
                    : timeLabel
                      ? `Te quedaste en ${timeLabel}`
                      : pct > 0
                        ? `${pct}% visto`
                        : 'Continuar viendo';
                const progressWidth = pct > 0 ? Math.max(pct, 4) : item.position > 0 ? 4 : 0;

                return (
                  <button
                    key={`${item.media}-${item.tmdb_id ?? item.id}-${item.season ?? 0}-${item.episode ?? 0}`}
                    type="button"
                    className="profile-v3-history-card"
                    aria-label={`${item.title || 'Título'} — ${sub}`}
                    onClick={() => onOpenTitle?.(item)}
                  >
                    <div className="profile-v3-history-thumb">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={item.title || ''}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="profile-history-fallback">
                          {item.title || 'Sin portada'}
                        </div>
                      )}
                      <div className="profile-v3-history-scrim" />
                      <span className="profile-v3-play-circle" aria-hidden="true">
                        <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
                      </span>
                      <div className="profile-v3-progress-track">
                        <span style={{ width: `${progressWidth}%` }} />
                      </div>
                    </div>

                    <div className="profile-v3-history-meta">
                      <div className="profile-v3-history-title">{item.title}</div>
                      <div className="profile-v3-history-sub">{sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Me gusta */}
        <section className="profile-v3-section">
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">
              <Heart size={18} aria-hidden="true" />
              <span>Me gusta</span>
              {likes.length > 0 && <span className="profile-v3-count-pill">{likes.length}</span>}
            </h2>

            {likes.length > 3 && (
              <button
                type="button"
                className="profile-v3-link-btn"
                aria-expanded={expanded.likes}
                onClick={() => toggleExpand('likes')}
              >
                <span>{expanded.likes ? 'Ver menos' : 'Ver todo'}</span>
                <ChevronRight
                  size={15}
                  style={{
                    transform: expanded.likes ? 'rotate(90deg)' : 'none',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>
            )}
          </div>

          {likes.length === 0 ? (
            <div className="empty-state profile-empty">
              <p style={{ margin: 0 }}>
                Toca el botón de corazón (Me gusta) en cualquier película o serie para guardarla en tus favoritos.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() => onNavigate('home')}
                >
                  Explorar catálogo
                </button>
              )}
            </div>
          ) : (
            <div className={expanded.likes ? 'poster-grid' : 'row-scroll is-standard'}>
              {likes.map((item) => (
                <PosterCard
                  key={`like-${item.media}-${item.tmdb_id ?? item.id}`}
                  item={item}
                  compact
                  showTitle
                  showBrandMark
                  onOpen={onOpenTitle}
                />
              ))}
            </div>
          )}
        </section>

        {/* Mi lista */}
        <section className="profile-v3-section" style={{ marginBottom: 40 }}>
          <div className="profile-v3-section-head">
            <h2 className="profile-v3-section-title">
              <Bookmark size={18} aria-hidden="true" />
              <span>Mi lista</span>
              {watchlist.length > 0 && (
                <span className="profile-v3-count-pill">{watchlist.length}</span>
              )}
            </h2>

            {watchlist.length > 3 && (
              <button
                type="button"
                className="profile-v3-link-btn"
                aria-expanded={expanded.watchlist}
                onClick={() => toggleExpand('watchlist')}
              >
                <span>{expanded.watchlist ? 'Ver menos' : 'Ver todo'}</span>
                <ChevronRight
                  size={15}
                  style={{
                    transform: expanded.watchlist ? 'rotate(90deg)' : 'none',
                    transition: 'transform 0.2s ease',
                  }}
                />
              </button>
            )}
          </div>

          {watchlist.length === 0 ? (
            <div className="empty-state profile-empty">
              <p style={{ margin: 0 }}>
                Usa el botón + Mi lista en cualquier ficha para guardar lo que quieras ver después.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() => onNavigate('home')}
                >
                  Explorar catálogo
                </button>
              )}
            </div>
          ) : (
            <div className={expanded.watchlist ? 'poster-grid' : 'row-scroll is-standard'}>
              {watchlist.map((item) => (
                <PosterCard
                  key={`wl-${item.media}-${item.tmdb_id ?? item.id}`}
                  item={item}
                  compact
                  showTitle
                  showBrandMark
                  onOpen={onOpenTitle}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

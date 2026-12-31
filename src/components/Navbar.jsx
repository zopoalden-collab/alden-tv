import React, { useEffect, useRef, useState } from 'react';

const PILL_ITEMS = [
  { id: 'new_popular', label: 'Nueva y popular' },
  { id: 'movie', label: 'Películas' },
];

const CATEGORY_ITEMS = [
  { id: 'home', label: 'Inicio' },
  { id: 'tv', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'asia', label: 'Asia' },
  { id: 'live', label: 'TV en vivo' },
];

const TAB_TITLES = {
  home: 'Inicio',
  movie: 'Películas',
  new_popular: 'Nueva y popular',
  tv: 'Series',
  anime: 'Anime',
  asia: 'Asia',
  live: 'TV en vivo',
  clips: 'Clips',
  search: 'Buscar',
  profile: 'Mi Alden',
  library: 'Mi Alden',
  settings: 'Ajustes',
};

const HIDE_PILLS_TABS = new Set(['clips', 'search', 'profile', 'library', 'settings']);
const CATEGORY_IDS = new Set(['tv', 'anime', 'asia', 'live']);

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

export default function Navbar({ activeTab, profile, onNavigate }) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const catTriggerRef = useRef(null);

  const displayName = String(profile?.display_name || '').trim() || 'Alden';
  const avatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const initial = Array.from(displayName)[0]?.toUpperCase() || 'A';
  const showAvatarImg = Boolean(avatarUrl) && !avatarFailed;
  const isProfileActive = activeTab === 'profile' || activeTab === 'library';

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY ?? window.pageYOffset ?? 0;
      setScrolled(y > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        catTriggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const currentTitle = TAB_TITLES[activeTab] || 'Alden';
  const showPills = !HIDE_PILLS_TABS.has(activeTab);
  const isCategoryActive = CATEGORY_IDS.has(activeTab);
  const categoryLabel = isCategoryActive ? currentTitle : 'Categorías';

  const handleSelect = (id) => {
    setMenuOpen(false);
    onNavigate?.(id);
  };

  return (
    <header
      className={`alden-nav ${scrolled ? 'scrolled' : ''} ${showPills ? 'has-pills' : 'is-compact'} ${menuOpen ? 'menu-open' : ''}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      {/* Izquierda: Logo A */}
      <div className="nav-top-row">
        <button
          type="button"
          className="nav-brand"
          onClick={() => handleSelect('home')}
          aria-label="Ir al inicio de Alden"
          style={{ minWidth: 0 }}
        >
          <img src="/alden-mark.svg" alt="Alden" />
          <span className="nav-brand-title">{currentTitle}</span>
        </button>
      </div>

      {/* Centro: Solo las 3 pestañas limpias */}
      {showPills && (
        <nav
          className="nav-pills"
          aria-label="Categorías principales"
          style={{ justifyContent: 'center' }}
        >
          {PILL_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelect(item.id)}
              >
                {item.label}
              </button>
            );
          })}

          <button
            ref={catTriggerRef}
            type="button"
            className={`nav-pill nav-cat-trigger ${isCategoryActive || menuOpen ? 'active' : ''}`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-controls="nav-categories-menu"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span>{categoryLabel}</span>
            <svg
              className={`nav-cat-caret ${menuOpen ? 'is-open' : ''}`}
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </nav>
      )}

      {/* Derecha: Foto de perfil transparente (sin fondo ni borde rojo) */}
      <button
        type="button"
        className={`nav-profile-btn ${isProfileActive ? 'active' : ''}`}
        onClick={() => handleSelect('profile')}
        aria-label={`Abrir perfil de ${displayName}`}
        aria-current={isProfileActive ? 'page' : undefined}
        title={displayName}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          width: 34,
          height: 34,
          padding: 0,
          borderRadius: '50%',
          border: 'none',
          background: 'transparent',
          color: '#ffffff',
          cursor: 'pointer',
          boxShadow: 'none',
        }}
      >
        <span
          className="nav-profile-avatar"
          aria-hidden="true"
          style={{
            width: 30,
            height: 30,
            borderRadius: '50%',
            overflow: 'hidden',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            backgroundColor: showAvatarImg ? 'transparent' : 'rgba(255, 255, 255, 0.14)',
            backdropFilter: showAvatarImg ? 'none' : 'blur(8px)',
            WebkitBackdropFilter: showAvatarImg ? 'none' : 'blur(8px)',
            color: '#ffffff',
            fontSize: '0.84rem',
            fontWeight: 700,
            lineHeight: 1,
            border: isProfileActive
              ? '1.5px solid rgba(255, 255, 255, 0.85)'
              : '1px solid rgba(255, 255, 255, 0.25)',
          }}
        >
          {showAvatarImg ? (
            <img
              className="nav-profile-img"
              src={avatarUrl}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          ) : (
            <span className="nav-profile-initial">{initial}</span>
          )}
        </span>
      </button>

      {menuOpen && showPills && (
        <>
          <div
            className="nav-cat-backdrop"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            id="nav-categories-menu"
            className="nav-cat-menu"
            role="menu"
            aria-label="Más categorías"
          >
            {CATEGORY_ITEMS.map((cat) => {
              const isActive = activeTab === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="menuitem"
                  className={`nav-cat-item ${isActive ? 'active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelect(cat.id)}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </header>
  );
}


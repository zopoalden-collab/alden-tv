import React, { useEffect, useRef, useState } from 'react';

const MAIN_PILLS = [
  { id: 'home', label: 'Inicio' },
  { id: 'new_popular', label: 'Nueva y popular' },
  { id: 'movie', label: 'Películas' },
];

const CATEGORY_ITEMS = [
  { id: 'tv', label: 'Series' },
  { id: 'anime', label: 'Anime' },
  { id: 'asia', label: 'Asia' },
  { id: 'live', label: 'TV en vivo' },
  { id: 'clips', label: 'Clips' },
  { id: 'settings', label: 'Ajustes' },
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

const CATEGORY_IDS = new Set(['tv', 'anime', 'asia', 'live', 'clips', 'settings']);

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
  const [menuPos, setMenuPos] = useState(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const headerRef = useRef(null);
  const catTriggerRef = useRef(null);
  const menuRef = useRef(null);

  const displayName = String(profile?.display_name || '').trim() || 'Alden';
  const avatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const initial = Array.from(displayName)[0]?.toUpperCase() || 'A';
  const showAvatarImg = Boolean(avatarUrl) && !avatarFailed;
  const isProfileActive = activeTab === 'profile' || activeTab === 'library';
  const isCategoryActive = CATEGORY_IDS.has(activeTab);
  const currentTitle = TAB_TITLES[activeTab] || 'Alden';
  const categoryLabel = isCategoryActive ? currentTitle : 'Categorías';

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

    const firstItem =
      menuRef.current?.querySelector('.nav-cat-item.active') ||
      menuRef.current?.querySelector('.nav-cat-item');
    firstItem?.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        catTriggerRef.current?.focus();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(
          menuRef.current?.querySelectorAll('.nav-cat-item') || []
        );
        if (!items.length) return;
        e.preventDefault();
        const currentIndex = items.indexOf(document.activeElement);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + delta + items.length) % items.length;
        items[nextIndex].focus();
      }
    };

    const onResize = () => setMenuOpen(false);

    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen]);

  const handleSelect = (id) => {
    setMenuOpen(false);
    onNavigate?.(id);
  };

  const toggleCategories = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }

    const triggerRect = catTriggerRef.current?.getBoundingClientRect();
    const headerRect = headerRef.current?.getBoundingClientRect();
    if (triggerRect && headerRect) {
      const estimatedWidth = 220;
      const rawLeft = triggerRect.left - headerRect.left;
      const clampedLeft = Math.max(
        16,
        Math.min(rawLeft, headerRect.width - estimatedWidth - 16)
      );
      setMenuPos({
        left: clampedLeft,
        top: triggerRect.bottom - headerRect.top + 8,
      });
    } else {
      setMenuPos(null);
    }

    setMenuOpen(true);
  };

  return (
    <header
      ref={headerRef}
      className={`alden-nav nav-tv-style has-pills ${scrolled ? 'scrolled' : ''} ${menuOpen ? 'menu-open' : ''}`}
    >
      {/* Izquierda: Avatar del perfil */}
      <div className="nav-left">
        <button
          type="button"
          className={`nav-profile-btn ${isProfileActive ? 'active' : ''}`}
          onClick={() => handleSelect('profile')}
          aria-label={`Abrir perfil de ${displayName}`}
          aria-current={isProfileActive ? 'page' : undefined}
          title={displayName}
        >
          <span className="nav-profile-avatar" aria-hidden="true">
            {showAvatarImg ? (
              <img
                className="nav-profile-img"
                src={avatarUrl}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span className="nav-profile-initial">{initial}</span>
            )}
          </span>
        </button>
      </div>

      {/* Centro: Lupa + pestañas principales + Categorías + Mi Alden */}
      <nav className="nav-pills" aria-label="Navegación principal">
        <button
          type="button"
          className={`nav-pill nav-search-btn ${activeTab === 'search' ? 'active' : ''}`}
          onClick={() => handleSelect('search')}
          aria-label="Buscar"
          aria-current={activeTab === 'search' ? 'page' : undefined}
          title="Buscar"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.2" y2="16.2" />
          </svg>
        </button>

        {MAIN_PILLS.map((item) => {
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
          onClick={toggleCategories}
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

        <button
          type="button"
          className={`nav-pill ${isProfileActive ? 'active' : ''}`}
          aria-current={isProfileActive ? 'page' : undefined}
          onClick={() => handleSelect('profile')}
        >
          Mi Alden
        </button>
      </nav>

      {/* Derecha: Logo A */}
      <div className="nav-right">
        <button
          type="button"
          className="nav-brand"
          onClick={() => handleSelect('home')}
          aria-label="Ir al inicio de Alden"
        >
          <img src="/alden-mark.svg" alt="Alden" />
        </button>
      </div>

      {menuOpen && (
        <>
          <div
            className="nav-cat-backdrop"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={menuRef}
            id="nav-categories-menu"
            className="nav-cat-menu"
            role="menu"
            aria-label="Más categorías"
            style={
              menuPos
                ? { left: `${menuPos.left}px`, top: `${menuPos.top}px`, right: 'auto' }
                : undefined
            }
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

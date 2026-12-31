import React, { useState } from 'react';
import {
  Bookmark,
  Clapperboard,
  Film,
  Flame,
  Home,
  Search,
  Settings,
  Sparkles,
  Tv,
  Radio,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'search', label: 'Buscar', icon: Search },
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'new_popular', label: 'Popular', icon: Flame },
  { id: 'movie', label: 'Películas', icon: Film },
  { id: 'tv', label: 'Series', icon: Tv },
  { id: 'anime', label: 'Anime', icon: Sparkles },
  { id: 'asia', label: 'Asia', icon: Clapperboard },
  { id: 'live', label: 'TV en vivo', icon: Radio, badge: 'LIVE' },
  { id: 'library', label: 'Mi Lista', icon: Bookmark },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

function sanitizeAvatarUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return value;
  } catch {
    /* noop */
  }
  return '';
}

export default function TvSidebar({ activeTab, profile, onNavigate }) {
  const [expanded, setExpanded] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const normalizedTab = activeTab === 'profile' ? 'library' : activeTab;
  const displayName = String(profile?.display_name || '').trim() || 'Alden TV';
  const avatarUrl = sanitizeAvatarUrl(profile?.avatar_url);
  const initial = Array.from(displayName)[0]?.toUpperCase() || 'A';

  return (
    <aside
      id="tv-rail"
      className={`tv-rail ${expanded ? 'is-expanded' : ''}`}
      aria-label="Menú principal de Alden TV"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocusCapture={() => setExpanded(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setExpanded(false);
        }
      }}
    >
      <div className="tv-rail-brand">
        <img src="/alden-mark.svg" alt="Alden TV" className="tv-rail-logo" />
        <div className="tv-rail-wordmark">
          <span className="tv-rail-name">ALDEN</span>
          <span className="tv-rail-badge">TV</span>
        </div>
      </div>

      <nav className="tv-rail-nav">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = normalizedTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`tv-rail-item ${isActive ? 'active' : ''} ${item.id === 'live' ? 'is-live' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onNavigate?.(item.id)}
              title={item.label}
            >
              <span className="tv-rail-indicator" aria-hidden="true" />
              <span className="tv-rail-icon" aria-hidden="true">
                <Icon size={22} strokeWidth={isActive ? 2.4 : 1.9} />
              </span>
              <span className="tv-rail-label">{item.label}</span>
              {item.badge && <span className="tv-rail-live-tag">{item.badge}</span>}
            </button>
          );
        })}
      </nav>

      <div className="tv-rail-footer">
        <button
          type="button"
          className="tv-rail-profile"
          onClick={() => onNavigate?.('library')}
          aria-label={`Perfil de ${displayName}`}
        >
          <span className="tv-rail-avatar" aria-hidden="true">
            {avatarUrl && !avatarFailed ? (
              <img src={avatarUrl} alt="" onError={() => setAvatarFailed(true)} />
            ) : (
              initial
            )}
          </span>
          <span className="tv-rail-profile-meta">
            <span className="tv-rail-profile-name">{displayName}</span>
            <span className="tv-rail-profile-sub">Modo Televisión</span>
          </span>
        </button>
      </div>
    </aside>
  );
}

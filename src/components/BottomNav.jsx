import React from 'react';
import { Clapperboard, Home, Search } from 'lucide-react';

const HOME_TABS = new Set(['home', 'movie', 'tv', 'new_popular', 'anime', 'asia']);
const PROFILE_TABS = new Set(['profile', 'library', 'settings', 'live']);

export default function BottomNav({ activeTab, onNavigate }) {
  const current = HOME_TABS.has(activeTab)
    ? 'home'
    : activeTab === 'clips'
      ? 'clips'
      : activeTab === 'search'
        ? 'search'
        : PROFILE_TABS.has(activeTab)
          ? 'profile'
          : 'home';

  const items = [
    { id: 'home', label: 'Inicio', kind: 'home' },
    { id: 'clips', label: 'Clips', kind: 'clips' },
    { id: 'search', label: 'Buscar', kind: 'search' },
    { id: 'profile', label: 'Mi Alden', kind: 'profile' },
  ];

  return (
    <nav className="alden-bottom-nav" aria-label="Navegación principal inferior">
      <div className="bottom-nav-pill">
        {items.map((item) => {
          const isActive = current === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`bottom-nav-item ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onNavigate?.(item.id)}
            >
              {item.kind === 'home' && (
                <Home size={22} strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
              )}
              {item.kind === 'clips' && (
                <Clapperboard size={22} strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
              )}
              {item.kind === 'search' && (
                <Search size={22} strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
              )}
              {item.kind === 'profile' && (
                <span className="bottom-nav-avatar" aria-hidden="true">
                  <img src="/alden-mark.svg" alt="" />
                </span>
              )}
              <span className="bottom-nav-label">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}


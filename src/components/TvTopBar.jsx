import React, { useEffect, useState } from 'react';

const TAB_LABELS = {
  home: 'Inicio',
  search: 'Buscar',
  new_popular: 'Nuevo y popular',
  movie: 'Películas',
  tv: 'Series',
  anime: 'Anime',
  asia: 'Asia',
  live: 'TV en vivo',
  library: 'Mi Lista',
  profile: 'Mi Lista',
  settings: 'Ajustes',
  clips: 'Clips',
};

function formatClock(date) {
  try {
    return date.toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
}

export default function TvTopBar({ activeTab }) {
  const [clock, setClock] = useState(() => formatClock(new Date()));

  useEffect(() => {
    const id = setInterval(() => setClock(formatClock(new Date())), 15000);
    return () => clearInterval(id);
  }, []);

  const label = TAB_LABELS[activeTab] || 'Alden TV';
  const showSectionBadge = activeTab !== 'home';

  return (
    <div className={`tv-topbar ${activeTab === 'home' ? 'is-over-hero' : ''}`} aria-hidden="true">
      <div className="tv-topbar-left">
        {showSectionBadge && <span className="tv-topbar-section">{label}</span>}
      </div>

      <div className="tv-topbar-right">
        <div className="tv-hint-group">
          <span className="tv-hint">
            <kbd>←→↑↓</kbd> Mover
          </span>
          <span className="tv-hint">
            <kbd>OK</kbd> Elegir
          </span>
          <span className="tv-hint">
            <kbd>Atrás</kbd> Volver
          </span>
        </div>
        <div className="tv-clock">{clock}</div>
      </div>
    </div>
  );
}

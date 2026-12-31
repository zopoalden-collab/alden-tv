import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Tv } from 'lucide-react';
import { api } from '../lib/api.js';

export default function LiveTVView({ onPlayChannel, onChannelsChange }) {
  const [data, setData] = useState({ channels: [], groups: [], loading: false });
  const [group, setGroup] = useState('');
  const [loading, setLoading] = useState(true);

  const load = (refresh = false) => {
    setLoading(true);
    api
      .tvChannels(refresh)
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(false);
  }, []);

  const visible = useMemo(() => {
    const list = data.channels || [];
    return group ? list.filter((c) => c.group === group) : list;
  }, [data.channels, group]);

  useEffect(() => {
    onChannelsChange?.(visible);
  }, [visible, onChannelsChange]);

  return (
    <div className="page-pad">
      <div className="page-header">
        <div>
          <h1 className="page-title">TV en vivo</h1>
          <p className="page-subtitle">
            Usa OK para sintonizar y CH+ / CH− (o Re Pág / Av Pág) para cambiar de canal.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => load(true)}>
          <RefreshCw size={14} />
          Actualizar lista
        </button>
      </div>

      {data.groups?.length > 0 && (
        <div className="filters-bar">
          <button
            type="button"
            className={`chip ${group === '' ? 'active' : ''}`}
            onClick={() => setGroup('')}
          >
            Todos ({data.channels.length})
          </button>
          {data.groups.map((g) => (
            <button
              key={g}
              type="button"
              className={`chip ${group === g ? 'active' : ''}`}
              onClick={() => setGroup(g)}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div style={{ padding: 64, display: 'flex', justifyContent: 'center' }}>
          <div className="spinner" />
        </div>
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <Tv size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <div>
            {data.loading
              ? 'Descargando índice de canales públicos en segundo plano. Espera unos segundos y pulsa Actualizar.'
              : 'No se encontraron canales disponibles desde esta red en este momento.'}
          </div>
        </div>
      ) : (
        <div className="tv-grid">
          {visible.map((ch, idx) => (
            <button
              key={`${ch.source}-${ch.id}`}
              type="button"
              className="tv-card"
              onClick={() => onPlayChannel(ch, visible)}
            >
              <span className="tv-ch-num" aria-hidden="true">
                CH {String(idx + 1).padStart(2, '0')}
              </span>
              {ch.logo ? (
                <img
                  className="tv-logo"
                  src={ch.logo}
                  alt={ch.name}
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <div className="tv-logo" style={{ display: 'grid', placeItems: 'center' }}>
                  <Tv size={22} color="var(--accent)" />
                </div>
              )}
              <div style={{ minWidth: 0, paddingRight: 42 }}>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{ch.name}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  <span className="tv-live-dot" />
                  {ch.group} {ch.country ? `· ${ch.country}` : ''}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


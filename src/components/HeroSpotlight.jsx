import React, { memo, useEffect, useRef, useState } from 'react';
import { Info, Play, Radio } from 'lucide-react';

/**
 * Hero estilo Netflix con rotación automática aislada + vista previa dinámica
 * al enfocar tarjetas con el control remoto (debounce 280 ms).
 */
function HeroSpotlight({
  spotlights = [],
  fallbackHero = null,
  active = true,
  paused = false,
  onPlay,
  onOpenDetail,
  onOpenLive,
}) {
  const [spotlightIdx, setSpotlightIdx] = useState(0);
  const [previewItem, setPreviewItem] = useState(null);
  const [failedLogos, setFailedLogos] = useState({});
  const previewTimerRef = useRef(null);

  useEffect(() => {
    if (spotlights.length > 0 && spotlightIdx >= spotlights.length) {
      setSpotlightIdx(0);
    }
  }, [spotlights.length, spotlightIdx]);

  // Rotación automática solo dentro del Hero (no re-renderiza App ni las filas)
  useEffect(() => {
    if (!active || paused || previewItem || spotlights.length <= 1) return undefined;
    const id = setInterval(() => {
      setSpotlightIdx((i) => (i + 1) % spotlights.length);
    }, 9000);
    return () => clearInterval(id);
  }, [active, paused, previewItem, spotlights.length]);

  // Escucha el evento ligero emitido desde PosterCard al recibir foco D-pad
  useEffect(() => {
    if (!active) {
      setPreviewItem(null);
      return undefined;
    }

    const onPreview = (e) => {
      const next = e.detail?.item || null;
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      if (!next) {
        previewTimerRef.current = setTimeout(() => {
          setPreviewItem(null);
        }, 120);
        return;
      }
      previewTimerRef.current = setTimeout(() => {
        setPreviewItem(next);
      }, 280);
    };

    const onFocusIn = (e) => {
      const target = e.target;
      if (!target) return;
      if (target.closest?.('.hero') || target.closest?.('#tv-rail')) {
        if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
        setPreviewItem(null);
      }
    };

    window.addEventListener('alden:hero-preview', onPreview);
    window.addEventListener('focusin', onFocusIn, true);
    return () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
      window.removeEventListener('alden:hero-preview', onPreview);
      window.removeEventListener('focusin', onFocusIn, true);
    };
  }, [active]);

  const baseHero = spotlights[spotlightIdx] || fallbackHero;
  const hero = previewItem || baseHero;
  if (!hero) return null;

  const isPreview = Boolean(previewItem);
  const heroKey = `${isPreview ? 'pv' : 'sp'}-${hero.media || 'movie'}-${hero.tmdb_id ?? hero.id ?? hero.title}`;
  const heroLogo = hero?.logo_path && !failedLogos[hero.logo_path] ? hero.logo_path : '';
  const heroMobileBg = hero?.hero_poster_path || hero?.poster_path || hero?.backdrop_path || '';
  const heroDesktopBg = hero?.backdrop_path || hero?.hero_poster_path || hero?.poster_path || '';
  const ratingVal = Number(hero?.vote_average || 0);

  return (
    <section className={`hero ${isPreview ? 'is-previewing' : ''}`}>
      <div
        key={heroDesktopBg || heroKey}
        className="hero-backdrop"
        style={{
          '--hero-bg-desktop': heroDesktopBg ? `url(${heroDesktopBg})` : 'none',
          '--hero-bg-mobile': heroMobileBg ? `url(${heroMobileBg})` : 'none',
        }}
      />
      <div className="hero-scrim" />
      <div className="hero-content" key={heroKey}>
        <div className="hero-kicker">
          <img src="/alden-mark.png" alt="" className="hero-kicker-mark" />
          <span>ALDEN</span>
          <span className="hero-kicker-tv-pill">TV</span>
          <span>· {hero.media === 'tv' ? 'Serie' : 'Película'}</span>
          {hero.in_top10 && <span className="hero-top10-pill">TOP 10</span>}
          {isPreview && <span className="hero-preview-pill">Vista previa</span>}
        </div>

        {heroLogo ? (
          <img
            className="hero-logo"
            src={heroLogo}
            alt={hero.title}
            onError={() =>
              setFailedLogos((prev) => ({ ...prev, [heroLogo]: true }))
            }
          />
        ) : (
          <h1 className="hero-title">{hero.title}</h1>
        )}

        <div className="hero-meta">
          {hero.year && <span>{hero.year}</span>}
          {ratingVal > 0 && <span className="hero-rating">★ {ratingVal.toFixed(1)}</span>}
          <span className="hero-hd-badge">HD</span>
          {hero.genres?.length > 0 && (
            <span className="hero-genres-inline">{hero.genres.slice(0, 3).join(' • ')}</span>
          )}
        </div>

        {hero.overview && <p className="hero-overview">{hero.overview}</p>}

        <div className="hero-buttons">
          <button
            type="button"
            className="btn btn-hero-play"
            onClick={() => onPlay?.(hero)}
          >
            <Play size={19} fill="currentColor" />
            Reproducir
          </button>
          <button
            type="button"
            className="btn btn-hero-secondary"
            onClick={() => onOpenDetail?.(hero)}
          >
            <Info size={19} />
            Detalles
          </button>
          <button
            type="button"
            className="btn btn-hero-secondary"
            onClick={() => onOpenLive?.()}
          >
            <Radio size={18} />
            TV en vivo
          </button>
        </div>
      </div>

      {spotlights.length > 1 && !isPreview && (
        <div className="hero-dots">
          {spotlights.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={`hero-dot ${idx === spotlightIdx ? 'active' : ''}`}
              onClick={() => setSpotlightIdx(idx)}
              aria-label={`Destacado ${idx + 1}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export default memo(HeroSpotlight);

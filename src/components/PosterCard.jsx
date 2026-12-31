import React, { memo, useCallback, useRef } from 'react';
import { Info, MoreHorizontal, Play, Star, X } from 'lucide-react';

const QUICK_ACTIONS_STYLE = {
  position: 'absolute',
  top: 6,
  right: 6,
  zIndex: 3,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const QUICK_BTN_STYLE = {
  width: 32,
  height: 32,
  padding: 0,
  borderRadius: '50%',
  border: '1px solid rgba(255, 255, 255, 0.24)',
  background: 'rgba(10, 10, 14, 0.88)',
  color: '#f6f2f2',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
};

const HIT_OVERLAY_STYLE = {
  position: 'absolute',
  inset: 0,
  zIndex: 1,
  width: '100%',
  height: '100%',
  padding: 0,
  margin: 0,
  border: 0,
  background: 'transparent',
  cursor: 'pointer',
  borderRadius: 'inherit',
};

function dispatchHeroPreview(item) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('alden:hero-preview', { detail: { item: item || null } })
  );
}

function PosterCard({
  item,
  onOpen,
  onInfo,
  onRemove,
  onQuickMenu,
  compact = false,
  landscape = false,
  numbered = false,
  rank = 0,
  showTitle = false,
  showBrandMark = false,
  progressPct = 0,
  subtitle = '',
  actionLabel = '',
  infoLabel = '',
  removeLabel = '',
  rowId = '',
  colIdx = -1,
  emitHeroPreview = false,
}) {
  const longPressTimerRef = useRef(null);
  const longPressFiredRef = useRef(false);

  const imageSrc = landscape
    ? item?.backdrop_path || item?.still_path || item?.poster_path || ''
    : item?.poster_path || item?.backdrop_path || '';
  const safeProgress = Number.isFinite(Number(progressPct))
    ? Math.max(0, Number(progressPct))
    : 0;
  // Con onQuickMenu usamos 1 solo botón enfocable (ideal para D-pad en TV)
  const hasQuickActions = !onQuickMenu && Boolean(onInfo || onRemove);
  const isNumbered = Boolean(numbered && rank >= 1 && rank <= 10);
  const showTop10Ribbon =
    !isNumbered &&
    !hasQuickActions &&
    !onQuickMenu &&
    !landscape &&
    Boolean(item?.in_top10 || (rank >= 1 && rank <= 10));
  const showBadgePill =
    !isNumbered && !hasQuickActions && !onQuickMenu && safeProgress <= 0 && Boolean(item?.badge);
  const showCenteredTitle = !isNumbered && !landscape && Boolean(showTitle);
  const showGridMeta =
    landscape || (!isNumbered && !showCenteredTitle && (!compact || Boolean(subtitle)));

  const cardClasses = [
    'poster-card',
    compact && !showCenteredTitle && !landscape ? 'is-compact' : '',
    landscape ? 'is-landscape' : '',
    showCenteredTitle ? 'has-center-title' : '',
    isNumbered ? 'is-numbered' : '',
    isNumbered && rank >= 10 ? 'is-rank-10' : '',
    hasQuickActions ? 'has-quick-actions' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const titleText = item?.title || 'Título';
  const openAriaLabel =
    actionLabel || (isNumbered ? `${rank}. ${titleText}` : item?.title || 'Ver título');
  const focusKey = `${rowId || 'grid'}:${item?.media || 'movie'}:${item?.tmdb_id ?? item?.id ?? ''}`;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const handleFocus = useCallback(() => {
    if (emitHeroPreview && item) {
      dispatchHeroPreview(item);
    }
  }, [emitHeroPreview, item]);

  const handleKeyDown = useCallback(
    (e) => {
      if (!onQuickMenu) return;
      if (e.key === 'ContextMenu' || e.key === 'Menu') {
        e.preventDefault();
        e.stopPropagation();
        onQuickMenu({ ...item, subtitle }, e.currentTarget);
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        longPressFiredRef.current = false;
        clearLongPress();
        const targetEl = e.currentTarget;
        longPressTimerRef.current = setTimeout(() => {
          longPressFiredRef.current = true;
          onQuickMenu({ ...item, subtitle }, targetEl);
        }, 550);
      }
    },
    [clearLongPress, item, onQuickMenu, subtitle]
  );

  const handleKeyUp = useCallback(
    (e) => {
      if (!onQuickMenu) return;
      if (e.key === 'Enter' || e.key === ' ') {
        clearLongPress();
        if (longPressFiredRef.current) {
          e.preventDefault();
          e.stopPropagation();
          longPressFiredRef.current = false;
        }
      }
    },
    [clearLongPress, onQuickMenu]
  );

  const handleClick = useCallback(
    (e) => {
      if (longPressFiredRef.current) {
        e.preventDefault();
        longPressFiredRef.current = false;
        return;
      }
      onOpen?.(item, e);
    },
    [item, onOpen]
  );

  const handleContextMenu = useCallback(
    (e) => {
      if (!onQuickMenu) return;
      e.preventDefault();
      onQuickMenu({ ...item, subtitle }, e.currentTarget);
    },
    [item, onQuickMenu, subtitle]
  );

  const cardInner = (
    <>
      {isNumbered && (
        <svg
          className={`poster-rank-svg ${rank >= 10 ? 'is-double' : ''}`}
          viewBox={rank >= 10 ? '0 0 126 112' : '0 0 82 112'}
          aria-hidden="true"
        >
          <text
            x="6"
            y="98"
            fontFamily="var(--font-display)"
            fontSize={rank >= 10 ? '96' : '114'}
            fontWeight="900"
            fill="#0a0a0a"
            stroke="rgba(255, 255, 255, 0.92)"
            strokeWidth="4.6"
            strokeLinejoin="round"
            paintOrder="stroke fill"
            letterSpacing={rank >= 10 ? '-8' : '0'}
          >
            {rank}
          </text>
        </svg>
      )}

      <div className="poster-media">
        {imageSrc ? (
          <img src={imageSrc} alt={item?.title || ''} loading="lazy" decoding="async" />
        ) : (
          <div className="poster-fallback">{item?.title || 'Sin portada'}</div>
        )}

        {showBrandMark && !isNumbered && !landscape && (
          <img
            src="/alden-mark.png"
            alt=""
            className="poster-brand-mark"
            aria-hidden="true"
            decoding="async"
          />
        )}

        {showTop10Ribbon && (
          <div className="poster-top-badge" aria-label="Top 10">
            <span className="poster-top-kicker">TOP</span>
            <span className="poster-top-num">10</span>
          </div>
        )}

        {!compact &&
          !landscape &&
          !showTop10Ribbon &&
          !isNumbered &&
          !hasQuickActions &&
          item?.vote_average > 0 && (
            <div className="poster-rating">
              <Star size={11} fill="currentColor" strokeWidth={0} />
              <span>{Number(item.vote_average).toFixed(1)}</span>
            </div>
          )}

        {showBadgePill && <div className="poster-status-pill">{item.badge}</div>}

        {onQuickMenu && (
          <div className="poster-menu-hint" aria-hidden="true">
            <MoreHorizontal size={15} />
          </div>
        )}

        <div className="poster-hover" aria-hidden="true">
          <div className="poster-play-badge">
            <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />
          </div>
        </div>

        {safeProgress > 0 && (
          <div className="poster-progress">
            <span style={{ width: `${Math.min(100, Math.max(4, safeProgress))}%` }} />
          </div>
        )}
      </div>

      {showCenteredTitle && <div className="poster-title-center">{item?.title}</div>}

      {showGridMeta && (
        <div className="poster-meta">
          {(!compact || landscape) && <div className="poster-name">{item?.title}</div>}
          {(subtitle || (!compact && item?.year)) && (
            <div className="poster-sub">
              {subtitle ||
                `${item?.year || ''}${item?.media === 'tv' ? ' · Serie' : ''}`.trim()}
            </div>
          )}
        </div>
      )}
    </>
  );

  if (!hasQuickActions) {
    return (
      <button
        type="button"
        className={cardClasses}
        onClick={handleClick}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={clearLongPress}
        onContextMenu={handleContextMenu}
        aria-label={openAriaLabel}
        data-row={rowId || undefined}
        data-col={colIdx >= 0 ? colIdx : undefined}
        data-focus-key={focusKey}
        data-quick-menu={onQuickMenu ? '1' : undefined}
      >
        {cardInner}
      </button>
    );
  }

  return (
    <div
      className={cardClasses}
      style={{ position: 'relative' }}
      data-row={rowId || undefined}
      data-col={colIdx >= 0 ? colIdx : undefined}
    >
      {cardInner}

      <button
        type="button"
        className="poster-card-hit"
        style={HIT_OVERLAY_STYLE}
        onClick={handleClick}
        onFocus={handleFocus}
        aria-label={openAriaLabel}
        data-focus-key={focusKey}
      />

      <div className="poster-quick-actions" style={QUICK_ACTIONS_STYLE}>
        {onInfo && (
          <button
            type="button"
            className="poster-quick-btn poster-action-info"
            style={QUICK_BTN_STYLE}
            onClick={(e) => {
              e.stopPropagation();
              onInfo(item);
            }}
            aria-label={infoLabel || `Ver detalles de ${titleText}`}
            title="Ver detalles"
          >
            <Info size={16} />
          </button>
        )}

        {onRemove && (
          <button
            type="button"
            className="poster-quick-btn poster-action-remove"
            style={QUICK_BTN_STYLE}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(item);
            }}
            aria-label={removeLabel || `Quitar ${titleText} de Continuar viendo`}
            title="Quitar de la fila"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

export default memo(PosterCard);


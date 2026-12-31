import React, { memo } from 'react';

function HomeSkeleton() {
  return (
    <div className="tv-skeleton-page" aria-busy="true" aria-label="Cargando catálogo">
      <div className="tv-skeleton-hero">
        <div className="tv-skel tv-skel-kicker" />
        <div className="tv-skel tv-skel-title" />
        <div className="tv-skel tv-skel-meta" />
        <div className="tv-skel tv-skel-line" />
        <div className="tv-skel tv-skel-line short" />
        <div className="tv-skel-btns">
          <div className="tv-skel tv-skel-btn" />
          <div className="tv-skel tv-skel-btn secondary" />
        </div>
      </div>

      <div className="tv-skeleton-rows">
        {[0, 1, 2].map((rowIdx) => (
          <div key={rowIdx} className="tv-skeleton-row">
            <div className="tv-skel tv-skel-row-title" />
            <div className="tv-skeleton-cards">
              {[0, 1, 2, 3, 4, 5].map((colIdx) => (
                <div
                  key={colIdx}
                  className={`tv-skel tv-skel-card ${rowIdx === 0 ? 'is-landscape' : ''}`}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default memo(HomeSkeleton);


import React, { useEffect, useState } from 'react';

/**
 * Banner inferior de pista visual aislado del árbol principal de App.jsx
 * para evitar re-renderizar cientos de tarjetas en cada movimiento del D-pad.
 */
export default function TvFocusBanner({ blocked = false }) {
  const [hint, setHint] = useState(null);

  useEffect(() => {
    if (blocked) {
      setHint(null);
      return undefined;
    }

    const onFocusIn = (e) => {
      const card = e.target?.closest?.('.poster-card');
      if (!card) {
        setHint(null);
        return;
      }
      const label =
        card.getAttribute('aria-label') ||
        card.querySelector('.poster-name, .poster-title-center')?.textContent ||
        '';
      if (!label) {
        setHint(null);
        return;
      }
      const hasQuickMenu = card.getAttribute('data-quick-menu') === '1';
      setHint({
        title: label.trim(),
        meta: hasQuickMenu ? 'OK · Mantén OK opciones' : 'OK',
      });
    };

    window.addEventListener('focusin', onFocusIn, true);
    return () => window.removeEventListener('focusin', onFocusIn, true);
  }, [blocked]);

  if (blocked || !hint?.title) return null;

  return (
    <div className="tv-focus-banner" aria-hidden="true">
      <span className="tv-focus-banner-title">{hint.title}</span>
      <span className="tv-focus-banner-meta">{hint.meta}</span>
    </div>
  );
}

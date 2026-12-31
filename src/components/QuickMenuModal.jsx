import React, { useEffect, useRef } from 'react';
import { Info, Play, Trash2, X } from 'lucide-react';
import { focusElement, pushBackHandler } from '../lib/tvNav.js';

/**
 * Menú contextual rápido estilo Netflix TV para tarjetas de Continuar viendo
 * (accesible con pulsación larga de OK o tecla Menú).
 */
export default function QuickMenuModal({
  item,
  returnFocusEl,
  onClose,
  onPlay,
  onInfo,
  onRemove,
}) {
  const firstBtnRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (firstBtnRef.current) {
        focusElement(firstBtnRef.current, { scroll: false });
      }
    }, 30);

    const unregister = pushBackHandler(() => {
      onClose?.();
      return true;
    });

    return () => {
      clearTimeout(timer);
      unregister();
      if (returnFocusEl && returnFocusEl.isConnected) {
        setTimeout(() => {
          focusElement(returnFocusEl, { scroll: false });
        }, 20);
      }
    };
  }, [onClose, returnFocusEl]);

  if (!item) return null;

  const bg = item.backdrop_path || item.poster_path || '';

  return (
    <div
      className="tv-quick-menu-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Opciones de ${item.title || 'título'}`}
      onClick={onClose}
    >
      <div className="tv-quick-menu" onClick={(e) => e.stopPropagation()}>
        {bg && (
          <div className="tv-quick-menu-preview">
            <img src={bg} alt="" decoding="async" />
            <div className="tv-quick-menu-scrim" />
          </div>
        )}

        <div className="tv-quick-menu-head">
          <div>
            <div className="tv-quick-menu-title">{item.title}</div>
            {item.subtitle && <div className="tv-quick-menu-sub">{item.subtitle}</div>}
          </div>
          <button
            type="button"
            className="nf-sheet-close"
            onClick={onClose}
            aria-label="Cerrar menú"
          >
            <X size={18} />
          </button>
        </div>

        <div className="tv-quick-menu-actions">
          <button
            ref={firstBtnRef}
            type="button"
            className="nf-option-btn is-primary"
            onClick={() => {
              onClose?.();
              onPlay?.(item);
            }}
          >
            <Play size={18} fill="currentColor" />
            <span>Reanudar reproducción</span>
          </button>

          <button
            type="button"
            className="nf-option-btn"
            onClick={() => {
              onClose?.();
              onInfo?.(item);
            }}
          >
            <Info size={18} />
            <span>Ver ficha y episodios</span>
          </button>

          {onRemove && (
            <button
              type="button"
              className="nf-option-btn is-danger"
              onClick={() => {
                onClose?.();
                onRemove?.(item);
              }}
            >
              <Trash2 size={18} />
              <span>Quitar de Continuar viendo</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}


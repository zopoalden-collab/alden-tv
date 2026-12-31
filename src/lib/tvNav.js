/**
 * Motor de navegación espacial 10-foot (D-pad / Control remoto) para Alden TV.
 * Optimizado para Smart TV, Android TV, Google TV, Fire TV y teclado en PC.
 * - Siempre opera en modo TV (tv-mode activo).
 * - Transición fluida entre el riel lateral (#tv-rail) y el contenido (#tv-main).
 * - Soporte para teclas multimedia, CH+/CH- y botón Atrás.
 */

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function getNativeBridge() {
  if (typeof window === 'undefined') return null;
  return window.AldenNative || null;
}

export function isNativeApp() {
  return Boolean(getNativeBridge());
}

/**
 * En Alden TV el modo televisión siempre está activo.
 */
export function isTvMode() {
  return true;
}

function getActiveScope() {
  const player = document.querySelector('.nf-player, .player-backdrop');
  if (player) return player;
  const modal = document.querySelector('.modal-backdrop, .nf-sheet-backdrop');
  if (modal) return modal;
  return document;
}

function isModalOpen() {
  return Boolean(document.querySelector('.nf-player, .player-backdrop, .modal-backdrop, .nf-sheet-backdrop'));
}

function isVisibleFocusable(el) {
  if (!el || el.disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (typeof el.checkVisibility === 'function') {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
      return false;
    }
  }
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  return true;
}

export function getFocusables(scope = getActiveScope()) {
  const nodes = scope.querySelectorAll(FOCUSABLE_SELECTOR);
  const out = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    if (isVisibleFocusable(el)) {
      out.push(el);
    }
  }
  return out;
}

function scrollToElementFast(el) {
  if (!el) return;
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
  } catch {
    try {
      el.scrollIntoView(false);
    } catch {
      /* noop */
    }
  }
}

export function focusFirstIn(scope) {
  if (!scope) return false;
  const first = getFocusables(scope)[0];
  if (!first) return false;
  first.focus({ preventScroll: true });
  scrollToElementFast(first);
  return true;
}

export function focusRailActiveItem() {
  const rail = document.getElementById('tv-rail');
  if (!rail) return false;
  const active =
    rail.querySelector('.tv-rail-item.active:not([disabled])') ||
    rail.querySelector('.tv-rail-item:not([disabled])');
  if (active && isVisibleFocusable(active)) {
    active.focus({ preventScroll: true });
    return true;
  }
  return focusFirstIn(rail);
}

export function focusMainContent() {
  const main = document.getElementById('tv-main');
  if (!main) return false;
  const preferred =
    main.querySelector('.btn-hero-play:not([disabled])') ||
    main.querySelector('.tv-kb-key[data-key="A"]') ||
    main.querySelector('.poster-card:not([disabled])') ||
    main.querySelector('.tv-card:not([disabled])') ||
    main.querySelector('.chip.active:not([disabled])');
  if (preferred && isVisibleFocusable(preferred)) {
    preferred.focus({ preventScroll: true });
    scrollToElementFast(preferred);
    return true;
  }
  return focusFirstIn(main);
}

function pickNextDirectional(current, candidates, dir) {
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const el = candidates[i];
    if (el === current) continue;
    const r = el.getBoundingClientRect();

    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    let overlaps = false;

    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      overlaps = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      overlaps = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      overlaps = r.right > cur.left + 4 && r.left < cur.right - 4;
    } else if (dir === 'up') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      overlaps = r.right > cur.left + 4 && r.left < cur.right - 4;
    }

    const alignPenalty = overlaps ? 0.25 : 2.6;
    const score = primary + secondary * alignPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function initTvNavigation() {
  if (typeof window === 'undefined') return () => {};

  document.documentElement.classList.add('tv-mode');
  document.documentElement.classList.add('dpad-active');

  let lastNavAt = 0;

  const onKeyDown = (e) => {
    const key = e.key;

    // Teclas de canal en TV en vivo (control remoto / teclado)
    if (key === 'ChannelUp' || key === 'PageUp') {
      if (typeof window.__aldenChannelStep === 'function' && window.__aldenChannelStep(-1)) {
        e.preventDefault();
        return;
      }
    }
    if (key === 'ChannelDown' || key === 'PageDown') {
      if (typeof window.__aldenChannelStep === 'function' && window.__aldenChannelStep(1)) {
        e.preventDefault();
        return;
      }
    }

    // Escape / Backspace fuera de inputs -> navegación Atrás estilo TV
    const active = document.activeElement;
    const tag = active?.tagName?.toLowerCase();
    const isTextInput =
      tag === 'textarea' ||
      (tag === 'input' &&
        active.type !== 'button' &&
        active.type !== 'submit' &&
        active.type !== 'checkbox');

    if (key === 'BrowserBack' || (key === 'Backspace' && !isTextInput)) {
      if (typeof window.__aldenHandleBack === 'function' && window.__aldenHandleBack()) {
        e.preventDefault();
        return;
      }
    }

    const isArrow =
      key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight';

    if (!isArrow) return;

    document.documentElement.classList.add('dpad-active');

    if (tag === 'select' || tag === 'textarea') return;
    if (isTextInput && (key === 'ArrowLeft' || key === 'ArrowRight')) return;

    if (e.defaultPrevented) return;
    if (tag === 'video' && (key === 'ArrowLeft' || key === 'ArrowRight')) return;

    const now = performance.now();
    if (e.repeat && now - lastNavAt < 70) {
      e.preventDefault();
      return;
    }
    lastNavAt = now;

    const scope = getActiveScope();
    const rail = document.getElementById('tv-rail');
    const main = document.getElementById('tv-main');
    const modalActive = isModalOpen();

    // Si estamos sin foco útil, enfocar contenido principal o modal activo
    if (!active || active === document.body || !scope.contains(active)) {
      e.preventDefault();
      if (modalActive) {
        focusFirstIn(scope);
      } else if (!focusMainContent()) {
        focusRailActiveItem();
      }
      return;
    }

    const dir =
      key === 'ArrowRight'
        ? 'right'
        : key === 'ArrowLeft'
          ? 'left'
          : key === 'ArrowDown'
            ? 'down'
            : 'up';

    // Navegación dedicada dentro del riel lateral TV
    if (!modalActive && rail && rail.contains(active)) {
      if (dir === 'right') {
        e.preventDefault();
        focusMainContent();
        return;
      }
      const railItems = getFocusables(rail);
      const nextRail = pickNextDirectional(active, railItems, dir);
      if (nextRail) {
        e.preventDefault();
        nextRail.focus({ preventScroll: true });
        scrollToElementFast(nextRail);
      }
      return;
    }

    // Desde el contenido principal: si pulsamos izquierda y no hay nada más a la izquierda, ir al riel
    if (!modalActive && main && main.contains(active)) {
      const mainItems = getFocusables(main);
      const nextInMain = pickNextDirectional(active, mainItems, dir);
      if (nextInMain) {
        // Evitar que ArrowLeft salte por error a un elemento lejano arriba/abajo cuando ya estamos en el borde izquierdo de una fila
        const curRect = active.getBoundingClientRect();
        const nextRect = nextInMain.getBoundingClientRect();
        const sameRow =
          nextRect.bottom > curRect.top - 10 && nextRect.top < curRect.bottom + 10;

        if (dir === 'left' && !sameRow && curRect.left < 320 && rail) {
          e.preventDefault();
          focusRailActiveItem();
          return;
        }
        e.preventDefault();
        nextInMain.focus({ preventScroll: true });
        scrollToElementFast(nextInMain);
        return;
      }

      if (dir === 'left' && rail) {
        e.preventDefault();
        focusRailActiveItem();
        return;
      }
      return;
    }

    // Modales / Reproductor / Fallback general
    const focusables = getFocusables(scope);
    if (!focusables.length) return;

    const next = pickNextDirectional(active, focusables, dir);
    if (next) {
      e.preventDefault();
      next.focus({ preventScroll: true });
      scrollToElementFast(next);
    }
  };

  const onPointerDown = () => {
    document.documentElement.classList.remove('dpad-active');
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerdown', onPointerDown, { passive: true });

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('pointerdown', onPointerDown);
  };
}

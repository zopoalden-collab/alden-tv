/**
 * Motor de navegación espacial 10-foot (D-pad / Control remoto) para Alden TV.
 * Optimizado para Smart TV, Android TV, Google TV, Fire TV y teclado en PC.
 * - Stack jerárquico para botón Atrás (cierra paneles antes que modales).
 * - Prioridad correcta de scope (sheets/menús rápidos > lock > player > modal).
 * - Navegación rápida O(1) dentro de filas horizontales y teclado en pantalla.
 * - Memoria de foco por pestaña para volver exactamente a la tarjeta anterior.
 * - Sonido sutil opcional de navegación D-pad (Web Audio sin archivos externos).
 */

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const backHandlers = [];
const lastMainFocusByTab = new Map();
let activeTabName = 'home';
let audioCtx = null;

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

export function setNavActiveTab(tab) {
  activeTabName = String(tab || 'home');
}

/**
 * Registra un manejador en el stack LIFO del botón Atrás.
 * Si el manejador devuelve true, detiene la propagación.
 */
export function pushBackHandler(handler) {
  if (typeof handler !== 'function') return () => {};
  const entry = { handler };
  backHandlers.push(entry);
  return () => {
    const idx = backHandlers.lastIndexOf(entry);
    if (idx !== -1) backHandlers.splice(idx, 1);
  };
}

export function dispatchBackHandler() {
  for (let i = backHandlers.length - 1; i >= 0; i -= 1) {
    try {
      if (backHandlers[i].handler()) return true;
    } catch {
      /* noop */
    }
  }
  return false;
}

function playDpadTick() {
  if (typeof window === 'undefined') return;
  if (document.documentElement.dataset.tvSound !== 'on') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.032);
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  } catch {
    /* noop */
  }
}

function getActiveScope() {
  // Priorizar siempre el panel superior sobre el reproductor/modal de fondo
  const sheet = document.querySelector('.nf-sheet-backdrop, .tv-quick-menu-backdrop');
  if (sheet) return sheet;
  const lockOverlay = document.querySelector('.nf-lock-overlay');
  if (lockOverlay) return lockOverlay;
  const player = document.querySelector('.nf-player, .player-backdrop');
  if (player) return player;
  const modal = document.querySelector('.modal-backdrop');
  if (modal) return modal;
  return document;
}

function isModalOpen() {
  return Boolean(
    document.querySelector(
      '.nf-sheet-backdrop, .tv-quick-menu-backdrop, .nf-lock-overlay, .nf-player, .player-backdrop, .modal-backdrop'
    )
  );
}

function isInInertSubtree(el) {
  let node = el;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.inert || node.hasAttribute?.('inert')) return true;
    node = node.parentElement;
  }
  return false;
}

function isVisibleFocusable(el) {
  if (!el || el.disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (isInInertSubtree(el)) return false;
  if (typeof el.checkVisibility === 'function') {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
      return false;
    }
  } else {
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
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

export function focusElement(el, { scroll = true, tick = false } = {}) {
  if (!el || !el.isConnected || !isVisibleFocusable(el)) return false;
  try {
    el.focus({ preventScroll: true });
    if (scroll) scrollToElementFast(el);
    if (tick) playDpadTick();
    return true;
  } catch {
    return false;
  }
}

export function focusFirstIn(scope) {
  if (!scope) return false;
  const first = getFocusables(scope)[0];
  if (!first) return false;
  return focusElement(first, { scroll: true });
}

export function focusRailActiveItem() {
  const rail = document.getElementById('tv-rail');
  if (!rail) return false;
  const active =
    rail.querySelector('.tv-rail-item.active:not([disabled])') ||
    rail.querySelector('.tv-rail-item:not([disabled])');
  if (active && isVisibleFocusable(active)) {
    return focusElement(active, { scroll: false });
  }
  return focusFirstIn(rail);
}

export function rememberMainFocus(el) {
  if (!el || !el.isConnected) return;
  const main = document.getElementById('tv-main');
  if (!main || !main.contains(el)) return;
  lastMainFocusByTab.set(activeTabName, {
    el,
    focusKey: el.getAttribute('data-focus-key') || '',
    rowId: el.getAttribute('data-row') || '',
  });
}

function findRememberedMainFocus(main) {
  const entry = lastMainFocusByTab.get(activeTabName);
  if (!entry) return null;
  if (entry.el && entry.el.isConnected && main.contains(entry.el) && isVisibleFocusable(entry.el)) {
    return entry.el;
  }
  if (entry.focusKey) {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(entry.focusKey)
        : entry.focusKey.replace(/"/g, '\\"');
    const byKey = main.querySelector(`[data-focus-key="${escaped}"]`);
    if (byKey && isVisibleFocusable(byKey)) return byKey;
  }
  if (entry.rowId) {
    const escapedRow =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(entry.rowId)
        : entry.rowId.replace(/"/g, '\\"');
    const byRow = main.querySelector(`.poster-card[data-row="${escaped}"]`);
    if (byRow && isVisibleFocusable(byRow)) return byRow;
  }
  return null;
}

export function focusMainContent({ preferRemembered = true } = {}) {
  const main = document.getElementById('tv-main');
  if (!main) return false;

  if (preferRemembered) {
    const remembered = findRememberedMainFocus(main);
    if (remembered) {
      return focusElement(remembered, { scroll: true });
    }
  }

  // En Búsqueda enfocar siempre la tecla "A" del teclado en pantalla (evita teclado nativo)
  const kbFirst = main.querySelector('.tv-kb-key[data-key="A"]:not([disabled])');
  if (kbFirst && isVisibleFocusable(kbFirst)) {
    return focusElement(kbFirst, { scroll: true });
  }

  const preferred =
    main.querySelector('.btn-hero-play:not([disabled])') ||
    main.querySelector('.poster-card:not([disabled])') ||
    main.querySelector('.tv-card:not([disabled])') ||
    main.querySelector('.chip.active:not([disabled])');
  if (preferred && isVisibleFocusable(preferred)) {
    return focusElement(preferred, { scroll: true });
  }
  return focusFirstIn(main);
}

/**
 * Navegación rápida O(1) para filas horizontales (.row-scroll) y filas del teclado TV (.tv-kb-row).
 * Evita querySelectorAll + getBoundingClientRect() en cientos de nodos por cada toque.
 */
function tryFastRowNavigation(active, dir, rail) {
  const rowScroll = active.closest?.('.row-scroll');
  if (rowScroll && (dir === 'left' || dir === 'right')) {
    const card = active.closest('.poster-card') || active;
    let sibling = dir === 'right' ? card.nextElementSibling : card.previousElementSibling;
    while (sibling) {
      const target = sibling.matches?.('button:not([disabled])')
        ? sibling
        : sibling.querySelector?.('button:not([disabled])');
      if (target && isVisibleFocusable(target)) {
        focusElement(target, { scroll: true, tick: true });
        return true;
      }
      sibling = dir === 'right' ? sibling.nextElementSibling : sibling.previousElementSibling;
    }
    if (dir === 'left' && rail) {
      focusRailActiveItem();
      playDpadTick();
      return true;
    }
    // En el borde derecho de la fila, no saltar a otra fila por error
    return true;
  }

  // Salto vertical directo entre .catalog-row (preserva columna aproximada)
  if (rowScroll && (dir === 'up' || dir === 'down')) {
    const curSection = rowScroll.closest('.catalog-row');
    if (curSection) {
      const curColIdx = Number.parseInt(active.getAttribute('data-col') || '-1', 10);
      let nextSection =
        dir === 'down' ? curSection.nextElementSibling : curSection.previousElementSibling;
      while (nextSection) {
        if (nextSection.classList?.contains('catalog-row')) {
          const cards = nextSection.querySelectorAll('.row-scroll .poster-card:not([disabled])');
          if (cards.length > 0) {
            const safeIdx =
              curColIdx >= 0 ? Math.min(curColIdx, cards.length - 1) : 0;
            const target = cards[safeIdx];
            if (target && isVisibleFocusable(target)) {
              focusElement(target, { scroll: true, tick: true });
              return true;
            }
          }
        }
        nextSection =
          dir === 'down' ? nextSection.nextElementSibling : nextSection.previousElementSibling;
      }
    }
  }

  // Teclado en pantalla TV: navegación instantánea por tecla/fila
  const kbRow = active.closest?.('.tv-kb-row');
  if (kbRow) {
    if (dir === 'left' || dir === 'right') {
      let sib = dir === 'right' ? active.nextElementSibling : active.previousElementSibling;
      while (sib) {
        if (isVisibleFocusable(sib)) {
          focusElement(sib, { scroll: true, tick: true });
          return true;
        }
        sib = dir === 'right' ? sib.nextElementSibling : sib.previousElementSibling;
      }
      if (dir === 'left' && rail) {
        focusRailActiveItem();
        playDpadTick();
        return true;
      }
      // De la derecha del teclado, caer al algoritmo espacial para saltar a resultados
      return false;
    }
    if (dir === 'up' || dir === 'down') {
      const targetRow = dir === 'down' ? kbRow.nextElementSibling : kbRow.previousElementSibling;
      if (targetRow?.classList?.contains('tv-kb-row')) {
        const curKeys = Array.from(kbRow.querySelectorAll('.tv-kb-key'));
        const nextKeys = Array.from(targetRow.querySelectorAll('.tv-kb-key'));
        const idx = curKeys.indexOf(active);
        if (idx >= 0 && nextKeys.length > 0) {
          const target = nextKeys[Math.min(idx, nextKeys.length - 1)];
          if (target && isVisibleFocusable(target)) {
            focusElement(target, { scroll: true, tick: true });
            return true;
          }
        }
      }
    }
  }

  return false;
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

  const onFocusIn = (e) => {
    const main = document.getElementById('tv-main');
    if (main && main.contains(e.target) && !isModalOpen()) {
      rememberMainFocus(e.target);
    }
  };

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

    const active = document.activeElement;
    const tag = active?.tagName?.toLowerCase();
    const isTextInput =
      tag === 'textarea' ||
      (tag === 'input' &&
        active.type !== 'button' &&
        active.type !== 'submit' &&
        active.type !== 'checkbox');

    // Escape / Backspace fuera de inputs -> navegación Atrás jerárquica
    if (
      key === 'Escape' ||
      key === 'BrowserBack' ||
      (key === 'Backspace' && !isTextInput)
    ) {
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

    // Permitir que el slider del reproductor maneje ← / →
    if (
      active?.getAttribute?.('role') === 'slider' &&
      (key === 'ArrowLeft' || key === 'ArrowRight')
    ) {
      return;
    }

    const now = performance.now();
    if (e.repeat && now - lastNavAt < 75) {
      e.preventDefault();
      return;
    }
    lastNavAt = now;

    const scope = getActiveScope();
    const rail = document.getElementById('tv-rail');
    const main = document.getElementById('tv-main');
    const modalActive = isModalOpen();

    // Si estamos sin foco útil, enfocar contenido principal o modal activo
    if (!active || active === document.body || !scope.contains(active) || isInInertSubtree(active)) {
      e.preventDefault();
      if (modalActive) {
        focusFirstIn(scope);
      } else if (!focusMainContent({ preferRemembered: true })) {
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
        focusMainContent({ preferRemembered: true });
        playDpadTick();
        return;
      }
      const railItems = getFocusables(rail);
      const nextRail = pickNextDirectional(active, railItems, dir);
      if (nextRail) {
        e.preventDefault();
        focusElement(nextRail, { scroll: true, tick: true });
      }
      return;
    }

    // Desde el contenido principal: primero intentar salto O(1) en filas / teclado
    if (!modalActive && main && main.contains(active)) {
      if (tryFastRowNavigation(active, dir, rail)) {
        e.preventDefault();
        return;
      }

      const mainItems = getFocusables(main);
      const nextInMain = pickNextDirectional(active, mainItems, dir);
      if (nextInMain) {
        const curRect = active.getBoundingClientRect();
        const nextRect = nextInMain.getBoundingClientRect();
        const sameRow =
          nextRect.bottom > curRect.top - 10 && nextRect.top < curRect.bottom + 10;
        const railRight = rail ? rail.getBoundingClientRect().right : 86;
        const edgeThreshold = railRight + Math.max(80, window.innerWidth * 0.14);

        if (dir === 'left' && !sameRow && curRect.left <= edgeThreshold && rail) {
          e.preventDefault();
          focusRailActiveItem();
          playDpadTick();
          return;
        }
        e.preventDefault();
        focusElement(nextInMain, { scroll: true, tick: true });
        return;
      }

      if (dir === 'left' && rail) {
        e.preventDefault();
        focusRailActiveItem();
        playDpadTick();
        return;
      }
      return;
    }

    // Modales / Sheets / Reproductor / Fallback general
    const focusables = getFocusables(scope);
    if (!focusables.length) return;

    const next = pickNextDirectional(active, focusables, dir);
    if (next) {
      e.preventDefault();
      focusElement(next, { scroll: true, tick: true });
    }
  };

  const onPointerDown = () => {
    document.documentElement.classList.remove('dpad-active');
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('focusin', onFocusIn, true);
  window.addEventListener('pointerdown', onPointerDown, { passive: true });

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('focusin', onFocusIn, true);
    window.removeEventListener('pointerdown', onPointerDown);
  };
}


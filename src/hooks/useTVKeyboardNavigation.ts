import { useEffect } from 'react';
import {
  findBestDirectionalCandidate,
  isEditableElement,
  isOkKey,
  mapRemoteDirection,
  shouldLetElementHandleArrow,
  type FocusCandidate,
  type NavDirection,
} from '../utils/spatialNav';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(',');

function getActiveScope(): HTMLElement {
  const modals = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  );
  if (modals.length > 0) {
    return modals[modals.length - 1];
  }
  return document.body;
}

function isElementEffectivelyVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.hasAttribute('disabled')) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function getHorizontalScrollContainer(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body) {
    if (parent.scrollWidth > parent.clientWidth + 4) {
      const style = window.getComputedStyle(parent);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return parent;
      }
    }
    parent = parent.parentElement;
  }
  return null;
}

function isClippedOutsideHorizontalContainer(
  elRect: DOMRect,
  container: HTMLElement
): boolean {
  const cRect = container.getBoundingClientRect();
  return elRect.right < cRect.left + 8 || elRect.left > cRect.right - 8;
}

function collectCandidates(
  scope: HTMLElement,
  activeInScope: HTMLElement | null
): FocusCandidate<HTMLElement>[] {
  const nodes = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const out: FocusCandidate<HTMLElement>[] = [];

  for (const el of nodes) {
    if (!isElementEffectivelyVisible(el)) continue;
    const rect = el.getBoundingClientRect();

    // If entering a horizontally scrollable rail/strip from outside, skip cards currently scrolled off-screen
    // so D-pad lands on the visible card in view rather than behind the sidebar or off the right edge.
    const hScroll = getHorizontalScrollContainer(el);
    if (hScroll && (!activeInScope || !hScroll.contains(activeInScope))) {
      if (isClippedOutsideHorizontalContainer(rect, hScroll)) {
        continue;
      }
    }

    out.push({
      item: el,
      isSecondary: el.dataset.navSecondary === 'true',
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }
  return out;
}

export function focusElementForTV(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.focus({ preventScroll: true });
  try {
    el.scrollIntoView({
      behavior: 'auto',
      block: 'nearest',
      inline: 'nearest',
    });
  } catch {
    el.scrollIntoView();
  }
}

export function moveFocusInDirection(direction: NavDirection): boolean {
  const scope = getActiveScope();
  const rawActive = document.activeElement as HTMLElement | null;
  const activeInScope =
    rawActive &&
    rawActive !== document.body &&
    scope.contains(rawActive) &&
    isElementEffectivelyVisible(rawActive)
      ? rawActive
      : null;

  const candidates = collectCandidates(scope, activeInScope);
  if (!candidates.length) return false;

  if (!activeInScope) {
    const auto = scope.querySelector<HTMLElement>('[data-tv-autofocus="true"]');
    const first =
      auto && isElementEffectivelyVisible(auto) ? auto : candidates[0].item;
    focusElementForTV(first);
    return true;
  }

  const curRect = activeInScope.getBoundingClientRect();
  const filtered = candidates.filter((c) => c.item !== activeInScope);
  const next = findBestDirectionalCandidate(
    {
      left: curRect.left,
      top: curRect.top,
      right: curRect.right,
      bottom: curRect.bottom,
      width: curRect.width,
      height: curRect.height,
    },
    filtered,
    direction,
    { currentIsSecondary: activeInScope.dataset.navSecondary === 'true' }
  );

  if (next) {
    focusElementForTV(next);
    return true;
  }
  return false;
}

export function useTVKeyboardNavigation(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      // Quick search shortcut '/' on PC keyboard when not typing inside a field or modal
      if (e.key === '/' && !isEditableElement(document.activeElement)) {
        const scope = getActiveScope();
        if (scope === document.body) {
          const searchEl = document.getElementById('busca') as HTMLInputElement | null;
          if (searchEl && isElementEffectivelyVisible(searchEl)) {
            e.preventDefault();
            focusElementForTV(searchEl);
            return;
          }
        }
      }

      // Support Tab trapping inside open modals so keyboard/TV focus never escapes behind overlays
      if (e.key === 'Tab') {
        const scope = getActiveScope();
        if (scope !== document.body) {
          const active = document.activeElement as HTMLElement | null;
          const candidates = collectCandidates(scope, active);
          if (candidates.length > 0) {
            const first = candidates[0].item;
            const last = candidates[candidates.length - 1].item;
            if (!active || !scope.contains(active) || !isElementEffectivelyVisible(active)) {
              e.preventDefault();
              focusElementForTV(first);
              return;
            }
            if (e.shiftKey && active === first) {
              e.preventDefault();
              focusElementForTV(last);
              return;
            }
            if (!e.shiftKey && active === last) {
              e.preventDefault();
              focusElementForTV(first);
              return;
            }
          }
        }
        return;
      }

      // Remote OK/Select aliases that browsers don't always map to native button click (e.g. Android DPAD_CENTER 23)
      if (isOkKey(e) && e.key !== 'Enter') {
        const active = document.activeElement as HTMLElement | null;
        if (active && active !== document.body && !isEditableElement(active)) {
          e.preventDefault();
          active.click();
          return;
        }
      }

      const direction = mapRemoteDirection(e);
      if (!direction) return;

      const active = document.activeElement as HTMLElement | null;
      if (shouldLetElementHandleArrow(active, direction)) {
        return;
      }

      const moved = moveFocusInDirection(direction);
      if (moved) {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

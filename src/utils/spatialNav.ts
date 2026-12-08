export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface FocusRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface FocusCandidate<T = HTMLElement> {
  item: T;
  rect: FocusRect;
  isSecondary?: boolean;
}

export interface DirectionalNavOptions {
  currentIsSecondary?: boolean;
}

export interface KeyEventLike {
  key?: string;
  code?: string;
  keyCode?: number;
}

export function mapRemoteDirection(e: KeyEventLike): NavDirection | null {
  const k = e.key || '';
  const kc = e.keyCode ?? 0;

  if (k === 'ArrowUp' || k === 'Up' || k === 'DPAD_UP' || kc === 38 || kc === 19) return 'up';
  if (k === 'ArrowDown' || k === 'Down' || k === 'DPAD_DOWN' || kc === 40 || kc === 20) return 'down';
  if (k === 'ArrowLeft' || k === 'Left' || k === 'DPAD_LEFT' || kc === 37 || kc === 21) return 'left';
  if (k === 'ArrowRight' || k === 'Right' || k === 'DPAD_RIGHT' || kc === 39 || kc === 22) return 'right';

  return null;
}

export function isOkKey(e: KeyEventLike): boolean {
  const k = e.key || '';
  const code = e.code || '';
  const kc = e.keyCode ?? 0;
  return (
    k === 'Enter' ||
    k === 'Select' ||
    k === 'Accept' ||
    k === 'DPAD_CENTER' ||
    code === 'NumpadEnter' ||
    kc === 13 ||
    kc === 23
  );
}

export function isBackKey(e: KeyEventLike, insideTextInput = false): boolean {
  const k = e.key || '';
  const kc = e.keyCode ?? 0;
  if (
    k === 'Escape' ||
    k === 'GoBack' ||
    k === 'BrowserBack' ||
    k === 'XF86Back' ||
    kc === 10009 ||
    kc === 461 ||
    kc === 4
  ) {
    return true;
  }
  if (!insideTextInput && k === 'Backspace') {
    return true;
  }
  return false;
}

export function isEditableElement(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  if (tag === 'input') {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'email', 'password', 'search', 'url', 'tel', 'number'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

export function shouldLetElementHandleArrow(
  el: Element | null | undefined,
  direction: NavDirection
): boolean {
  if (!el) return false;
  if (el.getAttribute('data-spatial-pass') === 'true') {
    return false;
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'select') {
    return direction === 'up' || direction === 'down';
  }

  if (tag === 'textarea') {
    const ta = el as HTMLTextAreaElement;
    const val = ta.value || '';
    if (val.length === 0) return false;
    if (direction === 'left' && ta.selectionStart === 0 && ta.selectionEnd === 0) return false;
    if (direction === 'right' && ta.selectionStart === ta.selectionEnd && ta.selectionEnd === val.length) {
      return false;
    }
    return true;
  }

  if (tag === 'input') {
    const input = el as HTMLInputElement;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'range') {
      return direction === 'left' || direction === 'right';
    }
    if (['text', 'email', 'password', 'search', 'url', 'tel', 'number'].includes(type)) {
      if (direction === 'up' || direction === 'down') {
        return false;
      }
      const val = input.value || '';
      if (val.length === 0) {
        return false;
      }
      try {
        const start = input.selectionStart;
        const end = input.selectionEnd;
        if (typeof start === 'number' && typeof end === 'number') {
          if (direction === 'left' && start === 0 && end === 0) return false;
          if (direction === 'right' && start === end && end >= val.length) return false;
        }
      } catch {
        // Inputs like type="email" or type="number" can throw or return null in some runtimes
      }
      return true;
    }
  }
  return false;
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd >= bStart && bEnd >= aStart) return 0;
  if (aEnd < bStart) return bStart - aEnd;
  return aStart - bEnd;
}

function intervalOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function isRectContained(inner: FocusRect, outer: FocusRect, tolerance = 8): boolean {
  const ix = inner.left + inner.width / 2;
  const iy = inner.top + inner.height / 2;
  const centerInside =
    ix >= outer.left - tolerance &&
    ix <= outer.right + tolerance &&
    iy >= outer.top - tolerance &&
    iy <= outer.bottom + tolerance;
  const boundsInside =
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance;
  return centerInside && boundsInside;
}

export function findBestDirectionalCandidate<T>(
  currentRect: FocusRect,
  candidates: FocusCandidate<T>[],
  direction: NavDirection,
  options: DirectionalNavOptions = {}
): T | null {
  const cx = currentRect.left + currentRect.width / 2;
  const cy = currentRect.top + currentRect.height / 2;
  const currentIsSecondary = Boolean(options.currentIsSecondary);

  let bestItem: T | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const r = candidate.rect;
    if (r.width <= 0 || r.height <= 0) continue;

    // Do not get trapped inside a card's own corner overlay quick-action icons when navigating away from a primary element
    if (!currentIsSecondary && candidate.isSecondary && isRectContained(r, currentRect)) {
      continue;
    }

    const nx = r.left + r.width / 2;
    const ny = r.top + r.height / 2;

    let dPrimary = 0;
    let dCrossCenter = 0;
    let dCrossGap = 0;

    if (direction === 'right') {
      if (nx <= cx + 2) continue;
      dPrimary = nx - cx;
      dCrossCenter = Math.abs(ny - cy);
      dCrossGap = intervalGap(currentRect.top, currentRect.bottom, r.top, r.bottom);
    } else if (direction === 'left') {
      if (nx >= cx - 2) continue;
      dPrimary = cx - nx;
      dCrossCenter = Math.abs(ny - cy);
      dCrossGap = intervalGap(currentRect.top, currentRect.bottom, r.top, r.bottom);
    } else if (direction === 'down') {
      if (ny <= cy + 2) continue;
      dPrimary = ny - cy;
      dCrossCenter = Math.abs(nx - cx);
      dCrossGap = intervalGap(currentRect.left, currentRect.right, r.left, r.right);
      // Skip shorter elements sitting on the exact same horizontal row when navigating down
      if (
        dCrossGap > 0 &&
        intervalOverlap(currentRect.top, currentRect.bottom, r.top, r.bottom) >=
          Math.min(currentRect.height, r.height) * 0.5
      ) {
        continue;
      }
    } else {
      if (ny >= cy - 2) continue;
      dPrimary = cy - ny;
      dCrossCenter = Math.abs(nx - cx);
      dCrossGap = intervalGap(currentRect.left, currentRect.right, r.left, r.right);
      // Skip shorter elements sitting on the exact same horizontal row when navigating up
      if (
        dCrossGap > 0 &&
        intervalOverlap(currentRect.top, currentRect.bottom, r.top, r.bottom) >=
          Math.min(currentRect.height, r.height) * 0.5
      ) {
        continue;
      }
    }

    // Strongly favor candidates whose perpendicular projection overlaps the current element (same row/column),
    // and prioritize primary-axis proximity so wide elements navigate cleanly into split rows without jumping rows diagonally.
    const overlapPenalty = dCrossGap > 0 ? dCrossGap * 6 + 600 : 0;
    const secondaryPenalty = !currentIsSecondary && candidate.isSecondary ? 500 : 0;
    const score = dPrimary * 2.0 + dCrossCenter * 0.25 + overlapPenalty + secondaryPenalty;

    if (score < bestScore) {
      bestScore = score;
      bestItem = candidate.item;
    }
  }

  return bestItem;
}

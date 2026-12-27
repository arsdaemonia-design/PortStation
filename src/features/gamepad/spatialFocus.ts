export type Direction = 'up' | 'down' | 'left' | 'right';

export function isShown(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

/** Moves focus to the closest visible element in a direction. False when there is none. */
export function moveSpatialFocus(
  root: HTMLElement,
  direction: Direction,
  selector = '[data-pad]',
  // How much a sideways offset counts when moving up or down. Low values never skip a row.
  sidewaysWeight = 0.35,
  accept: (item: HTMLElement) => boolean = () => true
): boolean {
  const items = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (item) => !item.matches(':disabled') && isShown(item) && accept(item)
  );
  if (!items.length) return false;
  const current = document.activeElement as HTMLElement | null;
  if (!current || !items.includes(current)) {
    focusItem(items[0]);
    return true;
  }

  const from = current.getBoundingClientRect();
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'down' || direction === 'right' ? 1 : -1;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  // A bar pinned over a scrolled list covers its rows: it comes after all of them.
  const PINNED = '.is-pinned';
  const leavesList = !horizontal && !current.closest(PINNED);
  for (const item of items) {
    if (item === current) continue;
    const to = item.getBoundingClientRect();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    // Sideways moves stay on the same row.
    if (horizontal && (to.bottom <= from.top || to.top >= from.bottom)) continue;
    // And up or down always change row: the focused card is raised a little, so its neighbours are not level with it.
    const middle = to.top + to.height / 2;
    if (!horizontal && middle > from.top && middle < from.bottom) continue;
    const forward = (horizontal ? dx : dy) * sign;
    if (forward <= 4) continue;
    const last = leavesList && item.closest(PINNED) ? 1e6 : 0;
    const score = last + forward + Math.abs(horizontal ? dy : dx) * (horizontal ? 2 : sidewaysWeight);
    if (score < bestScore) {
      bestScore = score;
      best = item;
    }
  }
  if (!best) return false;
  focusItem(best);
  return true;
}

function focusItem(item: HTMLElement) {
  item.focus({ preventScroll: true });
  item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

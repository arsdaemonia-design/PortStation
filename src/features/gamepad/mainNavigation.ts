import type { PadAction } from '../../hooks/useGamepadNavigation';
import { CONTROLS, modalScope, topModal } from './modalNavigation';
import { openSelectMenu } from './selectMenu';
import { isShown, moveSpatialFocus } from './spatialFocus';

/**
 * Outside dialogs the screen has three areas. Up and down stay inside one while they can;
 * each area remembers where the focus was, so coming back never starts over.
 */
type Area = 'sidebar' | 'topbar' | 'content';
export type PadArea = Area;

const ROOTS: Record<Area, string> = {
  sidebar: '.portcave-sidebar',
  topbar: '.portcave-topbar',
  content: '.portcave-main',
};
const STOPS = `${CONTROLS}, [data-pad-stop]`;
const CARDS = '.game-card, .catalog-port-card, .big-poster';
/** Where to land on a screen that was not visited yet. */
const FIRST_IN_CONTENT = ['.console-tile', '.game-card [data-pad]', '.game-card[data-pad-stop]', '.catalog-port-card', '.btn-primary'];

const remembered: Partial<Record<Area, HTMLElement>> = {};
const rememberedInModal = new WeakMap<Element, HTMLElement>();
let lastArea: Area = 'content';

function areaOf(element: Element | null): Area | null {
  if (!element || element.closest('.modal-backdrop')) return null;
  if (element.closest(ROOTS.sidebar)) return 'sidebar';
  if (element.closest(ROOTS.topbar)) return 'topbar';
  return element.closest(ROOTS.content) ? 'content' : null;
}

function isStop(area: Area, element: HTMLElement): boolean {
  if (areaOf(element) !== area) return false;
  // A card is a single stop: its small buttons are also in its details.
  const card = element.closest(CARDS);
  if (card && card !== element && !element.matches('[data-pad]')) return false;
  return !element.closest('[data-pad-skip], .carousel-arrow-btn, .curiosity-toast');
}

function focus(element: HTMLElement | undefined | null): boolean {
  if (!element) return false;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  return document.activeElement === element;
}

function usable(area: Area, element: HTMLElement | undefined): element is HTMLElement {
  return !!element?.isConnected && !element.matches(':disabled') && isShown(element) && isStop(area, element);
}

function firstIn(area: Area): HTMLElement | undefined {
  const root = document.querySelector(ROOTS[area]);
  if (!root) return undefined;
  const preferred =
    area === 'content' ? FIRST_IN_CONTENT : area === 'topbar' ? ['.portcave-search-input'] : ['.nav-item.active', '.nav-item'];
  for (const selector of [...preferred, STOPS]) {
    const found = Array.from(root.querySelectorAll<HTMLElement>(selector)).find((item) => usable(area, item));
    if (found) return found;
  }
  return undefined;
}

export function enterArea(area: Area): boolean {
  const last = remembered[area];
  return focus(usable(area, last) ? last : firstIn(area));
}

/** After changing screen: keeps a focus already placed there, otherwise goes to the first item. */
export function focusNewContent() {
  if (topModal() || areaOf(document.activeElement) === 'content') return;
  delete remembered.content;
  enterArea('content');
}

/** Puts the focus inside the dialog that just opened, or back where it was before it. */
export function syncFocusWithModal() {
  const modal = topModal();
  if (!modal) {
    if (!areaOf(document.activeElement)) enterArea(lastArea);
    return;
  }
  const scope = modalScope(modal);
  if (scope.contains(document.activeElement)) return;
  const last = scope === modal ? rememberedInModal.get(modal) : undefined;
  const items = Array.from(scope.querySelectorAll<HTMLElement>(CONTROLS)).filter(isShown);
  focus(
    (last?.isConnected && isShown(last) ? last : null) ??
      items.find((item) => item.matches('[data-pad-first]')) ??
      items.find((item) => item.matches('[role="tab"][aria-selected="true"]')) ??
      items[0]
  );
}

/** Follows every focus change, including those made with the mouse or the keyboard. */
export function trackFocus() {
  const onFocus = (event: FocusEvent) => {
    const element = event.target as HTMLElement;
    const modal = element.closest?.('.modal-backdrop');
    if (modal) rememberedInModal.set(modal, element);
    const area = areaOf(element);
    if (!area) return;
    remembered[area] = element;
    lastArea = area;
  };
  document.addEventListener('focusin', onFocus);
  return () => document.removeEventListener('focusin', onFocus);
}

/** Moves or activates. Views decide what "back" and the shoulder buttons do. */
export function handleMainPad(action: PadAction): void {
  const active = document.activeElement as HTMLElement | null;
  const area = areaOf(active);
  if (!active || !area || !usable(area, active)) {
    // The focus was lost, e.g. its element disappeared: recover it before moving.
    enterArea(area ?? lastArea);
    return;
  }
  if (action === 'confirm' || action === 'action_x') {
    if (active instanceof HTMLSelectElement) openSelectMenu(active);
    else active.click();
    return;
  }
  if (action !== 'up' && action !== 'down' && action !== 'left' && action !== 'right') return;
  const root = document.querySelector<HTMLElement>(ROOTS[area]);
  if (root && moveSpatialFocus(root, action, STOPS, 0.35, (item) => isStop(area, item))) return;
  if (area === 'sidebar') {
    if (action === 'right') enterArea('content');
  } else if (action === 'left') enterArea('sidebar');
  else if (area === 'content' && action === 'up') enterArea('topbar');
  else if (area === 'topbar' && action === 'down') enterArea('content');
}

/** Presses "Jugar" of the open sheet or of the focused card. False when neither is there. */
export function playFocusedGame(): boolean {
  const scope = topModal() ?? document.activeElement?.closest(CARDS);
  const play = scope?.querySelector<HTMLElement>('[data-play]');
  play?.click();
  return !!play;
}

export function currentArea(): Area | null {
  return areaOf(document.activeElement);
}

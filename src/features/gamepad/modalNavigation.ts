import type { PadAction } from '../../hooks/useGamepadNavigation';
import { openSelectMenu } from './selectMenu';
import { moveSpatialFocus } from './spatialFocus';

// B already closes the dialog, so its ✕ is not a stop.
export const CONTROLS = ['button:not(.btn-close)', 'input:not([type="file"])', 'select', 'textarea', 'summary']
  .map((item) => `${item}:not([tabindex="-1"])`)
  .join(',');

export function topModal(): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>('.modal-backdrop')).pop();
}

/** An open menu takes the focus from the rest of its dialog. */
export function modalScope(modal: HTMLElement): HTMLElement {
  return modal.querySelector<HTMLElement>('[role="menu"]') ?? modal;
}

/** Lets the controller move through the dialog on top. "back" stays with the caller. */
export function handleModalPad(action: PadAction): void {
  const modal = topModal();
  if (!modal) return;
  const focused = document.activeElement instanceof HTMLElement && modal.contains(document.activeElement)
    ? document.activeElement
    : null;

  if (action === 'lb' || action === 'rb') {
    const tabs = Array.from(modal.querySelectorAll<HTMLElement>('[role="tab"]'));
    const current = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
    const next = tabs[current + (action === 'rb' ? 1 : -1)];
    next?.click();
    next?.focus();
    return;
  }
  if (action === 'confirm') {
    if (focused instanceof HTMLSelectElement) openSelectMenu(focused);
    else if (!isTextField(focused)) focused?.click();
    return;
  }
  if (action !== 'up' && action !== 'down' && action !== 'left' && action !== 'right') return;

  const sideways = action === 'left' || action === 'right';
  if (sideways && focused instanceof HTMLInputElement && focused.type === 'range') {
    stepRange(focused, action === 'right');
    return;
  }
  if (moveSpatialFocus(modalScope(modal), action, CONTROLS, 0.02) || sideways) return;
  // Long texts have nothing to focus: scroll them instead.
  const scrollable = Array.from(modal.querySelectorAll<HTMLElement>('*')).find(
    (item) => item.scrollHeight > item.clientHeight + 4 && getComputedStyle(item).overflowY === 'auto'
  );
  scrollable?.scrollBy({ top: action === 'down' ? 160 : -160, behavior: 'smooth' });
}

function isTextField(element: HTMLElement | null): boolean {
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && !['checkbox', 'radio', 'range'].includes(element.type);
}

function stepRange(range: HTMLInputElement, forward: boolean) {
  // React only notices changes made through the original setter.
  const next = document.createElement('input');
  next.type = 'range';
  next.min = range.min;
  next.max = range.max;
  next.step = range.step;
  next.value = range.value;
  if (forward) next.stepUp();
  else next.stepDown();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(range, next.value);
  range.dispatchEvent(new Event('input', { bubbles: true }));
}

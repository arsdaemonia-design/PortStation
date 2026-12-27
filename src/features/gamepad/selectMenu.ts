import type { PadAction } from '../../hooks/useGamepadNavigation';
import { moveSpatialFocus } from './spatialFocus';
import './selectMenu.css';

let open: { menu: HTMLElement; close: () => void } | null = null;

/** The browser does not let a controller open a <select>, so its options are listed here. */
export function openSelectMenu(select: HTMLSelectElement) {
  open?.close();
  const menu = document.createElement('div');
  menu.className = 'pad-select';
  const list = document.createElement('div');
  list.className = 'pad-select-list';
  const close = () => {
    menu.remove();
    open = null;
    select.focus();
  };
  Array.from(select.options).forEach((option, index) => {
    if (option.disabled) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.textContent;
    button.setAttribute('aria-pressed', String(index === select.selectedIndex));
    button.onclick = () => {
      const changed = index !== select.selectedIndex;
      close();
      if (!changed) return;
      select.selectedIndex = index;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    list.append(button);
  });
  menu.onclick = (event) => {
    if (event.target === menu) close();
  };
  menu.append(list);
  document.body.append(menu);
  open = { menu, close };
  (list.querySelector<HTMLElement>('[aria-pressed="true"]') ?? list.querySelector('button'))?.focus();
}

/** True while the list is open: it takes every button. */
export function handleSelectMenu(action: PadAction): boolean {
  if (!open) return false;
  if (action === 'back') open.close();
  else if (action === 'up' || action === 'down') moveSpatialFocus(open.menu, action, 'button');
  else if (action === 'confirm' && open.menu.contains(document.activeElement)) {
    (document.activeElement as HTMLElement).click();
  }
  return true;
}

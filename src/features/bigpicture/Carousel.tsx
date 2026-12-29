import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, SyntheticEvent, TouchEvent, WheelEvent } from 'react';
import { consoleIcon } from '../station/consoleIcons';
import { capturesOf } from '../station/GameSheet';
import { useGameInfo } from '../station/gameInfo';
import { wantsStationCovers } from '../station/useStation';
import './Carousel.css';

/** Focus must rest on a game this long before its review is looked up. */
const SETTLE_MS = 500;
const WHEEL_STEP_MS = 140;
/** A finger that moves less than this is a tap. */
const SWIPE_PX = 30;
/** Consoles drawn on each side of the centre. */
const SIDE_ITEMS = 3;

const hideBroken = (event: SyntheticEvent<HTMLImageElement>) => {
  event.currentTarget.style.display = 'none';
};

export interface WheelItem {
  id: string;
  name: string;
  shortName: string;
  accent: string;
  state: string;
  covers: string[];
}

/** Moves along the wheel, which has no ends. */
export function stepWheel(root: HTMLElement, steps: number) {
  const items = Array.from(root.querySelectorAll<HTMLElement>('.wheel-item'));
  if (!items.length) return;
  const current = Math.max(0, items.findIndex((item) => item.classList.contains('is-selected')));
  items[(current + (steps % items.length) + items.length) % items.length].focus({ preventScroll: true });
}

/** One console at a time, like the launchers of the Raspberry Pi. */
export function ConsoleWheel({ items, selectedId, onSelect, onOpen }: {
  items: WheelItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const pressed = useRef<number | null>(null);
  const lastStep = useRef(0);
  const dragStart = useRef<number | null>(null);
  const index = Math.max(0, items.findIndex((item) => item.id === selectedId));
  const selected = items[index];
  if (!selected) return null;
  // With enough consoles both sides are always full: the last one comes before the first.
  const isLoop = items.length > SIDE_ITEMS * 2 + 1;
  const offsetOf = (position: number) => {
    const offset = position - index;
    if (!isLoop || Math.abs(offset) <= items.length / 2) return offset;
    return offset - Math.sign(offset) * items.length;
  };

  const onWheel = (event: WheelEvent) => {
    const now = performance.now();
    if (now - lastStep.current < WHEEL_STEP_MS || !rootRef.current) return;
    lastStep.current = now;
    stepWheel(rootRef.current, event.deltaY + event.deltaX > 0 ? 1 : -1);
  };

  const onTouchMove = (event: TouchEvent) => {
    if (dragStart.current === null) return;
    rootRef.current?.classList.add('is-dragging');
    rootRef.current?.style.setProperty('--drag', `${event.touches[0].clientX - dragStart.current}px`);
  };
  const onTouchEnd = (event: TouchEvent) => {
    const root = rootRef.current;
    if (!root || dragStart.current === null) return;
    const distance = event.type === 'touchcancel' ? 0 : event.changedTouches[0].clientX - dragStart.current;
    dragStart.current = null;
    root.classList.remove('is-dragging');
    root.style.removeProperty('--drag');
    if (Math.abs(distance) < SWIPE_PX) return;
    const step = root.querySelector<HTMLElement>('.wheel-item')?.offsetWidth || distance;
    const steps = -Math.sign(distance) * Math.max(1, Math.round(Math.abs(distance) / step));
    stepWheel(root, steps);
    // Android does not report the focus until the screen has been tapped once.
    onSelect(items[(index + (steps % items.length) + items.length) % items.length].id);
  };

  return (
    <div
      className="wheel"
      ref={rootRef}
      style={{ '--box': selected.accent } as CSSProperties}
      onWheel={onWheel}
      onTouchStart={(event) => { dragStart.current = event.touches[0].clientX; }}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      <div className="wheel-covers" aria-hidden="true">
        {selected.covers.map((cover) => <img key={cover} src={cover} alt="" onError={hideBroken} />)}
      </div>
      <div className="wheel-band">
        <div className="wheel-track">
          {items.map((item, position) => {
            const icon = consoleIcon(item.id);
            return (
              <button
                key={item.id}
                type="button"
                data-pad
                data-system={item.id}
                className={`wheel-item ${position === index ? 'is-selected' : ''} ${Math.abs(offsetOf(position)) > SIDE_ITEMS ? 'is-far' : ''}`}
                style={{ '--offset': offsetOf(position) } as CSSProperties}
                aria-label={`Abrir ${item.name}: ${item.state}`}
                onPointerDown={() => { pressed.current = index; }}
                onFocus={() => onSelect(item.id)}
                onClick={() => {
                  // With the mouse or touch, the first click only brings a console to the centre.
                  const wasCentred = pressed.current === null || pressed.current === position;
                  pressed.current = null;
                  if (wasCentred) onOpen(item.id);
                  else onSelect(item.id);
                }}
              >
                {icon ? <img src={icon} alt="" draggable={false} /> : <span>{item.shortName}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="wheel-info">
        <h1>{selected.name}</h1>
        <p>{selected.state}</p>
      </div>
    </div>
  );
}

export interface PosterItem {
  id: string;
  title: string;
  cover?: string;
  facts: (string | null | undefined)[];
  synopsis?: string;
  /** Names of its console, to look up the review of a ROM. */
  platforms?: string[];
}

function Poster({ item, disabled, onFocus, onPlay, onOpen }: {
  item: PosterItem;
  disabled: boolean;
  onFocus: () => void;
  onPlay: () => void;
  onOpen: () => void;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <li className="big-poster">
      <button type="button" data-pad className="poster-hit" aria-label={`Ficha de ${item.title}`} onFocus={onFocus} onClick={onOpen}>
        {item.cover && !broken ? (
          <img src={item.cover} alt="" loading="lazy" draggable={false} onError={() => setBroken(true)} />
        ) : (
          <span className="poster-blank">{item.title}</span>
        )}
      </button>
      <span className="poster-title">{item.title}</span>
      {/* What Start presses. */}
      <button type="button" data-play hidden disabled={disabled} onClick={onPlay} />
    </li>
  );
}

/** Covers on the right; on the left, what is known about the one in focus. */
export function PosterBrowser({ items, accent, disabled, onPlay, onOpen, children }: {
  items: PosterItem[];
  accent?: string;
  disabled: boolean;
  onPlay: (id: string) => void;
  onOpen: (id: string) => void;
  children?: ReactNode;
}) {
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focused = items.find((item) => item.id === focusedId) ?? items[0];
  const [settledId, setSettledId] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettledId(focused?.id ?? null), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [focused?.id]);
  const isSettled = settledId === focused?.id;
  const platforms = isSettled && wantsStationCovers() ? focused?.platforms : undefined;
  const info = useGameInfo(focused?.title ?? '', platforms);
  // The state belongs to the previous game until the new one settles.
  const known = platforms ? info : undefined;
  const text = focused?.synopsis || known?.synopsis;
  const capture = focused && capturesOf(focused.cover)[0];

  return (
    <div className="browser" style={{ '--box': accent ?? '#38bdf8' } as CSSProperties}>
      {focused?.cover && (
        <img key={focused.id} className="browser-art" src={focused.cover} alt="" aria-hidden="true" onError={hideBroken} />
      )}
      {focused && (
        <aside className="browser-panel">
          {capture && isSettled && (
            <img key={capture} src={capture} alt="" onError={hideBroken} />
          )}
          <h2>{focused.title}</h2>
          <p className="browser-facts">
            {[...focused.facts, known?.year, known?.developers[0]].filter(Boolean).join(' · ')}
          </p>
          {text && <p className="browser-text">{text}</p>}
          {!focused.synopsis && known?.synopsis && <p className="browser-facts">Texto de Wikipedia (CC BY-SA 4.0)</p>}
        </aside>
      )}
      <div className="browser-list">
        <ul>
          {items.map((item) => (
            <Poster
              key={item.id}
              item={item}
              disabled={disabled}
              onFocus={() => setFocusedId(item.id)}
              onPlay={() => onPlay(item.id)}
              onOpen={() => onOpen(item.id)}
            />
          ))}
        </ul>
        {children}
      </div>
    </div>
  );
}

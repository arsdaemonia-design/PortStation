import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { FocusEvent, ReactNode } from 'react';
import { ArrowLeft, Download, GalleryHorizontal, LayoutGrid, Menu, X } from 'lucide-react';
import { PhysicalMediaCard } from '../../components/PhysicalMedia';
import type { PadAction } from '../../hooks/useGamepadNavigation';
import type { GameItem } from '../../types';
import { playFocusedGame } from '../gamepad/mainNavigation';
import { moveSpatialFocus } from '../gamepad/spatialFocus';
import { ConsoleTile, countLabel } from '../station/ConsoleTile';
import { GameSheet, handleSheetPad, platformsOf } from '../station/GameSheet';
import { StationMedia } from '../station/StationMedia';
import { useStation } from '../station/useStation';
import type { BigPictureStyle } from '../settings/appearance';
import { ConsoleWheel, PosterBrowser, stepWheel } from './Carousel';
import './BigPicture.css';

interface Props {
  style: BigPictureStyle;
  onStyleChange: (style: BigPictureStyle) => void;
  ports: GameItem[];
  /** False on systems without Game Station. */
  hasStation: boolean;
  githubToken: string | null;
  isGameRunning: boolean;
  padConnected: boolean;
  message: string | null;
  onLaunchPort: (game: GameItem) => void;
  onOpenUrl: (url: string) => void;
  onGameStarted: (title: string) => void;
  onExit: () => void;
}

export interface BigPictureHandle {
  handlePad: (action: PadAction) => void;
  /** The back button of Android: one step back, and out when there is none left. */
  goBack: () => void;
}

type Tab = 'ports' | 'consoles';
const PAGE_SIZE = 60;
/** Id of the user's ports among the consoles of the wheel. */
const PORTS_ID = 'ports';
/** Consoles of the wheel skipped with the triggers. */
const JUMP_CONSOLES = 5;
/** Rows skipped with the triggers. */
const JUMP_ROWS = 3;
const ARROWS: Record<string, PadAction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Escape: 'back',
  PageUp: 'lt',
  PageDown: 'rt',
};

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return <time>{now.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</time>;
}

const setFocused = (event: FocusEvent<HTMLElement>, focused: boolean) =>
  event.currentTarget.closest('.game-card')?.classList.toggle('gamepad-focused', focused);

function Card({ title, disabled, onPlay, onOpen, children }: {
  title: string;
  disabled: boolean;
  onPlay: () => void;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <li className="game-card">
      {/* `inert` keeps the 3D box, a button on its own, out of the tab order. */}
      <div ref={(node) => node?.setAttribute('inert', '')}>{children}</div>
      <h3>{title}</h3>
      <button
        type="button"
        data-pad
        className="big-hit"
        aria-label={`Ficha de ${title}`}
        onFocus={(event) => setFocused(event, true)}
        onBlur={(event) => setFocused(event, false)}
        onClick={onOpen}
      />
      {/* What Start presses; the visible one is in the sheet. */}
      <button type="button" data-play hidden disabled={disabled} onClick={onPlay} />
    </li>
  );
}

/** Full-screen view for a TV: large boxes only, driven by a controller or the arrow keys. */
export const BigPicture = forwardRef<BigPictureHandle, Props>(function BigPicture(
  { style, onStyleChange, ports, hasStation, githubToken, isGameRunning, padConnected, message, onLaunchPort, onOpenUrl, onGameStarted, onExit },
  ref
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>(!hasStation || (ports.length && style === 'boxes') ? 'ports' : 'consoles');
  const isCarousel = style === 'carousel';
  /** Only phones hide the menu. */
  const [menuOpen, setMenuOpen] = useState(false);
  const [wheelId, setWheelId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  /** Id of the port or ROM whose sheet is open. */
  const [sheetId, setSheetId] = useState<string | null>(null);
  const station = useStation({ enabled: hasStation, githubToken, version: 0 });
  const open = openId ? station.systemsById.get(openId) : undefined;
  const roms = (open && station.gamesBySystem.get(open.id)) || [];
  // Consoles with games go first: on a TV nobody wants to scroll past empty boxes.
  const consoles = useMemo(
    () =>
      [...station.systems].sort(
        (a, b) => Number(station.gamesBySystem.has(b.id)) - Number(station.gamesBySystem.has(a.id))
      ),
    [station.systems, station.gamesBySystem]
  );

  const wheelItems = useMemo(
    () => [
      ...(ports.length
        ? [{
            id: PORTS_ID,
            name: 'Tus ports',
            shortName: 'Ports',
            accent: '#2f7df6',
            state: countLabel(ports.length),
            covers: ports.flatMap((port) => port.boxArtUrl ?? []).slice(0, 5),
          }]
        : []),
      ...consoles.map((system) => {
        const games = station.gamesBySystem.get(system.id) ?? [];
        return {
          id: system.id,
          name: system.name,
          shortName: system.shortName,
          accent: system.accent,
          state: games.length ? countLabel(games.length) : system.ready ? 'Sin juegos' : 'Sin preparar',
          covers: games.flatMap((game) => station.covers[game.id] ?? []).slice(0, 5),
        };
      }),
    ],
    [ports, consoles, station.gamesBySystem, station.covers]
  );

  // After every change of screen the controller must land on something useful.
  const returnTo = useRef<string | null>(null);
  const loaded = tab === 'ports' ? ports.length > 0 : !!station.station;
  useEffect(() => {
    const root = rootRef.current;
    const target =
      (returnTo.current && root?.querySelector<HTMLElement>(`[data-system="${returnTo.current}"]`)) ||
      root?.querySelector<HTMLElement>('.big-content .is-main, .big-content .big-hit, .big-content .poster-hit, .wheel-item.is-selected') ||
      root?.querySelector<HTMLElement>('.big-content [data-pad]') ||
      root?.querySelector<HTMLElement>('[data-pad]');
    returnTo.current = null;
    target?.focus();
  }, [tab, openId, loaded, open?.ready, style]);

  const show = (next: Tab) => {
    setOpenId(null);
    setLimit(PAGE_SIZE);
    setTab(next);
    station.setError(null);
  };
  const sheetPort = open ? undefined : ports.find((port) => port.id === sheetId);
  const sheetRom = roms.find((rom) => rom.id === sheetId);
  const goBack = () => {
    if (openId) {
      returnTo.current = openId;
      setOpenId(null);
      setLimit(PAGE_SIZE);
      station.setError(null);
    } else if (isCarousel && hasStation && tab === 'ports') {
      setWheelId(PORTS_ID);
      show('consoles');
    } else {
      rootRef.current?.querySelector<HTMLElement>('.big-exit')?.focus();
    }
  };

  const lastFocused = useRef<HTMLElement | null>(null);
  const handlePad = useCallback((action: PadAction) => {
    const root = rootRef.current;
    if (!root) return;
    if (sheetId) {
      handleSheetPad(action, () => setSheetId(null));
      return;
    }
    const last = lastFocused.current;
    if (['up', 'down', 'left', 'right', 'confirm', 'action_x'].includes(action) && !root.contains(document.activeElement) && last?.isConnected) {
      last.focus();
      return;
    }
    const onWheel = !!document.activeElement?.closest('.wheel-item');
    if (onWheel && (action === 'left' || action === 'right')) stepWheel(root, action === 'left' ? -1 : 1);
    else if (onWheel && (action === 'lt' || action === 'rt')) stepWheel(root, action === 'lt' ? -JUMP_CONSOLES : JUMP_CONSOLES);
    else if (action === 'down' && !root.querySelector('.big-content')?.contains(document.activeElement) && root.querySelector('.wheel')) {
      // From the header, the closest console on screen may not be the one in the centre.
      root.querySelector<HTMLElement>('.wheel-item.is-selected')?.focus({ preventScroll: true });
    } else if (action === 'up' || action === 'down' || action === 'left' || action === 'right') moveSpatialFocus(root, action);
    else if (action === 'confirm' || action === 'action_x') {
      const focused = document.activeElement as HTMLElement | null;
      if (focused && root.contains(focused)) focused.click();
      else moveSpatialFocus(root, 'down');
    } else if (action === 'back') goBack();
    else if (action === 'lt' || action === 'rt') {
      const content = root.querySelector<HTMLElement>('.big-content');
      for (let row = 0; content && row < JUMP_ROWS; row++) moveSpatialFocus(content, action === 'lt' ? 'up' : 'down');
    } else if (action === 'lb') show('ports');
    else if (action === 'rb' && hasStation) show('consoles');
    else if (action === 'menu' && !playFocusedGame()) onExit();
  }, [sheetId, openId, tab, isCarousel, hasStation, onExit]);
  useImperativeHandle(ref, () => ({
    handlePad,
    goBack: () => {
      if (menuOpen) setMenuOpen(false);
      else if (sheetId) setSheetId(null);
      else if (openId || (isCarousel && hasStation && tab === 'ports')) goBack();
      else onExit();
    },
  }));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = ARROWS[event.key];
      if (!action || isGameRunning) return;
      event.preventDefault();
      handlePad(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePad, isGameRunning]);

  const blocked = isGameRunning || !!station.busy;
  const canPrepare = !!open?.cores.length && !!(station.station?.retroarchPath || station.station?.canInstallEngine);
  const notice = station.error ?? (station.station ? station.status : null) ?? message;

  const more = roms.length > limit && (
    <button type="button" data-pad className="big-button" onClick={() => setLimit(limit + PAGE_SIZE)}>
      Mostrar más ({roms.length - limit})
    </button>
  );
  const romPosters = open
    ? roms.slice(0, limit).map((game) => ({
        id: game.id,
        title: game.title,
        cover: station.covers[game.id],
        facts: [open.shortName, game.region],
        platforms: platformsOf(open),
      }))
    : [];
  const portPosters = ports.map((port) => ({
    id: port.id,
    title: port.title,
    cover: port.boxArtUrl,
    facts: [port.originalPlatform, port.releaseYear?.toString(), port.developer],
    synopsis: port.synopsis,
  }));

  return (
    <div className={`big-picture ${isCarousel ? 'is-carousel' : ''}`} ref={rootRef} role="dialog" aria-modal="true" aria-label="Big Picture" onFocus={(event) => { lastFocused.current = event.target; }}>
      <button type="button" data-pad className="big-menu-toggle" aria-label="Menú" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
        {menuOpen ? <X size={22} /> : <Menu size={22} />}
      </button>
      <header className={`big-header ${menuOpen ? 'is-open' : ''}`} onClick={() => setMenuOpen(false)}>
        <strong>PortStation</strong>
        <nav>
          <button type="button" data-pad aria-pressed={tab === 'ports'} onClick={() => show('ports')}>Tus ports</button>
          {hasStation && (
            <button type="button" data-pad aria-pressed={tab === 'consoles'} onClick={() => show('consoles')}>Consolas</button>
          )}
        </nav>
        <Clock />
        <button type="button" data-pad aria-label={isCarousel ? 'Cuadrícula' : 'Carrusel'} onClick={() => onStyleChange(isCarousel ? 'boxes' : 'carousel')}>
          {isCarousel ? <><LayoutGrid size={22} /> <span className="big-label">Cuadrícula</span></> : <><GalleryHorizontal size={22} /> <span className="big-label">Carrusel</span></>}
        </button>
        <button type="button" data-pad className="big-exit" aria-label="Salir" onClick={onExit}><X size={22} /> <span className="big-label">Salir</span></button>
      </header>

      <div className="big-content">
        {open ? (
          <>
            <div className="big-title">
              <button type="button" data-pad className="big-button" onClick={goBack}><ArrowLeft size={22} /> Consolas</button>
              <h1>{open.name}</h1>
              <span>{countLabel(roms.length)}</span>
            </div>
            {!open.ready && (
              <div className="big-empty">
                {station.station?.macos && open.cores.length > 0 && !open.customEmulator && (
                  <p>En Mac usa RetroArch Universal (Metal) de su web oficial, no el de la App Store ni el de Intel.</p>
                )}
                {canPrepare ? (
                  <button type="button" data-pad className="big-button is-main" disabled={!!station.busy} onClick={() => void station.prepare(open)}>
                    <Download size={22} /> Preparar {open.shortName}
                  </button>
                ) : (
                  <p>Falta su emulador. Sal de Big Picture y elígelo en Configuración → Consolas.</p>
                )}
              </div>
            )}
            {roms.length === 0 && open.ready && (
              <p className="big-empty">Todavía no hay juegos. Sal de Big Picture y añade su carpeta en Game Station.</p>
            )}
            {isCarousel ? roms.length > 0 && (
              <PosterBrowser
                items={romPosters}
                accent={open.accent}
                disabled={blocked || !open.ready}
                onPlay={(id) => {
                  const game = roms.find((rom) => rom.id === id);
                  if (game) void station.launch(game, onGameStarted);
                }}
                onOpen={setSheetId}
              >
                {more}
              </PosterBrowser>
            ) : (
            <ul className="big-grid">
              {roms.slice(0, limit).map((game) => (
                <Card
                  key={game.id}
                  title={game.title}
                  disabled={blocked || !open.ready}
                  onPlay={() => void station.launch(game, onGameStarted)}
                  onOpen={() => setSheetId(game.id)}
                >
                  <StationMedia console={open.console} shortName={open.shortName} title={game.title} cover={station.covers[game.id]} />
                </Card>
              ))}
            </ul>
            )}
            {!isCarousel && more}
          </>
        ) : tab === 'consoles' && isCarousel ? (
          <ConsoleWheel
            items={wheelItems}
            selectedId={wheelId}
            onSelect={setWheelId}
            onOpen={(id) => (id === PORTS_ID ? show('ports') : setOpenId(id))}
          />
        ) : tab === 'consoles' ? (
          <ul className="console-grid">
            {consoles.map((system) => (
              <li key={system.id}>
                <ConsoleTile
                  system={system}
                  gameCount={station.gamesBySystem.get(system.id)?.length ?? 0}
                  onOpen={() => setOpenId(system.id)}
                />
              </li>
            ))}
          </ul>
        ) : ports.length === 0 ? (
          <p className="big-empty">Tu biblioteca de ports está vacía. Sal de Big Picture y añade una carpeta.</p>
        ) : isCarousel ? (
          <PosterBrowser
            items={portPosters}
            disabled={blocked}
            onPlay={(id) => {
              const port = ports.find((item) => item.id === id);
              if (port) onLaunchPort(port);
            }}
            onOpen={setSheetId}
          />
        ) : (
          <ul className="big-grid">
            {ports.map((game) => (
              <Card key={game.id} title={game.title} disabled={blocked} onPlay={() => onLaunchPort(game)} onOpen={() => setSheetId(game.id)}>
                <PhysicalMediaCard game={game} />
              </Card>
            ))}
          </ul>
        )}
      </div>

      {sheetPort && (
        <GameSheet
          title={sheetPort.title}
          facts={[sheetPort.originalPlatform, sheetPort.releaseYear?.toString(), sheetPort.developer]}
          synopsis={sheetPort.synopsis}
          developer={sheetPort.developer}
          onOpenUrl={onOpenUrl}
          cover={sheetPort.boxArtUrl}
          notice={message}
          disabled={blocked}
          onPlay={() => onLaunchPort(sheetPort)}
          onClose={() => setSheetId(null)}
        />
      )}
      {sheetRom && open && (
        <GameSheet
          title={sheetRom.title}
          facts={[open.name, sheetRom.region]}
          platforms={platformsOf(open)}
          onOpenUrl={onOpenUrl}
          cover={station.covers[sheetRom.id]}
          notice={open.ready ? notice : `Antes hay que preparar ${open.shortName}.`}
          disabled={blocked || !open.ready}
          onPlay={() => void station.launch(sheetRom, onGameStarted)}
          onClose={() => setSheetId(null)}
        />
      )}

      <footer className="big-footer">
        <span role="status" className={station.error ? 'is-error' : ''}>{notice}</span>
        {padConnected ? (
          <span className="big-pad-keys">A Ver más · Start Jugar · B Volver · View Salir · LB / RB Cambiar de sección · LT / RT {isCarousel && tab === 'consoles' && !open ? 'Saltar consolas' : 'Saltar filas'}</span>
        ) : (
          <span className="big-keys">Flechas Mover · Re Pág / Av Pág Saltar filas · Intro Abrir · Esc Volver · F11 Salir</span>
        )}
      </footer>
    </div>
  );
});

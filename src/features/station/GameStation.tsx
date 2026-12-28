import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { ArrowLeft, Download, FolderOpen, FolderPlus, Gamepad2, Play, RefreshCw, Settings, SlidersHorizontal, Unlink } from 'lucide-react';
import { androidEmulators, pickAndroidFolder } from './android';
import { AndroidAccess, AndroidBlackScreen, AndroidCoreGuide, AndroidEmulatorGuide, useAndroidAccess } from './AndroidSetup';
import { ConsoleTile, countLabel } from './ConsoleTile';
import { EmulatorSelect } from './EmulatorSelect';
import { GameSheet, handleSheetPad, platformsOf } from './GameSheet';
import { StationMedia } from './StationMedia';
import { useDetectedEmulators, useStation } from './useStation';
import type { PadAction } from '../../hooks/useGamepadNavigation';
import { topModal } from '../gamepad/modalNavigation';
import type { EmulatedGame, PadPlusStatus, StationStatus, StationSystem } from './types';
import './GameStation.css';

interface CatalogEntry {
  title: string;
  originalPlatform: string;
}

interface Props {
  isTauri: boolean;
  searchQuery: string;
  isGameRunning: boolean;
  /** Optional; raises GitHub's hourly limit when looking for covers. */
  githubToken: string | null;
  /** Console names chosen in the sidebar, or null for all of them. */
  consoles: string[] | null;
  /** `null` goes back to all the consoles. */
  onSelectConsole: (consoleName: string | null) => void;
  /** Changes when the consoles were edited in Settings. */
  version: number;
  onChooseConsoles: () => void;
  /** Number of games per console, for the sidebar counters. */
  onCountsChange: (counts: Record<string, number>) => void;
  /** Tells the app that a program took over the controller. */
  onGameStarted: (title: string) => void;
  onOpenNativePort: (title: string) => void;
  onOpenUrl: (url: string) => void;
}

export interface GameStationHandle {
  /** Closes the open console. Returns false when there is nothing to go back to. */
  goBack: () => boolean;
  /** Gives the button to the open game sheet. False when there is none. */
  handleSheet: (action: PadAction) => boolean;
}

const PAGE_SIZE = 60;
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// The 3D box opens with the same class the library uses for the controller.
const markFocused = (event: FocusEvent<HTMLElement>) =>
  event.currentTarget.closest('.game-card')?.classList.add('gamepad-focused');
const clearFocused = (event: FocusEvent<HTMLElement>) =>
  event.currentTarget.closest('.game-card')?.classList.remove('gamepad-focused');

function MacRetroArchNote() {
  return (
    <p className="station-hint is-warning">
      En Mac usa RetroArch <strong>Universal (Metal)</strong>, el <strong>RetroArch_Metal.dmg</strong> de su web oficial. La
      edición de la App Store no puede abrir los cores de PortStation, y la de Intel no carga los cores de Apple Silicon.
    </p>
  );
}

export const GameStation = forwardRef<GameStationHandle, Props>(function GameStation(
  { isTauri, searchQuery, isGameRunning, githubToken, consoles, onSelectConsole, version, onChooseConsoles, onCountsChange, onGameStarted, onOpenNativePort, onOpenUrl },
  ref
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const {
    station, systems, systemsById, gamesBySystem, covers, busy, status, percent, error, setError, run, prepare, launch,
  } = useStation({ enabled: isTauri, githubToken, version });
  const android = !!station?.android;
  const access = useAndroidAccess(android);
  /** Core being installed by hand, and whether its file was already downloaded. */
  const [pendingCore, setPendingCore] = useState<{ systemId: string; coreId: string; downloaded: boolean } | null>(null);
  const detected = useDetectedEmulators(isTauri && !!station && !android);
  const [padplus, setPadplus] = useState<PadPlusStatus | null>(null);
  const [nativePorts, setNativePorts] = useState<Map<string, string>>(new Map());
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const sheetGame = sheetId ? station?.games.find((game) => game.id === sheetId) : undefined;
  const closeSheet = () => setSheetId(null);

  useEffect(() => {
    if (!isTauri) return;
    invoke<PadPlusStatus>('get_padplus_status').then(setPadplus).catch(console.error);
    invoke<CatalogEntry[]>('list_catalog_ports')
      .then((ports) =>
        setNativePorts(new Map(ports.map((port) => [`${port.originalPlatform}|${normalize(port.title)}`, port.title])))
      )
      .catch(console.error);
  }, [isTauri]);

  const filterKey = consoles?.join('|') ?? 'all';
  useEffect(() => setLimit(PAGE_SIZE), [filterKey, searchQuery]);

  useImperativeHandle(ref, () => ({
    goBack: () => {
      if (consoles) onSelectConsole(null);
      return !!consoles;
    },
    handleSheet: (action) => {
      if (sheetGame) handleSheetPad(action, closeSheet);
      return !!sheetGame;
    },
  }));

  // Every screen starts at the top, even if the previous one was scrolled down.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0 });
  }, [filterKey]);

  // The "back" button of the mouse and Esc also return to the consoles.
  const canGoBack = !!consoles;
  useEffect(() => {
    if (!canGoBack) return;
    const isCovered = () => !!topModal() || !!document.querySelector('.big-picture');
    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== 3 || isCovered()) return;
      event.preventDefault();
      onSelectConsole(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
      if (event.key === 'Escape' && !typing && !isCovered()) onSelectConsole(null);
    };
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [canGoBack]);

  useEffect(() => {
    onCountsChange(Object.fromEntries(systems.map((system) => [system.console, gamesBySystem.get(system.id)?.length ?? 0])));
  }, [systems, gamesBySystem, onCountsChange]);

  const shownSystems = useMemo(
    () => systems.filter((system) => !consoles || consoles.includes(system.console)),
    // `filterKey` stands for the contents of `consoles`.
    [systems, filterKey]
  );
  const selected = consoles && shownSystems.length === 1 ? shownSystems[0] : undefined;

  // Going back leaves the focus on the console that was open.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (selected) opened.current = selected.id;
    else if (!consoles && opened.current) {
      const box = rootRef.current?.querySelector<HTMLElement>(`[data-system="${opened.current}"]`);
      opened.current = null;
      box?.focus();
    }
  });

  // The front page shows consoles; games only appear inside one or when searching.
  const query = normalize(searchQuery);
  const showGames = !!selected || !!query;
  const games = useMemo(
    () =>
      showGames
        ? shownSystems
            .flatMap((system) => gamesBySystem.get(system.id) ?? [])
            .filter((game) => !query || normalize(game.title).includes(query))
        : [],
    [showGames, shownSystems, gamesBySystem, query]
  );

  const nativeTitle = (game: EmulatedGame) =>
    systemsById
      .get(game.systemId)
      ?.portPlatforms.map((platform) => nativePorts.get(`${platform}|${normalize(game.title)}`))
      .find(Boolean);

  const sheetNative = sheetGame && nativeTitle(sheetGame);

  const pickFolder = (defaultPath: string | null) =>
    (android ? pickAndroidFolder() : invoke<string | null>('pick_folder', { defaultPath })).catch((err) => {
      setError(String(err));
      return null;
    });

  const addCollection = async () => {
    const path = await pickFolder(null);
    if (path) await run('Buscando juegos…', () => invoke<StationStatus>('add_rom_collection', { path }));
  };

  const chooseFolder = async (system: StationSystem) => {
    const path = await pickFolder(system.folder);
    if (path) {
      await run(`Buscando juegos de ${system.shortName}…`, () =>
        invoke<StationStatus>('set_system_folder', { systemId: system.id, path })
      );
    }
  };

  const chooseEmulator = (system: StationSystem, path: string | null) =>
    run('Guardando…', () => invoke<StationStatus>('set_system_emulator', { systemId: system.id, path }));

  const downloadCore = async (system: StationSystem, coreId: string) => {
    if (await prepare(system, coreId)) setPendingCore({ systemId: system.id, coreId, downloaded: true });
  };

  const confirmCore = async (system: StationSystem, coreId: string, installed: boolean) => {
    const saved = await run('Guardando…', () => invoke<StationStatus>('confirm_core', { systemId: system.id, coreId, installed }));
    if (saved) setPendingCore(null);
  };

  const chooseCore = (system: StationSystem, coreId: string) =>
    android && !system.cores.find((core) => core.id === coreId)?.installed
      ? setPendingCore({ systemId: system.id, coreId, downloaded: false })
      : system.cores.find((core) => core.id === coreId)?.installed
      ? run('Guardando…', () => invoke<StationStatus>('set_system_core', { systemId: system.id, coreId }))
      : prepare(system, coreId);

  const play = async (game: EmulatedGame) => {
    const system = systemsById.get(game.systemId);
    if (!system || busy || isGameRunning) return;
    if (!system.ready) {
      closeSheet();
      onSelectConsole(system.console);
      setError(`${system.shortName} todavía no está lista. ${android ? 'Prepara su emulador' : system.cores.length ? 'Pulsa «Preparar»' : 'Elige su emulador'} y vuelve a intentarlo.`);
      return;
    }
    await launch(game, onGameStarted);
  };

  const openEmulator = (system: StationSystem) =>
    run('Abriendo el emulador…', async () => {
      await invoke<number>('open_emulator', { systemId: system.id });
      onGameStarted('El emulador');
      return null;
    });

  const updatePadplus = async (command: string, args?: Record<string, unknown>) => {
    setError(null);
    try {
      setPadplus(await invoke<PadPlusStatus>(command, args));
    } catch (err) {
      setError(String(err));
    }
  };

  const locateRetroarch = async () => {
    const path = await invoke<string | null>('pick_executable', { defaultPath: null });
    if (path) await run('Guardando…', () => invoke<StationStatus>('set_retroarch', { path }));
  };

  const locatePadplus = async () => {
    const path = await invoke<string | null>('pick_executable', { defaultPath: null });
    if (path) await updatePadplus('set_padplus_path', { path });
  };

  const launchOrLocatePadplus = async () => {
    if (padplus?.path) {
      await updatePadplus('open_padplus');
      return;
    }
    const path = await invoke<string | null>('pick_executable', { defaultPath: null });
    if (!path) return;
    setError(null);
    try {
      await invoke<PadPlusStatus>('set_padplus_path', { path });
      setPadplus(await invoke<PadPlusStatus>('open_padplus'));
    } catch (err) {
      setError(String(err));
    }
  };

  if (!isTauri) {
    return (
      <div className="empty-state">
        <Gamepad2 className="empty-icon" />
        <h2 className="empty-title">Game Station está disponible en la app instalada</h2>
      </div>
    );
  }
  if (!station) {
    return <div className="empty-state"><h2 className="empty-title">{error ?? 'Cargando Game Station…'}</h2></div>;
  }

  const pending = selected && pendingCore?.systemId === selected.id ? pendingCore : null;
  const guidedCore =
    android && selected && (pending || !selected.ready)
      ? selected.cores.find((core) => core.id === pending?.coreId) ?? selected.cores[0]
      : undefined;

  return (
    <div className="station" ref={rootRef}>
      <div className={`station-bar ${consoles ? 'is-pinned' : ''}`}>
        {consoles && (
          <button type="button" data-pad className="btn btn-secondary" onClick={() => onSelectConsole(null)}>
            <ArrowLeft size={16} /> Consolas
          </button>
        )}
        <p className="station-count">
          <strong>{selected?.name ?? (query ? 'Resultados' : 'Tus consolas')}</strong>
          {showGames ? countLabel(games.length) : ''}
        </p>
        {!consoles && (
          <button type="button" data-pad className="btn btn-secondary" onClick={onChooseConsoles}>
            <SlidersHorizontal size={16} /> Elegir consolas
          </button>
        )}
        <button type="button" data-pad className="btn btn-primary" disabled={!!busy} onClick={addCollection}>
          <FolderPlus size={16} /> Añadir carpeta de ROMs
        </button>
      </div>

      {android && (
        <AndroidAccess
          access={access}
          needsRetroArch={systems.some((system) => system.visible && !system.customEmulator && system.cores.length > 0)}
          onOpenUrl={onOpenUrl}
        />
      )}

      {!android && !station.retroarchPath && !station.canInstallEngine && (
        <section className="station-panel station-setup" aria-label="Instalar RetroArch">
          <h2>Primero instala RetroArch</h2>
          <p className="station-hint">
            En este sistema se instala aparte, una sola vez. Después PortStation lo detecta, descarga el core de cada
            consola y abre los juegos desde aquí.
          </p>
          {station.macos && <MacRetroArchNote />}
          <div className="station-actions">
            <button type="button" data-pad className="btn btn-primary btn-sm" onClick={() => onOpenUrl('https://www.retroarch.com/?page=platforms')}>
              <Download size={14} /> Descargar RetroArch
            </button>
            <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => void run('Buscando RetroArch…', () => invoke<StationStatus>('get_station'))}>
              <RefreshCw size={14} /> Ya lo instalé
            </button>
            <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => void locateRetroarch()}>
              <FolderOpen size={14} /> Buscarlo en mi equipo
            </button>
          </div>
        </section>
      )}

      {(busy || error) && (
        <div className={`station-notice ${error ? 'is-error' : ''}`} role={error ? 'alert' : 'status'}>
          <span>
            {error ?? status}
          </span>
          {!error && percent !== null && <progress max={100} value={percent} />}
        </div>
      )}

      {selected && (
        <details
          key={selected.id}
          className="station-panel"
          open={!!guidedCore || !selected.ready || !selected.folder || !selected.folderAvailable}
        >
          <summary data-pad>
            Ajustes de {selected.shortName}
            <span>{selected.ready ? 'Lista para jugar' : 'Sin preparar'}</span>
          </summary>
          <div className="station-panel-body">
            {guidedCore && (
              <AndroidCoreGuide
                system={selected}
                core={guidedCore}
                downloaded={!!pending?.downloaded}
                disabled={!!busy || !access.retroarch || !access.storage}
                retroarch={access.retroarch}
                onDownload={() => void downloadCore(selected, guidedCore.id)}
                onConfirm={() => void confirmCore(selected, guidedCore.id, true)}
              />
            )}
            {station.macos && station.retroarchPath && !selected.ready && !selected.customEmulator && selected.cores.length > 0 && (
              <MacRetroArchNote />
            )}
            {!android && !selected.ready && !selected.customEmulator && selected.cores.length > 0 && (
              <button
                type="button"
                data-pad
                className="btn btn-primary"
                disabled={!!busy || (!station.retroarchPath && !station.canInstallEngine)}
                onClick={() => prepare(selected)}
              >
                <Download size={16} /> Preparar {selected.shortName}
              </button>
            )}

          {selected.cores.length === 0 && !selected.customEmulator && (
            <p className="station-hint">
              {selected.emulators.length > 0
                ? `Esta consola no funciona con RetroArch${android ? ' en Android' : ''}: necesita ${selected.emulators.map((emulator) => emulator.name).join(' o ')}. Instálalo desde su web y elígelo abajo.`
                : 'Todavía no conocemos un emulador de esta consola para tu sistema. Si tienes uno, elígelo abajo.'}
            </p>
          )}
          {!android && !station.retroarchPath && !selected.customEmulator && selected.cores.length > 0 && (
            <p className="station-hint">
              {station.canInstallEngine
                ? 'La primera vez se descarga RetroArch oficial (unos 200 MB) ya configurado. Las demás consolas solo añaden su core.'
                : 'Instala RetroArch desde su web o tu gestor de paquetes. PortStation lo detectará y añadirá los cores.'}
            </p>
          )}
          {selected.customEmulator && !selected.ready && (
            <p className="station-hint is-warning">No se encuentra el emulador elegido: {selected.customEmulator}</p>
          )}

          <div className="station-fields">
            {(!android || selected.emulators.length > 0) && (
              <label>
                <span>Emulador</span>
                <EmulatorSelect
                  system={selected}
                  detected={android ? androidEmulators([selected]) : detected}
                  disabled={!!busy}
                  android={android}
                  onChoose={(path) => void chooseEmulator(selected, path)}
                />
              </label>
            )}
            {!selected.customEmulator && selected.cores.length > 0 && (
              <label>
                <span>Core</span>
                <select
                  className="settings-select"
                  disabled={!!busy || (!android && !station.retroarchPath && !station.canInstallEngine)}
                  value={guidedCore?.id ?? selected.activeCore ?? ''}
                  onChange={(event) => void chooseCore(selected, event.target.value)}
                >
                  {!selected.activeCore && !guidedCore && <option value="" disabled>Sin instalar</option>}
                  {selected.cores.map((core) => (
                    <option key={core.id} value={core.id}>
                      {core.name}{core.installed ? '' : android ? ' (sin instalar)' : ' (descargar)'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!android && (
              <label className="station-check">
                <input
                  type="checkbox"
                  checked={station.fullscreen}
                  disabled={!!busy}
                  onChange={(event) =>
                    void run('Guardando…', () =>
                      invoke<StationStatus>('set_station_fullscreen', { enabled: event.target.checked })
                    )
                  }
                />
                <span>Pantalla completa en todas las consolas</span>
              </label>
            )}
          </div>

          <p className="station-folder">
            <strong>Juegos:</strong> {selected.folder ?? 'sin carpeta asignada'}
            {selected.folder && !selected.folderAvailable && <em> · carpeta no disponible</em>}
          </p>
          <div className="station-actions">
            <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => chooseFolder(selected)}>
              <FolderPlus size={14} /> {selected.folder ? 'Cambiar carpeta' : 'Elegir carpeta'}
            </button>
            {selected.folder && (
              <>
                <button
                  type="button"
                  data-pad
                  className="btn btn-secondary btn-sm"
                  disabled={!!busy}
                  onClick={() =>
                    run('Buscando juegos…', () => invoke<StationStatus>('rescan_system', { systemId: selected.id }))
                  }
                >
                  <RefreshCw size={14} /> Volver a buscar
                </button>
                <button
                  type="button"
                  data-pad
                  className="btn btn-secondary btn-sm"
                  disabled={!!busy}
                  title="Quita los juegos de la lista. No borra ningún archivo."
                  onClick={() =>
                    run('Quitando la carpeta…', () =>
                      invoke<StationStatus>('remove_system_folder', { systemId: selected.id })
                    )
                  }
                >
                  <Unlink size={14} /> Quitar de la lista
                </button>
              </>
            )}
            {!android && selected.ready && (
              <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={!!busy || isGameRunning} onClick={() => openEmulator(selected)}>
                <Settings size={14} /> Abrir configuración del emulador
              </button>
            )}
            {!selected.customEmulator &&
              selected.emulators.map((emulator) => (
                <button key={emulator.name} type="button" data-pad className="btn btn-secondary btn-sm" onClick={() => onOpenUrl(emulator.url)}>
                  <Download size={14} /> Web de {emulator.name}
                </button>
              ))}
            {!android && (selected.customEmulator || selected.cores.length > 0) && (
              <button type="button" data-pad className="btn btn-secondary btn-sm" onClick={() => void invoke('open_bios_folder', { systemId: selected.id }).catch((err) => setError(String(err)))}>
                <FolderOpen size={14} /> {!selected.customEmulator ? 'Abrir carpeta de BIOS y keys' : station.macos ? 'Abrir carpeta de datos y BIOS' : 'Abrir carpeta del emulador'}
              </button>
            )}
          </div>
          {android && selected.customEmulator && <AndroidEmulatorGuide system={selected} onOpenUrl={onOpenUrl} />}
          {android && selected.ready && !selected.customEmulator && !pending && (
            <AndroidBlackScreen
              retroarch={access.retroarch}
              disabled={!!busy}
              onReinstall={() => selected.activeCore && void confirmCore(selected, selected.activeCore, false)}
            />
          )}
          {android && selected.biosNote && !selected.customEmulator && selected.cores.length > 0 && (
            <p className="station-hint">En este dispositivo, la carpeta de BIOS es <strong>RetroArch/system</strong>.</p>
          )}
          {selected.biosNote && !selected.customEmulator && (!android || selected.cores.length > 0) && <p className="station-hint">{selected.biosNote}</p>}
          </div>
        </details>
      )}

      {shownSystems.length === 0 ? (
        <div className="empty-state">
          <Gamepad2 className="empty-icon" />
          <h2 className="empty-title">No hay consolas que mostrar aquí</h2>
          <p className="empty-desc">Elige en Configuración cuáles quieres ver.</p>
          <button type="button" data-pad className="btn btn-primary" onClick={onChooseConsoles}>
            <SlidersHorizontal size={16} /> Elegir consolas
          </button>
        </div>
      ) : !showGames ? (
        <>
          <ul className="console-grid">
            {shownSystems.map((system) => (
              <li key={system.id}>
                <ConsoleTile
                  system={system}
                  gameCount={gamesBySystem.get(system.id)?.length ?? 0}
                  onOpen={() => onSelectConsole(system.console)}
                />
              </li>
            ))}
          </ul>
          <p className="station-hint">
            Abre una consola para añadir sus juegos, o añade una carpeta con subcarpetas como nes, snes, psx o gamecube.
            PortStation no incluye ni descarga juegos o BIOS.
          </p>
        </>
      ) : games.length === 0 ? (
        <div className="empty-state">
          <Gamepad2 className="empty-icon" />
          <h2 className="empty-title">{query ? 'Ningún juego coincide' : 'Todavía no hay juegos aquí'}</h2>
          <p className="empty-desc">
            {query
              ? 'Prueba con otra palabra u otra consola.'
              : 'Elige la carpeta donde guardas tus juegos. PortStation no incluye ni descarga juegos o BIOS.'}
          </p>
        </div>
      ) : (
        <>
          <ul className="games-grid station-games">
            {games.slice(0, limit).map((game) => {
              const system = systemsById.get(game.systemId);
              const native = nativeTitle(game);
              return (
                <li key={game.id} className="game-card">
                  <StationMedia
                    console={system?.console ?? ''}
                    shortName={system?.shortName ?? ''}
                    title={game.title}
                    cover={covers[game.id]}
                  />
                  <div className="card-body-compact">
                    <h3 className="card-title-compact">{game.title}</h3>
                    <div className="station-card-foot">
                      <span className="station-meta">
                        {[system?.shortName, game.region].filter(Boolean).join(' · ')}
                      </span>
                      {native && (
                        <button type="button" className="station-native" onClick={() => onOpenNativePort(native)}>
                          Hay port nativo
                        </button>
                      )}
                    </div>
                    <div className="station-card-actions">
                      <button type="button" data-play className="btn btn-primary btn-sm" disabled={!!busy || isGameRunning} onClick={() => play(game)}>
                        <Play size={13} fill="currentColor" /> Jugar
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheetId(game.id)}>
                        Ver más
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-pad
                    className="station-hit"
                    tabIndex={0}
                    aria-label={`Ficha de ${game.title} (${system?.shortName})`}
                    onFocus={markFocused}
                    onBlur={clearFocused}
                    onClick={() => setSheetId(game.id)}
                  />
                </li>
              );
            })}
          </ul>
          {games.length > limit && (
            <button type="button" data-pad className="btn btn-secondary station-more" onClick={() => setLimit(limit + PAGE_SIZE)}>
              Mostrar más ({games.length - limit})
            </button>
          )}
        </>
      )}
      {sheetGame && createPortal(
        <GameSheet
          title={sheetGame.title}
          facts={[
            systemsById.get(sheetGame.systemId)?.name,
            sheetGame.region,
            sheetGame.lastPlayed && `Última partida: ${new Date(sheetGame.lastPlayed).toLocaleDateString('es')}`,
          ].map((fact) => fact || null)}
          platforms={platformsOf(systemsById.get(sheetGame.systemId))}
          cover={covers[sheetGame.id]}
          canSearchVideos
          notice={error ?? status}
          onOpenNativePort={sheetNative ? () => { closeSheet(); onOpenNativePort(sheetNative); } : undefined}
          disabled={!!busy || isGameRunning}
          onPlay={() => void play(sheetGame)}
          onOpenUrl={onOpenUrl}
          onClose={closeSheet}
        />,
        // Outside the content, which the side bar would cover.
        document.querySelector('.portcave-layout') ?? document.body
      )}
      {!consoles && !query && padplus?.supported && (
        <details className="station-panel">
          <summary data-pad>
            Mandos de Switch y genéricos con PAD+
            <span>{padplus.path ? (padplus.running ? 'Abierto' : 'Conectado') : 'Sin conectar'}</span>
          </summary>
          <div className="station-panel-body station-padplus">
          <div>
            <p className="station-hint">
              {padplus.running
                ? 'PAD+ está abierto.'
                : padplus.path
                  ? 'PAD+ está conectado y ahora mismo cerrado.'
                  : 'Convierte Joy-Con, mandos Pro y DirectInput en mandos de Xbox para cualquier juego.'}
            </p>
            {padplus.path && (
              <p className="station-hint" style={{ wordBreak: 'break-all', marginTop: '0.25rem' }}>
                <code>{padplus.path}</code>
              </p>
            )}
          </div>
          {padplus.path && (
            <label className="station-check">
              <input
                type="checkbox"
                checked={padplus.autoStart}
                onChange={(event) => void updatePadplus('set_padplus_auto_start', { enabled: event.target.checked })}
              />
              <span>Abrir PAD+ antes de jugar (ports y emuladores)</span>
            </label>
          )}
          <div className="station-actions">
            <button
              type="button"
              data-pad
              className="btn btn-primary btn-sm"
              disabled={padplus.running}
              onClick={() => void launchOrLocatePadplus()}
            >
              <Gamepad2 size={14} /> {padplus.running ? 'PAD+ abierto' : 'Abrir PAD+'}
            </button>
            <button type="button" data-pad className="btn btn-secondary btn-sm" onClick={() => void locatePadplus()}>
              <FolderOpen size={14} /> {padplus.path ? 'Cambiar .exe' : 'Seleccionar PAD+.exe'}
            </button>
          </div>
          </div>
        </details>
      )}
      {selected && !selected.customEmulator && selected.cores.length > 0 && (
        <p className="station-hint station-keys">
          {android
            ? 'Al salir con el botón de inicio, RetroArch se cierra. Guarda antes la partida: desde el icono de RetroArch en pantalla puedes guardarla y cerrar el juego.'
            : 'Durante el juego: Start + Select dos veces lo cierra y L3 + R3 abre el menú de RetroArch.'}
        </p>
      )}
    </div>
  );
});

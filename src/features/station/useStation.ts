import { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { androidBridge, launchInEmulator, launchInRetroArch } from './android';
import type { DetectedEmulator, EmulatedGame, StationProgress, StationStatus, StationSystem } from './types';

const COVERS_KEY = 'portstation_station_covers';
const STAGE_LABELS: Record<StationProgress['stage'], string> = {
  engine: 'Descargando el motor',
  extract: 'Instalando el motor',
  support: 'Descargando archivos de apoyo',
  core: 'Descargando el core',
};

export function wantsStationCovers() {
  try {
    return localStorage.getItem(COVERS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setWantsStationCovers(enabled: boolean) {
  try {
    localStorage.setItem(COVERS_KEY, enabled ? '1' : '0');
  } catch {
    // Without storage the default is used.
  }
}

let detection: Promise<DetectedEmulator[]> | undefined;
/** Searching the disk is slow, so it is done once unless asked again. */
export function detectEmulators(again = false) {
  if (!detection || again) {
    detection = invoke<DetectedEmulator[]>('detect_emulators').catch((err) => {
      console.error(err);
      return [];
    });
  }
  return detection;
}

export function useDetectedEmulators(enabled: boolean) {
  const [detected, setDetected] = useState<DetectedEmulator[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void detectEmulators().then((found) => active && setDetected(found));
    return () => {
      active = false;
    };
  }, [enabled]);
  return detected;
}

interface Options {
  enabled: boolean;
  /** Optional; raises GitHub's hourly limit when looking for covers. */
  githubToken: string | null;
  /** Changes when the consoles were edited elsewhere. */
  version: number;
}

/** State shared by Game Station and Big Picture. */
export function useStation({ enabled, githubToken, version }: Options) {
  const [station, setStation] = useState<StationStatus | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<StationProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (label: string, task: () => Promise<StationStatus | null>) => {
    setBusy(label);
    setError(null);
    try {
      const next = await task();
      if (next) setStation(next);
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }, []);

  useEffect(() => {
    if (enabled) void run('Cargando…', () => invoke<StationStatus>('get_station'));
  }, [enabled, run, version]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<StationProgress>('station-progress', (event) => setProgress(event.payload)).then((stop) => {
      if (active) unlisten = stop;
      else stop();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [enabled]);

  // Rescans keep the same ids, so covers only change when the set of games does.
  const gamesKey = useMemo(() => station?.games.map((game) => game.id).sort().join() ?? '', [station]);
  useEffect(() => {
    if (!wantsStationCovers()) {
      setCovers({});
      return;
    }
    if (!gamesKey) return;
    let active = true;
    invoke<Record<string, string>>('get_station_covers', { authToken: githubToken })
      .then((next) => active && setCovers(next))
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [gamesKey, version]);

  /** Only the consoles the user wants to see. */
  const systems = useMemo(() => station?.systems.filter((system) => system.visible) ?? [], [station]);
  const systemsById = useMemo(() => new Map(systems.map((system) => [system.id, system])), [systems]);
  const gamesBySystem = useMemo(() => {
    const result = new Map<string, EmulatedGame[]>();
    for (const game of station?.games ?? []) {
      const list = result.get(game.systemId);
      if (list) list.push(game);
      else result.set(game.systemId, [game]);
    }
    // Recently played first; the rest already comes in alphabetical order.
    result.forEach((list) => list.sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)));
    return result;
  }, [station]);

  const prepare = (system: StationSystem, coreId?: string) =>
    run(`Preparando ${system.shortName}…`, () =>
      station?.android
        ? invoke<StationStatus>('download_android_core', {
            systemId: system.id,
            coreId: coreId ?? system.cores[0]?.id,
            abi: androidBridge()?.retroArchAbi?.() ?? '',
          })
        : invoke<StationStatus>('prepare_system', { systemId: system.id, coreId: coreId ?? null })
    );

  const launch = (game: EmulatedGame, onStarted: (title: string) => void) =>
    run(`Abriendo ${game.title}…`, async () => {
      if (station?.android) {
        const system = systemsById.get(game.systemId);
        const core = system?.cores.find((item) => item.id === system.activeCore);
        if (system?.customEmulator) launchInEmulator(system, game.path);
        else if (core) launchInRetroArch(game.path, core.library);
        else throw 'Instala primero el core de esta consola.';
      }
      await invoke<number>('launch_emulated_game', { gameId: game.id });
      onStarted(game.title);
      return invoke<StationStatus>('get_station');
    });

  const percent = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null;
  const status = progress ? `${STAGE_LABELS[progress.stage]}${percent === null ? '…' : ` · ${percent} %`}` : busy;

  return { station, systems, systemsById, gamesBySystem, covers, busy, status, percent, error, setError, run, prepare, launch };
}

import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { androidEmulators } from './android';
import { EmulatorSelect } from './EmulatorSelect';
import { detectEmulators, setWantsStationCovers, wantsStationCovers } from './useStation';
import type { DetectedEmulator, StationStatus } from './types';
import './ConsoleSettings.css';

/** Settings tab: which consoles appear in Game Station and what plays each one. */
export function ConsoleSettings({ onChanged }: { onChanged: () => void }) {
  const [station, setStation] = useState<StationStatus | null>(null);
  const [detected, setDetected] = useState<DetectedEmulator[]>([]);
  const [searching, setSearching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCovers, setShowCovers] = useState(wantsStationCovers);
  const [error, setError] = useState<string | null>(null);

  const search = async (again: boolean) => {
    setSearching(true);
    setDetected(await detectEmulators(again));
    setSearching(false);
  };
  useEffect(() => {
    invoke<StationStatus>('get_station').then(setStation).catch((err) => setError(String(err)));
    void search(false);
  }, []);

  const change = async (command: string, args: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    try {
      setStation(await invoke<StationStatus>(command, args));
      onChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  if (!station) return <p className="settings-desc">{error ?? 'Cargando consolas…'}</p>;
  const makers = [...new Set(station.systems.map((system) => system.maker))];
  const visible = station.systems.filter((system) => system.visible).length;

  return (
    <>
      <p className="settings-desc">
        Marca las consolas que quieres ver en Game Station y en Big Picture. Ahora se muestran {visible} de{' '}
        {station.systems.length}. Ocultar una no borra sus juegos.
      </p>
      {!station.android && <div className="console-settings-bar">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void invoke('open_bios_folder').catch((err) => setError(String(err)))}>
          <FolderOpen size={13} /> Abrir carpeta de BIOS y keys
        </button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={searching} onClick={() => void search(true)}>
          <RefreshCw size={13} className={searching ? 'spin' : ''} /> Volver a buscar emuladores
        </button>
        <span role="status">
          {searching
            ? 'Buscando emuladores en tu equipo…'
            : detected.length
              ? `Encontrados: ${detected.map((emulator) => emulator.name).join(', ')}`
              : 'No se encontraron otros emuladores. Puedes elegir su programa a mano.'}
        </span>
      </div>}
      {error && <p className="settings-desc console-settings-error" role="alert">{error}</p>}
      {makers.map((maker) => (
        <fieldset key={maker} className="console-settings-group">
          <legend>{maker}</legend>
          {station.systems
            .filter((system) => system.maker === maker)
            .map((system) => (
              <div key={system.id} className="console-settings-row">
                <label>
                  <input
                    type="checkbox"
                    checked={system.visible}
                    disabled={saving}
                    onChange={(event) =>
                      void change('set_system_visible', { systemId: system.id, visible: event.target.checked })
                    }
                  />
                  <span>{system.name}</span>
                </label>
                {system.visible && (!station.android || system.emulators.length > 0) && (
                  <EmulatorSelect
                    system={system}
                    detected={station.android ? androidEmulators([system]) : detected}
                    disabled={saving}
                    android={station.android}
                    onChoose={(path) => void change('set_system_emulator', { systemId: system.id, path })}
                  />
                )}
              </div>
            ))}
        </fieldset>
      ))}
      <div className="settings-toggle-row">
        <div>
          <div className="settings-label">Carátulas, capturas y reseñas de los juegos de consola</div>
          <p className="settings-desc">
            Compara los nombres en tu equipo con la lista pública de libretro en GitHub y descarga de allí solo las
            imágenes que coinciden. Al abrir una ficha, busca el título del juego en Wikipedia para mostrar su reseña.
          </p>
        </div>
        <input
          type="checkbox"
          checked={showCovers}
          onChange={(event) => {
            setShowCovers(event.target.checked);
            setWantsStationCovers(event.target.checked);
            onChanged();
          }}
        />
      </div>
    </>
  );
}

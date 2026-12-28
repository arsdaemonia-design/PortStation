import { invoke } from '@tauri-apps/api/core';
import type { DetectedEmulator, StationSystem } from './types';

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

interface Props {
  system: StationSystem;
  detected: DetectedEmulator[];
  disabled: boolean;
  /** Android has no programs to look for: only the known emulators work. */
  android?: boolean;
  /** `null` goes back to RetroArch. */
  onChoose: (path: string | null) => void;
}

/** RetroArch, the emulators found on this computer, or any other program. */
export function EmulatorSelect({ system, detected, disabled, android, onChoose }: Props) {
  const current = system.customEmulator;
  const found = detected.filter((emulator) => emulator.systems.includes(system.id) && emulator.path !== current);
  const integrated = system.cores.length > 0;
  const choose = async (value: string) => {
    if (value !== 'other') {
      onChoose(value === 'integrated' ? null : value);
      return;
    }
    const path = await invoke<string | null>('pick_executable', { defaultPath: null });
    if (path) onChoose(path);
  };
  return (
    <select
      className="settings-select"
      aria-label={`Emulador de ${system.name}`}
      disabled={disabled}
      value={current ?? (integrated ? 'integrated' : '')}
      onChange={(event) => void choose(event.target.value)}
    >
      {!integrated && <option value="" disabled>Elegir emulador…</option>}
      {integrated && <option value="integrated">Integrado (RetroArch)</option>}
      {current && <option value={current}>{system.customEmulatorName ?? fileName(current)}</option>}
      {found.map((emulator) => (
        <option key={emulator.path} value={emulator.path}>{emulator.name} (detectado)</option>
      ))}
      {!android && <option value="other">Buscar otro programa…</option>}
    </select>
  );
}

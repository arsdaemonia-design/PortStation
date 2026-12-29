import type { DetectedEmulator, StationSystem } from './types';

/** What the Android shell (MainActivity.kt) offers to Game Station. */
interface AndroidBridge {
  findRetroArch?: () => string;
  retroArchAbi?: () => string;
  hasStorageAccess?: () => boolean;
  requestStorageAccess?: () => boolean;
  pickFolder?: () => boolean;
  launchRetroArch?: (romPath: string, library: string) => string;
  findEmulator?: (emulator: string) => string;
  launchEmulator?: (emulator: string, romPath: string, folder: string) => string;
  openAppSettings?: (packageName: string) => boolean;
  launchPackage?: (packageName: string) => boolean;
  /** Sideways and without the system bars, or back to normal. */
  setImmersive?: (enabled: boolean) => void;
  /** Section chosen by holding the icon of the app, once; empty when it was opened normally. */
  takeShortcut?: () => string;
}

export const androidBridge = (): AndroidBridge | undefined =>
  (window as unknown as { PortStationAndroid?: AndroidBridge }).PortStationAndroid;

/** Opens the folder picker of Android. Resolves to null when it is closed without choosing. */
export function pickAndroidFolder(): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const onPicked = (event: Event) => {
      const path = (event as CustomEvent<string>).detail;
      if (path === 'UNSUPPORTED') reject('Elige una carpeta de la memoria del dispositivo o de la microSD.');
      else resolve(path || null);
    };
    window.addEventListener('portstation-folder', onPicked, { once: true });
    if (!androidBridge()?.pickFolder?.()) {
      window.removeEventListener('portstation-folder', onPicked);
      reject('No se pudo abrir el selector de carpetas.');
    }
  });
}

export function launchInRetroArch(romPath: string, library: string) {
  const result = androidBridge()?.launchRetroArch?.(romPath, library) ?? 'ERROR:RetroArch no está disponible';
  if (result !== 'OK') throw result.replace(/^ERROR:/, '');
}

/** Package of an emulator, or an empty string when it is not installed. */
export function androidEmulatorPackage(system: StationSystem, name: string | null) {
  const emulator = system.emulators.find((item) => item.name === name)?.android;
  return (emulator && androidBridge()?.findEmulator?.(JSON.stringify(emulator))) || '';
}

/** On Android the name of an emulator stands for its path. */
export const androidEmulators = (systems: StationSystem[]): DetectedEmulator[] =>
  systems.flatMap((system) =>
    system.emulators
      .filter((emulator) => androidEmulatorPackage(system, emulator.name))
      .map((emulator) => ({ name: emulator.name, path: emulator.name, systems: [system.id] }))
  );

export function launchInEmulator(system: StationSystem, romPath: string) {
  const emulator = system.emulators.find((item) => item.name === system.customEmulator);
  if (!emulator?.android || !androidEmulatorPackage(system, emulator.name)) {
    throw `${system.customEmulator} no está instalado. Instálalo o elige otro emulador en los ajustes de ${system.shortName}.`;
  }
  const result = androidBridge()?.launchEmulator?.(JSON.stringify(emulator.android), romPath, system.folder ?? '');
  if (result !== 'OK') throw (result ?? `No se pudo abrir ${emulator.name}`).replace(/^ERROR:/, '');
}

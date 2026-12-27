/** What the Android shell (MainActivity.kt) offers to Game Station. */
interface AndroidBridge {
  findRetroArch?: () => string;
  retroArchAbi?: () => string;
  hasStorageAccess?: () => boolean;
  requestStorageAccess?: () => boolean;
  pickFolder?: () => boolean;
  launchRetroArch?: (romPath: string, library: string) => string;
  openAppSettings?: (packageName: string) => boolean;
  launchPackage?: (packageName: string) => boolean;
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

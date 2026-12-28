import { useEffect, useState } from 'react';
import { Check, Download, ExternalLink, FolderOpen, RefreshCw } from 'lucide-react';
import { androidBridge, androidEmulatorPackage } from './android';
import type { StationCore, StationSystem } from './types';

const readAccess = () => ({
  retroarch: androidBridge()?.findRetroArch?.() ?? '',
  storage: androidBridge()?.hasStorageAccess?.() ?? false,
});

/** Whether RetroArch and the files permission are there. Checked again on every return to the app. */
export function useAndroidAccess(enabled: boolean) {
  const [access, setAccess] = useState(readAccess);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => document.visibilityState === 'visible' && setAccess(readAccess());
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [enabled]);
  return access;
}

/** First steps, only shown until both are done. */
export function AndroidAccess({ access, needsRetroArch, onOpenUrl }: { access: ReturnType<typeof readAccess>; needsRetroArch: boolean; onOpenUrl: (url: string) => void }) {
  if ((access.retroarch || !needsRetroArch) && access.storage) return null;
  return (
    <section className="station-panel station-setup" aria-label="Preparar Game Station">
      <h2>Antes de jugar</h2>
      <ol className="station-steps">
        <li className={access.retroarch ? 'is-done' : ''}>
          <span>{access.retroarch ? 'RetroArch está instalado' : 'Instala RetroArch desde su web y ábrelo una vez'}</span>
          {!access.retroarch && (
            <button type="button" data-pad className="btn btn-primary btn-sm" onClick={() => onOpenUrl('https://www.retroarch.com/?page=platforms')}>
              <Download size={14} /> Descargar RetroArch
            </button>
          )}
        </li>
        <li className={access.storage ? 'is-done' : ''}>
          <span>{access.storage ? 'PortStation puede leer tus juegos' : 'Permite que PortStation lea tus carpetas de juegos'}</span>
          {!access.storage && (
            <button type="button" data-pad className="btn btn-primary btn-sm" onClick={() => androidBridge()?.requestStorageAccess?.()}>
              <FolderOpen size={14} /> Dar permiso
            </button>
          )}
        </li>
      </ol>
    </section>
  );
}

/** Other emulators keep their own BIOS, controls and list of folders. */
export function AndroidEmulatorGuide({ system, onOpenUrl }: { system: StationSystem; onOpenUrl: (url: string) => void }) {
  const emulator = system.emulators.find((item) => item.name === system.customEmulator);
  if (!emulator) return null;
  const installed = androidEmulatorPackage(system, emulator.name);
  return (
    <div className="station-core-guide">
      <p className="station-hint">
        {installed
          ? `Abre ${emulator.name} una vez para configurar el mando y la BIOS, si la pide. Añade allí también tu carpeta de juegos: hace falta para los que tienen varios archivos, como .cue con .bin.`
          : `${emulator.name} no está instalado en este dispositivo.`}
      </p>
      <div className="station-actions">
        <button
          type="button"
          data-pad
          className="btn btn-secondary btn-sm"
          onClick={() => (installed ? androidBridge()?.launchPackage?.(installed) : onOpenUrl(emulator.url))}
        >
          {installed ? <ExternalLink size={14} /> : <Download size={14} />} {installed ? 'Abrir' : 'Descargar'} {emulator.name}
        </button>
      </div>
    </div>
  );
}

interface CoreGuideProps {
  system: StationSystem;
  core: StationCore;
  /** Its file is already in the downloads folder of RetroArch. */
  downloaded: boolean;
  disabled: boolean;
  retroarch: string;
  onDownload: () => void;
  onConfirm: () => void;
}

/** Android does not let PortStation install or see the cores, so the user does the last step. */
export function AndroidCoreGuide({ system, core, downloaded, disabled, retroarch, onDownload, onConfirm }: CoreGuideProps) {
  return (
    <div className="station-core-guide">
      <p className="station-hint">
        {system.shortName} necesita el core <strong>{core.name}</strong> dentro de RetroArch. Si ya lo tienes, pulsa «Ya lo instalé».
      </p>
      <ol className="station-steps">
        <li className={downloaded ? 'is-done' : ''}>
          <span>{downloaded ? 'Core descargado' : 'Descarga el core'}</span>
          <button type="button" data-pad className={`btn btn-sm ${downloaded ? 'btn-secondary' : 'btn-primary'}`} disabled={disabled} onClick={onDownload}>
            <Download size={14} /> {downloaded ? 'Descargar otra vez' : `Descargar ${core.name}`}
          </button>
        </li>
        <li>
          <span>
            En RetroArch entra en <strong>Load Core</strong> (Cargar núcleo) → <strong>Install or Restore a Core</strong>{' '}
            (Instalar o restaurar un núcleo) y toca <code>{core.library}_libretro_android.so</code>
          </span>
          <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={!retroarch} onClick={() => androidBridge()?.launchPackage?.(retroarch)}>
            <ExternalLink size={14} /> Abrir RetroArch
          </button>
        </li>
        <li>
          <span>Vuelve aquí y confírmalo</span>
          <button type="button" data-pad className="btn btn-primary btn-sm" disabled={disabled} onClick={onConfirm}>
            <Check size={14} /> Ya lo instalé
          </button>
        </li>
      </ol>
    </div>
  );
}

/** A missing core leaves RetroArch hung, and then no other game opens. */
export function AndroidBlackScreen({ retroarch, disabled, onReinstall }: { retroarch: string; disabled: boolean; onReinstall: () => void }) {
  return (
    <details className="station-black-screen">
      <summary data-pad>¿El juego se queda en negro?</summary>
      <p className="station-hint">
        Casi siempre falta el core. Abre los ajustes de RetroArch, pulsa «Forzar detención» y vuelve a instalar el core.
      </p>
      <div className="station-actions">
        <button type="button" data-pad className="btn btn-secondary btn-sm" onClick={() => androidBridge()?.openAppSettings?.(retroarch)}>
          <ExternalLink size={14} /> Ajustes de RetroArch
        </button>
        <button type="button" data-pad className="btn btn-secondary btn-sm" disabled={disabled} onClick={onReinstall}>
          <RefreshCw size={14} /> Volver a instalar el core
        </button>
      </div>
    </details>
  );
}

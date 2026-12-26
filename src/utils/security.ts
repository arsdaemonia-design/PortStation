/** Helpers that decide what PortStation trusts: imported data, links and downloads. */

import type { GameItem, VirusTotalReport } from '../types';

export interface GameLaunchOptions {
  args: string;
  useWine: boolean;
  wineBinary: string;
}

/**
 * Only descriptive fields may be overridden by saved or imported metadata. Paths, ids
 * and match status always come from the scanner: otherwise a backup shared by a third
 * party could replace the program that "Play" launches.
 */
const EDITABLE_METADATA_FIELDS = [
  'title',
  'projectTitle',
  'isAbandonware',
  'hasCommunityPort',
  'originalPlatform',
  'releaseYear',
  'developer',
  'author',
  'method',
  'repositoryUrl',
  'synopsis',
  'technicalNotes',
  'features',
] as const satisfies ReadonlyArray<keyof GameItem>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function pickEditableMetadata(raw: unknown): Partial<GameItem> {
  if (!isRecord(raw)) return {};
  return Object.fromEntries(
    EDITABLE_METADATA_FIELDS.filter((key) => key in raw).map((key) => [key, raw[key]])
  ) as Partial<GameItem>;
}

export function sanitizeCustomMetadata(raw: unknown): Record<string, Partial<GameItem>> {
  if (!isRecord(raw)) return {};
  return Object.fromEntries(Object.entries(raw).map(([id, meta]) => [id, pickEditableMetadata(meta)]));
}

/** Network shares are skipped so an imported backup cannot point to remote programs. */
export function isLocalPath(path: unknown): path is string {
  return typeof path === 'string' && path.trim().length > 0 && !/^\s*[\\/]{2}/.test(path);
}

/**
 * The Wine binary is a program path, so it is never imported. Arguments are kept: the
 * executable they are passed to always comes from the user's own scan.
 */
export function sanitizeLaunchOptions(raw: unknown): Record<string, GameLaunchOptions> {
  if (!isRecord(raw)) return {};
  const result: Record<string, GameLaunchOptions> = {};
  for (const [id, options] of Object.entries(raw)) {
    if (!isRecord(options)) continue;
    result[id] = {
      args: typeof options.args === 'string' ? options.args : '',
      useWine: options.useWine === true,
      wineBinary: '',
    };
  }
  return result;
}

const PACKAGE_HOSTS = new Set(['github.com', 'gitlab.com', 'git.magicbean.dev', 'git.eden-emu.dev']);

export function isHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function isTrustedPackageUrl(url: string): boolean {
  return isHttpsUrl(url) && PACKAGE_HOSTS.has(new URL(url).hostname);
}

export type DownloadScanState = 'checking' | 'uploading' | 'analyzing' | 'clean' | 'flagged' | 'unavailable';

export interface DownloadScan {
  state: DownloadScanState;
  filePath: string;
  positives?: number;
  total?: number;
  permalink: string;
  detail?: string;
}

export const isScanRunning = (scan?: DownloadScan): boolean =>
  scan?.state === 'checking' || scan?.state === 'uploading' || scan?.state === 'analyzing';

export function describeDownloadScan(scan: DownloadScan): string {
  switch (scan.state) {
    case 'checking':
      return 'Consultando el paquete en VirusTotal…';
    case 'uploading':
      return 'VirusTotal no conoce este paquete. Enviándolo para analizarlo…';
    case 'analyzing':
      return 'VirusTotal está analizando el paquete. Puede tardar unos minutos…';
    case 'clean':
      return `Sin detecciones en VirusTotal (0/${scan.total ?? 0} motores).`;
    case 'flagged':
      return `${scan.positives}/${scan.total} motores de VirusTotal marcaron este paquete. Revisa el reporte antes de extraerlo.`;
    case 'unavailable':
      return `Sin análisis de VirusTotal: ${scan.detail || 'no disponible'}`;
  }
}

export interface VirusTotalVerdict {
  tone: 'is-clean' | 'is-heuristic' | 'is-warning';
  title: string;
  detail: string;
}

/** Never calls a detected file "safe": a low count is only reported as inconclusive. */
export function getVirusTotalVerdict(report: VirusTotalReport): VirusTotalVerdict {
  const positives = report.positives ?? 0;
  const total = report.total ?? 0;
  if (positives === 0) {
    return {
      tone: 'is-clean',
      title: `🛡️ Sin detecciones (0/${total})`,
      detail: 'Ningún motor lo marcó en el último análisis. Es buena señal, aunque no garantiza que sea seguro.',
    };
  }
  const majorEngines = [
    ['Defender', report.defenderClean],
    ['Kaspersky', report.kasperskyClean],
    ['BitDefender', report.bitdefenderClean],
  ] as const;
  const summary = majorEngines
    .map(([name, clean]) => `${name}: ${clean == null ? 'sin dato' : clean ? 'limpio' : 'detectado'}`)
    .join(' · ');
  const inconclusive = positives <= 3 && majorEngines.every(([, clean]) => clean === true);
  return inconclusive
    ? {
        tone: 'is-heuristic',
        title: `⚠️ ${positives}/${total} detecciones · No concluyente`,
        detail: `Puede ser un falso positivo, algo común en ports recompilados. Revisa el reporte. ${summary}`,
      }
    : {
        tone: 'is-warning',
        title: `⛔ ${positives}/${total} detecciones · Precaución`,
        detail: `${report.popularThreatLabel ? `${report.popularThreatLabel}. ` : ''}${summary}`,
      };
}

import { version } from '../../../package.json';

export const APP_VERSION: string = version;

export interface ReleaseNews {
  version: string;
  date: string;
  headline: string;
  summary: string;
  changes: [title: string, detail: string][];
}

/** What the window of news says after updating. Replace it with every version. */
export const NEWS: ReleaseNews = {
  version: '0.2.3',
  date: '31 de diciembre de 2026',
  headline: 'Reparada la mala gestión de los ports en Mac',
  summary:
    'PortStation no reconocía las aplicaciones de Mac y a veces intentaba abrir archivos internos que no eran el juego. Ya las encuentra, las vincula a su ficha y las abre como macOS.',
  changes: [
    ['Cada sistema, lo suyo', 'La biblioteca solo enseña lo que se abre en tu equipo. En Mac y Linux puedes volver a mostrar los .exe desde Configuración si usas Wine.'],
    ['Versiones que faltaban', 'Explorar ya encuentra las previews y las descargas de versiones anteriores para tu sistema.'],
    ['Sagas', 'Reúne los ports de una misma saga, aunque sean de autores distintos.'],
    ['Caídos o pendientes', 'Los proyectos sin descarga tienen su propio apartado y ya no estorban en la lista.'],
    ['Catálogo revisado', 'Sistemas compatibles corregidos y nuevos ports de Metal Slug y Neo Geo.'],
  ],
};

const SEEN_KEY = 'portstation_seen_version';

/** True once after updating; a first installation has nothing new to tell. */
export function hasUnseenNews(): boolean {
  try {
    if (NEWS.version !== APP_VERSION || localStorage.getItem(SEEN_KEY) === APP_VERSION) return false;
    if (localStorage.getItem('portstation_settings')) return true;
    markNewsSeen();
  } catch {
    // Without storage it would come back on every start.
  }
  return false;
}

export function markNewsSeen() {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {
    // ignore
  }
}

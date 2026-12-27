/// <reference types="vite/client" />
import catalog from '../../../src-tauri/emulators_db.json';

// Every picture dropped in the folder is picked up when building; see its LEEME.md.
const files = import.meta.glob<string>('../../assets/consoles/*.{png,webp,svg}', {
  eager: true,
  query: '?url',
  import: 'default',
});
const icons = new Map(
  Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace(/\.\w+$/, '').toLowerCase(), url])
);
const idByConsole = new Map([
  ...catalog.systems.map((system) => [system.console, system.id] as const),
  // Consoles that only have native ports.
  ['PlayStation 4', 'ps4'],
  ['PS Vita', 'vita'],
  ['Nintendo Switch', 'switch'],
  ['PC / Windows', 'pc'],
]);

/** Address of the icon of a system, by its id. */
export const consoleIcon = (id: string) => icons.get(id);
/** The same, by the console name used in the library filters. */
export const consoleIconByName = (name: string) => icons.get(idByConsole.get(name) ?? '');

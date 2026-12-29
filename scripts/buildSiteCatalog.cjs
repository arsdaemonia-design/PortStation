// Regenerates docs/catalogo.js, the data of the website's console wheel, from the real catalog, and copies the console pictures.
// Usage: node scripts/buildSiteCatalog.cjs
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, 'src-tauri', file), 'utf8'));
const catalog = read('ports_db.json');
const { systems } = read('emulators_db.json');

// Same rule as is_explorable_catalog_entry in lib.rs, for the hosts in use today.
const explorable = catalog.games.filter(
  ({ project }) => project.method !== 'UNKNOWN' && ['github', 'gitlab', 'forgejo'].includes(project.repository.provider)
);
// Platforms of the catalog that Game Station does not have, or names in another way.
const EXTRA = [
  ['switch', 'Nintendo Switch / Switch 2', '#e4343f', ['Nintendo Switch', 'Nintendo Switch 2']],
  ['ps4', 'PlayStation 4 / 5', '#2f7df6', ['PlayStation 4', 'PlayStation 5']],
  ['pc', 'PC / MS-DOS', '#4c9a6a', ['PC', 'PC (Windows)', 'Windows', 'Windows / PC', 'PC (DOS)', 'DOS']],
];
const ALIASES = {
  nes: ['Famicom Disk System'],
  wii: ['Wii (Metroid Prime Trilogy)'],
  xbox: ['Original Xbox'],
  arcade: ['Arcade (CPS-1)', 'Arcade (CPS-2)', 'Arcade (CPS-3)'],
};
const consoles = [
  ...systems
    .filter(({ id }) => id !== 'dos')
    .map((s) => [s.id, s.name === 'Arcade y Neo Geo' ? 'Arcade' : s.name, s.accent, [...s.port_platforms, ...(ALIASES[s.id] ?? [])]]),
  ...EXTRA,
];
const OS = { windows: 'w', linux: 'l', macos: 'm', android: 'a' };
const used = new Set();
const wheel = consoles
  .map(([id, name, color, platforms]) => {
    platforms.forEach((platform) => used.add(platform));
    return {
      id, name, color,
      ports: explorable
        .filter((game) => game.original_platforms.some((platform) => platforms.includes(platform)))
        .map(({ title, project }) => [
          title,
          project.name,
          (project.supported_platforms ?? []).map((os) => OS[os] ?? '').join(''),
          project.repository.url,
        ])
        .sort((a, b) => a[0].localeCompare(b[0], 'es')),
    };
  })
  .filter(({ ports }) => ports.length)
  .sort((a, b) => b.ports.length - a.ports.length);

const data = { version: catalog.catalog_version, fecha: catalog.updated_at, proyectos: explorable.length, consolas: wheel };
fs.writeFileSync(path.join(root, 'docs', 'catalogo.js'), `window.CATALOGO=${JSON.stringify(data)};\n`);
// Each console in the wheel needs its picture on the site too.
wheel.forEach(({ id }) => fs.copyFileSync(path.join(root, 'src/assets/consoles', `${id}.webp`), path.join(root, 'docs/img/consolas', `${id}.webp`)));
const missing = new Set(explorable.flatMap((game) => game.original_platforms).filter((platform) => !used.has(platform)));
console.log(`${explorable.length} projects, ${wheel.length} consoles. Without console: ${[...missing].join(', ') || 'none'}`);
wheel.forEach(({ id, ports }) => console.log(id, ports.length));

// Groups catalog games into sagas by title, whoever made each port.

interface SagaGame {
  title: string;
  subGames?: { title: string }[];
  supportedGames?: { title: string }[];
}

export interface Saga {
  id: string;
  name: string;
}

const SAGAS: (Saga & { pattern: RegExp })[] = [
  { id: 'zelda', name: 'The Legend of Zelda', pattern: /\bzelda\b/i },
  { id: 'mario-kart', name: 'Mario Kart', pattern: /\bmario kart\b/i },
  { id: 'mario-party', name: 'Mario Party', pattern: /\bmario party\b/i },
  { id: 'mario', name: 'Super Mario', pattern: /\bsuper mario\b|\bpaper mario\b/i },
  { id: 'donkey-kong', name: 'Donkey Kong', pattern: /\bdonkey kong\b|\bdiddy kong\b/i },
  { id: 'pokemon', name: 'Pokémon', pattern: /\bpok[eé]mon\b/i },
  { id: 'metroid', name: 'Metroid', pattern: /\bmetroid\b/i },
  { id: 'star-fox', name: 'Star Fox', pattern: /\bstar ?fox\b/i },
  { id: 'f-zero', name: 'F-Zero', pattern: /\bf-zero\b/i },
  { id: 'smash', name: 'Super Smash Bros.', pattern: /\bsmash bros/i },
  { id: 'pikmin', name: 'Pikmin', pattern: /\bpikmin\b/i },
  { id: 'wario', name: 'Wario', pattern: /\bwario/i },
  { id: 'banjo', name: 'Banjo-Kazooie', pattern: /\bbanjo\b/i },
  { id: 'sonic', name: 'Sonic', pattern: /\bsonic\b/i },
  { id: 'crash', name: 'Crash Bandicoot', pattern: /\bcrash (bandicoot|team|nitro|twinsanity)\b/i },
  { id: 'mega-man', name: 'Mega Man', pattern: /\bmega ?man\b/i },
  { id: 'castlevania', name: 'Castlevania', pattern: /\bcastlevania\b/i },
  { id: 'bomberman', name: 'Bomberman', pattern: /\bbomberman\b/i },
  { id: 'metal-slug', name: 'Metal Slug', pattern: /\bmetal slug\b/i },
  { id: 'king-of-fighters', name: 'The King of Fighters', pattern: /\bking of fighters\b/i },
  { id: 'samurai-shodown', name: 'Samurai Shodown', pattern: /\bsamurai (shodown|spirits)\b/i },
  { id: 'street-fighter', name: 'Street Fighter', pattern: /\bstreet fighter\b/i },
  { id: 'tekken', name: 'Tekken', pattern: /\btekken\b/i },
  { id: 'soulcalibur', name: 'Soulcalibur', pattern: /\bsoul ?calibur\b/i },
  { id: 'mortal-kombat', name: 'Mortal Kombat', pattern: /\bmortal kombat\b/i },
  { id: 'virtua-fighter', name: 'Virtua Fighter', pattern: /\bvirtua fighter\b/i },
  { id: 'dead-or-alive', name: 'Dead or Alive', pattern: /\bdead or alive\b/i },
  { id: 'bloody-roar', name: 'Bloody Roar', pattern: /\bbloody roar\b/i },
  { id: 'dragon-ball', name: 'Dragon Ball', pattern: /\bdragon ball\b/i },
  { id: 'naruto', name: 'Naruto', pattern: /\bnaruto\b/i },
  { id: 'wwe', name: 'WWE', pattern: /\bwwe\b|\bwwf\b/i },
  { id: 'fifa', name: 'FIFA', pattern: /\bfifa\b/i },
  { id: 'resident-evil', name: 'Resident Evil', pattern: /\bresident evil\b/i },
  { id: 'silent-hill', name: 'Silent Hill', pattern: /\bsilent hill\b/i },
  { id: 'final-fantasy', name: 'Final Fantasy', pattern: /\bfinal fantasy\b/i },
  { id: 'monster-hunter', name: 'Monster Hunter', pattern: /\bmonster hunter\b/i },
  { id: 'god-of-war', name: 'God of War', pattern: /\bgod of war\b/i },
  { id: 'gta', name: 'Grand Theft Auto', pattern: /\bgrand theft auto\b|\bgta\b/i },
  { id: 'need-for-speed', name: 'Need for Speed', pattern: /\bneed for speed\b/i },
  { id: 'burnout', name: 'Burnout', pattern: /\bburnout\b/i },
  { id: 'forza', name: 'Forza', pattern: /\bforza\b/i },
  { id: 'gran-turismo', name: 'Gran Turismo', pattern: /\bgran turismo\b/i },
  { id: 'wipeout', name: 'WipEout', pattern: /\bwipeout\b/i },
  { id: 'driver', name: 'Driver', pattern: /^driver\b/i },
  { id: 'outrun', name: 'OutRun', pattern: /\boutrun\b/i },
  { id: 'time-crisis', name: 'Time Crisis', pattern: /\btime crisis\b/i },
  { id: 'call-of-duty', name: 'Call of Duty', pattern: /\bcall of duty\b/i },
  { id: 'halo', name: 'Halo', pattern: /\bhalo\b/i },
  { id: 'gears', name: 'Gears of War', pattern: /\bgears of war\b/i },
  { id: 'killzone', name: 'Killzone', pattern: /\bkillzone\b/i },
  { id: 'doom', name: 'Doom', pattern: /\bdoom\b/i },
  { id: 'quake', name: 'Quake', pattern: /\bquake\b/i },
  { id: 'star-wars', name: 'Star Wars', pattern: /\bstar wars\b/i },
];

const inSaga = (pattern: RegExp, game: SagaGame): boolean =>
  [game, ...(game.subGames ?? []), ...(game.supportedGames ?? [])].some(({ title }) => pattern.test(title));

export function matchesSaga(sagaId: string, game: SagaGame): boolean {
  const saga = SAGAS.find((item) => item.id === sagaId);
  return saga ? inSaga(saga.pattern, game) : false;
}

/** Sagas with at least two catalog entries, by name. */
export function listSagas(games: SagaGame[]): (Saga & { count: number })[] {
  return SAGAS.map(({ id, name, pattern }) => ({
    id,
    name,
    count: games.filter((game) => inSaga(pattern, game)).length,
  }))
    .filter((saga) => saga.count > 1)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** The saga a game belongs to by its own title or, failing that, by its main included games. */
export function findSaga(game: SagaGame): Saga | null {
  return (
    SAGAS.find((saga) => saga.pattern.test(game.title)) ??
    SAGAS.find((saga) => {
      const included = [...(game.subGames ?? []), ...(game.supportedGames ?? [])];
      return included.length > 0 && included.every(({ title }) => saga.pattern.test(title));
    }) ??
    null
  );
}

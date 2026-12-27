import { useEffect, useState } from 'react';
import { CURIOSITIES } from '../../data/curiosities';
import { getDeveloperHistory } from '../../data/developerHistory';
import type { DeveloperHistoryRecord } from '../../data/developerHistory';

/**
 * Review and facts of a game: Wikipedia writes the text and Wikidata, its open database, knows
 * the year, the studio and whether that studio closed. Without a safe match nothing is shown.
 */
export interface GameInfo {
  synopsis?: string;
  source?: { url: string; inEnglish: boolean };
  year?: string;
  developers: string[];
  publisher?: string;
  memorials: DeveloperHistoryRecord[];
}

interface Page {
  title: string;
  index: number;
  description?: string;
  extract?: string;
  pageprops?: { wikibase_item?: string };
}
interface Claim {
  mainsnak: { datavalue?: { value: { id?: string; time?: string } } };
  qualifiers?: Record<string, { datavalue?: { value: { id?: string } } }[]>;
}
interface Entity {
  claims?: Record<string, Claim[]>;
  labels?: Record<string, { value: string }>;
  sitelinks?: Record<string, { title: string }>;
}

const DEVELOPER = 'P178';
const PUBLISHER = 'P123';
const PLATFORM = 'P400';
const RELEASED = 'P577';
const FOUNDED = 'P571';
const DISSOLVED = 'P576';

const CACHE_KEY = 'portstation_game_info_v1';
const CACHE_SIZE = 300;
const MAX_TEXT = 650;

export const titleKey = (title: string) =>
  title
    .replace(/\s*\([^)]*\)/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '');

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

async function wikipedia(language: string, params: Record<string, string>): Promise<Page[]> {
  const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', ...params });
  const data = await getJson<{ query?: { pages: Page[] } }>(`https://${language}.wikipedia.org/w/api.php?${query}`);
  return data.query?.pages ?? [];
}

async function wikidata(ids: string[], props: string): Promise<Record<string, Entity>> {
  if (!ids.length) return {};
  const query = new URLSearchParams({
    action: 'wbgetentities', format: 'json', origin: '*', ids: ids.slice(0, 50).join('|'), props,
    languages: 'es|en|mul', sitefilter: 'eswiki|enwiki',
  });
  return (await getJson<{ entities?: Record<string, Entity> }>(`https://www.wikidata.org/w/api.php?${query}`)).entities ?? {};
}

const idsOf = (entity: Entity, property: string) => [
  ...new Set((entity.claims?.[property] ?? []).map((claim) => claim.mainsnak.datavalue?.value.id).filter((id): id is string => !!id)),
];
const yearOf = (entity: Entity, property: string) =>
  (entity.claims?.[property] ?? [])
    .map((claim) => claim.mainsnak.datavalue?.value.time?.slice(1, 5))
    .filter((year): year is string => !!year)
    .sort()[0];
const labelOf = (entity?: Entity) =>
  entity?.labels?.es?.value ?? entity?.labels?.mul?.value ?? entity?.labels?.en?.value;

function tidy(text: string): string {
  const clean = text.replace(/\u200b/g, '').replace(/\s*\(\s*\)/g, '').replace(/\?\)/g, ')').replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_TEXT) return clean;
  const cut = clean.slice(0, MAX_TEXT);
  const end = cut.lastIndexOf('. ');
  return end > 200 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Introduction of the article, in Spanish when it exists. */
async function readArticle(entity: Entity) {
  for (const language of ['es', 'en']) {
    const title = entity.sitelinks?.[`${language}wiki`]?.title;
    if (!title) continue;
    const [page] = await wikipedia(language, { prop: 'extracts', exintro: '1', explaintext: '1', titles: title });
    if (!page?.extract) continue;
    return {
      text: tidy(page.extract),
      url: `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/'/g, '%27')}`,
      inEnglish: language === 'en',
    };
  }
  return undefined;
}

const IS_GAME = /video ?game|videojuego|arcade|game by|\bgame\b|juego/i;
const NOT_A_GAME = /series|franchise|serie de|franquicia|film|soundtrack|character|personaje|list of/i;

/** Articles with exactly this title. The same name may belong to an original and its remake. */
async function findCandidates(title: string): Promise<string[]> {
  // Files say "Aladdin" where the article says "Disney's Aladdin".
  const bare = (text: string) => titleKey(text).replace(/^disneys/, '');
  const key = bare(title);
  for (const [language, word] of [['en', 'video game'], ['es', 'videojuego']]) {
    const pages = await wikipedia(language, {
      generator: 'search', gsrsearch: `${title} ${word}`, gsrlimit: '10',
      prop: 'pageprops|description', ppprop: 'wikibase_item',
    });
    const found = pages
      .filter((page) => bare(page.title) === key && page.pageprops?.wikibase_item)
      .filter((page) => IS_GAME.test(`${page.description} ${page.title}`) && !NOT_A_GAME.test(page.description ?? ''))
      .sort((a, b) => a.index - b.index)
      .map((page) => page.pageprops!.wikibase_item!);
    if (found.length) return found;
  }
  return [];
}

async function lookUp(title: string, platforms: string[]): Promise<GameInfo | null> {
  const candidates = await findCandidates(title);
  if (!candidates.length) return null;
  const entities = await wikidata(candidates, 'claims|sitelinks');
  const related = candidates.flatMap((id) => [PLATFORM, DEVELOPER, PUBLISHER].flatMap((property) => idsOf(entities[id] ?? {}, property)));
  const labels = await wikidata([...new Set(related)], 'labels');

  const wanted = platforms.map(titleKey);
  const runsHere = (id: string) =>
    idsOf(entities[id], PLATFORM).some((platform) =>
      Object.values(labels[platform]?.labels ?? {}).some(({ value }) => wanted.includes(titleKey(value)))
    );
  // With several games of the same name, only the console tells them apart, and then the oldest wins.
  const age = (id: string) => yearOf(entities[id], RELEASED) ?? '9999';
  const id = candidates.filter((id) => entities[id] && runsHere(id)).sort((a, b) => age(a).localeCompare(age(b)))[0] ?? (candidates.length === 1 ? candidates[0] : undefined);
  const game = id ? entities[id] : undefined;
  if (!game) return null;

  // Studios tied to one platform only made a conversion.
  const authors = (game.claims?.[DEVELOPER] ?? []).filter((claim) => !claim.qualifiers?.[PLATFORM]);
  const developerIds = idsOf(authors.length ? { claims: { [DEVELOPER]: authors } } : game, DEVELOPER).slice(0, 3);
  const developers = developerIds.map((developer) => labelOf(labels[developer])).filter((name): name is string => !!name);
  const [article, studios] = await Promise.all([readArticle(game), wikidata(developerIds, 'claims|labels|sitelinks')]);

  const memorials: DeveloperHistoryRecord[] = [];
  for (const developer of developerIds) {
    const studio = studios[developer];
    const studioName = labelOf(studio);
    if (!studio || !studioName) continue;
    const curated = getDeveloperHistory(studioName);
    if (curated) {
      memorials.push(curated);
      continue;
    }
    const closed = yearOf(studio, DISSOLVED);
    if (!closed) continue;
    const history = await readArticle(studio);
    if (!history) continue;
    memorials.push({
      studioName,
      years: `${yearOf(studio, FOUNDED) ?? '¿?'}–${closed}`,
      statusLabel: 'Ya no existe como estudio independiente',
      notes: history.text,
      sources: [{ label: `Wikipedia${history.inEnglish ? ' (en inglés)' : ''}`, url: history.url }],
    });
  }

  return {
    synopsis: article?.text,
    source: article && { url: article.url, inEnglish: article.inEnglish },
    year: yearOf(game, RELEASED),
    developers,
    publisher: idsOf(game, PUBLISHER).map((publisher) => labelOf(labels[publisher])).find(Boolean),
    memorials,
  };
}

function readCache(): Record<string, GameInfo | null> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

function saveCache(key: string, info: GameInfo | null) {
  try {
    const entries = Object.entries({ ...readCache(), [key]: info }).slice(-CACHE_SIZE);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Without storage it is asked again next time.
  }
}

/** `undefined` while it is being looked up; `null` when nothing safe was found. */
export function useGameInfo(title: string, platforms: string[] | undefined): GameInfo | null | undefined {
  const key = platforms ? `${titleKey(title)}|${platforms.join()}` : '';
  const [info, setInfo] = useState<GameInfo | null | undefined>(() => (key ? readCache()[key] : null));
  useEffect(() => {
    if (!platforms) return;
    const saved = readCache()[key];
    setInfo(saved);
    if (saved !== undefined) return;
    let active = true;
    lookUp(title, platforms)
      .then((found) => {
        saveCache(key, found);
        if (active) setInfo(found);
      })
      .catch((error) => {
        // Not saved: it may only be a lost connection.
        console.warn('Sin reseña:', error);
        if (active) setInfo(null);
      });
    return () => {
      active = false;
    };
  }, [key]);
  return info;
}

/** Our own cited facts about this game or its series. */
export function curiositiesOf(title: string) {
  const key = titleKey(title);
  return CURIOSITIES.filter((curiosity) =>
    curiosity.relatedGames?.some((related) => {
      const other = titleKey(related);
      return other === key || (other.length >= 8 && key.startsWith(other));
    })
  ).slice(0, 2);
}

import { useEffect, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';
import { StudioMemorial } from '../../components/StudioMemorial';
import { getDeveloperHistory } from '../../data/developerHistory';
import type { PadAction } from '../../hooks/useGamepadNavigation';
import { playFocusedGame } from '../gamepad/mainNavigation';
import { handleModalPad } from '../gamepad/modalNavigation';
import { curiositiesOf, useGameInfo } from './gameInfo';
import type { StationSystem } from './types';
import { wantsStationCovers } from './useStation';
import './GameSheet.css';

const BOXARTS = '/Named_Boxarts/';

/** libretro keeps the title screen and a moment of play under the same name as the cover. */
export function capturesOf(cover?: string): string[] {
  if (!cover?.includes('/libretro-thumbnails/') || !cover.includes(BOXARTS)) return [];
  return ['Named_Snaps', 'Named_Titles'].map((folder) => cover.replace(BOXARTS, `/${folder}/`));
}

/** Controller while the sheet is open. */
export function handleSheetPad(action: PadAction, close: () => void) {
  if (action === 'back') close();
  else if (action === 'menu' || action === 'action_x') playFocusedGame();
  else handleModalPad(action);
}

/** Every name of a console, to recognise it in other databases. */
export const platformsOf = (system?: StationSystem) =>
  system ? [system.console, system.shortName, ...system.name.split(' / '), ...system.portPlatforms] : [];

interface Props {
  title: string;
  /** Short facts shown under the title: console, region, year… */
  facts: (string | null | undefined)[];
  synopsis?: string;
  developer?: string;
  /** Names of its console. When given, the missing facts are looked up on Wikipedia. */
  platforms?: string[];
  cover?: string;
  screenshots?: string[];
  /** Progress or an error, which would otherwise be hidden behind the sheet. */
  notice?: string | null;
  onOpenNativePort?: () => void;
  disabled: boolean;
  onPlay: () => void;
  /** Offers a search for videos of the game. */
  canSearchVideos?: boolean;
  onOpenUrl: (url: string) => void;
  onClose: () => void;
}

export function GameSheet({
  title, facts, synopsis, developer, platforms, cover, screenshots, notice, onOpenNativePort, disabled, onPlay, canSearchVideos, onOpenUrl, onClose,
}: Props) {
  const playRef = useRef<HTMLButtonElement>(null);
  const [broken, setBroken] = useState<string[]>([]);
  const captures = (screenshots?.length ? screenshots : capturesOf(cover)).filter((url) => !broken.includes(url));
  const info = useGameInfo(title, platforms && wantsStationCovers() ? platforms : undefined);
  const known = getDeveloperHistory(developer);
  const memorials = info?.memorials ?? (known ? [known] : []);
  const curiosities = curiositiesOf(title);
  const text = synopsis || info?.synopsis;
  const credits = info ? [info.year, info.developers.join(', '), info.publisher && !info.developers.includes(info.publisher) && `Publicado por ${info.publisher}`] : [];
  const hide = (url: string) => setBroken((urls) => [...urls, url]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    playRef.current?.focus();
    return () => {
      if (!opener?.isConnected) return;
      opener.focus({ preventScroll: true });
      opener.scrollIntoView({ block: 'nearest' });
    };
  }, []);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-container game-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="game-sheet-head">
          <div>
            <h2>{title}</h2>
            <p>{[...facts, ...credits].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="btn-close" aria-label="Cerrar" onClick={onClose}><X size={20} /></button>
        </div>
        <div className="game-sheet-body">
          {cover && !broken.includes(cover) && (
            <img className="game-sheet-cover" src={cover} alt={`Carátula de ${title}`} onError={() => hide(cover)} />
          )}
          <div className="game-sheet-info">
            {captures.length > 0 && (
              <div className="game-sheet-captures">
                {captures.map((url) => (
                  <img key={url} src={url} alt={`Captura de ${title}`} onError={() => hide(url)} />
                ))}
              </div>
            )}
            {text && <p>{text}</p>}
            {!synopsis && info?.synopsis && info.source && (
              <p className="game-sheet-source">
                <a href={info.source.url} onClick={(event) => { event.preventDefault(); onOpenUrl(info.source!.url); }}>
                  Texto de Wikipedia{info.source.inEnglish ? ', en inglés' : ''}
                </a>{' '}
                (CC BY-SA 4.0)
              </p>
            )}
            {info === undefined && <p className="game-sheet-empty" role="status">Buscando la reseña…</p>}
            {info === null && !text && (
              <p className="game-sheet-empty">
                {captures.length ? 'No hay reseña de este juego.' : 'No hay reseña ni capturas de este juego.'}
              </p>
            )}
            {memorials.map((memorial) => (
              <StudioMemorial key={memorial.studioName} memorial={memorial} onOpenUrl={onOpenUrl} />
            ))}
            {curiosities.map((curiosity) => (
              <div key={curiosity.id} className="game-sheet-curiosity">
                <strong>Dato curioso: {curiosity.title}</strong>
                <p>{curiosity.text}</p>
                <a href={curiosity.source.url} onClick={(event) => { event.preventDefault(); onOpenUrl(curiosity.source.url); }}>
                  {curiosity.source.label}
                </a>
              </div>
            ))}
          </div>
        </div>
        <div className="game-sheet-actions">
          <button type="button" ref={playRef} data-play className="btn btn-primary" aria-disabled={disabled} onClick={() => !disabled && onPlay()}>
            <Play size={18} fill="currentColor" /> Jugar
          </button>
          {canSearchVideos && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() =>
                onOpenUrl(`https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} ${facts[0] ?? ''} gameplay`).replace(/'/g, '%27')}`)
              }
            >
              Buscar gameplay en YouTube
            </button>
          )}
          {onOpenNativePort && (
            <button type="button" className="btn btn-secondary" onClick={onOpenNativePort}>Ver su port nativo</button>
          )}
          {notice && <span role="status">{notice}</span>}
        </div>
      </div>
    </div>
  );
}

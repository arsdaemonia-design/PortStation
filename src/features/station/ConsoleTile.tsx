import type { CSSProperties } from 'react';
import type { StationSystem } from './types';
import { consoleIcon } from './consoleIcons';
import './ConsoleTile.css';

export const countLabel = (count: number) => `${count} ${count === 1 ? 'juego' : 'juegos'}`;

/** The console by itself, with its name on a badge of its colour. */
export function ConsoleTile({ system, gameCount, onOpen }: { system: StationSystem; gameCount: number; onOpen: () => void }) {
  const icon = consoleIcon(system.id);
  const state = gameCount ? countLabel(gameCount) : system.ready ? 'Sin juegos' : 'Sin preparar';
  return (
    <button
      type="button"
      data-pad
      data-system={system.id}
      className="console-tile"
      style={{ '--box': system.accent } as CSSProperties}
      aria-label={`Abrir ${system.name}: ${state}`}
      onClick={onOpen}
    >
      <span className="console-tile-art" aria-hidden="true">
        {icon ? <img src={icon} alt="" draggable={false} /> : <span>{system.shortName}</span>}
      </span>
      <span className="console-tile-badge">{system.name}</span>
      <span className="console-tile-state">{state}</span>
    </button>
  );
}

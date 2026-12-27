import { ExternalLink } from 'lucide-react';
import type { GameItem } from '../types';

interface Props {
  memorial: NonNullable<GameItem['inMemoriam']>;
  onOpenUrl: (url: string) => void;
}

/** Tribute to a studio that no longer exists. */
export function StudioMemorial({ memorial, onOpenUrl }: Props) {
  return (
    <div className="in-memoriam-card">
      <div className="in-memoriam-header">
        <span className="in-memoriam-candle">🕯️</span>
        <div className="in-memoriam-title-group">
          <span className="in-memoriam-badge">In Memoriam · {memorial.statusLabel || 'Legado del estudio'}</span>
          <h4 className="in-memoriam-studio">
            {memorial.studioName}
            <span className="in-memoriam-years">({memorial.years})</span>
          </h4>
        </div>
      </div>
      <p className="in-memoriam-notes">{memorial.notes}</p>
      {memorial.sources?.length ? (
        <div className="in-memoriam-sources">
          {memorial.sources.map((source) => (
            <a
              key={source.url}
              href={source.url}
              onClick={(event) => {
                event.preventDefault();
                onOpenUrl(source.url);
              }}
            >
              {source.label} <ExternalLink size={12} />
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

import type { BigPictureStyle, CardDensity, UiAccent, UiSkin } from './appearance';

interface Appearance {
  uiSkin?: UiSkin;
  uiAccent?: UiAccent;
  cardDensity?: CardDensity;
  cinemaRowsMode?: boolean;
  bigPictureStyle?: BigPictureStyle;
}

interface Props {
  value: Appearance;
  onChange: (patch: Appearance) => void;
}

const ACCENTS: [UiAccent, string, string][] = [
  ['crimson', '#e50914', 'Rojo'],
  ['cyan', '#38bdf8', 'Azul'],
  ['emerald', '#10b981', 'Esmeralda'],
  ['violet', '#8b5cf6', 'Violeta'],
];

/** Shared by the quick menu and Settings. Only shows what the chosen theme uses. */
export function AppearanceControls({ value, onChange }: Props) {
  const skin = value.uiSkin || 'portcave';
  const density = value.cardDensity || 'comfortable';
  const option = (active: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      className={`interface-opt-btn ${active ? 'active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <>
      <div className="interface-popover-section">
        <span className="interface-popover-label">Tema visual</span>
        <div className="interface-toggle-group">
          {option(skin === 'portcave', '🏛️ PortCave', () => onChange({ uiSkin: 'portcave' }))}
          {option(skin === 'cinema', '🎬 Cinema', () => onChange({ uiSkin: 'cinema' }))}
        </div>
      </div>
      <div className="interface-popover-section">
        <span className="interface-popover-label">Color</span>
        <div className="interface-accent-row">
          {ACCENTS.map(([key, color, label]) => (
            <button
              key={key}
              type="button"
              className={`accent-swatch-btn ${(value.uiAccent || 'crimson') === key ? 'active' : ''}`}
              style={{ background: color }}
              title={label}
              aria-label={label}
              aria-pressed={(value.uiAccent || 'crimson') === key}
              onClick={() => onChange({ uiAccent: key })}
            />
          ))}
        </div>
      </div>
      <div className="interface-popover-section">
        <span className="interface-popover-label">Tamaño de las tarjetas</span>
        <div className="interface-toggle-group">
          {option(density === 'comfortable', 'Grande', () => onChange({ cardDensity: 'comfortable' }))}
          {option(density === 'compact', 'Compacto', () => onChange({ cardDensity: 'compact' }))}
        </div>
      </div>
      <div className="interface-popover-section">
        <span className="interface-popover-label">Estilo de Big Picture</span>
        <div className="interface-toggle-group">
          {option(value.bigPictureStyle !== 'carousel', 'Cuadrícula', () => onChange({ bigPictureStyle: 'boxes' }))}
          {option(value.bigPictureStyle === 'carousel', 'Carrusel', () => onChange({ bigPictureStyle: 'carousel' }))}
        </div>
      </div>
      {skin === 'cinema' && (
        <label className="interface-popover-check">
          <input
            type="checkbox"
            checked={value.cinemaRowsMode !== false}
            onChange={(event) => onChange({ cinemaRowsMode: event.target.checked })}
          />
          <span>Portada destacada y filas horizontales</span>
        </label>
      )}
    </>
  );
}

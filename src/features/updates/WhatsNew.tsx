import { CheckCircle2, ExternalLink, Sparkles, X } from 'lucide-react';
import { APP_VERSION, NEWS } from './news';
import './WhatsNew.css';

interface Props {
  system: string;
  catalogVersion?: string;
  onOpenLink: (url: string) => void;
  onClose: () => void;
}

export function WhatsNew({ system, catalogVersion, onOpenLink, onClose }: Props) {
  const data: [string, string][] = [
    ['Versión', APP_VERSION],
    ['Fecha', NEWS.date],
    ['Tu sistema', system],
    ['Catálogo', catalogVersion ?? '…'],
  ];
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="legal-modal-container" role="dialog" aria-modal="true" aria-labelledby="news-title" onClick={(e) => e.stopPropagation()}>
        <div className="settings-modal-header">
          <h3 className="settings-modal-title" id="news-title">
            <Sparkles size={20} color="#38bdf8" /> Novedades de PortStation {NEWS.version}
          </h3>
          <button className="btn-close" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className="legal-modal-body">
          <section className="news-headline">
            <h4><CheckCircle2 size={18} /> {NEWS.headline}</h4>
            <p>{NEWS.summary}</p>
          </section>
          <ul className="news-changes">
            {NEWS.changes.map(([title, detail]) => (
              <li key={title}><strong>{title}.</strong> {detail}</li>
            ))}
          </ul>
          <dl className="news-data">
            {data.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </div>
        <div className="settings-modal-footer">
          <button
            className="btn btn-secondary"
            onClick={() => onOpenLink(`https://github.com/arsdaemonia-design/PortStation/releases/tag/v${NEWS.version}`)}
          >
            <ExternalLink size={14} /> Ver en GitHub
          </button>
          <button className="btn btn-primary" onClick={onClose}>Entendido</button>
        </div>
      </div>
    </div>
  );
}

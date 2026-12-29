import './ShortcutsHelp.css';

type Row = [keys: string, action: string];

const PAD: Row[] = [
  ['Cruceta / stick', 'Moverse'],
  ['A', 'Elegir'],
  ['B', 'Volver o cerrar'],
  ['X / Start', 'Jugar al juego marcado'],
  ['Y', 'Buscar'],
  ['LB / RB', 'Cambiar de sección'],
  ['LT / RT', 'Menú lateral / contenido'],
  ['View / Select', 'Entrar o salir de Big Picture'],
  ['R3', 'Ver estos atajos'],
];

const TOUCH: Row[] = [
  ['Botón Atrás', 'Cierra lo que esté abierto y vuelve a la pantalla anterior'],
  ['Mantener pulsado el icono', 'Abre directamente Big Picture, Game Station o Explorar Ports'],
  ['Deslizar el carrusel', 'Pasa de una consola a otra'],
];

const keyboard = (mod: string): Row[] => [
  [`${mod} K  o  /`, 'Buscar'],
  [`${mod} 1`, 'Tu biblioteca'],
  [`${mod} 2`, 'Explorar Ports'],
  [`${mod} 3`, 'Game Station'],
  [`${mod} B  o  F11`, 'Entrar o salir de Big Picture'],
  [`${mod} ,`, 'Configuración'],
  ['Esc', 'Volver o cerrar'],
  ['F1  o  ?', 'Ver estos atajos'],
];

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="settings-section">
      <h4 className="settings-label shortcuts-title">{title}</h4>
      <dl className="shortcuts-list">
        {rows.map(([keys, action]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ShortcutsHelp({ os }: { os: string }) {
  return (
    <>
      {os === 'android' && <Group title="Pantalla táctil" rows={TOUCH} />}
      <Group title="Mando" rows={PAD} />
      <Group title="Teclado" rows={keyboard(os === 'macos' ? '⌘' : 'Ctrl +')} />
    </>
  );
}

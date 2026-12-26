import { Tafel } from '../bausteine';
import './EinheitBlock.css';
import './KraefteSeite.css';

export const OHNE_ABSCHNITT_TITEL = 'Neu / ohne Abschnitt';

/** Ruhige Flächen, wo gleich Einheiten stehen. */
export function BlockGerippe() {
  return (
    <ul className="ll-einheiten" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <li key={i} className="ll-einheit ll-einheit-gerippe" />
      ))}
    </ul>
  );
}

/** Die Tafel, solange auch die Abschnitte noch laden. */
export function TafelGerippe() {
  return (
    <Tafel
      spalten={[{ key: 'ohne', titel: OHNE_ABSCHNITT_TITEL, summe: '—', leer: false }]}
      block={() => <BlockGerippe />}
    />
  );
}

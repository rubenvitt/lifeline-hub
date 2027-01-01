import type { BefehlAnzeige } from '../../api/types';
import { vorlage } from '../../befehle/vorlagen';
import Markdown from '../../components/Markdown';
import { AkteTeil } from '../kraefte/AkteTeil';
import './BefehlText.css';

/**
 * Der Befehl zum Lesen, in der Gliederung seines Schemas wie auf der Vollseite und im Druck; was leer
 * blieb, steht mit „—“ da.
 */
export function BefehlText({
  schema,
  text,
}: {
  schema: BefehlAnzeige['vorlage'];
  text: BefehlAnzeige['abschnitte'];
}) {
  const teile = vorlage(schema)?.abschnitte ?? text.map((a) => ({ ...a, label: a.schluessel }));
  return teile.map(({ schluessel, label }) => {
    const inhalt = text.find((a) => a.schluessel === schluessel)?.text ?? '';
    return (
      <AkteTeil key={schluessel} titel={label}>
        {inhalt.trim() ? (
          <div className="ll-befehl-text">
            <Markdown variante="kompakt" unterEbene={3}>
              {inhalt}
            </Markdown>
          </div>
        ) : (
          <p className="ll-akte-neben">—</p>
        )}
      </AkteTeil>
    );
  });
}

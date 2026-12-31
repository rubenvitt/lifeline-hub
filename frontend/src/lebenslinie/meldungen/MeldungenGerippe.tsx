import { modulName } from '../../einsatz/modulRegistry';
import { Fragenleiste, Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben } from '../rahmen/SeiteContext';
import { buildFragen } from './fragen';
import type { Sicht } from './useMeldungenAdresse';
import './MeldungenSeite.css';

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. */
export const meldungenAngaben = (sicht: Sicht): SeitenAngaben => ({
  titel: modulName(sicht === 'lage' ? 'lagemeldungen' : 'meldungen'),
  form: 'handlung',
});

const LADEND = buildFragen({ offene: 'laden', lage: 'laden', erledigt: 'laden' });
const nichts = () => undefined;

/** Die Seite, bevor ihr Code da ist, so hoch wie danach. */
export function MeldungenGerippe({ sicht }: { sicht: Sicht }) {
  return (
    <Seite
      {...meldungenAngaben(sicht)}
      inhalt={
        <div className="ll-meldungen" aria-busy="true">
          <Fragenleiste
            fragen={LADEND}
            aktiv={sicht === 'lage' ? 'lage' : null}
            onFrage={nichts}
            suche={{ beispiel: SUCHE, wert: '', onWert: nichts, laedt: true, ergebnis: '' }}
          />
          <Zustandszeile zustand="laedt" text="Meldungen" />
        </div>
      }
    />
  );
}

/** Wonach die Suche sucht, im leeren Feld. */
export const SUCHE = 'Absender, Text, Nummer';

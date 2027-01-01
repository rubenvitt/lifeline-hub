import { modulName } from '../../einsatz/modulRegistry';
import { Fragenleiste, Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben, SeitenTaste } from '../rahmen/SeiteContext';
import { buildFragen } from './fragen';
import type { ErfassenArt, Sicht } from './useMeldungenAdresse';
import '../liste/Listenseite.css';

/** Was in dieser Sicht erfasst wird. */
export const artVon = (sicht: Sicht): ErfassenArt => (sicht === 'lage' ? 'lagemeldung' : 'meldung');
/** So heißt die Haupttaste und das Formular, das sie öffnet. */
export const ERFASSEN: Record<ErfassenArt, string> = {
  meldung: 'Meldung erfassen',
  lagemeldung: 'Lagemeldung erfassen',
};

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. */
export const meldungenAngaben = (
  sicht: Sicht,
  haupt: Omit<SeitenTaste, 'text' | 'isUnten'>,
): SeitenAngaben => ({
  titel: modulName(sicht === 'lage' ? 'lagemeldungen' : 'meldungen'),
  form: 'handlung',
  haupt: { ...haupt, text: ERFASSEN[artVon(sicht)], isUnten: true },
});

const LADEND = buildFragen({ offene: 'laden', lage: 'laden', erledigt: 'laden' });
const nichts = () => undefined;

/** Die Seite, bevor ihr Code da ist, so hoch wie danach. */
export function MeldungenGerippe({ sicht }: { sicht: Sicht }) {
  return (
    <Seite
      {...meldungenAngaben(sicht, { laeuft: true, onClick: nichts })}
      inhalt={
        <div className="ll-listenseite" aria-busy="true">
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

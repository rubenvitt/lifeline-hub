import { modulName } from '../../einsatz/modulRegistry';
import { Fragenleiste, Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben } from '../rahmen/SeiteContext';
import { buildFragen } from './fragen';
import '../liste/Listenseite.css';

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. */
export const AUFTRAEGE_ANGABEN: SeitenAngaben = { titel: modulName('auftraege'), form: 'bestand' };

/** Wonach die Suche sucht, im leeren Feld. */
export const SUCHE = 'Auftrag, Einheit';

const LADEND = buildFragen({
  gruppen: [],
  quellen: { auftraege: 'laden', vollzogene: 'laden', befehle: 'laden', meldungen: 'laden' },
  abgeschlossen: 'laden',
});
const nichts = () => undefined;

/** Die Seite, bevor ihr Code da ist, so hoch wie danach. */
export function AuftraegeGerippe() {
  return (
    <Seite
      {...AUFTRAEGE_ANGABEN}
      inhalt={
        <div className="ll-listenseite" aria-busy="true">
          <Fragenleiste
            fragen={LADEND}
            aktiv={null}
            onFrage={nichts}
            suche={{ beispiel: SUCHE, wert: '', onWert: nichts, laedt: true, ergebnis: '' }}
          />
          <Zustandszeile zustand="laedt" text="Aufträge" />
        </div>
      }
    />
  );
}

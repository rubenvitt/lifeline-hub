import { modulName } from '../../einsatz/modulRegistry';
import { Fragenleiste, Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben, SeitenTaste } from '../rahmen/SeiteContext';
import { buildFragen } from './fragen';
import '../liste/Listenseite.css';

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. */
export const auftraegeAngaben = (haupt: Omit<SeitenTaste, 'text' | 'isUnten'>): SeitenAngaben => ({
  titel: modulName('auftraege'),
  form: 'bestand',
  haupt: { ...haupt, text: 'Auftrag erteilen', isUnten: true },
});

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
      {...auftraegeAngaben({ laeuft: true, onClick: nichts })}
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

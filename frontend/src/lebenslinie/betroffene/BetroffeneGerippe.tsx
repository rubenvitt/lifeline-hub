import { modulName } from '../../einsatz/modulRegistry';
import { Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben, SeitenTaste } from '../rahmen/SeiteContext';
import { Sichtungsleiste } from './Sichtungsleiste';
import '../liste/Listenseite.css';

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. Nie mit einem Namen: Der Titel steht im Tab. */
export const betroffeneAngaben = (
  haupt: Omit<SeitenTaste, 'text' | 'isUnten'>,
  mehr: NonNullable<SeitenAngaben['mehr']>,
): SeitenAngaben => ({
  titel: modulName('personen'),
  form: 'bestand',
  haupt: { ...haupt, text: 'Person erfassen', isUnten: true },
  mehr,
});

const nichts = () => undefined;

/** Die Seite, bevor ihr Code da ist, so hoch wie danach. */
export function BetroffeneGerippe() {
  return (
    <Seite
      {...betroffeneAngaben({ laeuft: true, onClick: nichts }, [
        { text: 'Vermisst melden', onWahl: nichts, gesperrt: 'lädt' },
      ])}
      inhalt={
        <div className="ll-listenseite" aria-busy="true">
          <Sichtungsleiste
            zahlen={null}
            zustand="laden"
            aktiv={null}
            onWahl={nichts}
            suche={{ wert: '', onWert: nichts, ergebnis: '' }}
          />
          <Zustandszeile zustand="laedt" text={modulName('personen')} />
        </div>
      }
    />
  );
}

import { modulName } from '../../einsatz/modulRegistry';
import type { VorgangsSicht } from '../../pages/fuehrung/offeneVorgaenge';
import { Seite, Wahl, Zustandszeile } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import type { SeitenAngaben } from '../rahmen/SeiteContext';
import '../liste/Listenseite.css';
import './Ueberblick.css';

type Weg = Omit<MenuePunkt, 'text'>;

/** Was die Seite dem Rahmen sagt. Ohne Haupttaste: „Eintragen“ steht schon in jedem Rahmen. */
export const ueberblickAngaben = (lagebild: Weg, lagebericht: Weg): SeitenAngaben => ({
  titel: modulName('ueberblick'),
  form: 'handlung',
  mehr: [
    { ...lagebild, text: modulName('lage-dashboard') },
    { ...lagebericht, text: 'Lagebericht' },
  ],
});

export function SichtWahl({
  sicht,
  onSicht,
}: {
  sicht: VorgangsSicht;
  onSicht: (sicht: VorgangsSicht) => void;
}) {
  return (
    <div className="ll-ueberblick-sicht">
      <Wahl
        name="Zeigt"
        ohneEntwurf
        wert={sicht}
        optionen={[
          { wert: 'alle', text: 'Alle' },
          { wert: 'meine', text: 'Meine Stelle' },
        ]}
        onWahl={onSicht}
      />
    </div>
  );
}

const nichts = () => undefined;
const LAEDT: Weg = { onWahl: nichts, gesperrt: 'lädt' };

/** Die Seite, bevor ihr Code da ist, so hoch wie danach. */
export function UeberblickGerippe() {
  return (
    <Seite
      {...ueberblickAngaben(LAEDT, LAEDT)}
      inhalt={
        <div className="ll-listenseite" aria-busy="true">
          <SichtWahl sicht="alle" onSicht={nichts} />
          <Zustandszeile zustand="laedt" text="Überblick" />
        </div>
      }
    />
  );
}

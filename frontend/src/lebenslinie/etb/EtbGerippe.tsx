import { modulName } from '../../einsatz/modulRegistry';
import { Seite, Zustandszeile } from '../bausteine';
import type { SeitenAngaben } from '../rahmen/SeiteContext';
import './EtbSeite.css';

/** Was die Seite dem Rahmen sagt. „Eintragen“ ist seine Taste, sie selbst hat keine. */
export const etbAngaben = (mehr?: SeitenAngaben['mehr']): SeitenAngaben => ({
  titel: modulName('etb'),
  form: 'strom',
  mehr,
});

/** Die Seite, bevor ihr Code da ist. */
export function EtbGerippe() {
  return (
    <Seite
      {...etbAngaben()}
      inhalt={
        <div className="ll-etb-seite" aria-busy="true">
          <div className="ll-etb-stand">
            <Zustandszeile zustand="laedt" text="Einträge" />
          </div>
        </div>
      }
    />
  );
}

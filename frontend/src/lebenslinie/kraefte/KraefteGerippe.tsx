import { modulName } from '../../einsatz/modulRegistry';
import { Seite, Zahl, Zuerst } from '../bausteine';
import { KraefteFragen } from './KraefteFragen';
import { TafelGerippe } from './TafelGerippe';
import { useAnsichten } from './useAnsichten';

/** Was die Seite dem Rahmen sagt, auch solange sie lädt. */
export const KRAEFTE_SEITE = {
  titel: modulName('kraefteuebersicht'),
  form: 'tafel',
} as const;

/** Die Tafel, bevor ihr Code oder der Einsatz da ist. */
export function KraefteGerippe() {
  const { personen, verlauf } = useAnsichten();
  return (
    <Seite
      {...KRAEFTE_SEITE}
      haupt={{ text: 'Einheit bilden', onClick: () => undefined, laeuft: true }}
      mehr={[personen, verlauf]}
      inhalt={
        <div className="ll-kraefte" aria-busy="true">
          <Zuerst zeilen={[]} laedt />
          <KraefteFragen />
          <div className="ll-kraefte-kopf">
            <span className="ll-kraefte-zahlen">
              <Zahl wert={null} einheit="im Einsatz" />, <Zahl wert={null} einheit="vor Ort" />
            </span>
            <span className="ll-kraefte-staerke">Stärke —</span>
          </div>
          <TafelGerippe />
        </div>
      }
    />
  );
}

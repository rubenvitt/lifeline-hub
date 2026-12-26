import { modulName } from '../../einsatz/modulRegistry';
import { Seite, Zuerst } from '../bausteine';
import { KraefteFragen } from './KraefteFragen';
import { KraefteKopf } from './KraefteKopf';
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
          <div className="ll-kraefte-tafel">
            <Zuerst
              zeilen={[]}
              laedt
              daneben={<KraefteKopf zahlen={{ imEinsatz: null, vorOrt: null, staerke: '—' }} />}
            />
            <KraefteFragen />
            <TafelGerippe />
          </div>
        </div>
      }
    />
  );
}

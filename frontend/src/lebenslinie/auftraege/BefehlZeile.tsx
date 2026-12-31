import type { BefehlKopf } from '../../api/types';
import { Zeile } from './AuftragZeile';
import { buildBefehlStand, type StandUhr } from './zeilenText';

/** Ein schriftlicher Befehl zwischen den Aufträgen: dass er einer ist, sagt ein Wort. */
export function BefehlZeile({ befehl: b, uhr }: { befehl: BefehlKopf; uhr: StandUhr }) {
  return (
    <Zeile
      zeit={uhr.zeit(b.freigegeben_at ?? b.erstellt_at)}
      text={b.titel}
      dazu={`Einsatzbefehl, Fassung ${b.version}`}
      staende={[buildBefehlStand(b, uhr)]}
    />
  );
}

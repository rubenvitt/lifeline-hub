import type { BefehlKopf } from '../../api/types';
import { Zeile } from './AuftragZeile';
import { buildBefehlSpalten } from './spalten';
import { buildBefehlStand, type StandUhr } from './zeilenText';

/** Ein schriftlicher Befehl zwischen den Aufträgen: dass er einer ist, sagt ein Wort. */
export function BefehlZeile({
  befehl: b,
  uhr,
  isMitTaste,
}: {
  befehl: BefehlKopf;
  uhr: StandUhr;
  isMitTaste: boolean;
}) {
  return (
    <Zeile
      zeit={uhr.zeit(b.freigegeben_at ?? b.erstellt_at)}
      text={b.titel}
      dazu={`Einsatzbefehl, Fassung ${b.version}`}
      staende={[buildBefehlStand(b, uhr)]}
      spalten={buildBefehlSpalten(b, uhr.zeit)}
      isMitTaste={isMitTaste}
    />
  );
}

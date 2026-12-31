import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import { Taste } from '../bausteine';
import { Daraus } from './Daraus';
import { Erinnern } from './Erinnern';
import { InDieLage } from './InDieLage';
import { MeldungAngaben } from './MeldungAngaben';
import type { OffenerDialog } from './MeldungDialoge';
import { NeueEinheit } from './NeueEinheit';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';
import type { MeldungUmfeld } from './useMeldungUmfeld';
import { Weitergeben } from './Weitergeben';

interface MeldungTeileProps {
  lage: TeilLage;
  umfeld: MeldungUmfeld;
  folgen: MeldungFolgen;
  adresse: string;
  zeit: (utc: string) => string;
  /** Steht „Auftrag erteilen“ schon unten, steht es nicht noch einmal hier. */
  isAuftragImFuss: boolean;
  onDialog: (art: OffenerDialog['art']) => void;
  /** Klappt „In die Lage“ auf. */
  lageStelle?: { offen: boolean };
}

/**
 * Was aus der Meldung wurde und was noch aus ihr werden kann. Jede Folge steht einmal und
 * offen in der Akte, nicht unter „Mehr“: Dort kostete jede einen Griff mehr.
 */
export function MeldungTeile({
  lage,
  umfeld: { recht, einheiten, abschnitte, stellen },
  folgen,
  adresse,
  zeit,
  isAuftragImFuss,
  onDialog,
  lageStelle,
}: MeldungTeileProps) {
  const { meldung: m, gesperrt, laeuft } = lage;
  const neueEinheit = einheiten?.find(
    (e) => e.id === m.einheit_id && e.nicht_uebernommen_seit != null,
  );
  const isOhneAuftrag = !hasGeltendenAuftrag(m);
  return (
    <>
      {neueEinheit && <NeueEinheit lage={lage} einheit={neueEinheit} recht={recht} />}
      <Daraus lage={lage} recht={recht} folgen={folgen} />
      {recht.darf && (
        <div className="ll-akte-reihe">
          {isOhneAuftrag && !isAuftragImFuss && (
            <Taste
              gesperrt={recht.erteilen ?? gesperrt}
              laeuft={laeuft}
              onClick={() => onDialog('erteilen')}
            >
              Auftrag erteilen
            </Taste>
          )}
          {/* Geht auch ohne Netz: Der Patient wird vorgemerkt. */}
          <Taste gesperrt={recht.patient} laeuft={laeuft} onClick={() => onDialog('patient')}>
            Patient anlegen
          </Taste>
          {isOhneAuftrag && (
            <Taste
              gesperrt={recht.zuordnen ?? gesperrt}
              laeuft={laeuft}
              onClick={() => onDialog('verknuepfen')}
            >
              Mit Auftrag verknüpfen
            </Taste>
          )}
        </div>
      )}
      <div className="ll-meldung-teile">
        {recht.darf && (
          <InDieLage
            lage={lage}
            adresse={adresse}
            inDieLage={folgen.inDieLage}
            stelle={lageStelle}
          />
        )}
        {recht.darfBerichtigen && (stellen.length > 0 || m.empfaenger_funktion != null) && (
          <Weitergeben lage={lage} berichtige={folgen.berichtige} stellen={stellen} />
        )}
        {recht.darfErinnern && <Erinnern lage={lage} erinnere={folgen.erinnere} zeit={zeit} />}
        <MeldungAngaben
          lage={lage}
          darf={recht.darfBerichtigen}
          isOhneLagemeldung={recht.isOhneLagemeldung}
          einheiten={einheiten}
          abschnitte={abschnitte}
          berichtige={folgen.berichtige}
        />
      </div>
    </>
  );
}

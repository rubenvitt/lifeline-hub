import type { LageMeldung } from '../../api/types';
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

/** Ein Teil der Akte, den „Mehr“ aufmacht. Jedes neue Objekt tut es noch einmal. */
export interface TeilSprung {
  teil: 'lage' | 'weitergeben' | 'erinnern' | 'angaben';
  offen: true;
  nr: number;
}

interface MeldungTeileProps {
  lage: TeilLage;
  umfeld: MeldungUmfeld;
  folgen: MeldungFolgen;
  adresse: string;
  zeit: (utc: string) => string;
  eintrag: LageMeldung | undefined;
  /** Steht „Auftrag erteilen“ schon unten, steht es nicht noch einmal hier. */
  isAuftragImFuss: boolean;
  sprung: TeilSprung | null;
  onDialog: (art: OffenerDialog['art']) => void;
}

/**
 * Was aus der Meldung wurde und was noch aus ihr werden kann. Es steht offen in der Akte, nicht nur unter
 * „Mehr“: So kostet keine Folge einen Griff mehr, als sie muss.
 */
export function MeldungTeile({
  lage,
  umfeld: { recht, einheiten, abschnitte, stellen },
  folgen,
  adresse,
  zeit,
  eintrag,
  isAuftragImFuss,
  sprung,
  onDialog,
}: MeldungTeileProps) {
  const { meldung: m, gesperrt, laeuft } = lage;
  const stelleVon = (teil: TeilSprung['teil']) => (sprung?.teil === teil ? sprung : undefined);
  const neueEinheit = einheiten?.find(
    (e) => e.id === m.einheit_id && e.nicht_uebernommen_seit != null,
  );
  const isOhneAuftrag = m.auftrag_id == null || !!m.is_auftrag_aufgehoben;
  const weitergeben = stelleVon('weitergeben');
  return (
    <>
      {neueEinheit && <NeueEinheit lage={lage} einheit={neueEinheit} recht={recht} />}
      <Daraus lage={lage} recht={recht} folgen={folgen} eintrag={eintrag} />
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
            stelle={stelleVon('lage')}
          />
        )}
        {recht.darfBerichtigen && (stellen.length > 0 || m.empfaenger_funktion != null) && (
          <div data-teil="weitergeben">
            <Weitergeben
              key={weitergeben?.nr}
              lage={lage}
              berichtige={folgen.berichtige}
              stellen={stellen}
              gleichOffen={weitergeben !== undefined}
            />
          </div>
        )}
        {recht.darfErinnern && (
          <Erinnern
            lage={lage}
            erinnere={folgen.erinnere}
            zeit={zeit}
            stelle={stelleVon('erinnern')}
          />
        )}
        <MeldungAngaben
          lage={lage}
          darf={recht.darfBerichtigen}
          isOhneLagemeldung={recht.isOhneLagemeldung}
          einheiten={einheiten}
          abschnitte={abschnitte}
          berichtige={folgen.berichtige}
          stelle={stelleVon('angaben')}
        />
      </div>
    </>
  );
}

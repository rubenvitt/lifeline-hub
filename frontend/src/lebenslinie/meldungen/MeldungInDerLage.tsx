import type { LageMeldung } from '../../api/types';
import { Rueckfrage, scheiterText } from '../bausteine';
import { useHasEntwurf } from '../kraefte/useEntwurf';
import { meldungWeg } from '../kraefte/useRueckwege';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import type { FolgenRecht } from './folgenRecht';
import { LageAendern } from './LageAendern';
import { LageAkteTeil } from './LageAkteTeil';
import { inDieLageZiel, lageAendernZiel, type TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface MeldungInDerLageProps {
  lage: TeilLage;
  recht: FolgenRecht;
  folgen: MeldungFolgen;
  adresse: string;
  eintrag: LageMeldung | undefined;
  isLage: boolean;
}

/** Wie die Meldung in der Lage steht, mit allem, was sich daran ändern lässt; sonst nichts. */
export function MeldungInDerLage({
  lage,
  recht,
  folgen,
  adresse,
  eintrag,
  isLage,
}: MeldungInDerLageProps) {
  const { einsatzId, meldung: m, gesperrt, laeuft, wege, senden } = lage;
  const sachen = [meldungWeg(m.id)];
  /** Mitten in „In die Lage“ kam jemand zuvor: Dort steht das Getippte, ein zweites Formular nähme es nicht mit. */
  const isUebernahmeOffen = useHasEntwurf(inDieLageZiel(adresse));
  const isAendernOffen = useHasEntwurf(lageAendernZiel(adresse));
  const aendern = recht.darf && !isUebernahmeOffen && (eintrag || isAendernOffen) && (
    <LageAendern lage={lage} eintrag={eintrag} adresse={adresse} aendereLage={folgen.aendereLage} />
  );
  // Nahm sie jemand heraus, während die Person tippte, bleibt ihr Text mit dem Grund stehen.
  if (!m.lagerelevant) return isAendernOffen && aendern;

  return (
    <LageAkteTeil
      einsatzId={einsatzId}
      meldungId={m.id}
      eintrag={eintrag}
      isOffen={recht.isOffen}
      isLage={isLage}
      wortlaut={m.inhalt}
    >
      {aendern}
      {/* Eine Lagemeldung steht immer in der Lage. */}
      {recht.darf && m.meldungsart !== 'lagemeldung' && (
        <div className="ll-akte-reihe">
          <Rueckfrage
            taste="Aus der Lage nehmen"
            frage={`Nr. ${m.lfd_nr} aus der Lage nehmen?`}
            folge={`Text und Ort für die Lage gehen verloren. ${ENDGUELTIG}`}
            gesperrt={gesperrt}
            wartet={laeuft}
            onJa={() =>
              senden({
                vorgang: 'aus-der-lage',
                send: () => wege.track(sachen, () => folgen.ausDerLage(m)),
                ablehnung: (grund, e) =>
                  scheiterText(`Nr. ${m.lfd_nr} nicht aus der Lage genommen`, e, grund),
                betrifft: () => sachen,
              })
            }
          />
        </div>
      )}
    </LageAkteTeil>
  );
}

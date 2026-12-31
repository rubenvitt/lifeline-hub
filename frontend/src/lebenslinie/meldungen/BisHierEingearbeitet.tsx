import { useEffect, useRef, useState } from 'react';
import { Rueckfrage, scheiterText, useAblehnungen } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import { lagemeldungenText, type LageSchritte } from './useLage';

interface BisHierEingearbeitetProps {
  /** Was dasteht und noch nicht eingearbeitet ist, höchstens so viele, wie der Server nimmt. */
  ids: readonly number[];
  /** Wie viele darüber hinaus dastehen. */
  uebrig: number;
  gesperrt: string | undefined;
  /** Die Adresse der Liste, für eine Ablehnung, die erst nach dem Verlassen kommt. */
  adresse: string;
  arbeiteAlleEin: LageSchritte['arbeiteAlleEin'];
}

/** Trägt ein, was beim Fragen dastand. Was seither kam, hat niemand gelesen und bleibt offen. */
export function BisHierEingearbeitet({
  ids,
  uebrig,
  gesperrt,
  adresse,
  arbeiteAlleEin,
}: BisHierEingearbeitetProps) {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();
  const jetzt = { ids, uebrig };
  const [gefragt, setGefragt] = useState<typeof jetzt | null>(null);
  const gilt = gefragt ?? jetzt;
  const isDa = useRef(false);
  useEffect(() => {
    isDa.current = true;
    return () => {
      isDa.current = false;
    };
  }, []);

  const send = async () => {
    const sachen = gilt.ids.map(meldungWeg);
    try {
      await wege.track(sachen, () => arbeiteAlleEin(gilt.ids));
      meldeGelungen(sachen);
    } catch (e) {
      if (!isDa.current)
        melde({
          text: scheiterText('Nicht als eingearbeitet eingetragen', e),
          ziel: adresse,
          vorgang: 'eingearbeitet',
          marke: merke(sachen),
        });
      throw e;
    }
  };

  return (
    <div className="ll-meldungen-verwerfen">
      <Rueckfrage
        taste="Bis hier eingearbeitet"
        frage={`${lagemeldungenText(gilt.ids.length)} als eingearbeitet eintragen?`}
        folge={`Gilt für alle im Einsatz.${gilt.uebrig > 0 ? ` Die unteren ${gilt.uebrig} bleiben offen.` : ''} ${ENDGUELTIG}`}
        zurueckText="Abbrechen"
        gesperrt={gesperrt}
        onFrage={() => setGefragt(jetzt)}
        onZu={() => setGefragt(null)}
        onJa={send}
      />
    </div>
  );
}

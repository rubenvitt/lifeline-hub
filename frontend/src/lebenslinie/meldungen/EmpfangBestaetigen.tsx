import { useEffect, useRef } from 'react';
import { fehlerText } from '../../api/client';
import type { Meldung } from '../../api/types';
import { Rueckfrage, useAblehnungen } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { ENDGUELTIG } from '../kraefte/zuordnen';
import type { MeldungSchritte } from './useMeldungSchritte';

interface EmpfangBestaetigenProps {
  meldung: Meldung;
  haupt?: boolean;
  wartet?: boolean;
  gesperrt?: string;
  onJa: () => Promise<void>;
}

/** Den Empfang einer Sofortmeldung bestätigen, in der Akte und an ihrer Zeile: zwei Griffe, endgültig. */
export function EmpfangBestaetigen({ meldung: m, ...rest }: EmpfangBestaetigenProps) {
  return (
    <Rueckfrage
      taste="Empfang bestätigen"
      frage={`Empfang von Nr. ${m.lfd_nr} bestätigen?`}
      zurueckText="Abbrechen"
      folge={`Mit eigenem Namen und Uhrzeit. ${ENDGUELTIG}`}
      {...rest}
    />
  );
}

/**
 * Dieselbe Taste an der Zeile unter „Zuerst“: Wer auf die Bestätigung wartet, wartet nicht darauf, dass
 * jemand die Meldung öffnet. Hat die Person die Seite schon verlassen, steht eine Ablehnung im Rahmen.
 */
export function ZeileBestaetigen({
  meldung: m,
  gesperrt,
  ziel,
  bestaetige,
}: {
  meldung: Meldung;
  gesperrt: string | undefined;
  /** Die Adresse der Akte dieser Meldung. */
  ziel: string;
  bestaetige: MeldungSchritte['bestaetige'];
}) {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();
  const isDa = useRef(false);
  useEffect(() => {
    isDa.current = true;
    return () => {
      isDa.current = false;
    };
  }, []);
  const sachen = [meldungWeg(m.id)];
  const send = async () => {
    try {
      await wege.track(sachen, () => bestaetige(m));
      meldeGelungen(sachen);
    } catch (e) {
      if (!isDa.current)
        melde({
          text: `Nr. ${m.lfd_nr} nicht bestätigt: ${fehlerText(e)}`,
          ziel,
          vorgang: 'bestaetigen',
          marke: merke(sachen),
        });
      throw e;
    }
  };
  return (
    <EmpfangBestaetigen
      meldung={m}
      gesperrt={gesperrt}
      wartet={sachen.some(wege.isBelegt)}
      onJa={send}
    />
  );
}

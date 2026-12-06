import { App } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { aenderePersonBelegung, nimmUhsAustrittZurueck } from '../api/einsatzUhs';
import { einsatzKeys } from '../api/queryKeys';
import type { UhsBelegung } from '../api/types';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';

/** Wen „Austragen“ betrifft; Kennung und UHS reisen nur für den Hinweis mit. */
export interface UhsAustragenZiel {
  personId: number;
  kennung: string;
  uhs: string;
}

/** Wohin ein Grund geht, wenn die Ansicht ihn nicht selbst aus der Mutation liest (Liste). */
export interface UhsAustragenRueckmeldung {
  beginne: (personId: number) => void;
  melde: (personId: number, fehler: unknown, fallback: string) => void;
}

/**
 * „Austragen“ aus einer UHS mit „Rückgängig“ (LLH-1924, Spec `personen-detail`): EIN Weg für den
 * Patientenkopf und das Zeilenmenü der Betroffenenliste (LLH-2414, `frontend/AGENTS.md`, „Eine
 * Verknüpfung steht an beiden Enden“, Punkt 3: dieselben Wörter und Sicherungen an beiden Enden).
 * Der Hinweis nimmt genau diesen Austritt zurück, mit Platz und Wartezeit; ist der Platz nicht mehr
 * frei, sagt es ein zweiter Hinweis.
 *
 * Die Person reist mit den Variablen, nicht aus dem Render beim Klick (Review LLH-1924); die
 * Antwort nennt sie ohne Personen-Recht nicht (LLH-2198). Der Patientenkopf liest die Gründe aus
 * den Mutationen, die Liste gibt `rueckmeldung` für die Zeile.
 */
export function useUhsAustragen(einsatzId: number, rueckmeldung?: UhsAustragenRueckmeldung) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const geaendert = (personId: number) => {
    void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
    void qc.invalidateQueries({ queryKey: einsatzKeys.person(einsatzId, personId) });
    void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    void qc.invalidateQueries({ queryKey: einsatzKeys.uhs(einsatzId) });
  };
  const zurueckMutation = useMutation({
    mutationFn: (v: UhsAustragenZiel & { austrittId: number }) =>
      nimmUhsAustrittZurueck(einsatzId, v.personId, v.austrittId),
    onMutate: (v) => rueckmeldung?.beginne(v.personId),
    onSuccess: (antwort, v) => {
      if (antwort.ohne_platz) {
        void message.info(
          `${v.kennung} wieder in ${v.uhs}, im Wartebereich: der Platz ist nicht frei`,
        );
      }
      geaendert(v.personId);
    },
    onError: (e, v) => rueckmeldung?.melde(v.personId, e, 'Rückgängig fehlgeschlagen'),
  });
  const austrittMutation = useMutation<UhsBelegung, Error, UhsAustragenZiel>({
    mutationFn: (v) => aenderePersonBelegung(einsatzId, v.personId, { art: 'austritt' }),
    onMutate: (v) => {
      zurueckMutation.reset();
      rueckmeldung?.beginne(v.personId);
    },
    onSuccess: (antwort, v) => {
      geaendert(v.personId);
      zeigeRueckgaengig(message, `${v.kennung} aus ${v.uhs} ausgetragen`, () =>
        zurueckMutation.mutate({ ...v, austrittId: antwort.id }),
      );
    },
    onError: (e, v) => rueckmeldung?.melde(v.personId, e, 'Austragen fehlgeschlagen'),
  });
  return { austrittMutation, zurueckMutation };
}

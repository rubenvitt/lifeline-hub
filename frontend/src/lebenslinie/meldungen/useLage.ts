import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import {
  listeLageMeldungen,
  markLageMeldungenGesehen,
  markLageMeldungGesehen,
} from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { LageMeldung } from '../../api/types';
import { useQuittung } from '../bausteine';

const KEINE: readonly LageMeldung[] = [];

/** Alle Meldungen in der Lage, auch die eingearbeiteten; `isLesbar`: Das Modul ist freigegeben. */
export function useLagemeldungen(einsatzId: number, isLesbar: boolean) {
  const query = useQuery({
    queryKey: einsatzKeys.lagemeldungen(einsatzId),
    queryFn: () => listeLageMeldungen(einsatzId),
    enabled: isLesbar,
  });
  // Ohne Freigabe hält der Speicher noch den letzten Stand; den zeigt niemand weiter.
  return isLesbar
    ? { query, zustand: abrufZustand(query), liste: geladeneDaten(query) ?? KEINE }
    : { query, zustand: 'laden' as const, liste: KEINE };
}
export type Lagemeldungen = ReturnType<typeof useLagemeldungen>;

/**
 * „Eingearbeitet“: Der Server hält es je Meldung einmal fest, für alle im Einsatz, und kennt keinen
 * Rückweg. Am Stand der Meldung selbst (neu, gelesen, erledigt) ändert es nichts.
 */
export function useLageSchritte(einsatzId: number) {
  const queryClient = useQueryClient();
  const melde = useQuittung();

  return useMemo(() => {
    const queryKey = einsatzKeys.lagemeldungen(einsatzId);
    const reload = () =>
      Promise.all(
        [queryKey, einsatzKeys.modulZaehler(einsatzId)].map((key) =>
          queryClient.invalidateQueries({ queryKey: key }),
        ),
      );
    return {
      arbeiteEin: async (l: Pick<LageMeldung, 'meldung_id' | 'meldung_lfd_nr'>) => {
        try {
          const neu = await markLageMeldungGesehen(einsatzId, l.meldung_id);
          replaceDaten<LageMeldung[]>(queryClient, queryKey, (alt) =>
            alt.map((x) => (x.meldung_id === neu.meldung_id ? neu : x)),
          );
          melde({ text: `Nr. ${l.meldung_lfd_nr} eingearbeitet` });
        } finally {
          void reload();
        }
      },
      /** Genau diese; was inzwischen dazukam, hat niemand vor Augen gehabt und bleibt offen. */
      arbeiteAlleEin: async (ids: readonly number[]) => {
        try {
          const { gesehen } = await markLageMeldungenGesehen(einsatzId, [...ids]);
          melde({
            text:
              gesehen === ids.length
                ? `${lagemeldungenText(gesehen)} eingearbeitet`
                : `${gesehen} von ${ids.length} eingearbeitet, die übrigen waren nicht mehr offen`,
          });
        } finally {
          await reload();
        }
      },
    };
  }, [einsatzId, queryClient, melde]);
}
export type LageSchritte = ReturnType<typeof useLageSchritte>;

/** „1 Lagemeldung“, „3 Lagemeldungen“. */
export const lagemeldungenText = (n: number): string =>
  n === 1 ? '1 Lagemeldung' : `${n} Lagemeldungen`;

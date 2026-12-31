import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Meldung } from '../../api/types';

/** Was jeder Schritt an einer Meldung mit der Antwort des Servers tut. */
export function useMeldungSpeicher(einsatzId: number) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    /** Zeigt sie sofort, in der Liste und einzeln. */
    const show = (neu: Meldung): Meldung => {
      const { id } = neu;
      replaceDaten<Meldung[]>(
        queryClient,
        einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
        (alt) => {
          if (!neu.ist_offen) return alt.filter((m) => m.id !== id);
          return alt.some((m) => m.id === id)
            ? alt.map((m) => (m.id === id ? neu : m))
            : [...alt, neu];
        },
      );
      replaceDaten<Meldung>(queryClient, einsatzKeys.meldungEinzeln(einsatzId, id), () => neu);
      return neu;
    };
    const reload = () =>
      Promise.all(
        [
          einsatzKeys.meldungen(einsatzId),
          einsatzKeys.meldungVorschlaege(einsatzId),
          einsatzKeys.uebernahmen(einsatzId),
          einsatzKeys.lagemeldungen(einsatzId),
          einsatzKeys.auftraege(einsatzId),
          einsatzKeys.erinnerungen(einsatzId),
          einsatzKeys.personen(einsatzId),
          einsatzKeys.modulZaehler(einsatzId),
          einsatzKeys.alarme(einsatzId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    /** Auch nach einem Fehler: Dann hat sich meist etwas geändert, das hier noch nicht steht. */
    const thenReload =
      <A extends unknown[], T>(tu: (...args: A) => Promise<T>) =>
      async (...args: A): Promise<T> => {
        try {
          return await tu(...args);
        } finally {
          void reload();
        }
      };
    return { show, thenReload };
  }, [einsatzId, queryClient]);
}

import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { EINSATZ_KEYS, einsatzKeys } from '../../api/queryKeys';
import { cancelAbruf } from '../../api/replaceDaten';

/**
 * Holt neu, was ein Schritt an einer Einheit ändern kann: ihre Kräfte, ihren Raum, das ETB.
 *
 * `isUngewiss`, wenn der neue Stand entscheidet, ob ein Schritt ankam: Dann gilt auch ein Abruf nicht
 * mehr, der schon läuft und den Stand davor bringt. Was eine offene Seite zeigt, bricht
 * `invalidateQueries` selbst ab; ist sie verlassen, liefe er weiter und zählte als neu geladen.
 */
export function useReload(einsatzId: number) {
  const queryClient = useQueryClient();
  return useCallback(
    (isUngewiss = false) =>
      Promise.all(
        [
          einsatzKeys.einheiten(einsatzId),
          einsatzKeys.personal(einsatzId),
          einsatzKeys.fahrzeuge(einsatzId),
          einsatzKeys.material(einsatzId),
          einsatzKeys.meldungen(einsatzId),
          einsatzKeys.auftraege(einsatzId),
          einsatzKeys.br(einsatzId),
          [EINSATZ_KEYS.brDetail, einsatzId],
          einsatzKeys.etb(einsatzId),
          einsatzKeys.kraefteZeitachse(einsatzId),
        ].map((queryKey) => {
          if (isUngewiss)
            queryClient
              .getQueryCache()
              .findAll({ queryKey, type: 'inactive' })
              .forEach(cancelAbruf);
          return queryClient.invalidateQueries({ queryKey });
        }),
      ),
    [einsatzId, queryClient],
  );
}

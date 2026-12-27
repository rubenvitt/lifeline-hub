import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { EINSATZ_KEYS, einsatzKeys } from '../../api/queryKeys';

/** Holt neu, was ein Schritt an einer Einheit ändern kann: ihre Kräfte, ihren Raum, das ETB. */
export function useReload(einsatzId: number) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        [
          einsatzKeys.einheiten(einsatzId),
          einsatzKeys.personal(einsatzId),
          einsatzKeys.fahrzeuge(einsatzId),
          einsatzKeys.material(einsatzId),
          einsatzKeys.meldungen(einsatzId),
          einsatzKeys.br(einsatzId),
          [EINSATZ_KEYS.brDetail, einsatzId],
          einsatzKeys.etb(einsatzId),
          einsatzKeys.kraefteZeitachse(einsatzId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [einsatzId, queryClient],
  );
}

import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { entlasseEinheit, nimmEinheitEntlassungZurueck } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinheitEntlassungVorschau } from '../../api/types';
import type { Rueckwege } from './useRueckwege';
import { einheitWeg } from './useVerschieben';

/** Entlässt eine Einheit samt allem, was die Vorschau nennt, und hält den Rückweg. */
export function useEntlassen(
  einsatzId: number,
  wege: Rueckwege,
  /** Entlassen oder zurückgenommen: Was an der Einheit davor scheiterte, ist überholt. */
  onGelungen: (einheitId: number) => void,
) {
  const queryClient = useQueryClient();
  const { add, track } = wege;

  const reload = useCallback(
    () =>
      Promise.all(
        [
          einsatzKeys.einheiten(einsatzId),
          einsatzKeys.personal(einsatzId),
          einsatzKeys.fahrzeuge(einsatzId),
          einsatzKeys.material(einsatzId),
          einsatzKeys.etb(einsatzId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [einsatzId, queryClient],
  );

  /** Quittiert eine Entlassung, auch eine von der alten Seite. */
  const quittiere = useCallback(
    (einheitId: number, name: string) => {
      void reload();
      onGelungen(einheitId);
      add(einheitWeg(einheitId), {
        text: `${name} entlassen`,
        gilt: ({ einheit }) => !einheit(einheitId),
        zuruecknehmen: async () => {
          const { ausgelassen } = await nimmEinheitEntlassungZurueck(einsatzId, einheitId);
          void reload();
          onGelungen(einheitId);
          return ausgelassen.length > 0
            ? `${name} wieder im Einsatz, ohne ${ausgelassen
                .map((a) => `${a.bezeichnung} (${a.grund})`)
                .join(', ')}`
            : undefined;
        },
      });
    },
    [add, einsatzId, reload, onGelungen],
  );

  const entlasse = useCallback(
    (einheitId: number, name: string, vorschau: EinheitEntlassungVorschau) =>
      track(einheitWeg(einheitId), async () => {
        await entlasseEinheit(einsatzId, einheitId, vorschau);
        quittiere(einheitId, name);
      }),
    [einsatzId, quittiere, track],
  );

  return { entlasse, quittiere };
}

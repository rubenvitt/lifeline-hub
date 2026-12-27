import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { entlasseEinheit, nimmEinheitEntlassungZurueck } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinheitEntlassungVorschau } from '../../api/types';
import { einheitWeg, type Rueckwege } from './useRueckwege';

/** Entlässt eine Einheit samt allem, was die Vorschau nennt, und hält den Rückweg. */
export function useEntlassen(
  einsatzId: number,
  wege: Rueckwege,
  {
    sachenVon,
    onEntlassen,
    onZurueck,
  }: {
    /** Alles, woran an der Einheit etwas laufen kann. Entlassen räumt es ab und belegt es darum. */
    sachenVon: (einheitId: number) => string[];
    /** Was an der Einheit davor scheiterte, ist überholt. */
    onEntlassen: (einheitId: number) => void;
    /** Nur, was am selben Eintrag davor scheiterte: Fahrzeuge und Stand sind dabei nicht belegt. */
    onZurueck: (einheitId: number) => void;
  },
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
      onEntlassen(einheitId);
      add(einheitWeg(einheitId), {
        text: `${name} entlassen`,
        gilt: ({ einheit }) => !einheit(einheitId),
        zuruecknehmen: async () => {
          const { ausgelassen } = await nimmEinheitEntlassungZurueck(einsatzId, einheitId);
          void reload();
          onZurueck(einheitId);
          return ausgelassen.length > 0
            ? `${name} wieder im Einsatz, ohne ${ausgelassen
                .map((a) => `${a.bezeichnung} (${a.grund})`)
                .join(', ')}`
            : undefined;
        },
      });
    },
    [add, einsatzId, reload, onEntlassen, onZurueck],
  );

  const entlasse = useCallback(
    (einheitId: number, name: string, vorschau: EinheitEntlassungVorschau) =>
      track(sachenVon(einheitId), async () => {
        await entlasseEinheit(einsatzId, einheitId, vorschau);
        quittiere(einheitId, name);
      }),
    [einsatzId, quittiere, track, sachenVon],
  );

  return { entlasse, quittiere };
}

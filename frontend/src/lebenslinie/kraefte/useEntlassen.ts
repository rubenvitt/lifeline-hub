import { useCallback } from 'react';
import { entlasseEinheit, nimmEinheitEntlassungZurueck } from '../../api/einheiten';
import type { EinheitEntlassungVorschau } from '../../api/types';
import { useReload } from './useReload';
import { einheitWeg, type Rueckwege } from './useRueckwege';

/** Entlässt eine Einheit samt allem, was die Vorschau nennt, und hält den Rückweg. */
export function useEntlassen(
  einsatzId: number,
  wege: Rueckwege,
  {
    sachenVon,
    onEntlassen,
    onZurueck,
    etb,
  }: {
    /** Alles, woran an der Einheit etwas laufen kann. Entlassen räumt es ab und belegt es darum. */
    sachenVon: (einheitId: number) => string[];
    /** Was an der Einheit davor scheiterte, ist überholt. */
    onEntlassen: (einheitId: number) => void;
    /** Nur, was am selben Eintrag davor scheiterte: Fahrzeuge und Stand sind dabei nicht belegt. */
    onZurueck: (einheitId: number) => void;
    /** Das Einsatztagebuch, wenn die Person es lesen darf. */
    etb?: string;
  },
) {
  const reload = useReload(einsatzId);
  const { add, track, closeVorbehalt } = wege;

  /** Quittiert eine Entlassung, auch eine von der alten Seite. */
  const quittiere = useCallback(
    (einheitId: number, name: string) => {
      void reload();
      onEntlassen(einheitId);
      closeVorbehalt(einheitWeg(einheitId));
      add(einheitWeg(einheitId), {
        text: `${name} entlassen`,
        gilt: ({ einheit }) => !einheit(einheitId),
        davor: ({ einheit }) => einheit(einheitId) !== undefined,
        ohneAntwort: {
          text: `${name} wieder im Einsatz. Ungewiss, ob alles zurück ist: siehe Einsatztagebuch`,
          etb,
        },
        zuruecknehmen: async () => {
          const { ausgelassen } = await nimmEinheitEntlassungZurueck(einsatzId, einheitId);
          void reload();
          onZurueck(einheitId);
          return ausgelassen.length > 0
            ? {
                text: `${name} wieder im Einsatz, ohne ${ausgelassen
                  .map((a) => `${a.bezeichnung} (${a.grund})`)
                  .join(', ')}`,
              }
            : undefined;
        },
      });
    },
    [add, closeVorbehalt, einsatzId, reload, onEntlassen, onZurueck, etb],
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

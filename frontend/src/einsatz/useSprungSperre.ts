import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ladeModulFreigaben } from '../api/einsaetze';
import { ohneStand } from '../api/abrufZustand';
import type { FRAME_QUERY } from '../api/frameQuery';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { istSprungGesperrt } from './modulRegistry';

/**
 * Die Modulfreigaben aus dem Cache, den der Einsatzrahmen ohnehin füllt — kein zweiter Abruf.
 * `undefined`, solange sie laden oder gescheitert sind. Für Stellen, die ein Ziel erst aus Daten
 * bauen (`istPfadGesperrt`); sonst {@link useSprungSperre}.
 */
export function useModulFreigaben(
  einsatzId: number,
  options?: typeof FRAME_QUERY,
): ModulFreigaben | undefined {
  return useModulFreigabenStand(einsatzId, options).freigaben;
}

/**
 * {@link useModulFreigaben} samt Fehlerzweig (LLH-1462): Eine Seite, die ihre Nachbarlisten erst
 * mit bekannter Freigabe abfragt, stünde sonst bei gescheiterten Freigaben für immer im Laden.
 * `gescheitert` gilt nur ohne Daten; ein alter Stand im Cache bleibt maßgeblich. `laedt` zeigt
 * einen laufenden Abruf, auch über einem alten Stand: ein Schnappschuss wartet darauf (LLH-1557).
 * Ohne Netz angehalten und ohne Stand ist ebenfalls gescheitert (LLH-2376): es kommt nichts.
 */
export function useModulFreigabenStand(
  einsatzId: number,
  options?: typeof FRAME_QUERY,
): {
  freigaben: ModulFreigaben | undefined;
  gescheitert: boolean;
  laedt: boolean;
  wiederholen: () => void;
} {
  const query = useQuery({
    ...options,
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    // Eine verbogene Routen-ID (LFH-438) fragt nichts ab: die Seite leitet ohnehin um, und ein
    // Abruf gegen `/api/incidents/NaN/…` wäre Rauschen.
    enabled: Number.isInteger(einsatzId) && einsatzId > 0,
  });
  const { refetch } = query;
  const wiederholen = useCallback(() => void refetch(), [refetch]);
  return {
    freigaben: query.data,
    gescheitert: ohneStand(query),
    laedt: query.isFetching,
    wiederholen,
  };
}

/**
 * Sprung-Sperre einer Seite (LFH-888, Spec `modul-freigabe`): `(key) => boolean`, ob ein
 * Bedienelement in das Modul `key` gesperrt steht. Lesart {@link istSprungGesperrt}: unbekannt
 * heißt offen. Seiten, die die Freigaben schon selbst laden, nehmen `istSprungGesperrt` direkt.
 * `options`: im Rahmen `FRAME_QUERY`, auf einer Seite nichts.
 */
export function useSprungSperre(
  einsatzId: number,
  options?: typeof FRAME_QUERY,
): (key: string) => boolean {
  const freigaben = useModulFreigaben(einsatzId, options);
  return useCallback((key: string) => istSprungGesperrt(key, freigaben), [freigaben]);
}

/** Sperre eines Sprungs mit drittem Wert: `unbekannt`, solange die Modulfreigaben fehlen. */
export type SprungSperreStand = 'frei' | 'gesperrt' | 'unbekannt';

/**
 * {@link useSprungSperre} mit drittem Wert (LLH-2506): für Stellen, an denen „unbekannt heißt
 * offen“ falsch wäre, weil der Schritt etwas anstößt statt nur zu springen: ein Eintrag „UHS
 * anlegen“ in einer Auswahl oder ein Dialog, den ein Link-Auftrag öffnet. Dort wartet man auf
 * `frei`. Fehlt nur der Key in bekannten Freigaben, gilt er wie bei `istSprungGesperrt` als frei.
 */
export function useSprungSperreStand(einsatzId: number): (key: string) => SprungSperreStand {
  const freigaben = useModulFreigaben(einsatzId);
  return useCallback(
    (key: string) =>
      freigaben == null ? 'unbekannt' : istSprungGesperrt(key, freigaben) ? 'gesperrt' : 'frei',
    [freigaben],
  );
}

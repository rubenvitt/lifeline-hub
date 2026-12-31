import { useQuery } from '@tanstack/react-query';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { ladeBefehl } from '../../api/befehle';
import { ApiError } from '../../api/client';
import { einsatzKeys } from '../../api/queryKeys';
import type { BefehlKopf } from '../../api/types';

/**
 * Der offene Befehl. Die Liste kennt nur Köpfe, den Text holt immer der einzelne Abruf; für alles andere
 * gilt der jüngere von beiden.
 */
export function useOffenerBefehl(
  einsatzId: number,
  id: number | null,
  { liste, query }: { liste: readonly BefehlKopf[]; query: { dataUpdatedAt: number } },
) {
  const einzeln = useQuery({
    queryKey: einsatzKeys.befehl(einsatzId, id ?? 0),
    queryFn: () => ladeBefehl(einsatzId, id!),
    enabled: id !== null,
  });
  const ganz = id === null ? undefined : geladeneDaten(einzeln);
  const kopf = liste.find((b) => b.id === id);
  const befehl =
    ganz && kopf ? (query.dataUpdatedAt > einzeln.dataUpdatedAt ? kopf : ganz) : (ganz ?? kopf);
  return {
    befehl,
    /** Fehlt, solange der einzelne Abruf nichts lieferte. */
    text: ganz?.abschnitte,
    /** Der Stand des einzelnen Abrufs, auch wenn der Kopf aus der Liste schon dasteht. */
    zustand: abrufZustand(einzeln),
    fehler: einzeln.error,
    erneut: () => void einzeln.refetch(),
    isNichtGefunden: !befehl && einzeln.error instanceof ApiError && einzeln.error.status === 404,
  };
}

export type OffenerBefehl = ReturnType<typeof useOffenerBefehl>;

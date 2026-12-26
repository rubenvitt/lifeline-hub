import { QueryClientContext, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useSyncExternalStore } from 'react';
import { ANTRAG_EREIGNIS } from '../../api/antragEreignis';
import type { FRAME_QUERY } from '../../api/frameQuery';
import { einsatzKeys } from '../../api/queryKeys';
import { subscribeQueryCache } from '../../lib/subscribeQueryCache';
import { loadAntraege } from '../../api/spiegelAntraege';
import type { SpiegelAntragAnzeige } from '../../api/types';

/**
 * Die eigenen Anträge am Spiegel (LLH-1492, design.md D13). Lädt nur an einem Spiegel (`aktiv`).
 * Nach jedem angenommenen Antrag (`ANTRAG_EREIGNIS` aus `apiSend`, auch beim Senden der
 * Warteschlange) gleicht sie Antragsliste und Einsatzkopf ab; die Zähler im Hinweisband stehen im
 * Kopf. Übernahmen und Ablehnungen kommen mit dem Abgleich, der `lagged` meldet.
 */
export function useSpiegelAntraege(
  einsatzId: number,
  aktiv: boolean,
  /** Im Rahmen `FRAME_QUERY`, auf einer Seite nichts. */
  options?: typeof FRAME_QUERY,
) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!aktiv) return;
    const listener = (e: Event) => {
      if ((e as CustomEvent<{ einsatzId: number }>).detail?.einsatzId !== einsatzId) return;
      void qc.invalidateQueries({ queryKey: einsatzKeys.antraege(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(einsatzId), exact: true });
    };
    window.addEventListener(ANTRAG_EREIGNIS, listener);
    return () => window.removeEventListener(ANTRAG_EREIGNIS, listener);
  }, [qc, einsatzId, aktiv]);
  return useQuery({
    ...options,
    queryKey: einsatzKeys.antraege(einsatzId),
    queryFn: () => loadAntraege(einsatzId),
    enabled: aktiv,
  });
}

const KEINE: readonly SpiegelAntragAnzeige[] = [];

/**
 * Die geladenen Anträge aus dem Cache, ohne selbst zu laden: für Hooks, die auch ohne
 * `QueryClientProvider` laufen (`useVorgemerkteSchreibaktionen`). Geladen werden sie vom
 * Hinweisband im Einsatzrahmen, solange ein Spiegel offen ist. Ohne Daten eine leere Liste.
 */
export function useAntraegeAusCache(einsatzId: number): readonly SpiegelAntragAnzeige[] {
  const client = useContext(QueryClientContext);
  const subscribe = useCallback(
    (notify: () => void) => subscribeQueryCache(client, notify),
    [client],
  );
  const read = useCallback(
    () => client?.getQueryData<SpiegelAntragAnzeige[]>(einsatzKeys.antraege(einsatzId)) ?? KEINE,
    [client, einsatzId],
  );
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Ob der Einsatz ein Spiegel ist, und der Zeitpunkt des letzten Abrufs seines Kopfs, aus dem Cache
 * (LLH-1492). Am Spiegel meldet jede übernommene Lieferung `lagged`, und der Vollabgleich holt den
 * Kopf neu; das Band holt ihn zusätzlich im Takt. Ein geänderter `abgleichTakt` heißt: es kam ein
 * neuer Stand, ein Inhalt „wird geholt“ ist einen neuen Versuch wert. Ohne `QueryClientProvider`
 * kein Spiegel.
 */
export function useSpiegelAusCache(einsatzId: number | null): {
  spiegel: boolean;
  abgleichTakt: number;
} {
  const client = useContext(QueryClientContext);
  const subscribe = useCallback(
    (notify: () => void) => subscribeQueryCache(client, notify),
    [client],
  );
  const readSpiegel = useCallback(() => {
    if (client == null || einsatzId == null) return false;
    const kopf = client.getQueryData<{ spiegel?: unknown }>(einsatzKeys.einsatz(einsatzId));
    return kopf?.spiegel != null;
  }, [client, einsatzId]);
  const readTakt = useCallback(
    () =>
      client == null || einsatzId == null
        ? 0
        : (client.getQueryState(einsatzKeys.einsatz(einsatzId))?.dataUpdatedAt ?? 0),
    [client, einsatzId],
  );
  const spiegel = useSyncExternalStore(subscribe, readSpiegel, readSpiegel);
  const abgleichTakt = useSyncExternalStore(subscribe, readTakt, readTakt);
  return { spiegel, abgleichTakt };
}

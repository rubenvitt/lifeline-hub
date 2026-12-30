import {
  hashKey,
  notifyManager,
  useQueryClient,
  type Query,
  type QueryCache,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

/** Ab dem zweiten vergeblichen Versuch in Folge gilt eine Rahmenabfrage als gestört. */
export const FRAME_FAILURES = 2;

/**
 * Optionen für jede Abfrage, die der Einsatzrahmen selbst hält (Modulzähler, Wetter, Kopf,
 * Einstellungen …). Er steht auf jeder Seite, und manche dieser Abfragen laufen im Takt: Ein
 * einzelner Fehlversuch ließe auf jeder Seite „Stand womöglich veraltet“ aufblitzen
 * (`components/standHinweis.ts`). Beobachtet eine Seite dieselbe Abfrage, tut sie es ohne das
 * Merkmal, und dort steht der Hinweis sofort. Wächter: `einsatz/frameQuery.guard.test.tsx`.
 */
export const FRAME_QUERY = { meta: { frame: true } };

/** Vergebliche Versuche je Abfrage seit dem letzten Erfolg, Wiederholungen eingeschlossen. */
const failures = new WeakMap<Query, number>();

/** Zählt mit; `state.fetchFailureCount` begänne bei jedem Abruf von vorn. */
export function trackFailures(cache: QueryCache): void {
  cache.subscribe((ereignis) => {
    if (ereignis.type !== 'updated') return;
    const { query, action } = ereignis;
    if (action.type === 'success') failures.delete(query);
    else if (action.type === 'failed' || action.type === 'error') {
      failures.set(query, (failures.get(query) ?? 0) + 1);
    }
  });
}

/** Vergebliche Versuche seit dem letzten Erfolg, die des laufenden Abrufs eingeschlossen. */
export function fehlversuche(query: Query): number {
  return failures.get(query) ?? 0;
}

/** Hält nur der Rahmen die Abfrage, und scheiterte sie bisher erst einmal? */
export function isSingleFrameFailure(query: Query): boolean {
  return (
    query.observers.every((o) => o.options.meta?.frame) &&
    (failures.get(query) ?? 0) < FRAME_FAILURES
  );
}

/**
 * Vergebliche Versuche seit der letzten Antwort, ohne die des laufenden Abrufs. Für eine Aussage, die
 * während der nächsten Nachfrage stehen bleiben muss: Ohne Stand setzt TanStack `isError` zurück,
 * sobald wieder gefragt wird, und der Fehler sähe aus wie das erste Laden.
 */
export function useFailures(queryKey: QueryKey): number {
  const cache = useQueryClient().getQueryCache();
  const hash = hashKey(queryKey);
  return useSyncExternalStore(
    useCallback((h: () => void) => cache.subscribe(notifyManager.batchCalls(h)), [cache]),
    () => {
      const query = cache.get(hash);
      if (!query) return 0;
      const { fetchStatus, fetchFailureCount } = query.state;
      return (failures.get(query) ?? 0) - (fetchStatus === 'idle' ? 0 : fetchFailureCount);
    },
  );
}

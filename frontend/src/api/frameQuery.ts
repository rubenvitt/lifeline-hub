import type { Query, QueryCache } from '@tanstack/react-query';

/** Ab dem zweiten vergeblichen Versuch in Folge gilt eine Rahmenabfrage als gestört. */
const FRAME_FAILURES = 2;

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

/** Hält nur der Rahmen die Abfrage, und scheiterte sie bisher erst einmal? */
export function isSingleFrameFailure(query: Query): boolean {
  return (
    query.observers.every((o) => o.options.meta?.frame) &&
    (failures.get(query) ?? 0) < FRAME_FAILURES
  );
}

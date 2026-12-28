import {
  notifyManager,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { fetchErfolgeVerfolgen } from '../offline/lagebildBestaetigung';

/**
 * Von wann eine Abfrage vom Server ist. `dataUpdatedAt` sagt das nicht: Jeder eigene Schritt, der seine
 * Zeile über `setQueryData` zeigt, hebt es, ohne dass jemand gefragt hätte (`replaceDaten.ts` tut das
 * nicht). Wer behauptet, etwas sei seit einem Zeitpunkt neu geladen, fragt deshalb hier. Ein vom Gerät wiederhergestellter Stand
 * (`offline/`) ist in dieser Sitzung nie gelesen.
 */
const gelesen = new WeakMap<Query, number>();

const find = (client: QueryClient, queryKey: QueryKey) =>
  client.getQueryCache().find({ queryKey, exact: true });

/** Ruft die Fabrik des QueryClient, vor jedem Beobachter der Oberfläche. */
export const trackServerStand = (client: QueryClient) =>
  fetchErfolgeVerfolgen(client, (key) => {
    const query = find(client, key);
    if (query) gelesen.set(query, query.state.dataUpdatedAt);
  });

/** Wann der Server die Abfrage zuletzt beantwortet hat; 0, wenn noch nie. */
export function readServerStand(client: QueryClient, queryKey: QueryKey): number {
  const query = find(client, queryKey);
  return (query && gelesen.get(query)) ?? 0;
}

/**
 * Dasselbe für die Anzeige, bei mehreren Abfragen der älteste Stand. Was keine Daten hat, etwa ohne
 * Freigabe, zählt nicht mit; was welche hat, aber nicht vom Server, macht das Ganze zu 0.
 */
export function useServerStand(keys: readonly QueryKey[]): number {
  const client = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => {
      const melde = notifyManager.batchCalls(onChange);
      return client.getQueryCache().subscribe((ereignis) => {
        if (ereignis.type === 'updated' && ereignis.action.type === 'success') melde();
      });
    },
    [client],
  );
  return useSyncExternalStore(subscribe, () => {
    const staende = keys
      .filter((key) => client.getQueryData(key) !== undefined)
      .map((key) => readServerStand(client, key));
    return staende.length > 0 ? Math.min(...staende) : 0;
  });
}

import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Ändert die geladenen Daten einer Abfrage am Gerät, ohne sie jünger zu machen: Zeit des Stands,
 * Abruffehler und die Marke „neu abzurufen“ bleiben. `setQueryData` setzte alle drei zurück, und ein
 * alter Stand gälte als eben geladen, bloß weil hier jemand „Gesehen“ gedrückt hat.
 */
export function replaceDaten<T>(qc: QueryClient, queryKey: QueryKey, change: (alt: T) => T): void {
  const query = qc.getQueryCache().find<T>({ queryKey, exact: true });
  const alt = query?.state.data;
  if (!query || alt === undefined) return;
  const neu = change(alt);
  if (neu !== alt) query.setState({ data: neu });
}

import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Lädt nach jedem Schritt nach, was er geändert haben kann. Auch nach einem Fehler: Dann hat sich meist
 * etwas geändert, das hier noch nicht steht.
 */
export const buildThenReload =
  (queryClient: QueryClient, queryKeys: readonly QueryKey[]) =>
  <A extends unknown[], T>(tu: (...args: A) => Promise<T>) =>
  async (...args: A): Promise<T> => {
    try {
      return await tu(...args);
    } finally {
      void Promise.all(queryKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    }
  };

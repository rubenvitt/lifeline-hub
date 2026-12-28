import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import { useReload } from './useReload';

it('bricht auf der verlassenen Seite einen laufenden Abruf ab, und der eigene Schritt bleibt stehen', async () => {
  const client = new QueryClient();
  const queryKey = einsatzKeys.einheiten(7);
  await client.fetchQuery({ queryKey, queryFn: async () => ['alt'] });
  const { result } = renderHook(() => useReload(7), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  client
    .fetchQuery({ queryKey, staleTime: 0, queryFn: () => new Promise<string[]>(() => {}) })
    .catch(() => undefined);
  expect(client.getQueryState(queryKey)?.fetchStatus).toBe('fetching');
  replaceDaten<string[]>(client, queryKey, () => ['neu']);
  await result.current(true);
  expect(client.getQueryState(queryKey)).toMatchObject({
    data: ['neu'],
    fetchStatus: 'idle',
    isInvalidated: true,
  });
});

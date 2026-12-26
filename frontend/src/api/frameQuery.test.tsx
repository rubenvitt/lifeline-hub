import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { neuerQueryClient } from '../test/utils';
import { FRAME_QUERY, useFailures } from './frameQuery';

const KEY = ['probe'];

it('zählt vergebliche Abrufe bis zur nächsten Antwort, Wiederholungen erst, wenn der Abruf endet', async () => {
  const client = neuerQueryClient();
  let settle: (isOk: boolean) => void = () => {};
  const { result } = renderHook(
    () => {
      useQuery({
        ...FRAME_QUERY,
        queryKey: KEY,
        queryFn: () =>
          new Promise<string>((ja, nein) => {
            settle = (isOk) => (isOk ? ja('da') : nein(new Error('x')));
          }),
        retry: 2,
        retryDelay: 0,
      });
      return useFailures(KEY);
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  const state = () => client.getQueryState(KEY)!;
  const fail = async () => {
    const vorher = state().fetchFailureCount;
    act(() => settle(false));
    await waitFor(() => expect(state().fetchFailureCount).toBe(vorher + 1));
    // Die Wiederholung hat gefragt, oder der Abruf ist zu Ende.
    await act(() => new Promise((r) => setTimeout(r, 10)));
  };

  await fail();
  await fail();
  expect(result.current).toBe(0);
  await fail();
  expect(state().fetchStatus).toBe('idle');
  expect(result.current).toBe(3);
  // Neue Nachfrage: `isError` ist zurückgesetzt, die Zahl steht.
  act(() => void client.refetchQueries({ queryKey: KEY }));
  await waitFor(() =>
    expect(state()).toMatchObject({ status: 'pending', fetchStatus: 'fetching' }),
  );
  expect(result.current).toBe(3);
  await fail();
  expect(result.current).toBe(3);
  act(() => settle(true));
  await waitFor(() => expect(result.current).toBe(0));
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useEinzeln } from './useEinzeln';

interface Ding {
  id: number;
  text: string;
}
const KEY = ['ding', 1];

let client: QueryClient;
let antwort: () => Promise<Ding>;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
});

/** Eine Liste, zuletzt geladen zum Zeitpunkt `at`; ohne `text` steht das Ding nicht darin. */
const liste = (at: number, text?: string) => ({
  liste: text === undefined ? [] : [{ id: 1, text }],
  query: { dataUpdatedAt: at },
});
type Listen = ReturnType<typeof liste>[];
const render = (listen: Listen) =>
  renderHook(
    ({ quellen }) =>
      useEinzeln<Ding>({
        id: 1,
        quellen,
        isListeLadend: false,
        queryKey: KEY,
        load: () => antwort(),
      }),
    {
      initialProps: { quellen: listen },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
const setEinzeln = (at: number, text: string) =>
  client.setQueryData(KEY, { id: 1, text }, { updatedAt: at });

describe('useEinzeln', () => {
  it('holt es einzeln, wenn keine Liste es hat', async () => {
    antwort = async () => ({ id: 1, text: 'einzeln' });
    const { result } = render([liste(10)]);
    expect(result.current.zustand).toBe('laden');
    await waitFor(() => expect(result.current.ding?.text).toBe('einzeln'));
  });

  it('nimmt von mehreren Listen und dem Einzelabruf den jüngsten Stand', () => {
    const { result, rerender } = render([liste(10, 'alt'), liste(20, 'neu')]);
    expect(result.current.ding?.text).toBe('neu');
    rerender({ quellen: [liste(30, 'jetzt'), liste(20, 'neu')] });
    expect(result.current.ding?.text).toBe('jetzt');
    act(() => void setEinzeln(25, 'ruht'));
    rerender({ quellen: [liste(30, 'jetzt')] });
    expect(result.current.ding?.text).toBe('jetzt');
  });

  it('zeigt nicht den alten Einzelstand, wenn das Ding die Liste verlässt', async () => {
    // Einmal einzeln geladen, danach stand es in der Liste: Die Abfrage ruhte und erfuhr nichts mehr.
    setEinzeln(5, 'von damals');
    let gib: (ding: Ding) => void = () => {};
    antwort = () => new Promise((resolve) => (gib = resolve));
    const { result, rerender } = render([liste(10, 'neu')]);
    void client.invalidateQueries({ queryKey: KEY });
    rerender({ quellen: [liste(20)] });
    await waitFor(() => expect(result.current.zustand).toBe('laden'));
    expect(result.current.ding).toBeUndefined();
    await act(async () => gib({ id: 1, text: 'neuester' }));
    await waitFor(() => expect(result.current.ding?.text).toBe('neuester'));
  });

  it('sagt es, wenn der neue Stand nicht kommt', async () => {
    setEinzeln(5, 'von damals');
    antwort = () => Promise.reject(new Error('weg'));
    const { result, rerender } = render([liste(10, 'neu')]);
    void client.invalidateQueries({ queryKey: KEY });
    rerender({ quellen: [liste(20)] });
    await waitFor(() => expect(result.current.zustand).toBe('fehler'));
    expect(result.current.ding).toBeUndefined();
  });
});

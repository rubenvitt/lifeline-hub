import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelAbruf, replaceDaten } from './replaceDaten';

/* Was das Gerät selbst ändert, steht sofort da und macht den Stand nicht jünger. */

const KEY = ['einheiten', 7];
type Zeile = { id: number; name: string };

let client: QueryClient;
beforeEach(() => {
  vi.useFakeTimers({ now: 1000 });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => vi.useRealTimers());

const load = (queryFn: () => Promise<Zeile[]>) =>
  client.fetchQuery({ queryKey: KEY, queryFn, staleTime: 0 });
const stand = () => client.getQueryState<Zeile[]>(KEY)!;
/** Geladen um 1000, um 2000 vergeblich neu gefragt. */
const loadVeraltet = async () => {
  await load(async () => [{ id: 1, name: 'alt' }]);
  vi.setSystemTime(2000);
  await load(() => Promise.reject(new Error('Dienst nicht erreichbar'))).catch(() => undefined);
};
const benenne = (alt: Zeile[]) => alt.map((z) => ({ ...z, name: 'neu' }));

describe('replaceDaten', () => {
  it('zeigt den Schritt, und Zeit, Abruffehler und „neu abzurufen“ bleiben', async () => {
    await loadVeraltet();
    void client.invalidateQueries({ queryKey: KEY, refetchType: 'none' });
    const vorher = stand();
    replaceDaten(client, KEY, benenne);
    expect(stand()).toEqual({ ...vorher, data: [{ id: 1, name: 'neu' }] });
    expect(stand()).toMatchObject({ dataUpdatedAt: 1000, status: 'error', isInvalidated: true });
  });

  it('legt nichts an, was nicht geladen ist', () => {
    replaceDaten(client, KEY, benenne);
    expect(client.getQueryState(KEY)).toBeUndefined();
  });

  it('bleibt stehen, wenn danach jemand den laufenden Abruf abbricht', async () => {
    await loadVeraltet();
    load(() => new Promise(() => {})).catch(() => undefined);
    replaceDaten(client, KEY, benenne);
    client.getQueryCache().findAll({ queryKey: KEY }).forEach(cancelAbruf);
    expect(stand()).toMatchObject({
      data: [{ id: 1, name: 'neu' }],
      dataUpdatedAt: 1000,
      fetchStatus: 'idle',
    });
  });
});

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALS_GELADEN, STAND_BLEIBT, type DatenWeg } from './datenWeg';

/* Ein eigener Schritt steht sofort da. Ob er den Stand jünger macht, entscheidet der Weg. */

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

describe('Der Weg eines eigenen Schritts', () => {
  const step = async (weg: DatenWeg) => {
    await loadVeraltet();
    let liefere: (zeilen: Zeile[]) => void = () => undefined;
    load(() => new Promise((r) => (liefere = r))).catch(() => undefined);
    await weg.cancel(client, KEY);
    weg.update<Zeile[]>(client, KEY, benenne);
    // Der Abruf von davor nähme den Schritt wieder aus der Anzeige.
    liefere([{ id: 1, name: 'alt' }]);
    await vi.advanceTimersByTimeAsync(1);
    expect(stand().data).toEqual([{ id: 1, name: 'neu' }]);
    await weg.cancel(client, KEY);
    expect(stand().data).toEqual([{ id: 1, name: 'neu' }]);
  };

  it('im neuen Rahmen bleibt der Stand so alt und so fehlerhaft, wie er ist', async () => {
    await step(STAND_BLEIBT);
    expect(stand()).toMatchObject({ dataUpdatedAt: 1000, status: 'error' });
  });

  it('auf den alten Seiten gilt die Liste wie bisher als eben geladen', async () => {
    await step(ALS_GELADEN);
    expect(stand()).toMatchObject({ dataUpdatedAt: 2000, status: 'success', error: null });
  });
});

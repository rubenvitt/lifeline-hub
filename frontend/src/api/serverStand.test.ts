import { act, renderHook } from '@testing-library/react';
import { dehydrate, hydrate, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { erzeugeQueryClient } from './queryClient';
import { readServerStand, useServerStand } from './serverStand';

/* Von wann eine Liste vom Server ist. `dataUpdatedAt` sagt das nicht: Lokales Setzen hebt es auch. */

const EINHEITEN = ['einheiten', 7];
const PERSONAL = ['personal', 7];
const lade = (client: ReturnType<typeof erzeugeQueryClient>, queryKey: readonly unknown[]) =>
  client.fetchQuery({ queryKey, queryFn: async () => [Math.random()], staleTime: 0 });

beforeEach(() => vi.useFakeTimers({ now: 1000 }));
afterEach(() => vi.useRealTimers());

describe('Der Stand vom Server', () => {
  it('ist 0, solange nichts geladen ist, und geht nur mit einem Abruf weiter', async () => {
    const client = erzeugeQueryClient();
    expect(readServerStand(client, EINHEITEN)).toBe(0);
    await lade(client, EINHEITEN);
    expect(readServerStand(client, EINHEITEN)).toBe(1000);
    vi.setSystemTime(2000);
    client.setQueryData(EINHEITEN, [1]);
    expect(client.getQueryState(EINHEITEN)?.dataUpdatedAt).toBe(2000);
    expect(readServerStand(client, EINHEITEN)).toBe(1000);
    await lade(client, EINHEITEN);
    expect(readServerStand(client, EINHEITEN)).toBe(2000);
  });

  it('ist nach einem lokalen Setzen und einem abgebrochenen Abruf noch der alte', async () => {
    const client = erzeugeQueryClient();
    await lade(client, EINHEITEN);
    vi.setSystemTime(2000);
    client.setQueryData(EINHEITEN, [1]);
    const abruf = client.fetchQuery({ queryKey: EINHEITEN, queryFn: () => new Promise(() => {}) });
    abruf.catch(() => undefined);
    await client.cancelQueries({ queryKey: EINHEITEN });
    expect(readServerStand(client, EINHEITEN)).toBe(1000);
  });

  it('zählt einen wiederhergestellten Stand nicht als gelesen', async () => {
    const quelle = erzeugeQueryClient();
    await lade(quelle, EINHEITEN);
    const client = erzeugeQueryClient();
    hydrate(client, dehydrate(quelle));
    expect(client.getQueryData(EINHEITEN)).toBeDefined();
    expect(readServerStand(client, EINHEITEN)).toBe(0);
  });

  it('nennt für mehrere Listen den ältesten; was gar nicht geladen ist, zählt nicht', async () => {
    const client = erzeugeQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => useServerStand([EINHEITEN, PERSONAL, ['material', 7]]), {
      wrapper,
    });
    expect(result.current).toBe(0);
    const ladeUm = (um: number, key: readonly unknown[]) =>
      act(async () => {
        vi.setSystemTime(um);
        await lade(client, key);
        await vi.advanceTimersByTimeAsync(1);
      });
    await ladeUm(1000, EINHEITEN);
    expect(result.current).toBe(1000);
    await ladeUm(3000, PERSONAL);
    expect(result.current).toBe(1000);
    await ladeUm(4000, EINHEITEN);
    expect(result.current).toBe(3000);
    // Da, aber nicht vom Server: Dann ist auch das Ganze nicht neu.
    await act(async () => {
      client.setQueryData(['material', 7], []);
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(result.current).toBe(0);
  });
});

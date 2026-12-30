import { onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { personDetailQueryOptions } from '../personen/personDetailQuery';
import { neuerQueryClient } from '../test/utils';
import { NetzFehler } from './client';
import { erzeugeQueryClient } from './queryClient';
import { einsatzKeys, MANUAL_ONLY_KEYS } from './queryKeys';

/**
 * Abfragen, die nur die Person auslöst (`offline/AGENTS.md`, „Erholung nach einem
 * Verbindungsfehler“): Das Merkmal hängt am Key, nicht am Aufrufer.
 */
describe('MANUAL_ONLY_KEYS: Merkmal und Vorgaben am Client', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it.each(MANUAL_ONLY_KEYS)(
    '`%s` trägt das Merkmal, auch ohne Angabe am Aufruf',
    async (prefix) => {
      const client = erzeugeQueryClient();
      const key = [prefix, 1, 7];
      // Ein `fetchQuery` ohne Optionen ersetzt die Optionen der Abfrage; das Merkmal bleibt.
      await client.fetchQuery({ queryKey: key, queryFn: () => 1 });
      expect(client.getQueryCache().find({ queryKey: key })?.meta?.manualOnly).toBe(true);
    },
  );

  it('eine gewöhnliche Liste trägt es nicht', () => {
    const vorgaben = erzeugeQueryClient().getQueryDefaults(einsatzKeys.personen(1));
    expect(vorgaben.meta?.manualOnly).toBeUndefined();
  });

  it('das Personendetail lädt nach einem Netzwechsel nicht von selbst, geladen wie gescheitert', async () => {
    const client = neuerQueryClient();
    client.mount();
    const abrufe = [0, 0];
    const abmelden = [7, 8].map((personId, i) =>
      new QueryObserver(client, {
        ...personDetailQueryOptions(1, personId),
        staleTime: 0,
        queryFn: () => {
          abrufe[i] += 1;
          return i === 0 ? Promise.resolve({} as never) : Promise.reject(new NetzFehler());
        },
      }).subscribe(() => {}),
    );
    let liste = 0;
    abmelden.push(
      new QueryObserver(client, {
        queryKey: einsatzKeys.personen(1),
        queryFn: () => (liste += 1),
        staleTime: 0,
      }).subscribe(() => {}),
    );
    await vi.waitFor(() => expect([...abrufe, liste]).toEqual([1, 1, 1]));
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await vi.waitFor(() => expect(liste).toBe(2));
    expect(abrufe).toEqual([1, 1]);
    abmelden.forEach((ab) => ab());
    client.unmount();
  });
});

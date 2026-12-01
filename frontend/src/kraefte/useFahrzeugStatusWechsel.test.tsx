import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, FahrzeugStatus } from '../api/types';
import { useFahrzeugStatusWechsel } from './useFahrzeugStatusWechsel';

/**
 * Der eine Schreibweg für den FMS-Status eines Fahrzeugs (LLH-2245): Fahrzeugliste, FMS-Tableau
 * und Seitenblick der Kräfteübersicht teilen Sperre, optimistische Anzeige, Rücknahme bei
 * Ablehnung und den Grund an der Zeile.
 */

vi.mock('../api/einsatzFahrzeuge', () => ({
  updateDisposition: vi.fn(),
  nimmStatuswechselZurueck: vi.fn(),
}));

const KATALOG = [
  { id: 102, label: '2 – Frei auf Wache', kategorie: 'verfuegbar', fms_anker: 2, sortier: 20 },
  { id: 104, label: '4 – Am Einsatzort', kategorie: 'gebunden', fms_anker: 4, sortier: 40 },
] as FahrzeugStatus[];

const fahrzeug = (id: number, statusId: number | null) =>
  ({
    id,
    funkrufname: `FW 1/44-${id}`,
    status_id: statusId,
    status_label: statusId === 104 ? '4 – Am Einsatzort' : null,
    status_kategorie: statusId === 104 ? 'gebunden' : 'verfuegbar',
    status_farbe: null,
  }) as EinsatzFahrzeug;

const KEY = einsatzKeys.fahrzeuge(1);

function aufbau() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData<EinsatzFahrzeug[]>(KEY, [fahrzeug(30, 104), fahrzeug(31, 104)]);
  const zeilen = { beginne: vi.fn(), melde: vi.fn() };
  const huelle = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <App>{children}</App>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => useFahrzeugStatusWechsel(1, KATALOG, zeilen), {
    wrapper: huelle,
  });
  const zeile = (id: number) =>
    client.getQueryData<EinsatzFahrzeug[]>(KEY)!.find((f) => f.id === id)!;
  return { client, result, zeilen, zeile };
}

beforeEach(() => {
  vi.mocked(updateDisposition).mockReset();
});

describe('useFahrzeugStatusWechsel (LLH-2245)', () => {
  it('Optionen aus dem Katalog im FMS-Format', () => {
    const { result } = aufbau();
    const b = result.current.bedienungVon(fahrzeug(30, 104));
    expect(b.optionen.map((o) => o.label)).toEqual(['S2 · Frei auf Wache', 'S4 · Am Einsatzort']);
    expect(b.aktuell).toBe(104);
    expect(b.titel).toBe('FW 1/44-30');
    expect(b.gesperrt).toBe(false);
  });

  it('während ein Wechsel läuft: alle gesperrt, nur die eigene Zeile läuft, weitere Wahl verpufft', async () => {
    let antworte: (f: EinsatzFahrzeug) => void = () => undefined;
    vi.mocked(updateDisposition).mockImplementation(
      () => new Promise((r) => (antworte = r as (f: EinsatzFahrzeug) => void)),
    );
    const { result, zeile } = aufbau();
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(true));
    expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(true);
    expect(result.current.bedienungVon(zeile(31)).laeuft).toBe(false);
    // Optimistisch: die Zeile trägt den angefragten Status schon vor der Antwort.
    expect(zeile(30).status_id).toBe(102);

    act(() => result.current.bedienungVon(zeile(31)).onWaehlen(102));
    expect(updateDisposition).toHaveBeenCalledTimes(1);
    expect(updateDisposition).toHaveBeenCalledWith(1, 30, { status_id: 102 });

    await act(async () => antworte(fahrzeug(30, 102)));
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(false));
  });

  it('Ablehnung: Status zurück, Grund an genau dieser Zeile', async () => {
    const abgelehnt = new ApiError(409, 'Fahrzeug wurde inzwischen entlassen');
    vi.mocked(updateDisposition).mockRejectedValue(abgelehnt);
    const { result, zeilen, zeile } = aufbau();
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() =>
      expect(zeilen.melde).toHaveBeenCalledWith(30, abgelehnt, 'Status nicht geändert'),
    );
    expect(zeilen.beginne).toHaveBeenCalledWith(30);
    expect(zeile(30).status_id).toBe(104);
  });

  it('Erfolg: die Antwort ohne Beleg in den Cache, die Einheiten neu laden', async () => {
    vi.mocked(updateDisposition).mockResolvedValue({
      ...fahrzeug(30, 102),
      status_ruecknahme: { status_id: 102, vorher_status_id: 104 },
    } as never);
    const { client, result, zeile } = aufbau();
    const neuLaden = vi.spyOn(client, 'invalidateQueries');
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() =>
      expect(neuLaden).toHaveBeenCalledWith({ queryKey: einsatzKeys.einheiten(1) }),
    );
    expect(zeile(30)).not.toHaveProperty('status_ruecknahme');
    expect(zeile(30).status_id).toBe(102);
  });
});

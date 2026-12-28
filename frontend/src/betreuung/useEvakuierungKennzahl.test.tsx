import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import type { EvakuierungUebersicht } from '../api/types';
import { useEvakuierungKennzahl } from './useEvakuierungKennzahl';
import { freigabenFixture } from '../test/fixtures';

/**
 * Der Hook zur Kennzahl — der Query-Zustand, den die reine Funktion nicht sieht: „kein Bezirk"
 * ergibt `daten` mit `kennzahl: null`, ein 500 ergibt `fehler` und NIE `kennzahl: null`.
 * MSW statt `vi.mock`: nur der Handler-Zähler macht „kein Request" prüfbar.
 */

/** Modul-Freigaben des Servers: alles frei. */
const freigaben = freigabenFixture();

const PFAD = '/api/incidents/7/evacuation';

const UEBERSICHT: EvakuierungUebersicht = {
  bezirke: [
    {
      id: 1,
      einsatz_id: 7,
      bezeichnung: 'Uferstraße 12–40',
      plan_personen: 640,
      plan_erhebung: 'gezaehlt',
      raeumung: 'laeuft',
      flaechen: 0,
      angelegt_at: '2026-09-23 08:00:00',
      stand: {
        id: 5,
        evakuiert: 600,
        erhebung: 'gezaehlt',
        zeitpunkt_at: '2026-09-23 10:00:00',
      },
    },
  ],
};
const KENNZAHL = { evakuiert: 600, geplant: 640, bezirke: 1, ohneMeldung: 0, geschaetzt: false };

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function zaehleAbrufe(antwort: () => Response): { anzahl: number } {
  const zaehler = { anzahl: 0 };
  server.use(
    http.get(PFAD, () => {
      zaehler.anzahl += 1;
      return antwort();
    }),
  );
  return zaehler;
}

describe('useEvakuierungKennzahl', () => {
  it('kein Bezirk → Zustand `daten` mit `kennzahl: null` (keine geplante Evakuierung)', async () => {
    zaehleAbrufe(() => HttpResponse.json({ bezirke: [] }));
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7, freigaben }), {
      wrapper: wrapper(neuerQueryClient()),
    });
    await waitFor(() => expect(result.current.zustand).toBe('daten'));
    expect(result.current).toEqual({ zustand: 'daten', kennzahl: null });
  });

  it('Abruffehler → Zustand `fehler`, nie `kennzahl: null`', async () => {
    zaehleAbrufe(() => HttpResponse.json({ error: 'kaputt' }, { status: 500 }));
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7, freigaben }), {
      wrapper: wrapper(neuerQueryClient()),
    });
    await waitFor(() => expect(result.current.zustand).toBe('fehler'));
    expect(result.current).not.toHaveProperty('kennzahl');
  });

  it('eine Ablehnung hat Vorrang vor Altdaten im Cache — keine Kennzahl aus einem Stand, der nicht mehr gilt (LFH-682)', async () => {
    // Plain `QueryClient` statt `neuerQueryClient()`: dessen `gcTime: 0` räumte den per
    // `setQueryData` gesetzten Eintrag weg, und der Test prüfte nur den Fehlerfall ohne Cache.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(einsatzKeys.evakuierung(7), UEBERSICHT);
    // 404, nicht 500: Ein Serverfehler lässt den Stand stehen wie ein Verbindungsfehler (LLH-2673).
    zaehleAbrufe(() => HttpResponse.json({ error: 'weg' }, { status: 404 }));
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7, freigaben }), {
      wrapper: wrapper(client),
    });
    // Vorbedingung: die Altdaten sind wirklich da und wurden gelesen …
    expect(result.current).toEqual({ zustand: 'daten', kennzahl: KENNZAHL });
    // … der Neuabruf (Daten sind sofort veraltet, `staleTime` 0) scheitert …
    await waitFor(() => expect(result.current.zustand).toBe('fehler'));
    // … und die Daten stehen weiter im Cache. Genau diese Lage entscheidet der Hook.
    expect(client.getQueryData(einsatzKeys.evakuierung(7))).toEqual(UEBERSICHT);
    expect(result.current).not.toHaveProperty('kennzahl');
  });

  it('ein Verbindungsfehler verdrängt die Kennzahl nicht, wie beim Modulzähler', async () => {
    zaehleAbrufe(() => HttpResponse.json(UEBERSICHT));
    const client = neuerQueryClient();
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7, freigaben }), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.zustand).toBe('daten'));
    server.use(http.get(PFAD, () => HttpResponse.error()));
    await act(() => client.refetchQueries());
    expect(client.getQueryState(einsatzKeys.evakuierung(7))?.status).toBe('error');
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toEqual({ zustand: 'daten', kennzahl: KENNZAHL });
  });

  it('lädt zuerst und liefert dann die Kennzahl aus der Übersicht', async () => {
    zaehleAbrufe(() => HttpResponse.json(UEBERSICHT));
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7, freigaben }), {
      wrapper: wrapper(neuerQueryClient()),
    });
    expect(result.current).toEqual({ zustand: 'laden' });
    await waitFor(() => expect(result.current.zustand).toBe('daten'));
    expect(result.current).toEqual({ zustand: 'daten', kennzahl: KENNZAHL });
  });

  it('lädt NICHT bei ausgeblendetem Modul — kein Abruf, Zustand `aus` (weder fehler noch null)', async () => {
    const abrufe = zaehleAbrufe(() => HttpResponse.json({ bezirke: [] }));
    const versteckt = freigabenFixture({ evakuierung: { sichtbar: false } });
    const { result } = renderHook(
      () => useEvakuierungKennzahl({ einsatzId: 7, freigaben: versteckt }),
      { wrapper: wrapper(neuerQueryClient()) },
    );
    // Einen Tick Zeit lassen, damit ein fälschlich aktivierter Abruf den Handler erreicht.
    await new Promise((r) => setTimeout(r, 20));
    expect(abrufe.anzahl).toBe(0);
    expect(result.current).toEqual({ zustand: 'aus' });
  });

  it('lädt NICHT bei gesperrtem Modul (Freigabe ohne Zugriff)', async () => {
    const abrufe = zaehleAbrufe(() => HttpResponse.json({ bezirke: [] }));
    const gesperrt = freigabenFixture({ evakuierung: { zugriff: false } });
    const { result } = renderHook(
      () => useEvakuierungKennzahl({ einsatzId: 7, freigaben: gesperrt }),
      { wrapper: wrapper(neuerQueryClient()) },
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(abrufe.anzahl).toBe(0);
    expect(result.current).toEqual({ zustand: 'aus' });
  });

  it('lädt NICHT bei unbekannten Freigaben — unbekannt gibt nichts frei (LFH-669)', async () => {
    const abrufe = zaehleAbrufe(() => HttpResponse.json({ bezirke: [] }));
    const { result } = renderHook(() => useEvakuierungKennzahl({ einsatzId: 7 }), {
      wrapper: wrapper(neuerQueryClient()),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(abrufe.anzahl).toBe(0);
    expect(result.current).toEqual({ zustand: 'aus' });
  });

  it('`bereit: false` (Freigaben noch unbekannt) → `laden` OHNE Abruf, danach entscheidet das Recht (LFH-607)', async () => {
    // Ohne diesen Riegel stünde `aus` in der Zelle, solange die Freigaben laden, statt `laden`.
    const abrufe = zaehleAbrufe(() => HttpResponse.json({ bezirke: [] }));
    const { result, rerender } = renderHook(
      ({ bereit }: { bereit: boolean }) =>
        useEvakuierungKennzahl({ einsatzId: 7, freigaben, bereit }),
      { wrapper: wrapper(neuerQueryClient()), initialProps: { bereit: false } },
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(abrufe.anzahl).toBe(0);
    expect(result.current).toEqual({ zustand: 'laden' });

    rerender({ bereit: true });
    await waitFor(() => expect(result.current.zustand).toBe('daten'));
    expect(abrufe.anzahl).toBe(1);
  });
});

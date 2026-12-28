import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import { server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { useModulZaehler } from './useModulZaehler';
import { freigabenFixture } from '../test/fixtures';

const freigaben = freigabenFixture();

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={neuerQueryClient()}>{children}</QueryClientProvider>;
}

const angefragt: string[] = [];
const merke = ({ request }: { request: Request }) => {
  angefragt.push(new URL(request.url).pathname);
};
afterEach(() => {
  server.events.removeListener('request:start', merke);
  angefragt.length = 0;
});

describe('useModulZaehler (LFH-612)', () => {
  it('liest EINE Zählantwort und lädt keine Listen der Servermodule', async () => {
    server.events.on('request:start', merke);
    server.use(
      http.get('/api/incidents/7/module-counts', () =>
        HttpResponse.json({
          personen: { gesamt: 248 },
          meldungen: { offen: 3, ungesehen: 1 },
          chat: { ungelesen: 0 },
          dokumente: { gesamt: 2 },
        }),
      ),
    );
    const { result } = renderHook(() => useModulZaehler({ einsatzId: 7, freigaben }), { wrapper });
    await waitFor(() =>
      expect(result.current.personen).toEqual({ wert: 248, beschreibung: '248 Betroffene' }),
    );
    expect(result.current.dokumente).toEqual({ wert: 2, beschreibung: '2 abgelegte Dokumente' });
    expect(result.current.meldungen?.beschreibung).toBe('3 offene Meldungen, davon 1 ungesehen');
    // Ein fehlendes Feld bleibt fehlend — keine erfundene 0.
    expect(result.current.auftraege).toBeUndefined();
    // Genau die eine Zählabfrage für die Serverquellen, nie die Listen — auch nicht die
    // Dokumentliste (LFH-666). Dazu kommen nur die drei Browser-Zähler, die ihre eigene
    // Modulliste lesen und nicht in der Serverantwort stehen, und das Wetter (LFH-663) — alle vier
    // nur bei freigegebenem Modul (LFH-669, hier alle frei).
    await waitFor(() => expect(angefragt).toHaveLength(5));
    expect([...angefragt].sort()).toEqual([
      '/api/incidents/7/care',
      '/api/incidents/7/evacuation',
      '/api/incidents/7/module-counts',
      '/api/incidents/7/reliefs',
      '/api/incidents/7/weather',
    ]);
  });

  it('zeigt keinen Zähler an einem Modul, das der Rahmen ausblendet', async () => {
    server.use(
      http.get('/api/incidents/7/module-counts', () =>
        HttpResponse.json({ personen: { gesamt: 248 }, meldungen: { offen: 3, ungesehen: 1 } }),
      ),
    );
    const ausgeblendet = freigabenFixture({ meldungen: { sichtbar: false, zugriff: false } });
    const { result } = renderHook(
      () => useModulZaehler({ einsatzId: 7, freigaben: ausgeblendet }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.personen?.wert).toBe(248));
    expect(result.current.meldungen).toBeUndefined();
  });

  it('behält die Zahlen des vorgehaltenen Stands nach einem Verbindungs- oder Serverfehler, nicht nach einer Ablehnung', async () => {
    server.use(
      http.get('/api/incidents/7/module-counts', () =>
        HttpResponse.json({ personen: { gesamt: 248 } }),
      ),
      http.get('/api/incidents/7/care', () => HttpResponse.json({ stellen: [] })),
      http.get('/api/incidents/7/evacuation', () => HttpResponse.json({ bezirke: [] })),
      http.get('/api/incidents/7/reliefs', () => HttpResponse.json([])),
    );
    const client = neuerQueryClient();
    const { result } = renderHook(() => useModulZaehler({ einsatzId: 7, freigaben }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const QUELLEN = ['abloesung', 'betreuung', 'evakuierung', 'personen'];
    await waitFor(() => expect(Object.keys(result.current).sort()).toEqual(QUELLEN));

    server.use(http.get('/api/incidents/7/*', () => HttpResponse.error()));
    await act(() => client.refetchQueries());
    expect(client.getQueryState(einsatzKeys.modulZaehler(7))?.status).toBe('error');
    await new Promise((r) => setTimeout(r, 20));
    expect(Object.keys(result.current).sort()).toEqual(QUELLEN);

    // LLH-2673: Ein gestörter Server sagt über die Zahlen so wenig wie die Leitung.
    server.use(http.get('/api/incidents/7/*', () => HttpResponse.json({}, { status: 500 })));
    await act(() => client.refetchQueries());
    await new Promise((r) => setTimeout(r, 20));
    expect(Object.keys(result.current).sort()).toEqual(QUELLEN);

    server.use(http.get('/api/incidents/7/*', () => HttpResponse.json({}, { status: 404 })));
    await act(() => client.refetchQueries());
    await waitFor(() => expect(result.current).toEqual({}));
  });

  it('zeigt ohne Antwort keine Zahl', async () => {
    let beantwortet = false;
    server.use(
      http.get('/api/incidents/7/module-counts', () => {
        beantwortet = true;
        return HttpResponse.json({ error: 'kaputt' }, { status: 500 });
      }),
      http.get('/api/incidents/7/reliefs', () => new HttpResponse(null, { status: 500 })),
    );
    const { result } = renderHook(() => useModulZaehler({ einsatzId: 7, freigaben }), { wrapper });
    // Erst NACH der Antwort prüfen — vorher wäre `{}` auch ohne Fehlerpfad das Ergebnis.
    await waitFor(() => expect(beantwortet).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toEqual({});
  });

  /**
   * Unbekannte Freigaben (laden noch oder Abruf gescheitert) geben nichts frei (LFH-669): die
   * Browser-Zähler lesen fremde Modullisten und laden dann nicht — kein 403-Rauschen, kein
   * Seitenkanal. Die Serverantwort filtert der Server selbst; ihre Anzeige wartet ebenfalls.
   */
  it('lädt bei unbekannten Freigaben keine Browser-Zähler und zeigt keine Zahl', async () => {
    server.events.on('request:start', merke);
    let beantwortet = false;
    server.use(
      http.get('/api/incidents/7/module-counts', () => {
        beantwortet = true;
        return HttpResponse.json({ personen: { gesamt: 248 } });
      }),
    );
    const { result } = renderHook(() => useModulZaehler({ einsatzId: 7, freigaben: undefined }), {
      wrapper,
    });
    await waitFor(() => expect(beantwortet).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(angefragt).toEqual(['/api/incidents/7/module-counts']);
    expect(result.current).toEqual({});
  });
});

import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinsatzAnzeige } from '../api/types';
import { EINSATZ_KEYS, isEinsatzKey } from '../api/queryKeys';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import LebenslinieRahmen from '../lebenslinie/rahmen/Rahmen';
import { FakeEventSource } from '../test/eventSource';
import { adminFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { ThemeModeProvider } from '../theme/ThemeModeProvider';
import EinsatzLayout from './EinsatzLayout';

// Was der Rahmen auf jeder Seite abfragt, trägt `FRAME_QUERY` (`api/frameQuery.ts`): sonst zeigte
// ein einzelner Fehlversuch auf jeder Seite „Stand womöglich veraltet“. Gemessen am gerenderten
// Rahmen mit einer leeren Seite, damit auch eine neue Abfrage auffällt.

vi.mock('../lebenslinie/schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

const SPIEGEL: Partial<EinsatzAnzeige> = {
  spiegel: {
    antraege_abgelehnt: 0,
    antraege_ausstehend: 0,
    beendet: false,
    bruchstelle: 0,
    gegenstelle: 'ELW 1',
  },
};

beforeEach(() => {
  localStorage.clear();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
});

async function abfragenDesRahmens(rahmen: 'alt' | 'neu', over: Partial<EinsatzAnzeige>) {
  const einsatz = einsatzFixture({ id: 7, bezeichnung: 'Hochwasser Nord', ...over });
  server.use(
    // Spezifische Antworten zuerst, der Rest des Einsatzes ist leer.
    meHandler(adminFixture()),
    http.get('/api/incidents', () => HttpResponse.json([einsatz])),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/7/helpers', () => HttpResponse.json({ helpers: [] })),
    http.get('/api/incidents/7/care', () => HttpResponse.json({ stellen: [] })),
    http.get('/api/incidents/7/evacuation', () => HttpResponse.json({ bezirke: [] })),
    http.get('/api/incidents/7/module-counts', () => HttpResponse.json({})),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/7/weather', () => new HttpResponse(null, { status: 500 })),
    http.get('/api/incidents/7/alarms', () =>
      HttpResponse.json({ entries: [], total: 0, unseen: 0 }),
    ),
    http.get('/api/incidents/7/notifications', () =>
      HttpResponse.json({ eintraege: [], ungelesen: 0 }),
    ),
    http.get('/api/incidents/7/*', () => HttpResponse.json([])),
  );
  const { client } = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route
            path="/einsaetze/:id"
            element={rahmen === 'alt' ? <EinsatzLayout /> : <LebenslinieRahmen einsatzId={7} />}
          >
            <Route path="*" element={<p>leere Seite</p>} />
          </Route>
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route: '/einsaetze/7/etb' },
  );
  await screen.findByText('leere Seite');
  const aktive = () =>
    client.getQueryCache().findAll({ type: 'active', predicate: (q) => isEinsatzKey(q.queryKey) });
  // Das Wetter wartet auf die Freigaben: Steht es da, hat der Rahmen alles angefragt.
  await waitFor(() =>
    expect(aktive().map((q) => q.queryKey[0])).toEqual(
      expect.arrayContaining([
        EINSATZ_KEYS.modulZaehler,
        EINSATZ_KEYS.wetter,
        EINSATZ_KEYS.einstellungen,
        // Die Zeitlinie des neuen Rahmens.
        ...(rahmen === 'neu' ? [EINSATZ_KEYS.etb, EINSATZ_KEYS.auftraege] : []),
        ...(over.spiegel ? [EINSATZ_KEYS.antraege] : [EINSATZ_KEYS.helfer]),
      ]),
    ),
  );
  await act(async () => {});
  return aktive();
}

describe.each(['alt', 'neu'] as const)('Einsatzrahmen (%s)', (rahmen) => {
  it.each([
    ['führend', {} as Partial<EinsatzAnzeige>],
    ['Spiegel', SPIEGEL],
  ])('jede Abfrage des Rahmens trägt das Merkmal: %s', async (_fall, over) => {
    const abfragen = await abfragenDesRahmens(rahmen, over);
    const ohne = abfragen
      .filter((q) => !q.observers.every((o) => o.options.meta?.frame))
      .map((q) => String(q.queryKey[0]));
    expect(ohne).toEqual([]);
  });
});

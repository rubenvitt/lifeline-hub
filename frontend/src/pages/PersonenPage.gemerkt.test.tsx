import { http, HttpResponse } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { setzeViewportBreite } from '../test/viewport';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import type { Person } from '../api/types';
import PersonenPage from './PersonenPage';
import { queueLeerenFuerTests } from '../offline/queue';
import { offlineQuittungsKanalZuruecksetzenFuerTests } from '../offline/ereignisse';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import { mitStehenderUhr } from '../test/stehendeUhr';

/**
 * Die Personenseite merkt sich Spalten und Kartenplan (LFH-949, D4): ein `person`-Ereignis, das
 * eine Person ändert, rendert nur deren Zeile. Gezählt wird über das `render` der Spalte „Nr.“,
 * die der Spy umhüllt.
 */
const gezeichnet = vi.hoisted(() => vi.fn<(id: number) => void>());
vi.mock('../personen/personenSpalten', async (original) => {
  const echt = await original<typeof import('../personen/personenSpalten')>();
  return {
    ...echt,
    personenSpalten: (...args: Parameters<typeof echt.personenSpalten>) =>
      echt.personenSpalten(...args).map((s) =>
        s.key === 'reg'
          ? {
              ...s,
              render: (wert: unknown, p: Person, i: number) => {
                gezeichnet(p.id);
                return s.render ? s.render(wert as never, p, i) : String(wert);
              },
            }
          : s,
      ),
  };
});

vi.mock('./lagekarte/Kartenflaeche', () => ({ default: () => null }));

class StummerKanal {
  addEventListener() {}
  removeEventListener() {}
  postMessage() {}
  close() {}
}

beforeEach(async () => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('BroadcastChannel', StummerKanal);
  setzeOnline(true);
  server.use(http.get('/api/incidents/:einsatzId/uhs', () => HttpResponse.json([])));
  await queueLeerenFuerTests();
});
afterEach(() => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  vi.unstubAllGlobals();
});

const P = (id: number): Person => ({
  id,
  einsatz_id: 1,
  registrier_nr: id,
  status: 'erfasst',
  name: `Name${id}`,
  vorname: 'Max',
  geschlecht: 'maennlich',
  geburtsdatum: null,
  alter_geschaetzt: 40,
  herkunft_adresse: null,
  antreff_ort: 'Brücke',
  melder_kontakt: null,
  notiz: null,
  erfasst_at: '2026-05-27 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-27 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  versorgung: 'offen',
});

describe('PersonenPage rendert gemerkt (LFH-949)', () => {
  // Gezählt wird, welche Zeilen neu zeichnen: ein Wechsel der Viertelstunde dazwischen zeichnete alle.
  mitStehenderUhr();

  it('eine geänderte Person rendert nur ihre Zeile', async () => {
    setzeViewportBreite(1440);
    const zehn = Array.from({ length: 10 }, (_, i) => P(i + 1));
    server.use(
      meHandler(benutzerFixture()),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzFixture())),
      http.get('/api/incidents/1/persons', () => HttpResponse.json(zehn)),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    const { client } = renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
      </Routes>,
      { route: '/einsaetze/1/personen' },
    );
    await screen.findByText(/Name10/);
    // Erst messen, wenn die Seite steht. Kommt eine Antwort (Rechte, UHS) kurz vor der Messung,
    // hat React den Render dafür vielleicht schon begonnen, aber noch nicht beendet: Unter Last
    // zeichnete der Rest dieses Renders nach `mockClear` alle Zeilen, und der Test wackelte.
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await act(async () => {});
    gezeichnet.mockClear();
    act(() => {
      client.setQueryData(
        einsatzKeys.personen(1),
        zehn.map((p) => (p.id === 4 ? { ...p, zustand: 'Fähre' } : p)),
      );
    });
    expect(await screen.findByText(/Fähre/)).toBeInTheDocument();
    expect(new Set(gezeichnet.mock.calls.map(([id]) => id))).toEqual(new Set([4]));
  });
});

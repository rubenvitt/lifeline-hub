import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import { entwuerfeLeerenFuerTests } from '../etb/entwuerfe/entwurfStore';
import { queueLeerenFuerTests } from '../offline/queue';
import { SCHLUESSEL_ETB_STANDARD_RUFNAME } from '../etb/standardRufname';
import { etbOrdnungVergessenFuerTests, setzeEtbOrdnung } from '../etb/ordnungStore';
import type { EtbEintragAnzeige } from '../api/types';
import EtbPage from './EtbPage';

// Geprüft wird das Blättern, nicht der Satz: ein Klartext-Ersatz hält tausende gerenderte Zeilen
// in jsdom unter der Testzeit. Das echte `Markdown` deckt `EtbPage.test.tsx` ab.
vi.mock('../components/Markdown', () => ({
  default: ({ children }: { children: string }) => <span>{children}</span>,
}));

/**
 * Die Seite in beiden Ordnungen (LLH-2289): die Wahl aus `etb/ordnungStore.ts` bestimmt die
 * Abfrage; in der Zeit-Ordnung öffnet ein Sprung das Fenster mit `bis_eintrag` am Ziel.
 *
 * Der Server ist ein Tagebuch mit {@link GESAMT} Einträgen, dessen Ereigniszeit der Kennung folgt;
 * die Reihenfolge der Antwort ist in beiden Ordnungen absteigend.
 */
let gesamt = 300;
const GESAMT = 300;

function eintrag(n: number): EtbEintragAnzeige {
  return {
    id: n,
    lfd_nr: n,
    typ: 'meldung',
    inhalt: `Eintrag ${n}`,
    von: 'ELW 1',
    an: 'Leitstelle',
    meldeweg: null,
    veranlassung: null,
    erfasser_id: 1,
    erfasser_name: 'Admin',
    ereigniszeit: '2026-05-23 10:00:00',
    received_at: '2026-05-23 10:00:01',
    erfasst_lokal_at: null,
    berichtigt_eintrag_id: null,
    lagebericht_id: null,
    auftrag_id: null,
    befehl_id: null,
    folgeauftraege: [],
    berichtigt_durch: [],
    einheiten: [],
    anhaenge: [],
  } as EtbEintragAnzeige;
}

let abrufe: string[] = [];

function tagebuch() {
  return http.get('/api/incidents/7/etb', ({ request }) => {
    const p = new URL(request.url).searchParams;
    abrufe.push(p.toString());
    const limit = Number(p.get('limit') ?? 100);
    const alle = Array.from({ length: gesamt }, (_, i) => gesamt - i);
    const vor = p.get('before_eintrag') ?? p.get('before_lfd_nr');
    const bis = p.get('bis_eintrag');
    const unter =
      bis != null
        ? alle.filter((n) => n <= Number(bis))
        : vor != null
          ? alle.filter((n) => n < Number(vor))
          : alle;
    return HttpResponse.json(unter.slice(0, limit).map(eintrag));
  });
}

function setup(route: string) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/incidents/7', () =>
      HttpResponse.json({
        id: 7,
        bezeichnung: 'Hochwasser Nord',
        stichwort: 'THW',
        status: 'aktiv',
        begonnen_at: '2026-05-23 09:00:00',
        abgeschlossen_at: null,
        abgeschlossen_von: null,
        meine_rolle: 'einsatzleitung',
      }),
    ),
    tagebuch(),
    http.post('/api/incidents/7/etb', () => {
      gesamt += 1;
      return HttpResponse.json(eintrag(gesamt), { status: 201 });
    }),
    http.get('/api/incidents/7/etb/counts', () =>
      HttpResponse.json({
        gesamt: GESAMT,
        je_typ: {
          meldung: GESAMT,
          anordnung: 0,
          lage: 0,
          entscheidung: 0,
          system: 0,
          berichtigung: 0,
        },
      }),
    ),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/7/units', () => HttpResponse.json([])),
    http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { [SCHLUESSEL_ETB_STANDARD_RUFNAME]: '{"von":"ELW 1","an":"ELW 1"}' },
      }),
    ),
  );
  return renderMitProviders(
    <CommandPaletteProvider>
      <Routes>
        <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
      </Routes>
    </CommandPaletteProvider>,
    { route },
  );
}

function listenAbrufe(): URLSearchParams[] {
  return abrufe.filter((a) => a.includes('limit=')).map((a) => new URLSearchParams(a));
}

beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  localStorage.clear();
  etbOrdnungVergessenFuerTests();
  abrufe = [];
  gesamt = GESAMT;
});

afterEach(() => {
  localStorage.clear();
  etbOrdnungVergessenFuerTests();
});

describe('EtbPage — Ordnung (LLH-2289)', () => {
  it('nach Nummer lädt die Liste ohne Ordnungsparameter', async () => {
    const { client } = setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    expect(listenAbrufe().every((p) => !p.has('ordnung'))).toBe(true);
    // Derselbe Listenschlüssel wie bisher: kein `ordnung` im Filter.
    expect(client.getQueryState(['etb', 7, { ohne_system: true }])?.status).toBe('success');
  });

  it('nach Ereigniszeit lädt die Liste mit ordnung=zeit', async () => {
    setzeEtbOrdnung('zeit');
    setup('/einsaetze/7/etb');
    await screen.findByText('Eintrag 300');
    expect(listenAbrufe().some((p) => p.get('ordnung') === 'zeit')).toBe(true);
    expect(listenAbrufe().every((p) => p.get('ordnung') === 'zeit')).toBe(true);
  });

  it('ein Sprung außerhalb des Fensters ruft den Anker mit bis_eintrag ab und hebt hervor', async () => {
    setzeEtbOrdnung('zeit');
    const { container } = setup('/einsaetze/7/etb?eintrag=50');
    await waitFor(
      () =>
        expect(container.querySelector('[data-zeile="eintrag-50"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      { timeout: 30000 },
    );
    const anker = listenAbrufe().find((p) => p.get('bis_eintrag') === '50');
    expect(anker?.get('ordnung')).toBe('zeit');
    // Nie geblättert wie nach Nummer.
    expect(abrufe.some((a) => a.includes('before_lfd_nr='))).toBe(false);
  }, 60000);

  it('der eigene Eintrag steht nach dem Erfassen in der Zeit-Ordnung in der Liste', async () => {
    setzeEtbOrdnung('zeit');
    const user = userEvent.setup();
    const { container } = setup('/einsaetze/7/etb');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    const von = screen.getByRole('combobox', { name: 'Von' });
    await user.clear(von);
    await user.paste('Florian 3');
    await user.keyboard('{Enter}');
    await user.type(feld, 'Pegel steigt{Enter}');
    await waitFor(
      () => expect(container.querySelector('[data-zeile="eintrag-301"]')).not.toBeNull(),
      {
        timeout: 30000,
      },
    );
    expect(listenAbrufe().every((p) => p.get('ordnung') === 'zeit')).toBe(true);
  }, 60000);
});

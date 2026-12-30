import { http, HttpResponse } from 'msw';
import { act, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tier } from '../api/types';
import { FakeEventSource } from '../test/eventSource';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import TiereDetailPage from './TiereDetailPage';

/**
 * „Instance created by `useForm` is not connected to any Form element" (nj8658vv): Der Effekt für
 * den Wechsel des Tiers setzte das Formular „Verbleib“ schon beim Einhängen zurück, bevor der
 * Dialog je offen war. Eigene Datei, weil rc die Warnung je Modulinstanz nur einmal ausgibt
 * (Muster `kraefte/BesatzungUebernehmenDialog.formbindung.test.tsx`).
 */

beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Die Prüfung von rc-field-form läuft in einem `setTimeout(…, 0)` nach dem Aufruf. */
const naechsterMakrotask = () => new Promise((r) => setTimeout(r, 0));

const tier: Tier = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 1,
  status: 'aktiv',
  spezies: 'hund',
  rasse_beschreibung: null,
  rufname: 'Rex',
  geschlecht: 'maennlich',
  alter_geschaetzt: null,
  farbe_beschreibung: null,
  kennzeichnung: null,
  groesse_gewicht: null,
  halter_person_id: null,
  halter_kontakt: null,
  antreff_ort: null,
  notiz: null,
  abschluss_grund: null,
  abschluss_ziel: null,
  erfasst_at: '2026-05-29 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-29 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  halter_registrier_nr: null,
  halter_storniert_at: null,
};

describe('TiereDetailPage · Formularbindung (nj8658vv)', () => {
  it('fasst das Formular „Verbleib“ nicht an, solange der Dialog nie offen war', async () => {
    const spy = vi.spyOn(console, 'error');
    server.use(
      meHandler(benutzerFixture()),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzFixture())),
      http.get('/api/incidents/1/animals/10', () => HttpResponse.json(tier)),
      http.get('/api/incidents/1/persons/selection', () => HttpResponse.json([])),
      http.get('/api/incidents/1/animals/10/attachments', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/tiere/:tierId" element={<TiereDetailPage />} />
      </Routes>,
      { route: '/einsaetze/1/tiere/10', datenRouter: true },
    );
    await screen.findByRole('button', { name: 'Weitere Aktionen zu Tier T-001' });

    await act(naechsterMakrotask);

    expect(
      spy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('is not connected')),
    ).toEqual([]);
  });
});

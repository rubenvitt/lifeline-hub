import { http, HttpResponse } from 'msw';
import { act, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import FahrzeugePage from './FahrzeugePage';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';

/**
 * LLH-2441: „Instance created by `useForm` is not connected to any Form element" beim Laden der
 * Fahrzeugliste. Die Seite rendert ihre Dialoge geschlossen mit; keiner darf seine
 * Formularinstanz anfassen, solange kein `<Form>` an ihr hängt.
 *
 * **Eigene Datei, und das ist Absicht:** `@rc-component/util` gibt dieselbe Warnung je
 * Modulinstanz nur EINMAL aus (`warningOnce`); Vitest isoliert die Module je Testdatei.
 */

afterEach(() => vi.restoreAllMocks());

/** Die Prüfung von rc-field-form läuft in einem `setTimeout(…, 0)` nach dem Aufruf. */
const naechsterMakrotask = () => new Promise((r) => setTimeout(r, 0));

function unverbundenWarnungen(spy: ReturnType<typeof vi.spyOn>) {
  return spy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('is not connected'));
}

describe('FahrzeugePage · Formularbindung (LLH-2441)', () => {
  it('lädt die Liste, ohne eine Formularinstanz der geschlossenen Dialoge anzufassen', async () => {
    server.use(
      meHandler(benutzerFixture()),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatzFixture({ id: 7 }))),
      http.get('/api/incidents/7/units', () => HttpResponse.json([])),
      http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/7/personnel', () => HttpResponse.json([])),
      http.get('/api/incidents/7/material', () => HttpResponse.json([])),
      http.get('/api/incidents/7/uhs', () => HttpResponse.json([])),
      http.get('/api/vehicle-statuses', () => HttpResponse.json([])),
      http.get('/api/vehicles', () => HttpResponse.json([])),
      // Die Startfläche der leeren Liste zählt die Vorlagen (LLH-2640).
      http.get('/api/unit-templates', () => HttpResponse.json([])),
    );
    const spy = vi.spyOn(console, 'error');
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fahrzeuge" element={<FahrzeugePage />} />
      </Routes>,
      { route: '/einsaetze/7/fahrzeuge', datenRouter: true },
    );

    await screen.findByRole('button', { name: 'Ad-hoc-Fahrzeug' });
    await act(naechsterMakrotask);

    expect(unverbundenWarnungen(spy)).toEqual([]);
  });
});

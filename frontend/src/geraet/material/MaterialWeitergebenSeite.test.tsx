import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { http, HttpResponse } from 'msw';
import { appRouten } from '../../App';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient, setzeOnline } from '../../test/utils';
import { benutzerFixture, einsatzFixture } from '../../test/fixtures';
import { FakeEventSource } from '../../test/eventSource';
import { rechteFuer } from '../../test/rechte';
import type { BrDetail, EinsatzMaterial, GeraetAnzeige } from '../../api/types';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import {
  OHNE_VERBINDUNG_NICHT_AENDERBAR,
  verbindungZuruecksetzenFuerTests,
} from '../../offline/verbindung';
import { queueLeerenFuerTests } from '../../offline/queue';

/**
 * „Weitergeben“ am BR-Tablet (LLH-2537): Menge und Einheit im Raum wählen, „Danach“ zeigt beide
 * Seiten, „Weitergeben“ schickt die Menge an `…/handover`. Die Schranke (Raum, Ziel) steht beim
 * Server (`tests/geraet_kopplung.rs`); hier liefert er die Einheiten des Raums fertig.
 */

const BR_GERAET = {
  kopplung_id: 4,
  einsatz_id: 7,
  ansicht: 'bereitstellungsraum',
  uhs_id: null,
  stelle_id: 4,
  stelle: 'BR Sportplatz',
  bezeichnung: 'Tablet Einfahrt',
  laeuft_ab_at: '2099-01-01 18:00:00',
} as GeraetAnzeige;

const RAUM: BrDetail = {
  id: 4,
  einsatz_id: 7,
  abschnitt_id: null,
  bezeichnung: 'BR Sportplatz',
  standort: null,
  notiz: null,
  status: 'aktiv',
  erfasst_at: '2026-12-09 08:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-12-09 08:00:00',
  geaendert_von: 1,
  storniert_at: null,
  einheiten: [
    {
      id: 31,
      name: 'Bergungsgruppe 2',
      fahrzeuge: [],
      unangemeldet: false,
      seit_at: '2026-12-09 08:12:00',
    },
    {
      id: 32,
      name: 'Betreuungsgruppe',
      fahrzeuge: [],
      unangemeldet: false,
      seit_at: '2026-12-09 07:00:00',
      abruf: { seit_at: '2026-12-09 08:55:00' },
    },
  ],
  fahrzeuge: [],
  belegung: { einheiten: 2, fahrzeuge: 0 },
  wartezeit_schwelle_min: 120,
} as BrDetail;

const em = (p: Partial<EinsatzMaterial>): EinsatzMaterial =>
  ({
    id: 21,
    einsatz_id: 7,
    bezeichnung: 'Sandsäcke',
    kategorie: 'Hochwasserschutz',
    art: 'verbrauchsgut',
    menge: 200,
    ausgegeben: 0,
    status: 'einsatzbereit',
    einheit_id: null,
    einsatz_fahrzeug_id: null,
    uhs_id: null,
    br_id: 4,
    beendet_at: null,
    ...p,
  }) as EinsatzMaterial;

function bereit(posten: EinsatzMaterial[] = [em({})]) {
  const gesendet: unknown[] = [];
  server.use(
    meHandler({
      ...benutzerFixture({ id: 50, anzeigename: 'BR Sportplatz · Tablet' }),
      geraet: BR_GERAET,
    }),
    http.get('/api/incidents/7', () =>
      HttpResponse.json(
        einsatzFixture({
          id: 7,
          meine_rolle: 'fuehrungspersonal',
          meine_rechte: rechteFuer('fuehrungspersonal'),
        }),
      ),
    ),
    http.get('/api/incidents/7/staging-areas/4', () => HttpResponse.json(RAUM)),
    http.get('/api/incidents/7/material', () => HttpResponse.json(posten)),
    http.get('/api/incidents/7/units', () => HttpResponse.json([])),
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/7/reports', () => HttpResponse.json([])),
    http.post('/api/incidents/7/material/21/handover', async ({ request }) => {
      gesendet.push(await request.json());
      return HttpResponse.json(
        [em({ menge: 150 }), em({ id: 22, menge: 50, br_id: null, einheit_id: 31 })],
        {
          status: 201,
        },
      );
    }),
  );
  return { gesendet };
}

function renderApp(route: string) {
  const router = createMemoryRouter(appRouten, { initialEntries: [route] });
  render(
    <QueryClientProvider client={neuerQueryClient()}>
      <ThemeModeProvider>
        <ConfigProvider>
          <AntApp>
            <RouterProvider router={router} />
          </AntApp>
        </ConfigProvider>
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await queueLeerenFuerTests();
  FakeEventSource.zuruecksetzen();
  verbindungZuruecksetzenFuerTests();
  setzeOnline(true);
  localStorage.clear();
});

describe('Weitergeben am BR-Tablet (LLH-2537)', () => {
  it('50 von 200 an eine Einheit im Raum, „Danach“ nennt beide Seiten', async () => {
    const { gesendet } = bereit();
    const router = renderApp('/geraet/7/material/21/weitergeben');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sandsäcke weitergeben' }),
    ).toBeVisible();
    const user = userEvent.setup();
    const ziele = await screen.findByRole('radiogroup', { name: 'Einheit' });
    // Eingetroffene vor abgerufenen.
    expect(
      within(ziele)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual([
      expect.stringContaining('Bergungsgruppe 2'),
      expect.stringContaining('Betreuungsgruppe'),
    ]);
    expect(within(ziele).getAllByRole('radio')[1]).toHaveTextContent('abgerufen');
    const weiter = screen.getByRole('button', { name: 'Weitergeben' });
    expect(weiter).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '50' }));
    await user.click(within(ziele).getByRole('radio', { name: /Bergungsgruppe 2/ }));
    const danach = document.querySelector('[data-lfh="weitergeben-danach"]') as HTMLElement;
    expect(danach).toHaveTextContent('im Raum150');
    expect(danach).toHaveTextContent('bei Bergungsgruppe 250');

    expect(weiter).toBeEnabled();
    await user.click(weiter);
    await waitFor(() => expect(gesendet).toEqual([{ quantity: 50, einheit_id: 31 }]));
    await waitFor(() => expect(router.state.location.pathname).toBe('/geraet/7/material'));
  });

  it('Schnellwert „alle“ ist der Rest, ±1/±10 bleiben in den Grenzen', async () => {
    bereit([em({ ausgegeben: 30 })]);
    renderApp('/geraet/7/material/21/weitergeben');
    const user = userEvent.setup();
    const feld = await screen.findByRole('spinbutton', { name: 'Menge Sandsäcke' });
    await user.click(screen.getByRole('button', { name: 'alle 170' }));
    expect(feld).toHaveValue('170');
    await user.click(screen.getByRole('button', { name: '+10' }));
    expect(feld).toHaveValue('170');
    await user.click(screen.getByRole('button', { name: '−10' }));
    expect(feld).toHaveValue('160');
  });

  it('ohne Verbindung gesperrt, mit Grund', async () => {
    bereit();
    renderApp('/geraet/7/material/21/weitergeben');
    await screen.findByRole('radiogroup', { name: 'Einheit' });
    act(() => setzeOnline(false));
    expect(await screen.findByText(OHNE_VERBINDUNG_NICHT_AENDERBAR)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Weitergeben' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '+1' })).toBeDisabled();
  });

  it('ein anderes Gerät landet auf seiner Startseite', async () => {
    bereit();
    server.use(
      meHandler({
        ...benutzerFixture({ id: 50 }),
        geraet: { ...BR_GERAET, ansicht: 'verpflegung', stelle_id: null, stelle: null },
      }),
      http.get('/api/incidents/7/catering', () =>
        HttpResponse.json({ zeitfenster: [], stellen: [] }),
      ),
    );
    const router = renderApp('/geraet/7/material/21/weitergeben');
    await waitFor(() => expect(router.state.location.pathname).toBe('/geraet/7/verpflegung'));
  });
});

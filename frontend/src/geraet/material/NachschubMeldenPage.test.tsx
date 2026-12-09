import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { http, HttpResponse } from 'msw';
import { appRouten } from '../../App';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient } from '../../test/utils';
import { benutzerFixture, einsatzFixture } from '../../test/fixtures';
import { FakeEventSource } from '../../test/eventSource';
import { rechteFuer } from '../../test/rechte';
import type { EinsatzMaterial, GeraetAnzeige } from '../../api/types';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';

/**
 * „Nachschub melden“ und „Ausfall melden“ im echten Routenbaum (LLH-2538, Entwurf LLH-2298):
 * vorbelegte Meldung an die Einsatzleitung mit zwei Tipps, nie eine Nachforderung.
 */

function geraet(ueber: Partial<GeraetAnzeige> = {}): GeraetAnzeige {
  return {
    kopplung_id: 3,
    einsatz_id: 7,
    ansicht: 'uhs-tablet',
    uhs_id: 2,
    stelle_id: 2,
    stelle: 'UHS Nord',
    bezeichnung: 'Tablet 1',
    laeuft_ab_at: '2099-10-04 18:00:00',
    ...ueber,
  };
}

function posten(ueber: Partial<EinsatzMaterial>): EinsatzMaterial {
  return {
    id: 1,
    einsatz_id: 7,
    material_id: 5,
    einheit_id: null,
    ist_adhoc: false,
    bezeichnung: 'Rettungsdecken',
    kategorie: 'Sanität',
    menge: 50,
    bestandsnummer: null,
    status: 'einsatzbereit',
    art: 'verbrauchsgut',
    ausgegeben: 15,
    bemerkung: null,
    uhs_id: 2,
    br_id: null,
    disponiert_at: '2026-10-04 08:00:00',
    ...ueber,
  } as unknown as EinsatzMaterial;
}

const decken = posten({ id: 1 });
const paeckchen = posten({ id: 2, bezeichnung: 'Verbandpäckchen groß', menge: 40, ausgegeben: 33 });
const kompressen = posten({ id: 3, bezeichnung: 'Kühlkompressen', menge: 20, ausgegeben: 20 });
const pumpe = posten({
  id: 4,
  art: 'geraet',
  bezeichnung: 'Absaugpumpe',
  menge: 1,
  ausgegeben: 0,
  status: 'defekt',
});
const fremd = posten({ id: 9, bezeichnung: 'Sandsäcke', uhs_id: 8, ausgegeben: 50 });

function bereit(g: GeraetAnzeige = geraet()) {
  const gesendet: Record<string, unknown>[] = [];
  const nachforderungen = vi.fn();
  server.use(
    meHandler({ ...benutzerFixture({ id: 50, anzeigename: 'UHS Nord · Tablet 1' }), geraet: g }),
    http.get('/api/incidents/7', () =>
      HttpResponse.json(
        einsatzFixture({
          id: 7,
          meine_rolle: 'fuehrungspersonal',
          meine_rechte: rechteFuer('fuehrungspersonal'),
        }),
      ),
    ),
    http.get('/api/incidents/7/uhs/2', () =>
      HttpResponse.json({ id: 2, einsatz_id: 7, bezeichnung: 'UHS Nord', material: [] }),
    ),
    http.get('/api/incidents/7/persons', () => HttpResponse.json([])),
    http.get('/api/incidents/7/persons/confirmers', () => HttpResponse.json([])),
    http.get('/api/incidents/7/material', () =>
      HttpResponse.json([decken, paeckchen, kompressen, pumpe, fremd]),
    ),
    http.post('/api/incidents/7/reports', async ({ request }) => {
      gesendet.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ id: 41, lfd_nr: 5 }, { status: 201 });
    }),
    http.post('/api/incidents/7/resource-requests', () => {
      nachforderungen();
      return HttpResponse.json({}, { status: 403 });
    }),
  );
  return { gesendet, nachforderungen };
}

function renderApp(eintraege: string[]) {
  const router = createMemoryRouter(appRouten, {
    initialEntries: eintraege,
    initialIndex: eintraege.length - 1,
  });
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

const inhaltFeld = () => screen.findByLabelText('Inhalt') as Promise<HTMLTextAreaElement>;

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Nachschub melden am UHS-Tablet (LLH-2538)', () => {
  it('geht mit zwei Tipps als dringende Meldung hinaus, nie als Nachforderung', async () => {
    const { gesendet, nachforderungen } = bereit();
    const router = renderApp(['/geraet/7/patienten', '/geraet/7/material/nachschub']);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Nachschub melden/ }),
    ).toBeVisible();
    await waitFor(async () =>
      expect((await inhaltFeld()).value).toBe(
        'Nachschub UHS Nord:\n– Kühlkompressen: aufgebraucht (0 von 20)\n– Verbandpäckchen groß: Rest 7 von 40',
      ),
    );
    // Vorgeschlagen und angekreuzt: knapp und aufgebraucht; Gerät und voller Posten zur Wahl.
    const auswahl = screen.getByRole('region', { name: 'Posten' });
    const zeilen = within(auswahl).getAllByRole('checkbox');
    expect(zeilen.map((z) => (z as HTMLInputElement).checked)).toEqual([true, true, false, false]);
    expect(within(auswahl).queryByText('Sandsäcke')).toBeNull();
    expect(within(auswahl).getByText('knapp')).toBeVisible();
    expect(within(auswahl).getByText('aufgebraucht')).toBeVisible();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      absender: 'UHS Nord · Tablet 1',
      empfaenger: 'Einsatzleitung',
      meldungsart: 'sonstige',
      prioritaet: 'dringend',
      inhalt:
        'Nachschub UHS Nord:\n– Kühlkompressen: aufgebraucht (0 von 20)\n– Verbandpäckchen groß: Rest 7 von 40',
    });
    expect(nachforderungen).not.toHaveBeenCalled();
    // Zurück zum Einstieg.
    await waitFor(() => expect(router.state.location.pathname).toBe('/geraet/7/patienten'));
  });

  it('der Inhalt folgt der Auswahl, eine Ergänzung dahinter bleibt', async () => {
    bereit();
    renderApp(['/geraet/7/material/nachschub']);
    const feld = await inhaltFeld();
    await waitFor(() => expect(feld.value).toContain('Kühlkompressen'));
    const user = userEvent.setup();
    await user.type(feld, '\nbitte bis 14 Uhr');

    await user.click(screen.getByRole('checkbox', { name: /Kühlkompressen/ }));
    await user.click(screen.getByRole('checkbox', { name: /Absaugpumpe/ }));
    expect(feld.value).toBe(
      'Nachschub UHS Nord:\n– Verbandpäckchen groß: Rest 7 von 40\n– Absaugpumpe: defekt\nbitte bis 14 Uhr',
    );
  });
});

describe('Ausfall melden (LLH-2538)', () => {
  it('belegt Gerät und Status vor, ohne Auswahl', async () => {
    const { gesendet } = bereit();
    renderApp(['/geraet/7/material/nachschub?ausfall=4']);
    expect(await screen.findByRole('heading', { level: 1, name: /Ausfall melden/ })).toBeVisible();
    const feld = await inhaltFeld();
    await waitFor(() => expect(feld.value).toBe('Ausfall UHS Nord: Absaugpumpe defekt'));
    expect(screen.queryByRole('region', { name: 'Posten' })).toBeNull();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ prioritaet: 'dringend', inhalt: feld.value });
  });
});

describe('Nur Material-Geräte (LLH-2538)', () => {
  it('der Bereitstellungsraum meldet seinen Raum', async () => {
    bereit(
      geraet({
        ansicht: 'bereitstellungsraum',
        uhs_id: null,
        stelle_id: 4,
        stelle: 'Sportplatz',
        bezeichnung: 'Tablet BR',
      }),
    );
    server.use(
      http.get('/api/incidents/7/staging-areas/4', () =>
        HttpResponse.json({ id: 4, einsatz_id: 7, bezeichnung: 'Sportplatz' }),
      ),
      http.get('/api/incidents/7/material', () =>
        HttpResponse.json([posten({ id: 5, uhs_id: null, br_id: 4, menge: 200, ausgegeben: 190 })]),
      ),
    );
    renderApp(['/geraet/7/material/nachschub']);
    const feld = await inhaltFeld();
    await waitFor(() =>
      expect(feld.value).toBe('Nachschub BR Sportplatz:\n– Rettungsdecken: Rest 10 von 200'),
    );
  });

  it('die Verpflegung landet auf ihrer Startseite', async () => {
    bereit(geraet({ ansicht: 'verpflegung', uhs_id: null, stelle_id: null, stelle: null }));
    server.use(http.get('/api/incidents/7/catering', () => HttpResponse.json({ zeitfenster: [] })));
    const router = renderApp(['/geraet/7/material/nachschub']);
    await waitFor(() => expect(router.state.location.pathname).toBe('/geraet/7/verpflegung'));
  });
});

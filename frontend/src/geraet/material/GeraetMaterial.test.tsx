import { render, screen, waitFor, within } from '@testing-library/react';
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
import type {
  BrDetail,
  EinsatzMaterial,
  GeraetAnzeige,
  MaterialMovementEntry,
  UhsDetail,
} from '../../api/types';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../../offline/queue';
import { OHNE_VERBINDUNG } from './MaterialGeraetStatus';

/**
 * Reiter „Material“ am UHS-Tablet (LLH-2536, Entwurf LLH-2298) im echten Routenbaum: Liste der
 * eigenen Posten, Zählseite mit Sammelbuchung, ohne Netz vormerken, Gerätestatus mit stehender
 * Quittung.
 */

const JETZT = Date.parse('2026-10-04T10:00:00Z');

function geraet(ueber: Partial<GeraetAnzeige> = {}): GeraetAnzeige {
  return {
    kopplung_id: 3,
    einsatz_id: 7,
    ansicht: 'uhs-tablet',
    uhs_id: 2,
    stelle: 'UHS Nord',
    bezeichnung: 'Tablet 1',
    laeuft_ab_at: '2026-10-04 18:00:00',
    ...ueber,
  };
}

const uhs = {
  id: 2,
  einsatz_id: 7,
  bezeichnung: 'UHS Nord',
  typ: 'behandlungsplatz',
  status: 'aktiv',
  storniert_at: null,
  staerke: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
  kraefte: [],
  plaetze: [],
  belegungen: [],
  material: [],
} as unknown as UhsDetail;

function posten(ueber: Partial<EinsatzMaterial>): EinsatzMaterial {
  return {
    id: 1,
    einsatz_id: 7,
    material_id: null,
    ist_adhoc: true,
    ist_demo: false,
    is_bestandsdoppel: false,
    art: 'verbrauchsgut',
    menge: 50,
    ausgegeben: 12,
    status: 'einsatzbereit',
    bezeichnung: 'Rettungsdecke',
    kategorie: 'Wärmeerhalt',
    bemerkung: null,
    uhs_id: 2,
    disponiert_at: '2026-10-04 08:00:00',
    ...ueber,
  } as EinsatzMaterial;
}

const decken = posten({ id: 1 });
const binden = posten({
  id: 3,
  bezeichnung: 'Mullbinden',
  kategorie: 'Verband',
  ausgegeben: 18,
  menge: 20,
});
const pumpe = posten({
  id: 2,
  art: 'geraet',
  menge: 1,
  ausgegeben: 0,
  bezeichnung: 'Absaugpumpe',
  kategorie: 'Atmung',
});

const letzte: MaterialMovementEntry[] = [
  {
    id: 90,
    kind: 'issue',
    quantity: 4,
    recorded_at: '2026-10-04 09:40:00',
    booked_by: 'UHS Nord · Laptop 1',
  },
];

interface Mitschnitt {
  bewegungen: Record<string, unknown>[];
  patches: Record<string, unknown>[];
  ruecknahmen: Record<string, unknown>[];
}

function bereit(g: GeraetAnzeige = geraet()): Mitschnitt {
  const m: Mitschnitt = { bewegungen: [], patches: [], ruecknahmen: [] };
  let stand = { decken, pumpe };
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
    http.get('/api/incidents/7/persons', () => HttpResponse.json([])),
    http.get('/api/incidents/7/persons/confirmers', () => HttpResponse.json([])),
    http.get('/api/incidents/7/uhs/2', () => HttpResponse.json(uhs)),
    http.get('/api/incidents/7/material', () =>
      HttpResponse.json([stand.pumpe, stand.decken, binden]),
    ),
    http.get('/api/incidents/7/material/1/movements', () => HttpResponse.json(letzte)),
    http.post('/api/incidents/7/material/1/movements', async ({ request }) => {
      const body = (await request.json()) as { kind: string; quantity: number };
      m.bewegungen.push(body);
      const vorher = stand.decken.ausgegeben;
      const nachher = body.kind === 'issue' ? vorher + body.quantity : vorher - body.quantity;
      stand = { ...stand, decken: { ...stand.decken, ausgegeben: nachher } };
      return HttpResponse.json({
        movement: {
          id: 91,
          kind: body.kind,
          quantity: body.quantity,
          issued_before: vorher,
          issued_after: nachher,
          recorded_at: '2026-10-04 10:00:00',
          booked_at: '2026-10-04 10:00:00',
        },
        material: stand.decken,
      });
    }),
    http.patch('/api/incidents/7/material/2', async ({ request }) => {
      const body = (await request.json()) as { status?: string };
      m.patches.push(body);
      const vorher = stand.pumpe.status;
      stand = { ...stand, pumpe: { ...stand.pumpe, ...body } as EinsatzMaterial };
      return HttpResponse.json({
        ...stand.pumpe,
        status_ruecknahme: body.status
          ? { gesetzt_at: '2026-10-04 10:00:00', status: body.status, vorher_status: vorher }
          : null,
      });
    }),
    http.post('/api/incidents/7/material/2/status/undo', async ({ request }) => {
      m.ruecknahmen.push((await request.json()) as Record<string, unknown>);
      stand = { ...stand, pumpe: { ...stand.pumpe, status: 'einsatzbereit' } };
      return HttpResponse.json(stand.pumpe);
    }),
  );
  return m;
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
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(JETZT);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setzeOnline(true);
  localStorage.clear();
  sessionStorage.clear();
  await queueLeerenFuerTests();
});

describe('Reiter „Material“ — Liste', () => {
  it('steht in der Navigation und zeigt die Posten in zwei Gruppen, ein Knopf je Zeile', async () => {
    bereit();
    renderApp('/geraet/7/material');
    expect(await screen.findByRole('heading', { level: 1, name: 'Material' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(within(nav).getByRole('link', { name: 'Material' })).toHaveAttribute(
      'href',
      '/geraet/7/material',
    );
    const verbrauch = await screen.findByRole('region', { name: 'Verbrauchsgut' });
    // Feste Reihenfolge: Kategorie, dann Bezeichnung (Verband vor Wärmeerhalt).
    const zeilen = within(verbrauch).getAllByRole('listitem');
    expect(zeilen.map((z) => within(z).getByRole('button').getAttribute('aria-label'))).toEqual([
      'Entnehmen: Mullbinden',
      'Entnehmen: Rettungsdecke',
    ]);
    expect(within(zeilen[1]).getByText('38 von 50')).toBeVisible();
    // 2 von 20 übrig: knapp.
    expect(within(zeilen[0]).getByText('knapp')).toBeVisible();
    const geraete = screen.getByRole('region', { name: 'Gerät' });
    expect(
      within(geraete).getByRole('button', { name: 'Status Absaugpumpe: einsatzbereit' }),
    ).toBeVisible();
    // Kopf: Posten · knapp · Ausfall.
    expect(screen.getByText('3 Posten · 1 knapp')).toBeVisible();
    // Kein Zeilenmenü.
    expect(screen.queryByRole('button', { name: /Weitere Aktionen|Aktionen zu/ })).toBeNull();
  });

  it('andere Ansichten landen auf ihrer Startseite', async () => {
    bereit(geraet({ ansicht: 'verpflegung', uhs_id: null, stelle_id: null, stelle: null }));
    server.use(http.get('/api/incidents/7/catering', () => HttpResponse.json([])));
    const router = renderApp('/geraet/7/material');
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/geraet/7/material'));
  });
});

describe('Reiter „Material“ — Entnehmen zählen', () => {
  it('zählt in eine Sammlung und bucht sie mit „Buchen“ als EINE Bewegung', async () => {
    const m = bereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material');
    await user.click(await screen.findByRole('button', { name: 'Entnehmen: Rettungsdecke' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Rettungsdecke' })).toBeVisible();
    // Letzte Buchungen mit Gerät.
    expect(await screen.findByText('UHS Nord · Laptop 1')).toBeVisible();
    const plus1 = screen.getByRole('button', { name: '+1 Entnehmen' });
    await user.click(plus1);
    await user.click(plus1);
    await user.click(screen.getByRole('button', { name: '+5' }));
    expect(screen.getByText('7', { selector: '[data-lfh="sammlung-menge"]' })).toBeVisible();
    // „Rest danach“ rechnet die Zählung ein.
    expect(screen.getByText('31')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(m.bewegungen).toHaveLength(1));
    expect(m.bewegungen[0]).toMatchObject({ kind: 'issue', quantity: 7 });
    expect(typeof m.bewegungen[0].client_id).toBe('string');
    expect(await screen.findByText(/entnommen · gebucht/)).toBeVisible();
  });

  it('„Zurücklegen“ bucht die Gegenrichtung, höchstens das Entnommene', async () => {
    const m = bereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material/1');
    await screen.findByRole('heading', { level: 1, name: 'Rettungsdecke' });
    await user.click(screen.getByRole('radio', { name: 'Zurücklegen' }));
    await user.click(screen.getByRole('button', { name: '+10' }));
    // 12 entnommen: +5 geht noch nicht, weil 10 + 5 > 12.
    expect(screen.getByRole('button', { name: '+5' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(m.bewegungen).toHaveLength(1));
    expect(m.bewegungen[0]).toMatchObject({ kind: 'return', quantity: 10 });
  });

  it('ohne Netz: vorgemerkt mit Erfassungszeit, „−2 ausstehend“ an der Zeile', async () => {
    const m = bereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material/1');
    await screen.findByRole('heading', { level: 1, name: 'Rettungsdecke' });
    setzeOnline(false);
    const plus1 = screen.getByRole('button', { name: '+1 Entnehmen' });
    await user.click(plus1);
    await user.click(plus1);
    await user.click(screen.getByRole('button', { name: 'Buchen' }));
    expect(await screen.findByText('Offline vorgemerkt: 2 × Rettungsdecke')).toBeInTheDocument();
    expect(m.bewegungen).toHaveLength(0);
    const queue = await schreibaktionenLaden(50);
    expect(queue).toHaveLength(1);
    expect(queue[0].aktion).toMatchObject({
      art: 'materialbewegung',
      material_id: 1,
      bezeichnung: 'Rettungsdecke',
      daten: { kind: 'issue', quantity: 2 },
    });
    expect((queue[0].aktion as { daten: { recorded_at?: string } }).daten.recorded_at).toBeTruthy();
    // In der Liste daneben, der Rest bleibt der des Servers.
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    await user.click(within(nav).getByRole('link', { name: 'Material' }));
    const zeile = (await screen.findByText('38 von 50')).closest('li')!;
    expect(within(zeile).getByText('−2 ausstehend')).toBeVisible();
    expect(screen.getByText('Offline vorgemerkt · 1 Buchung')).toBeVisible();
  });
});

describe('Reiter „Material“ — Gerätestatus', () => {
  it('setzt den Status und hält die Quittung mit „Rückgängig“ stehend', async () => {
    const m = bereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material');
    await user.click(
      await screen.findByRole('button', { name: 'Status Absaugpumpe: einsatzbereit' }),
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Absaugpumpe' })).toBeVisible();
    const flaechen = screen.getByRole('group', { name: 'Status' });
    expect(within(flaechen).getByRole('button', { name: 'einsatzbereit' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(flaechen).getByRole('button', { name: 'defekt' }));
    await waitFor(() => expect(m.patches).toEqual([{ status: 'defekt' }]));
    const quittung = await screen.findByRole('status');
    expect(within(quittung).getByText('Absaugpumpe: einsatzbereit → defekt')).toBeVisible();
    await user.click(within(quittung).getByRole('button', { name: 'Rückgängig: Absaugpumpe' }));
    await waitFor(() => expect(m.ruecknahmen).toHaveLength(1));
    expect(m.ruecknahmen[0]).toMatchObject({
      gesetzt_at: '2026-10-04 10:00:00',
      status: 'defekt',
      vorher_status: 'einsatzbereit',
    });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('ohne Netz gesperrt mit Grund', async () => {
    bereit();
    renderApp('/geraet/7/material/2');
    await screen.findByRole('heading', { level: 1, name: 'Absaugpumpe' });
    setzeOnline(false);
    const defekt = await screen.findByRole('button', { name: 'defekt' });
    await waitFor(() => expect(defekt).toBeDisabled());
    expect(screen.getByText(OHNE_VERBINDUNG)).toBeVisible();
  });

  it('ein Posten, der nicht an der Stelle liegt, ist nicht gefunden', async () => {
    bereit();
    renderApp('/geraet/7/material/99');
    expect(
      await screen.findByText('Diesen Posten gibt es an dieser Stelle nicht (mehr)'),
    ).toBeVisible();
  });
});

describe('Reiter „Material“ am BR-Tablet (LLH-2555)', () => {
  const brGeraet = geraet({
    ansicht: 'bereitstellungsraum',
    uhs_id: null,
    stelle_id: 4,
    stelle: 'BR Sportplatz',
    bezeichnung: 'Tablet Einfahrt',
  });
  const raum = {
    id: 4,
    einsatz_id: 7,
    abschnitt_id: null,
    bezeichnung: 'BR Sportplatz',
    standort: null,
    notiz: null,
    status: 'aktiv',
    erfasst_at: '2026-10-04 08:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-10-04 08:00:00',
    geaendert_von: 1,
    storniert_at: null,
    einheiten: [],
    fahrzeuge: [],
    belegung: { einheiten: 0, fahrzeuge: 0 },
    wartezeit_schwelle_min: 120,
  } as unknown as BrDetail;
  const saecke = posten({
    id: 1,
    bezeichnung: 'Sandsack',
    kategorie: 'Hochwasserschutz',
    menge: 200,
    ausgegeben: 0,
    uhs_id: null,
    br_id: 4,
  });
  const tauchpumpe = posten({
    id: 2,
    art: 'geraet',
    menge: 1,
    ausgegeben: 0,
    bezeichnung: 'Tauchpumpe',
    kategorie: 'Pumpen',
    uhs_id: null,
    br_id: 4,
  });

  function brBereit(): Mitschnitt {
    const m = bereit(brGeraet);
    server.use(
      http.get('/api/incidents/7/staging-areas/4', () => HttpResponse.json(raum)),
      http.get('/api/incidents/7/staging-areas/4/history', () => HttpResponse.json([])),
      http.get('/api/incidents/7/units', () => HttpResponse.json([])),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/7/reports', () => HttpResponse.json([])),
      http.get('/api/incidents/7/material', () => HttpResponse.json([tauchpumpe, saecke])),
    );
    return m;
  }

  it('Navigation „Raum“, „Material“, „Melden“; die Liste zeigt die Posten des Raums', async () => {
    brBereit();
    renderApp('/geraet/7/material');
    expect(await screen.findByRole('heading', { level: 1, name: 'Material' })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Raum', 'Material', 'Melden']);
    expect(await screen.findByRole('button', { name: 'Entnehmen: Sandsack' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Status Tauchpumpe: einsatzbereit' })).toBeVisible();
    // Ein Knopf je Zeile: „Weitergeben“ steht erst auf der Seite des Postens.
    expect(screen.queryByRole('button', { name: 'Sandsack weitergeben' })).toBeNull();
  });

  it('entnimmt am Raum und bietet „Weitergeben“ im Kopf, zurück führt zum Material', async () => {
    const m = brBereit();
    const user = userEvent.setup();
    const router = renderApp('/geraet/7/material');
    await user.click(await screen.findByRole('button', { name: 'Entnehmen: Sandsack' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sandsack' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '+10' }));
    await user.click(screen.getByRole('button', { name: 'Buchen' }));
    await waitFor(() => expect(m.bewegungen).toHaveLength(1));
    expect(m.bewegungen[0]).toMatchObject({ kind: 'issue', quantity: 10 });

    await user.click(screen.getByRole('button', { name: 'Sandsack weitergeben' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/geraet/7/material/1/weitergeben'),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sandsack weitergeben' }),
    ).toBeVisible();
    // Der Ortspfad führt zurück zum Reiter, nicht zum Raum.
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    const ausserhalbDerNavigation = (name: string) =>
      screen.getAllByRole('link', { name }).filter((l) => !nav.contains(l));
    expect(ausserhalbDerNavigation('Raum')).toEqual([]);
    const [ortspfad] = ausserhalbDerNavigation('Material');
    await user.click(ortspfad);
    await waitFor(() => expect(router.state.location.pathname).toBe('/geraet/7/material'));
  });

  it('ohne Netz: Entnehmen am Raum wird vorgemerkt', async () => {
    const m = brBereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material/1');
    await screen.findByRole('heading', { level: 1, name: 'Sandsack' });
    setzeOnline(false);
    await user.click(screen.getByRole('button', { name: '+5' }));
    await user.click(screen.getByRole('button', { name: 'Buchen' }));
    expect(await screen.findByText('Offline vorgemerkt: 5 × Sandsack')).toBeInTheDocument();
    expect(m.bewegungen).toHaveLength(0);
    const queue = await schreibaktionenLaden(50);
    expect(queue).toHaveLength(1);
    expect(queue[0].aktion).toMatchObject({
      art: 'materialbewegung',
      material_id: 1,
      daten: { kind: 'issue', quantity: 5 },
    });
  });

  it('setzt ein Gerät des Raums auf defekt, „Weitergeben“ steht daneben', async () => {
    const m = brBereit();
    const user = userEvent.setup();
    renderApp('/geraet/7/material/2');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tauchpumpe' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tauchpumpe weitergeben' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ausfall melden' })).toBeVisible();
    const flaechen = screen.getByRole('group', { name: 'Status' });
    await user.click(within(flaechen).getByRole('button', { name: 'defekt' }));
    await waitFor(() => expect(m.patches).toEqual([{ status: 'defekt' }]));
    const quittung = await screen.findByRole('status');
    expect(within(quittung).getByText('Tauchpumpe: einsatzbereit → defekt')).toBeVisible();
  });

  it('am UHS-Tablet gibt es kein „Weitergeben“', async () => {
    bereit();
    renderApp('/geraet/7/material/1');
    await screen.findByRole('heading', { level: 1, name: 'Rettungsdecke' });
    expect(screen.getByRole('button', { name: 'Nachschub melden' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /weitergeben/ })).toBeNull();
  });
});

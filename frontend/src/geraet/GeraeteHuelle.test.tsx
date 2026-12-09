import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { http, HttpResponse } from 'msw';
import { appRouten } from '../App';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, setzeOnline } from '../test/utils';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import type {
  BrDetail,
  Einheit,
  EinsatzMaterial,
  GeraetAnzeige,
  Meldung,
  Person,
  PersonDetail,
  UhsDetail,
} from '../api/types';
import { ThemeModeProvider } from '../theme/ThemeModeProvider';
import { freigabenFixture } from '../test/fixtures';
import { stelle, zeitfenster } from '../test/verpflegungDaten';
import { formatiereDatenstand } from '../components/Datenstand';
import { kopplungEndetBald, kopplungRestText } from './GeraeteKopf';
import { ortInDerUhs } from './GeraetPatientenPage';
import { queueLeerenFuerTests } from '../offline/queue';
import { rechteFuer } from '../test/rechte';
// Die Hilfe ist ein eigener Chunk (`App.tsx`, `lazy`) und lädt eager alle Kapiteltexte
// (`?raw`), rund 450 Bildadressen (`?url`) und react-markdown. Im Test übersetzt Vite das erst,
// wenn die Route rendert: allein rund 2,7 s, unter acht parallelen Läufen mehr als die 5 s von
// `findBy*` (LLH-1299). Hier vorab geladen, wartet „Hilfe aus dem Gerätemenü“ nur noch auf die
// Navigation, die es prüft; `lazy` löst danach aus dem Modulcache auf.
import '../hilfe/HilfePage';

/**
 * Die Gerätehülle im echten Routenbaum (LFH-892, Spec `feldgeraet-bedienung`): Startseite,
 * fremde Adressen, Kopfzeile und die geteilten Seiten ohne Sprünge in fremde Module.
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

const uhs: UhsDetail = {
  id: 2,
  einsatz_id: 7,
  abschnitt_id: null,
  typ: 'behandlungsplatz',
  bezeichnung: 'UHS Nord',
  standort: null,
  notiz: null,
  lat: null,
  lon: null,
  status: 'aktiv',
  erfasst_at: '2026-10-04 08:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-10-04 08:00:00',
  geaendert_von: 1,
  storniert_at: null,
  staerke: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
  kraefte: [],
  plaetze: [
    {
      id: 30,
      uhs_id: 2,
      bezeichnung: 'Liege 1',
      typ: 'bett',
      pos_x: 10,
      pos_y: 10,
      verfuegbarkeit: 'frei',
      reserviert_fuer_person_id: null,
      storniert_at: null,
    },
  ],
  belegungen: [],
  material: [],
} as UhsDetail;

function person(ueber: Partial<Person>): Person {
  return {
    id: 10,
    einsatz_id: 7,
    registrier_nr: 1,
    status: 'betroffen',
    name: 'Muster',
    vorname: 'Max',
    erfasst_at: '2026-10-04 09:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-10-04 09:00:00',
    geaendert_von: 1,
    storniert_at: null,
    aktuelle_sichtung: 'sk2',
    aktuelle_sichtung_at: '2026-10-04 09:00:00',
    aktuelle_uhs_id: 2,
    aktueller_platz_id: null,
    antreff_ort: 'Brücke',
    ...ueber,
  } as Person;
}

const wartend = person({ id: 10, registrier_nr: 1 });
const ausgetreten = person({
  id: 11,
  registrier_nr: 2,
  name: 'Beispiel',
  aktuelle_uhs_id: null,
  aktuelle_verbleib_art: 'transport',
  aktueller_verbleib: 'KH Mitte',
});

function stelleBereit(g: GeraetAnzeige = geraet()) {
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
    http.get('/api/incidents/7/persons', () => HttpResponse.json([wartend, ausgetreten])),
    http.get('/api/incidents/7/uhs/2', () => HttpResponse.json(uhs)),
    http.get('/api/incidents/7/persons/10', () =>
      HttpResponse.json({
        ...wartend,
        sichtungen: [],
        notizen: [],
        verbleib: [],
        abgleiche: [],
        transporte: [],
        massnahmen: [],
        verletzungen: [],
        gueltige_pzc_liste: 'ost-1.1',
        anlaesse: [],
      } as PersonDetail),
    ),
    // Die Bestätiger-Liste („Bestätigt von“) holt das UHS-Tablet vorab, damit sie ohne Netz da
    // ist; ohne Handler scheiterte der Abruf an der Leitung, und die Personendaten stünden auf
    // „ohne Verbindung“ gesperrt.
    http.get('/api/incidents/7/persons/confirmers', () => HttpResponse.json([])),
  );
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

/** Live-Strom, der Ereignisse zustellen kann; die stumme Attrappe empfängt nie etwas. */
class SendendeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  readyState = 1;
  constructor(public url: string) {}
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private hoerer: Record<string, ((e: MessageEvent) => void)[]> = {};
  addEventListener(typ: string, cb: (e: MessageEvent) => void) {
    (this.hoerer[typ] ??= []).push(cb);
  }
  removeEventListener(typ: string, cb: (e: MessageEvent) => void) {
    this.hoerer[typ] = (this.hoerer[typ] ?? []).filter((h) => h !== cb);
  }
  close() {
    this.readyState = SendendeEventSource.CLOSED;
  }
  sende(typ: string, data: string) {
    (this.hoerer[typ] ?? []).forEach((cb) => cb(new MessageEvent(typ, { data })));
  }
}

const pfad = (router: ReturnType<typeof renderApp>) =>
  router.state.location.pathname + router.state.location.search;

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(JETZT);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setzeOnline(true);
  localStorage.clear();
});

describe('Gerätehülle — Startseite und Navigation', () => {
  it('Start am Tablet: Patientenliste der UHS mit „Patient aufnehmen“ als Primäraktion', async () => {
    stelleBereit();
    const router = renderApp('/geraet');
    expect(await screen.findByRole('heading', { level: 1, name: 'Patienten' })).toBeVisible();
    expect(pfad(router)).toBe('/geraet/7/patienten');
    expect(screen.getByRole('button', { name: 'Patient aufnehmen' })).toBeVisible();
    expect(await screen.findByText('Muster, Max')).toBeVisible();
    // Kein Benutzermenü, keine Modulleiste: nur die Gerätenavigation.
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Patienten', 'Aufnahme', 'Grundriss', 'Material']);
    expect(screen.queryByRole('button', { name: /Benutzermenü/ })).toBeNull();
  });

  it('Patientenliste: Priorität innerhalb der Kategorie, Marke „kontaminiert“ (LLH-1325, D11)', async () => {
    stelleBereit();
    const normal = person({
      id: 12,
      registrier_nr: 3,
      name: 'Dritte',
      aktuelle_sichtung: 'sk1',
      transport_prioritaet: 'normal',
    });
    const sofort = person({
      id: 13,
      registrier_nr: 5,
      name: 'Fünfte',
      aktuelle_sichtung: 'sk1',
      transport_prioritaet: 'sofort',
      kontamination: true,
    });
    const sk2Sofort = person({
      id: 14,
      registrier_nr: 4,
      name: 'Vierte',
      aktuelle_sichtung: 'sk2',
      transport_prioritaet: 'sofort',
      kontamination: false,
    });
    const eintritt = (person_id: number, zeitpunkt_at: string) => ({
      id: person_id,
      einsatz_id: 7,
      uhs_id: 2,
      person_id,
      platz_id: null,
      art: 'eintritt' as const,
      notiz: null,
      erfasst_von: 1,
      zeitpunkt_at,
    });
    server.use(
      http.get('/api/incidents/7/persons', () => HttpResponse.json([normal, sofort, sk2Sofort])),
      http.get('/api/incidents/7/uhs/2', () =>
        HttpResponse.json({
          ...uhs,
          belegungen: [
            eintritt(12, '2026-10-04 09:00:00'),
            eintritt(13, '2026-10-04 09:45:00'),
            eintritt(14, '2026-10-04 08:00:00'),
          ],
        }),
      ),
    );
    renderApp('/geraet');
    expect(await screen.findByText('Dritte, Max')).toBeVisible();
    const reihen = screen
      .getAllByRole('row')
      .map((r) => /R-\d+/.exec(r.textContent ?? '')?.[0])
      .filter(Boolean);
    expect(reihen).toEqual(['R-005', 'R-003', 'R-004']);
    // Nur „ja“ trägt die Marke; „nein“ und „keine Angabe“ nicht.
    const marken = screen.getAllByText('kontaminiert');
    expect(marken).toHaveLength(1);
    expect(marken[0].closest('tr')).toHaveTextContent('R-005');
  });

  it('Patientenliste: Zustand und Platz, nach Dringlichkeit sortiert (LLH-1135)', async () => {
    stelleBereit();
    const sk3 = person({
      id: 12,
      registrier_nr: 3,
      name: 'Dritte',
      aktuelle_sichtung: 'sk3',
      zustand: 'gehfähig, unterkühlt',
    });
    const sk1 = person({ id: 13, registrier_nr: 4, name: 'Vierte', aktuelle_sichtung: 'sk1' });
    const ohne = person({ id: 14, registrier_nr: 5, name: 'Fünfte', aktuelle_sichtung: null });
    const sk1Frueh = person({
      id: 15,
      registrier_nr: 6,
      name: 'Sechste',
      aktuelle_sichtung: 'sk1',
    });
    const eintritt = (person_id: number, zeitpunkt_at: string) => ({
      id: person_id,
      einsatz_id: 7,
      uhs_id: 2,
      person_id,
      platz_id: null,
      art: 'eintritt' as const,
      notiz: null,
      erfasst_von: 1,
      zeitpunkt_at,
    });
    server.use(
      http.get('/api/incidents/7/persons', () =>
        HttpResponse.json([ausgetreten, sk3, sk1, ohne, sk1Frueh]),
      ),
      http.get('/api/incidents/7/uhs/2', () =>
        HttpResponse.json({
          ...uhs,
          belegungen: [
            eintritt(12, '2026-10-04 08:00:00'),
            eintritt(13, '2026-10-04 09:30:00'),
            eintritt(14, '2026-10-04 09:40:00'),
            eintritt(15, '2026-10-04 09:10:00'),
          ],
        }),
      ),
    );
    renderApp('/geraet');
    expect(await screen.findByText('Dritte, Max')).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /Zustand/ })).toBeVisible();
    expect(screen.getByRole('columnheader', { name: /Platz/ })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: /^Ort/ })).toBeNull();
    // Ungesichtet, dann SK I (längere Wartezeit zuerst), SK III; die Ausgetretenen dahinter.
    const reihen = screen
      .getAllByRole('row')
      .map((r) => /R-\d+/.exec(r.textContent ?? '')?.[0])
      .filter(Boolean);
    expect(reihen).toEqual(['R-005', 'R-006', 'R-004', 'R-003', 'R-002']);
    // Der Zustand steht in einer Zeile, Längeres endet mit „…“. antd setzt die Klasse über das
    // `useLayoutEffect` von @rc-component/util, das unter `NODE_ENV=test` ein `useEffect` ist:
    // Die Zelle erscheint erst ohne Klasse und bekommt sie einen Effektdurchlauf später. Ob der
    // vor dieser Prüfung lief, hing an der Last (LLH-1299); gewartet wird auf den Endzustand.
    await waitFor(() =>
      expect(
        screen.getByText('gehfähig, unterkühlt').closest('.ant-typography-ellipsis-single-line'),
      ).not.toBeNull(),
    );
  });

  it('UHS-Tablet: Nachsichtung aus der Zeile, kein Zeilenmenü und kein Verorten (LLH-1130)', async () => {
    vi.useRealTimers();
    stelleBereit();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/7/persons/10/triage', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(
          { id: 1, person_id: 10, kategorie: 'sk1', notiz: null, erfasst_at: '', erfasst_von: 1 },
          { status: 201 },
        );
      }),
    );
    const router = renderApp('/geraet');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Sichtung R-001 ändern, aktuell SK II' }),
    );
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-001' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() =>
      expect(gesendet).toEqual([{ kategorie: 'sk1', notiz: null, client_id: expect.any(String) }]),
    );
    // Kein Zeilenklick: die Liste bleibt.
    expect(pfad(router)).toBe('/geraet/7/patienten');
    expect(screen.queryByRole('button', { name: /^Aktionen zu R-/ })).toBeNull();
    expect(screen.queryByText('Auf Lagekarte verorten')).toBeNull();
  });

  it('UHS-Tablet ohne Netz: die Zeilen-Sichtung zeigt „Offline vorgemerkt“ und geht danach einmal hinaus (LLH-1138)', async () => {
    vi.useRealTimers();
    await queueLeerenFuerTests();
    stelleBereit();
    const gesendet: { zeitpunkt_at?: string; client_id?: string }[] = [];
    server.use(
      http.post('/api/incidents/7/persons/10/triage', async ({ request }) => {
        gesendet.push((await request.json()) as (typeof gesendet)[number]);
        return HttpResponse.json(
          { id: 1, person_id: 10, kategorie: 'sk1', notiz: null, erfasst_at: '', erfasst_von: 1 },
          { status: 201 },
        );
      }),
    );
    renderApp('/geraet');
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole('button', { name: 'Sichtung R-001 ändern, aktuell SK II' }),
    );
    act(() => setzeOnline(false));
    const flaeche = await screen.findByRole('region', { name: 'Sichtung R-001' });
    await user.click(within(flaeche).getByRole('radio', { name: /^SK I,/ }));
    await user.click(within(flaeche).getByRole('button', { name: 'Übernehmen' }));

    const zeile = () => screen.getByText('R-001').closest('tr') as HTMLElement;
    expect(await within(zeile()).findByText('Offline vorgemerkt')).toBeVisible();
    expect(gesendet).toEqual([]);

    // Das Netz kehrt zurück: die Warteschlange der Hülle sendet genau einmal, mit Erfassungszeit.
    act(() => setzeOnline(true));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      kategorie: 'sk1',
      client_id: expect.any(String),
      zeitpunkt_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
    });
    await waitFor(() => expect(within(zeile()).queryByText('Offline vorgemerkt')).toBeNull());
    expect(gesendet).toHaveLength(1);
  });

  it('UHS-Tablet ohne Netz: „Versorgt und entlassen“ merkt den leichten Fall vor und sendet ihn einmal (LLH-1572)', async () => {
    vi.useRealTimers();
    await queueLeerenFuerTests();
    stelleBereit();
    const gesendet: Record<string, unknown>[] = [];
    server.use(
      http.post('/api/incidents/7/persons', async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          { id: 30, einsatz_id: 7, registrier_nr: 30, status: 'betroffen' },
          { status: 201 },
        );
      }),
    );
    renderApp('/geraet');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Versorgt und entlassen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Versorgt und entlassen' });
    act(() => setzeOnline(false));
    // Drei Griffe: öffnen, Anlass, „Entlassen“.
    await user.click(within(dialog).getByRole('radio', { name: 'Hitze / Kälte' }));
    await user.click(within(dialog).getByRole('button', { name: 'Entlassen' }));
    expect(await screen.findByText('Offline vorgemerkt · R-…')).toBeInTheDocument();
    expect(gesendet).toEqual([]);

    act(() => setzeOnline(true));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      status: 'betroffen',
      entlassen: true,
      anlass: 'hitze_kaelte',
      uhs_id: 2,
      client_id: expect.any(String),
      zeitpunkt_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
    });
    expect(gesendet[0]).not.toHaveProperty('sichtung');
  });

  it('Fremde Adresse: die Lagekarte führt auf die Startseite', async () => {
    stelleBereit();
    const router = renderApp('/einsaetze/7/lagekarte');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
  });

  it('ein anderer Einsatz und eine fremde UHS führen auf die Startseite', async () => {
    stelleBereit();
    const router = renderApp('/geraet/99/patienten');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
    await act(() => router.navigate('/geraet/7/uhs/5'));
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
  });

  it('die Aufnahme bucht immer in die eigene UHS', async () => {
    stelleBereit();
    const router = renderApp('/geraet/7/aufnahme?uhs=5');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/aufnahme?uhs=2'));
    expect(await screen.findByRole('heading', { level: 1, name: /Aufnahme/ })).toBeVisible();
    // Keine Brotkrumen in die Stabsoberfläche.
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
  });

  it('UHS-Tablet ohne Netz: „Bestätigt von“ bietet das Personal, auch wenn vorher kein Paneel offen war (Spec `geraete-kopplung`)', async () => {
    vi.useRealTimers();
    await queueLeerenFuerTests();
    stelleBereit();
    let abrufe = 0;
    const gesendet: Record<string, unknown>[] = [];
    server.use(
      http.get('/api/incidents/7/persons/confirmers', () => {
        abrufe += 1;
        return HttpResponse.json([{ id: 5, name: 'Dr. A. Muster', funktion: 'Notärztin' }]);
      }),
      http.post('/api/incidents/7/persons/10/interventions', async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ id: 1 }, { status: 201 });
      }),
    );
    renderApp('/geraet/7/patienten/10');
    const kopf = await screen.findByRole('region', { name: 'Patientenkopf' });
    // Die Hülle hält die Liste im Speicher des Tabs, bevor das Netz wegfällt.
    await waitFor(() => expect(abrufe).toBe(1));
    act(() => setzeOnline(false));
    const user = userEvent.setup();
    await user.click(within(kopf).getByRole('button', { name: 'Maßnahme erfassen' }));
    const paneel = screen.getByRole('region', { name: 'Maßnahme erfassen' });
    await user.click(within(paneel).getByRole('radio', { name: 'Zugang' }));
    await user.click(within(paneel).getByRole('combobox', { name: 'Bestätigt von' }));
    await user.click(await screen.findByTitle('Dr. A. Muster · Notärztin'));
    await user.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
    expect(await within(kopf).findByText('Offline vorgemerkt')).toBeVisible();
    expect(gesendet).toEqual([]);

    // Nach der Rückkehr des Netzes geht die Angabe mit der vorgemerkten Maßnahme hinaus.
    act(() => setzeOnline(true));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ art: 'zugang', bestaetigt_personal_id: 5 });
  });
});

describe('Gerätehülle — Kopfzeile', () => {
  it('zeigt Stelle, Gerät und das Kopplungsende', async () => {
    stelleBereit();
    renderApp('/geraet');
    const kopf = await screen.findByRole('banner');
    expect(within(kopf).getByText('UHS Nord')).toBeVisible();
    expect(within(kopf).getByText('Tablet 1')).toBeVisible();
    const ende = kopf.querySelector('[data-lfh="kopf-kopplungsende"]')!;
    expect(ende.getAttribute('data-bald')).toBe('nein');
    // LLH-1734: Restzeit mit Wort statt „bis 041800“; die Endzeit steht im Hinweis und im Namen.
    expect(ende.textContent).toBe('Kopplung noch 8 h');
    expect(ende.getAttribute('title')).toMatch(/^Kopplung bis \S/);
    expect(ende.getAttribute('aria-label')).toMatch(/^Kopplung noch 8 Stunden, bis \S/);
  });

  it('Kopplung abgelaufen: „endet“, ohne doppeltes „endet“ im zugänglichen Namen', async () => {
    stelleBereit(geraet({ laeuft_ab_at: '2026-10-04 09:59:00' }));
    renderApp('/geraet');
    const kopf = await screen.findByRole('banner');
    await waitFor(() =>
      expect(kopf.querySelector('[data-lfh="kopf-kopplungsende"]')).not.toBeNull(),
    );
    const ende = kopf.querySelector('[data-lfh="kopf-kopplungsende"]')!;
    expect(ende.textContent).toBe('Kopplung endet');
    expect(ende.getAttribute('aria-label')).toMatch(/^Kopplung endet jetzt, bis \S/);
  });

  it('Kopplung endet bald: in 40 Minuten mit Wort hervorgehoben', async () => {
    stelleBereit(geraet({ laeuft_ab_at: '2026-10-04 10:40:00' }));
    renderApp('/geraet');
    const kopf = await screen.findByRole('banner');
    await waitFor(() =>
      expect(kopf.querySelector('[data-lfh="kopf-kopplungsende"]')).not.toBeNull(),
    );
    const ende = kopf.querySelector('[data-lfh="kopf-kopplungsende"]')!;
    expect(ende.getAttribute('data-bald')).toBe('ja');
    expect(ende.textContent).toBe('Kopplung noch 40 min');
    expect(ende.getAttribute('aria-label')).toMatch(
      /^Kopplung endet bald, noch 40 Minuten, bis \S/,
    );
    expect(ende.getAttribute('title')).toMatch(/Verlängern: Einsatzleitung/);
  });

  it('Verbindung weg: „offline“ und der Stand der angezeigten Daten', async () => {
    stelleBereit();
    renderApp('/geraet');
    expect(await screen.findByText('Muster, Max')).toBeVisible();
    act(() => setzeOnline(false));
    const kopf = screen.getByRole('banner');
    await waitFor(() =>
      expect(kopf.querySelector('[data-lfh="kopf-datenstand"]')?.textContent).toBe(
        `Stand ${formatiereDatenstand(JETZT)} · offline`,
      ),
    );
    expect(kopf.querySelector('[data-lfh="kopf-sync"]')?.getAttribute('data-zustand')).toBe(
      'offline',
    );
  });

  it('Handschuh-Stufe im Gerätemenü wählbar und gespeichert', async () => {
    vi.useRealTimers();
    stelleBereit();
    renderApp('/geraet');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Gerätemenü' }));
    await user.click(await screen.findByRole('menuitem', { name: /Handschuh/ }));
    expect(localStorage.getItem('lifeline-hub.dichte')).toBe('handschuh');
  });

  it('Hilfe aus dem Gerätemenü, zurück führt „Zum Gerät“ (LFH-1096)', async () => {
    vi.useRealTimers();
    stelleBereit();
    renderApp('/geraet');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Gerätemenü' }));
    await user.click(await screen.findByRole('menuitem', { name: /Hilfe/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Hilfe' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Zum Gerät' })).toBeVisible();
  });
});

describe('Gerätehülle — geteilte Seiten ohne fremde Sprünge', () => {
  it('Patientenansicht: kein Sprung in Lagekarte oder andere Module, kein Status und Storno', async () => {
    vi.useRealTimers();
    stelleBereit();
    server.use(
      http.get('/api/incidents/7/persons/10', () =>
        HttpResponse.json({
          ...wartend,
          aufenthalt: {
            uhs_id: 2,
            uhs_bezeichnung: 'UHS Nord',
            platz_id: null,
            platz_bezeichnung: null,
            seit: '2026-10-04 09:05:00',
          },
          sichtungen: [],
          notizen: [],
          verbleib: [],
          abgleiche: [],
          transporte: [],
          massnahmen: [],
          verletzungen: [],
          gueltige_pzc_liste: 'ost-1.1',
          anlaesse: [],
        } as PersonDetail),
      ),
    );
    renderApp('/geraet/7/patienten/10');
    expect(await screen.findByRole('heading', { level: 1, name: /R-001/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Auf Lagekarte verorten' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
    expect(screen.queryByText(/Bezüge/)).toBeNull();
    expect(screen.queryByText(/Fotos und Dateien/)).toBeNull();
    // Spec `personen-detail`, „Am UHS-Tablet nur lesen“: der Aufenthalt steht im Kopf, ohne
    // „Verlegen“ und „Austragen“. Nachsichten geht am UHS-Tablet weiter.
    const kopf = screen.getByRole('region', { name: 'Patientenkopf' });
    expect(kopf.querySelector('[data-lfh="aufenthalt"]')).toHaveTextContent(
      /^UHS Nord · Wartebereich · seit/,
    );
    expect(
      within(kopf).queryByRole('button', { name: /In UHS aufnehmen|Verlegen|Austragen/ }),
    ).toBeNull();
    expect(
      within(kopf).getByRole('button', { name: 'Nachsichten, aktuell SK II · schwer' }),
    ).toBeVisible();
    // Keine Kopfaktion (LLH-1103): die Personendaten sind am Gerät feldweise schreibbar; ohne
    // Status und Storno bleibt kein Menüeintrag, also kein Menü.
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Name bearbeiten' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Weitere Aktionen zu Person/ })).toBeNull();
    expect(screen.queryByText('Stornieren')).toBeNull();
    expect(screen.queryByText(/^Auf „.*“ setzen$/)).toBeNull();
  });

  it('Grundriss: ohne Platzbearbeitung, Status, Umschalter, Material und Dateien', async () => {
    vi.useRealTimers();
    stelleBereit();
    renderApp('/geraet/7/uhs/2');
    expect(await screen.findByRole('heading', { level: 1, name: /UHS Nord/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Patient aufnehmen' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Plätze bearbeiten' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Auflösen' })).toBeNull();
    // Die Reiterleiste von Material, Bewegungen und Dateien; die Reiter des Grundrisses selbst
    // stehen hier (jsdom misst keine Breite, also die Reiterform).
    expect(screen.queryByRole('tablist', { name: /Material|Bewegungen|Dateien/ })).toBeNull();
    // „Material“ steht nur als Navigationsziel (LLH-2536), nicht unter dem Grundriss.
    expect(
      screen
        .queryAllByText('Material')
        .filter((el) => !el.closest('[data-lfh="geraet-navigation"]')),
    ).toEqual([]);
    expect(screen.getByRole('region', { name: 'Bewegungen' })).toBeVisible();
  });
});

describe('UHS-Laptop — Grundriss bearbeiten und Bereich „UHS“', () => {
  const laptop = geraet({ ansicht: 'uhs-laptop', bezeichnung: 'Laptop 1' });
  const trage = {
    id: 12,
    einsatz_id: 7,
    material_id: 5,
    einheit_id: null,
    ist_adhoc: false,
    bezeichnung: 'Trage',
    kategorie: 'Transport',
    menge: 2,
    bestandsnummer: null,
    traegerorganisation: null,
    status: 'einsatzbereit',
    art: 'verbrauchsgut',
    ausgegeben: 0,
    bemerkung: null,
    uhs_id: 2,
    disponiert_at: '2026-10-04 08:00:00',
    disponiert_von: 1,
  } as unknown as EinsatzMaterial;
  const eigene = {
    id: 40,
    einsatz_id: 7,
    lfd_nr: 4,
    absender: 'UHS Nord · Laptop 1',
    empfaenger: 'Einsatzleitung',
    meldeweg: 'sonstige',
    inhalt: 'Decken knapp',
    meldungsart: 'sonstige',
    prioritaet: 'dringend',
    richtung: 'intern',
    status: 'neu',
    bearbeiter_id: null,
    bearbeiter_name: null,
    lagerelevant: false,
    ereigniszeit: '2026-10-04 09:30:00',
    eingang_at: '2026-10-04 09:30:00',
    etb_meldung_id: 8,
    auftrag_id: 3,
    is_auftrag_aufgehoben: false,
    erfasst_von_id: 50,
    erstellt_at: '2026-10-04 09:30:00',
    ist_offen: true,
    erledigt_at: null,
    bestaetigung_pflicht: false,
    bestaetigung_frist_at: null,
    eskaliert: false,
    bestaetigt_at: null,
    bestaetigt_von_id: null,
    bestaetigt_von_name: null,
    ist_bestaetigt: false,
  } as unknown as Meldung;

  function laptopBereit() {
    stelleBereit(laptop);
    const materialListe = vi.fn();
    const gesendet: unknown[] = [];
    server.use(
      http.get('/api/incidents/7/uhs/2', () => HttpResponse.json({ ...uhs, material: [trage] })),
      http.get('/api/incidents/7/material', () => {
        materialListe();
        return HttpResponse.json([], { status: 403 });
      }),
      http.get('/api/incidents/7/reports', () => HttpResponse.json([eigene])),
      http.post('/api/incidents/7/reports', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({ ...eigene, id: 41, lfd_nr: 5 }, { status: 201 });
      }),
    );
    return { materialListe, gesendet };
  }

  it('Navigation mit „UHS“; der Grundriss lässt Plätze bearbeiten, aber nicht den Status', async () => {
    vi.useRealTimers();
    laptopBereit();
    renderApp('/geraet/7/uhs/2');
    expect(await screen.findByRole('heading', { level: 1, name: /UHS Nord/ })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Patienten', 'Aufnahme', 'Grundriss', 'Material', 'UHS']);
    expect(await screen.findByRole('button', { name: 'Plätze bearbeiten' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Auflösen' })).toBeNull();
    // Material und Dateien stehen im Bereich „UHS“, nicht unter dem Grundriss.
    // Die Reiterleiste von Material, Bewegungen und Dateien; die Reiter des Grundrisses selbst
    // stehen hier (jsdom misst keine Breite, also die Reiterform).
    expect(screen.queryByRole('tablist', { name: /Material|Bewegungen|Dateien/ })).toBeNull();
  });

  it('Lage der Stelle in Zahlen, Material der UHS nur lesend und ohne die Einsatzliste', async () => {
    vi.useRealTimers();
    const { materialListe } = laptopBereit();
    renderApp('/geraet/7/stelle');
    expect(await screen.findByRole('heading', { level: 1, name: 'UHS' })).toBeVisible();
    // Dieselbe Zahlzeile wie am Fükw (LLH-1136); jede Zahl springt in den Grundriss bzw. die
    // Patientenliste des Geräts.
    const zahlen = await screen.findByRole('group', { name: 'Lage der Stelle' });
    expect(within(zahlen).getByRole('link', { name: /Plätze frei/ })).toHaveAttribute(
      'href',
      '/geraet/7/uhs/2',
    );
    expect(within(zahlen).getByRole('link', { name: /In der Stelle/ })).toHaveAttribute(
      'href',
      '/geraet/7/patienten',
    );
    expect(screen.getByRole('button', { name: 'Grundriss bearbeiten' })).toBeVisible();

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Material' }));
    expect(await screen.findByText('Trage')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Lösen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Material zuordnen' })).toBeNull();
    expect(materialListe).not.toHaveBeenCalled();
  });

  it('Meldung an die Einsatzleitung: Absender ist die Stelle, die eigenen stehen darunter', async () => {
    vi.useRealTimers();
    const { gesendet } = laptopBereit();
    renderApp('/geraet/7/stelle');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Meldungen' }));
    expect(await screen.findByText('Decken knapp')).toBeVisible();
    // Ein Auftrag zur Meldung ist kein Sprung für das Gerät.
    expect(screen.queryByRole('link', { name: /Auftrag/ })).toBeNull();

    await user.type(screen.getByLabelText('Inhalt'), 'Zwei Tragen frei');
    await user.click(screen.getByRole('radio', { name: 'dringend' }));
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      absender: 'UHS Nord · Laptop 1',
      empfaenger: 'Einsatzleitung',
      inhalt: 'Zwei Tragen frei',
      prioritaet: 'dringend',
    });
    await waitFor(() => expect(screen.getByLabelText('Inhalt')).toHaveValue(''));
  });

  /** LLH-1031: Die Stelle wählt Meldung oder Lagemeldung; nach dem Senden wieder „Meldung“. */
  it('Art: eine Lagemeldung bleibt es auch mit sofort, eine Meldung mit sofort ist Sofortmeldung', async () => {
    vi.useRealTimers();
    const { gesendet } = laptopBereit();
    renderApp('/geraet/7/stelle');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Meldungen' }));
    const art = () => screen.getByRole('radiogroup', { name: 'Art' });
    await screen.findByRole('radiogroup', { name: 'Art' });
    expect(within(art()).getByRole('radio', { name: 'Meldung' })).toBeChecked();

    await user.type(screen.getByLabelText('Inhalt'), 'Lage ruhig');
    await user.click(within(art()).getByRole('radio', { name: 'Lagemeldung' }));
    await user.click(screen.getByRole('radio', { name: 'sofort' }));
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ meldungsart: 'lagemeldung', prioritaet: 'sofort' });
    await waitFor(() =>
      expect(within(art()).getByRole('radio', { name: 'Meldung' })).toBeChecked(),
    );

    await user.type(screen.getByLabelText('Inhalt'), 'Patient kritisch');
    await user.click(screen.getByRole('radio', { name: 'sofort' }));
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet[1]).toMatchObject({ meldungsart: 'sofortmeldung', prioritaet: 'sofort' });
  });

  /**
   * Speicherfehler an den Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): der Grund
   * steht im Formular über „Erfassen“, nicht im Toast, bis zum nächsten Absenden.
   */
  it('Meldung abgelehnt: der Grund steht im Formular, der Wortlaut bleibt stehen, die Priorität auch', async () => {
    vi.useRealTimers();
    laptopBereit();
    let versuch = 0;
    server.use(
      http.post('/api/incidents/7/reports', () => {
        versuch += 1;
        // Der zweite Versuch bleibt offen: geräumt wird beim Absenden, nicht erst beim Erfolg.
        return versuch === 1
          ? HttpResponse.json({ error: 'Einsatz ist abgeschlossen' }, { status: 409 })
          : new Promise<Response>(() => {});
      }),
    );
    renderApp('/geraet/7/stelle');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Meldungen' }));
    await user.type(await screen.findByLabelText('Inhalt'), 'Zwei Tragen frei');
    await user.click(screen.getByRole('radio', { name: 'sofort' }));
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));

    const treffer = await screen.findByText('Einsatz ist abgeschlossen');
    expect(treffer.closest('.ant-message')).toBeNull();
    const alarm = treffer.closest('[role="alert"]') as HTMLElement;
    expect(alarm).toHaveTextContent('Meldung nicht gesendet');
    expect(alarm.closest('form')).toContainElement(screen.getByLabelText('Inhalt'));
    expect(alarm.closest('form')).toContainElement(
      screen.getByRole('button', { name: 'Erfassen' }),
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    expect(screen.getByLabelText('Inhalt')).toHaveValue('Zwei Tragen frei');
    expect(screen.getByRole('radio', { name: 'sofort' })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(versuch).toBe(2));
    await waitFor(() => expect(screen.queryByText('Einsatz ist abgeschlossen')).toBeNull());
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
  });

  it('das Tablet hat keinen Bereich „UHS“', async () => {
    stelleBereit();
    const router = renderApp('/geraet/7/stelle');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
  });
});

describe('Bereitstellungsraum — eigener Raum und Melden (LFH-1042)', () => {
  const brGeraet = geraet({
    ansicht: 'bereitstellungsraum',
    uhs_id: null,
    stelle_id: 4,
    stelle: 'BR Sportplatz',
    bezeichnung: 'Tablet BR',
  });
  const raum: BrDetail = {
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
    einheiten: [{ id: 31, name: 'RTW 1', fahrzeuge: [], unangemeldet: false }],
    fahrzeuge: [],
    belegung: { einheiten: 1, fahrzeuge: 0 },
    wartezeit_schwelle_min: 120,
  };
  const einheit = (id: number, name: string, br: number | null): Einheit => ({
    id,
    einsatz_id: 7,
    quali_soll_eigen: false,
    abschnitt_id: null,
    ueber_einheit_id: null,
    typ_label: null,
    name,
    sortier: id,
    status: { quelle: 'ohne', verteilung: [] },
    unangemeldet: false,
    ist: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
    fahrzeug_mitglieder: [],
    personal_mitglieder: [],
    material_mitglieder: [],
    sprechgruppen: [],
    verbindungen: [],
    aktueller_br_id: br,
  });

  function brBereit(detail: BrDetail = raum) {
    stelleBereit(brGeraet);
    const belegt: unknown[] = [];
    const status: unknown[] = [];
    const brListe = vi.fn();
    const raumAbruf = vi.fn();
    server.use(
      http.get('/api/incidents/7/staging-areas/4', () => {
        raumAbruf();
        return HttpResponse.json(detail);
      }),
      http.get('/api/incidents/7/staging-areas', () => {
        brListe();
        return HttpResponse.json([detail]);
      }),
      http.get('/api/incidents/7/units', () =>
        HttpResponse.json([einheit(30, 'LF Nord', null), einheit(31, 'RTW 1', 4)]),
      ),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/7/reports', () => HttpResponse.json([])),
      http.post('/api/incidents/7/staging-areas/4/occupancy', async ({ request }) => {
        belegt.push(await request.json());
        return HttpResponse.json({}, { status: 201 });
      }),
      http.post('/api/incidents/7/staging-areas/4/status', async ({ request }) => {
        status.push(await request.json());
        return HttpResponse.json({ ...detail, status: 'aktiv' });
      }),
    );
    return { belegt, status, brListe, raumAbruf };
  }

  it('Start am BR-Gerät: der eigene Raum, Navigation „Raum“, „Material“ und „Melden“', async () => {
    vi.useRealTimers();
    const { brListe } = brBereit();
    const router = renderApp('/geraet');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/br/4'));
    expect(await screen.findByRole('heading', { level: 1, name: /BR Sportplatz/ })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Raum', 'Material', 'Melden']);
    // Kein Umschalter zwischen Räumen, kein Auflösen, keine Brotkrumen in die Stabsoberfläche.
    expect(screen.queryByRole('button', { name: 'Auflösen' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
    expect(brListe).not.toHaveBeenCalled();
    // Kein gemerkter Raum (`geraet/AGENTS.md`, „Ein enger Stand auf der Platte“).
    expect(Object.keys(localStorage).filter((k) => k.includes('br'))).toEqual([]);
  });

  it('meldet eine freie Einheit an und eine bereitgestellte ab', async () => {
    vi.useRealTimers();
    const { belegt } = brBereit();
    renderApp('/geraet/7/br/4');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'LF Nord zuweisen' }));
    await waitFor(() => expect(belegt).toHaveLength(1));
    expect(belegt[0]).toEqual({ objekt_typ: 'einheit', objekt_id: 30, art: 'eintritt' });
    // „Austragen“ steht im Aktionsmenü der Zeile; „Abrufen“ gibt es am Gerät nicht (LLH-1085).
    expect(screen.queryByRole('button', { name: 'RTW 1 abrufen' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Weitere Aktionen zu RTW 1' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Austragen' }));
    await waitFor(() => expect(belegt).toHaveLength(2));
    expect(belegt[1]).toEqual({ objekt_typ: 'einheit', objekt_id: 31, art: 'austritt' });
  });

  it('nimmt einen geplanten Raum in Betrieb, ohne „Stornieren“ und „Bearbeiten“ anzubieten', async () => {
    vi.useRealTimers();
    const { status } = brBereit({ ...raum, status: 'geplant', einheiten: [] });
    renderApp('/geraet/7/br/4');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'In Betrieb nehmen' }));
    await waitFor(() => expect(status).toEqual([{ status: 'aktiv' }]));
    expect(screen.queryByRole('button', { name: 'Stornieren' })).toBeNull();
    // Raumdaten ändert die Einsatzleitung, nicht das Tablet (LFH-1147).
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
  });

  it('ein fremder Raum und die Patientenliste führen auf den eigenen Raum', async () => {
    brBereit();
    const router = renderApp('/geraet/7/br/9');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/br/4'));
    await act(() => router.navigate('/geraet/7/patienten'));
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/br/4'));
  });

  it('Meldung an die Einsatzleitung: Absender ist der Raum', async () => {
    vi.useRealTimers();
    brBereit();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/7/reports', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({ id: 41, lfd_nr: 5 }, { status: 201 });
      }),
    );
    renderApp('/geraet/7/meldungen');
    expect(await screen.findByRole('heading', { level: 1, name: 'Melden' })).toBeVisible();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Inhalt'), 'Raum voll');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      absender: 'BR Sportplatz · Tablet BR',
      empfaenger: 'Einsatzleitung',
      inhalt: 'Raum voll',
    });
  });

  it('umbenannter Raum: Kopf und Absender zeigen ohne Neuanmeldung den neuen Namen (LLH-1155)', async () => {
    vi.useRealTimers();
    const quellen: SendendeEventSource[] = [];
    vi.stubGlobal(
      'EventSource',
      class extends SendendeEventSource {
        constructor(url: string) {
          super(url);
          quellen.push(this);
        }
      },
    );
    const { raumAbruf } = brBereit();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/7/reports', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({ id: 41, lfd_nr: 5 }, { status: 201 });
      }),
    );
    renderApp('/geraet/7/meldungen');
    const kopf = await screen.findByRole('banner');
    expect(await within(kopf).findByText('BR Sportplatz')).toBeVisible();
    // Den alten Namen nennt schon die Sitzung (`/me`). Erst wenn der Raum einmal abgefragt ist,
    // kann der neue Name nur noch über das Ereignis kommen; sonst hinge der Weg an der Last, ob
    // der erste Abruf vor oder nach der Umbenennung läuft (LLH-1299).
    await waitFor(() => expect(raumAbruf).toHaveBeenCalled());

    // Die Einsatzleitung benennt den Raum um; die Sitzung (`/me`) nennt weiter den alten Namen.
    server.use(
      http.get('/api/incidents/7/staging-areas/4', () =>
        HttpResponse.json({ ...raum, bezeichnung: 'BR Festwiese' }),
      ),
    );
    await waitFor(() => expect(quellen.length).toBeGreaterThan(0));
    act(() => quellen[quellen.length - 1].sende('bereitstellungsraum', JSON.stringify({ id: 4 })));
    expect(await within(kopf).findByText('BR Festwiese')).toBeVisible();
    expect(within(kopf).queryByText('BR Sportplatz')).toBeNull();

    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Inhalt'), 'Raum voll');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({ absender: 'BR Festwiese · Tablet BR' });
  });

  it('das UHS-Tablet hat keine Meldungsseite', async () => {
    stelleBereit();
    const router = renderApp('/geraet/7/meldungen');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
  });
});

describe('Verpflegung — Portionen buchen und Fehlmenge melden (LFH-1044)', () => {
  const vGeraet = geraet({
    ansicht: 'verpflegung',
    uhs_id: null,
    stelle_id: null,
    stelle: null,
    bezeichnung: 'Ausgabe Deich',
  });
  /** Laufend um die echte Uhr: die Seite trennt „laufend“ von „vergangen“ nach der Uhrzeit. */
  const wire = (minuten: number) =>
    new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

  function verpflegungBereit(stellen: ReturnType<typeof stelle>[] = []) {
    stelleBereit(vGeraet);
    const nachforderungen = vi.fn();
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(
          freigabenFixture({
            nachforderungen: { zugriff: false },
            personal: { zugriff: false },
            etb: { zugriff: false },
          }),
        ),
      ),
      http.get('/api/incidents/7/catering', () =>
        HttpResponse.json({
          zeitfenster: [zeitfenster({ id: 1, einsatz_id: 7, von_at: wire(-30), bis_at: wire(60) })],
          stellen,
        }),
      ),
      http.get('/api/incidents/7/resource-requests', () => {
        nachforderungen();
        return HttpResponse.json([]);
      }),
      http.get('/api/incidents/7/reports', () => HttpResponse.json([])),
    );
    return { nachforderungen };
  }

  it('Start am Verpflegungsgerät: Zeitfenster, Navigation „Verpflegung“ und „Melden“, kein Planen', async () => {
    vi.useRealTimers();
    const { nachforderungen } = verpflegungBereit();
    const router = renderApp('/geraet');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/verpflegung'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Verpflegung' })).toBeVisible();
    expect(await screen.findByRole('article', { name: /Zeitfenster Mittag/ })).toBeVisible();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Verpflegung', 'Melden']);
    expect(screen.getByRole('link', { name: /^Ausgabe öffnen zu Mittag/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Ausgabe nachtragen zu Mittag/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Zeitfenster anlegen' })).toBeNull();
    // Kein Tag aus der Vorlage am Gerät (LLH-1058), auch nicht gesperrt.
    expect(screen.queryByRole('link', { name: /Tag aus Vorlage/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Tag aus Vorlage|^Weitere/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Bedarf bearbeiten/ })).toBeNull();
    // Kein Dreipunkt-Menü, in dem Planen stecken könnte.
    expect(screen.queryByRole('button', { name: /^Aktionen zu/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
    expect(nachforderungen).not.toHaveBeenCalled();
  });

  it('sieht die Stellen ohne Aktionen und ohne „Stelle anlegen“ (LLH-1040)', async () => {
    vi.useRealTimers();
    verpflegungBereit([
      stelle({ id: 21, bezeichnung: 'Feldküche BR Sportplatz' }),
      stelle({ id: 23, bezeichnung: 'Zuführung Deich', art: 'zufuehrung', status: 'geplant' }),
    ]);
    renderApp('/geraet/7/verpflegung');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Stellen (2)' }));
    expect(await screen.findByRole('article', { name: 'Stelle Zuführung Deich' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Stelle anlegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Stelle/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /zu Stelle/ })).toBeNull();
  });

  it('„Fehlmenge melden“ füllt die Meldung an die Einsatzleitung vor, Absender ist das Gerät', async () => {
    vi.useRealTimers();
    verpflegungBereit();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/7/reports', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({ id: 41, lfd_nr: 5 }, { status: 201 });
      }),
    );
    const router = renderApp('/geraet/7/verpflegung');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Fehlmenge melden zu Mittag/ }));
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/meldungen'));
    const inhalt = await screen.findByLabelText<HTMLTextAreaElement>('Inhalt');
    await waitFor(() =>
      expect(inhalt.value).toMatch(
        /^Fehlmenge Verpflegung ‚Mittag‘ .+: 20 EP \(Bedarf 250, ausgegeben 230\)\.$/,
      ),
    );
    // Aus der Adresse geräumt: ein Neuladen füllt nicht erneut.
    expect(pfad(router)).toBe('/geraet/7/meldungen');
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toMatchObject({
      absender: 'Verpflegung · Ausgabe Deich',
      empfaenger: 'Einsatzleitung',
    });
    expect((gesendet[0] as { inhalt: string }).inhalt).toMatch(/^Fehlmenge Verpflegung ‚Mittag‘/);
    // Nach dem Senden steht die Maske leer da, nicht wieder vorbelegt.
    await waitFor(() => expect(screen.getByLabelText('Inhalt')).toHaveValue(''));
  });

  it('„Ausgabe öffnen“ führt auf die Unterseite; Navigation bleibt „Verpflegung“ und „Melden“, „Verpflegung“ aktiv (LLH-1032)', async () => {
    vi.useRealTimers();
    verpflegungBereit();
    const router = renderApp('/geraet/7/verpflegung');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: /^Ausgabe öffnen zu Mittag/ }));
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/verpflegung/1/ausgabe'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mittag' })).toBeVisible();
    expect(screen.getByRole('button', { name: '+1' })).toBeEnabled();
    const nav = screen.getByRole('navigation', { name: 'Gerätenavigation' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Verpflegung', 'Melden']);
    expect(within(nav).getByRole('link', { name: 'Verpflegung' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Kein Ortspfad am Gerät; zurück führt das Navigationsziel.
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
  });

  describe('an einer Verpflegungsstelle (LLH-1048 Teil II)', () => {
    const anKueche = geraet({
      ansicht: 'verpflegung',
      uhs_id: null,
      stelle_id: 21,
      stelle: 'Feldküche BR Sportplatz',
      bezeichnung: 'Tresen',
    });

    it('der Kopf nennt die Stelle; eine Umbenennung kommt ohne Neuanmeldung an', async () => {
      vi.useRealTimers();
      const quellen: SendendeEventSource[] = [];
      vi.stubGlobal(
        'EventSource',
        class extends SendendeEventSource {
          constructor(url: string) {
            super(url);
            quellen.push(this);
          }
        },
      );
      verpflegungBereit([stelle({ id: 21, bezeichnung: 'Feldküche BR Sportplatz' })]);
      server.use(
        meHandler({
          ...benutzerFixture({ id: 50, anzeigename: 'Feldküche BR Sportplatz · Tresen' }),
          geraet: anKueche,
        }),
      );
      renderApp('/geraet/7/verpflegung');
      const kopf = await screen.findByRole('banner');
      expect(await within(kopf).findByText('Feldküche BR Sportplatz')).toBeVisible();
      expect(within(kopf).queryByText('Verpflegung')).toBeNull();

      // Die Einsatzleitung benennt die Stelle um; `/me` nennt weiter den alten Namen.
      server.use(
        http.get('/api/incidents/7/catering', () =>
          HttpResponse.json({
            zeitfenster: [],
            stellen: [stelle({ id: 21, bezeichnung: 'Feldküche Festwiese' })],
          }),
        ),
      );
      await waitFor(() => expect(quellen.length).toBeGreaterThan(0));
      act(() =>
        quellen[quellen.length - 1].sende('verpflegung', JSON.stringify({ einsatz_id: 7 })),
      );
      expect(await within(kopf).findByText('Feldküche Festwiese')).toBeVisible();
      expect(within(kopf).queryByText('Feldküche BR Sportplatz')).toBeNull();
    });
  });

  it('eine andere Ansicht landet von der Ausgabeansicht auf ihrer Startseite', async () => {
    stelleBereit();
    const router = renderApp('/geraet/7/verpflegung/1/ausgabe');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/patienten'));
  });

  it('eine fremde Seite führt auf die Verpflegung', async () => {
    verpflegungBereit();
    const router = renderApp('/geraet/7/patienten');
    await waitFor(() => expect(pfad(router)).toBe('/geraet/7/verpflegung'));
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  it('Patientenliste ohne Stand: Ladefehler statt „Noch keine Patienten“', async () => {
    stelleBereit();
    setzeOnline(false);
    renderApp('/geraet/7/patienten');
    expect(await screen.findByText('Patienten konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Patienten in dieser Unfallhilfsstelle')).toBeNull();
  });

  it('Bereich „UHS“ ohne Stand: „UHS konnte nicht geladen werden“ statt endlosem Laden', async () => {
    stelleBereit(geraet({ ansicht: 'uhs-laptop', bezeichnung: 'Laptop 1' }));
    setzeOnline(false);
    renderApp('/geraet/7/stelle');
    expect(await screen.findByText('UHS konnte nicht geladen werden')).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).toBeNull();
  });
});

describe('ohne Netz: der Einsatz ist nicht geladen, nicht „nicht gefunden“ (LLH-2376)', () => {
  // Die Gerätehülle fängt eine angehaltene Einsatz-Abfrage nicht ab wie `EinsatzLayout`: die
  // geteilten Seiten sagen es selbst.
  const brGeraet = geraet({
    ansicht: 'bereitstellungsraum',
    uhs_id: null,
    stelle_id: 4,
    stelle: 'BR Sportplatz',
    bezeichnung: 'Tablet BR',
  });
  const vGeraet = geraet({
    ansicht: 'verpflegung',
    uhs_id: null,
    stelle_id: null,
    stelle: null,
    bezeichnung: 'Ausgabe Deich',
  });
  it.each([
    ['Patientenansicht', geraet(), '/geraet/7/patienten/10'],
    ['Aufnahme', geraet(), '/geraet/7/aufnahme'],
    ['Grundriss', geraet({ ansicht: 'uhs-laptop' }), '/geraet/7/uhs/2'],
    ['Bereitstellungsraum', brGeraet, '/geraet/7/br/4'],
    ['Verpflegung', vGeraet, '/geraet/7/verpflegung'],
  ])('%s', async (_name, g, route) => {
    stelleBereit(g);
    setzeOnline(false);
    renderApp(route);
    expect(await screen.findByText('Einsatz konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Einsatz nicht gefunden oder kein Zugriff')).toBeNull();
  });
});

describe('Bausteine', () => {
  it('kopplungRestText: ganze Stunden ab einer Stunde, darunter Minuten (LLH-1734)', () => {
    // Abgerundet, lieber früher gewarnt; die letzte Minute heißt „1 min“, nicht „0 min“.
    expect(kopplungRestText('2026-10-04 15:40:00', JETZT)).toEqual({
      kurz: 'noch 5 h',
      lang: 'noch 5 Stunden',
    });
    // Über einen Tag weiter ganze Stunden (LLH-1750, D7), keine Tage.
    expect(kopplungRestText('2026-10-07 09:30:00', JETZT)).toEqual({
      kurz: 'noch 71 h',
      lang: 'noch 71 Stunden',
    });
    expect(kopplungRestText('2026-10-04 11:00:00', JETZT)).toEqual({
      kurz: 'noch 1 h',
      lang: 'noch 1 Stunde',
    });
    expect(kopplungRestText('2026-10-04 10:40:00', JETZT)).toEqual({
      kurz: 'noch 40 min',
      lang: 'noch 40 Minuten',
    });
    // Knapp unter einer Stunde nicht „noch 60 min“ (Review LLH-1734): nach „1 h“ folgt „59 min“.
    expect(kopplungRestText('2026-10-04 10:59:30', JETZT)).toEqual({
      kurz: 'noch 59 min',
      lang: 'noch 59 Minuten',
    });
    expect(kopplungRestText('2026-10-04 10:00:30', JETZT)).toEqual({
      kurz: 'noch 1 min',
      lang: 'noch 1 Minute',
    });
    expect(kopplungRestText('2026-10-04 09:59:00', JETZT)).toEqual({
      kurz: 'endet',
      lang: 'endet jetzt',
    });
  });

  it('kopplungEndetBald: unter einer Stunde bald, ab einer Stunde nicht', () => {
    expect(kopplungEndetBald('2026-10-04 10:59:00', JETZT)).toBe(true);
    expect(kopplungEndetBald('2026-10-04 11:00:00', JETZT)).toBe(false);
  });

  it('ortInDerUhs: Wartebereich, Platz und nach dem Austritt der Verbleib', () => {
    expect(ortInDerUhs(wartend, uhs)).toBe('Wartebereich');
    expect(ortInDerUhs({ ...wartend, aktueller_platz_id: 30 }, uhs)).toBe('Liege 1');
    expect(ortInDerUhs(ausgetreten, uhs)).toBe('KH Mitte');
  });
});

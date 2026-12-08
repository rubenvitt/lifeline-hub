import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import BetreuungsstelleDetailPage from './BetreuungsstelleDetailPage';
import { AuthProvider } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import type { BetreuungUebersicht, Betreuungsstelle, Person } from '../api/types';
import { queueLeerenFuerTests } from '../offline/queue';
import { meHandler, server } from '../test/server';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { setzeOnline } from '../test/utils';
import { waehleMenueEintrag } from '../test/menue';
import { waehle } from '../test/auswahlListe';
import { erwarteNichtGefunden } from '../test/nichtGefunden';
import {
  BETREUUNG_STELLE_BEZEICHNUNG_MAX,
  BETREUUNG_STELLE_NOTIZ_MAX,
  BETREUUNG_STELLE_STANDORT_MAX,
} from '../api/eingabegrenzen';
import { rechteFuer } from '../test/rechte';

const einsatz = vi.hoisted(() => ({
  wert: {
    id: 1,
    bezeichnung: 'Hochwasser',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    // Erst beim Zugriff: `vi.hoisted` läuft vor den Importen.
    get meine_rechte() {
      return rechteFuer('einsatzleitung');
    },
  },
}));
const freigaben = vi.hoisted(() => ({ wert: undefined as unknown }));
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(() => Promise.resolve(einsatz.wert)),
  ladeModulFreigaben: vi.fn(() => Promise.resolve(freigaben.wert)),
}));
vi.mock('../api/einsatzabschnitte', () => ({
  listeAbschnitte: vi.fn().mockResolvedValue([{ id: 3, name: 'Deichwache Nord' }]),
}));

const api = vi.hoisted(() => ({
  ladeBetreuung: vi.fn(),
  legeStelleAn: vi.fn(),
  aendereStelle: vi.fn(),
  storniereStelle: vi.fn(),
  meldeBelegung: vi.fn(),
  nimmBelegungZurueck: vi.fn(),
  ladeBelegungKopfzahl: vi.fn(),
  ladeBelegungVerlauf: vi.fn(),
  loadBetreuungsstelleStand: vi.fn(),
}));
vi.mock('../api/betreuung', () => api);

// MapLibre läuft in jsdom nicht; der Ausschnitt hat eigene Tests (`anzeige/Kartenausschnitt.test.tsx`).
vi.mock('../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: ({
    punkt,
    etikett,
  }: {
    punkt: { lat: number; lon: number } | null;
    etikett: string;
  }) => (
    <div role="group" aria-label={`Karte: ${etikett}`}>
      {punkt && `${punkt.lat},${punkt.lon}`}
    </div>
  ),
}));

const stelle = (over: Partial<Betreuungsstelle> & { id: number }): Betreuungsstelle => ({
  einsatz_id: 1,
  belegungsart: 'gezaehlt',
  bezeichnung: `Stelle ${over.id}`,
  art: 'notunterkunft',
  status: 'in_betrieb',
  angelegt_at: '2026-09-23 08:00:00',
  ...over,
});

const TURNHALLE = stelle({
  id: 8,
  bezeichnung: 'Turnhalle Ost',
  kapazitaet_personen: 150,
  standort: 'Am Sportplatz 3',
  leitung: 'Frau Schulz',
  kontaktweg: '0171 2345678',
  belegung: { id: 30, belegt: 89, zeitpunkt_at: '2026-09-23 10:00:00' },
});
const STADION = stelle({
  id: 9,
  bezeichnung: 'Weserstadion',
  art: 'anlaufstelle',
  kapazitaet_personen: 150,
  belegung: { id: 31, belegt: 140, zeitpunkt_at: '2026-09-23 10:00:00' },
});

const MIT_DATEN: BetreuungUebersicht = {
  stellen: [TURNHALLE, STADION],
  namentlich: [{ stelle_id: 8, anzahl: 1 }],
};

const BEWOHNER = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 7,
  status: 'betroffen',
  name: 'Muster',
  vorname: 'Max',
  erfasst_at: '2026-09-23 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-09-23 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  aktuelle_sichtung: null,
  aktuelle_uhs_id: null,
  aktueller_platz_id: null,
  aktuelle_verbleib_art: 'notunterkunft',
  aktueller_verbleib: 'Notunterkunft',
  aktuelle_verbleib_betreuungsstelle_id: 8,
} as unknown as Person;

let personenAnfragen: URL[];

function renderPage(pfad = '/einsaetze/1/betreuung/8') {
  server.use(
    meHandler(benutzerFixture({ id: 1, anzeigename: 'Leitung' })),
    http.get('/api/incidents/1/persons', ({ request }) => {
      personenAnfragen.push(new URL(request.url));
      return HttpResponse.json([BEWOHNER]);
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/einsaetze/:id/betreuung/:stelleId', element: <BetreuungsstelleDetailPage /> },
      { path: '/einsaetze/:id/betreuung', element: <Sonde name="uebersicht" /> },
      { path: '/einsaetze/:id/lagekarte', element: <Sonde name="lagekarte" /> },
      { path: '/einsaetze/:id/verpflegung', element: <Sonde name="verpflegung" /> },
      { path: '/einsaetze/:id/personen/:pid', element: <Sonde name="person" /> },
      { path: '/einsaetze/:id/nachforderungen', element: <Sonde name="nachforderungen" /> },
    ],
    { initialEntries: [pfad] },
  );
  const ergebnis = render(
    <QueryClientProvider client={client}>
      <AntApp>
        <AuthProvider>
          {/* Datenrouter: der Verlassen-Schutz braucht `useBlocker`. */}
          <RouterProvider router={router} />
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
  return { ...ergebnis, client, router };
}

/** Ziel eines Sprungs: zeigt die angesteuerte Adresse. */
function Sonde({ name }: { name: string }) {
  const ort = useLocation();
  return <div data-testid={`ziel-${name}`}>{ort.pathname + ort.search}</div>;
}

/** Das geöffnete Menü — antd lässt die Portale geschlossener Dropdowns im Baum stehen. */
async function offenesMenue() {
  return waitFor(() => {
    const m = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement | null;
    expect(m).not.toBeNull();
    return m!;
  });
}

async function dialogMit(titel: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(titel, { selector: '.ant-modal-title' })).toBeInTheDocument();
  return dialog;
}

const kopf = () => screen.getByRole('heading', { level: 1 });

describe('BetreuungsstelleDetailPage (LLH-1044)', () => {
  beforeEach(() => {
    personenAnfragen = [];
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    freigaben.wert = undefined;
    api.ladeBetreuung.mockResolvedValue(MIT_DATEN);
    api.ladeBelegungVerlauf.mockResolvedValue([]);
  });
  afterEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
  });

  it('Kopf: Bezeichnung, Art und Status; „Belegung melden“ als einzige Primäraktion, Status als Handlung', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: /Betreuungsstelle Turnhalle Ost/ }),
    ).toBeInTheDocument();
    expect(within(kopf()).getByText('Notunterkunft')).toBeInTheDocument();
    expect(within(kopf()).getByText('in Betrieb')).toBeInTheDocument();
    const primaer = document.querySelectorAll('.ant-btn-primary');
    expect(primaer).toHaveLength(1);
    expect(primaer[0]).toHaveAccessibleName('Belegung melden');
    expect(screen.getByRole('button', { name: 'Schließen' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Betreuung' })).toHaveAttribute(
      'href',
      '/einsaetze/1/betreuung',
    );
  });

  it('Belegung in Zahlen: Belegt, Kapazität, Frei, davon namentlich — Frei nie negativ', async () => {
    api.ladeBetreuung.mockResolvedValue({
      ...MIT_DATEN,
      stellen: [{ ...TURNHALLE, belegung: { id: 30, belegt: 170, zeitpunkt_at: 'x' } }, STADION],
    });
    renderPage();
    const band = await screen.findByRole('group', { name: 'Belegung in Zahlen' });
    expect(band).toHaveTextContent('Belegt170überbelegt');
    expect(band).toHaveTextContent('Kapazität150');
    expect(band).toHaveTextContent('Frei0');
    expect(band).toHaveTextContent('Davon namentlich1');
  });

  it('Stammdaten im Datenraster, Leitung und Kontakt sichtbar; Koordinate fehlt benannt', async () => {
    renderPage();
    await screen.findByText('Frau Schulz');
    const raster = document.querySelector<HTMLElement>('dl[aria-label="Stammdaten der Stelle"]')!;
    expect(raster).toHaveTextContent('Frau Schulz');
    expect(raster).toHaveTextContent('0171 2345678');
    expect(raster).toHaveTextContent('Am Sportplatz 3');
    expect(raster).toHaveTextContent('nicht verortet');
  });

  it('Bearbeiten in der Ansicht: PATCH nur mit den Änderungen, geleerte Leitung als null', async () => {
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, kapazitaet_personen: 200 });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const kapazitaet = await screen.findByLabelText('Kapazität (Personen)');
    expect(kapazitaet).toHaveValue('150');
    await userEvent.clear(kapazitaet);
    await userEvent.type(kapazitaet, '200');
    await userEvent.clear(screen.getByLabelText('Leitung'));
    // Kopf-Handlungen ruhen während der Sitzung; die Leiste trägt Speichern und Abbrechen.
    expect(screen.queryByRole('button', { name: 'Belegung melden' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(
        1,
        8,
        { kapazitaet_personen: 200, leitung: null },
        // Feld-CAS (LLH-1945): je geänderte Angabe ihr Wert beim Öffnen.
        { kapazitaet_personen: 150, leitung: 'Frau Schulz' },
      ),
    );
    expect(
      await screen.findByText('Betreuungsstelle Turnhalle Ost gespeichert'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText(/^Kapazität \(Personen\)/)).toBeNull());
  });

  // Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
  // Änderung“): hat ein anderer eine der geänderten Angaben inzwischen geändert, fragt die Seite;
  // „Meine Änderung übernehmen“ schreibt ohne Altwert, „Verwerfen und neu laden“ schreibt nichts.
  it('Kapazität aus altem Stand: Rückfrage „Zwischenzeitlich geändert“, übernehmen ohne Altwert', async () => {
    api.aendereStelle
      .mockRejectedValueOnce(new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.'))
      .mockResolvedValueOnce({ ...TURNHALLE, kapazitaet_personen: 200 });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    // Inzwischen hat ein anderer Arbeitsplatz die Kapazität auf 180 gesetzt.
    api.ladeBetreuung.mockResolvedValue({
      ...MIT_DATEN,
      stellen: [{ ...TURNHALLE, kapazitaet_personen: 180 }, STADION],
    });
    const kapazitaet = await screen.findByLabelText('Kapazität (Personen)');
    await userEvent.clear(kapazitaet);
    await userEvent.type(kapazitaet, '200');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    expect(dialog).toHaveTextContent(/Kapazität inzwischen: „180“/);
    // Solange die Rückfrage klärt, steht kein Grund am Formular.
    expect(screen.queryByText('Betreuungsstelle konnte nicht gespeichert werden')).toBeNull();
    expect(api.aendereStelle).toHaveBeenNthCalledWith(
      1,
      1,
      8,
      { kapazitaet_personen: 200 },
      { kapazitaet_personen: 150 },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(api.aendereStelle).toHaveBeenCalledTimes(2));
    expect(api.aendereStelle).toHaveBeenNthCalledWith(
      2,
      1,
      8,
      { kapazitaet_personen: 200 },
      undefined,
    );
    expect(
      await screen.findByText('Betreuungsstelle Turnhalle Ost gespeichert'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText(/^Kapazität \(Personen\)/)).toBeNull());
  });

  it('Leitung aus altem Stand: „Verwerfen und neu laden“ schreibt nichts und zeigt den frischen Stand', async () => {
    api.aendereStelle.mockRejectedValue(
      new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.'),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    api.ladeBetreuung.mockResolvedValue({
      ...MIT_DATEN,
      stellen: [{ ...TURNHALLE, leitung: 'Herr Meyer' }, STADION],
    });
    const leitung = await screen.findByLabelText('Leitung');
    await userEvent.clear(leitung);
    await userEvent.type(leitung, 'Frau Kern');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Leitung inzwischen: „Herr Meyer“/);
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    // Die Sitzung endet ohne Meldung, die Ansicht zeigt den frischen Stand; kein zweiter PATCH.
    expect(await screen.findByText('Herr Meyer')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Leitung/)).toBeNull();
    expect(screen.queryByText('Betreuungsstelle Turnhalle Ost gespeichert')).toBeNull();
    expect(screen.queryByText('Betreuungsstelle konnte nicht gespeichert werden')).toBeNull();
    expect(api.aendereStelle).toHaveBeenCalledTimes(1);
  });

  it('409 ohne fremde Änderung an der Angabe: kein Dialog, der Grund steht am Formular', async () => {
    api.aendereStelle.mockRejectedValue(new ApiError(409, 'Einsatz ist abgeschlossen'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    await userEvent.type(await screen.findByLabelText('Notiz'), 'Eingang Süd');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Betreuungsstelle konnte nicht gespeichert werden'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Die Sitzung bleibt offen.
    expect(screen.getByLabelText(/^Notiz/)).toHaveValue('Eingang Süd');
  });

  it('LLH-1582: Bezeichnung, Standort und Notiz über der Grenze stehen am Feld und senden nicht', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const felder = [
      ['Bezeichnung', BETREUUNG_STELLE_BEZEICHNUNG_MAX, '200'],
      ['Standort', BETREUUNG_STELLE_STANDORT_MAX, '500'],
      ['Notiz', BETREUUNG_STELLE_NOTIZ_MAX, '2.000'],
    ] as const;
    for (const [label, max] of felder) {
      const feld = await screen.findByLabelText(label);
      await userEvent.clear(feld);
      await userEvent.click(feld);
      await userEvent.paste('x'.repeat(max + 1));
    }
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    for (const [label, , grenze] of felder) {
      expect(
        await screen.findByText(`${label} darf höchstens ${grenze} Zeichen lang sein`),
      ).toBeInTheDocument();
    }
    expect(api.aendereStelle).not.toHaveBeenCalled();
  });

  /** Standort über das Ortsfeld (LLH-1121, design.md D3/D6). */
  it('Bearbeiten: ein gewählter Standort verortet die Stelle, Text und Paar gehen hinaus', async () => {
    server.use(
      http.get('/api/incidents/1/place-search', () =>
        HttpResponse.json({
          zustand: 'ok',
          treffer: [
            {
              name: 'Am Sportplatz 5, 12345 Musterstadt',
              kurz: 'Am Sportplatz 5',
              lat: 52.3,
              lon: 9.7,
            },
          ],
        }),
      ),
      http.get('/api/incidents/1/place-preview', () =>
        HttpResponse.json({ ortsname: null, peilung: null }),
      ),
    );
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, standort: 'Am Sportplatz 5' });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const standort = await screen.findByLabelText('Standort');
    expect(standort).toHaveValue('Am Sportplatz 3');
    await userEvent.clear(standort);
    await userEvent.type(standort, 'Am Sportplatz 5{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: /Am Sportplatz 5,/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(
        1,
        8,
        { standort: 'Am Sportplatz 5', lat: 52.3, lon: 9.7 },
        // Die Koordinate ist ein Paar: beide Altwerte, auch wenn sie leer waren.
        { standort: 'Am Sportplatz 3', lat: null, lon: null },
      ),
    );
  });

  it('Bearbeiten: eine Textkorrektur am verorteten Standort behält den Punkt', async () => {
    server.use(
      http.get('/api/incidents/1/place-preview', () =>
        HttpResponse.json({ ortsname: null, peilung: null }),
      ),
    );
    api.ladeBetreuung.mockResolvedValue({
      ...MIT_DATEN,
      stellen: [{ ...TURNHALLE, lat: 52.1, lon: 8.6 }, STADION],
    });
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, standort: 'Am Sportplatz 3a' });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const standort = await screen.findByLabelText('Standort');
    expect(screen.getByRole('group', { name: 'Karte: Standort' })).toHaveTextContent('52.1,8.6');
    await userEvent.type(standort, 'a');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(
        1,
        8,
        { standort: 'Am Sportplatz 3a' },
        { standort: 'Am Sportplatz 3' },
      ),
    );
  });

  it('Bearbeiten: Prüffehler stehen am Feld, nichts wird gesendet', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    await userEvent.clear(await screen.findByLabelText('Bezeichnung'));
    const leitung = screen.getByLabelText('Leitung');
    await userEvent.clear(leitung);
    await userEvent.click(leitung);
    await userEvent.paste('x'.repeat(201));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Bezeichnung fehlt')).toBeInTheDocument();
    expect(
      await screen.findByText('Leitung darf höchstens 200 Zeichen lang sein'),
    ).toBeInTheDocument();
    expect(api.aendereStelle).not.toHaveBeenCalled();
  });

  it('Bearbeiten ohne Änderung oder mit Abbrechen sendet nichts; neu geöffnet stehen die Werte der Stelle', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    await userEvent.clear(await screen.findByLabelText('Leitung'));
    await userEvent.type(screen.getByLabelText(/^Leitung/), 'Herr Ott');
    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByLabelText(/^Leitung/)).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    const leitung = await screen.findByLabelText('Leitung');
    expect(leitung).toHaveValue('Frau Schulz');
    // Ohne Änderung ist „Speichern“ gesperrt; Enter schließt die Bearbeitung (LLH-1829).
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await userEvent.type(leitung, '{Enter}');
    await waitFor(() => expect(screen.queryByLabelText(/^Leitung/)).toBeNull());
    expect(api.aendereStelle).not.toHaveBeenCalled();
  });

  it('Schließen einer belegten Stelle: erst die Leermeldung an DIESE Stelle, dann der Status — ohne Rückweg auf die 0', async () => {
    api.meldeBelegung.mockResolvedValue({
      meldung_id: 92,
      stelle: { ...TURNHALLE, belegung: { id: 92, belegt: 0, zeitpunkt_at: 'x' } },
    });
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'geschlossen' });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Schließen' }));
    const dialog = await dialogMit('Betreuungsstelle Turnhalle Ost schließen');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Belegung 0 melden/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stelle schließen' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(1, 8, { status: 'geschlossen' }),
    );
    expect(api.meldeBelegung).toHaveBeenCalledWith(1, 8, { belegt: 0 });
    expect(api.meldeBelegung.mock.invocationCallOrder[0]).toBeLessThan(
      api.aendereStelle.mock.invocationCallOrder[0],
    );
    expect(
      await screen.findByText('Betreuungsstelle Turnhalle Ost: geschlossen'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rückgängig/ })).toBeNull();
  });

  it('eine leere Stelle schließen bietet „Rückgängig“, das sie wieder in Betrieb setzt (LLH-1722)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [{ ...TURNHALLE, belegung: { id: 30, belegt: 0, zeitpunkt_at: 'x' } }],
    });
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'geschlossen' });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Schließen' }));
    const hinweis = (
      await screen.findByText('Betreuungsstelle Turnhalle Ost: geschlossen')
    ).closest('.ant-message-notice') as HTMLElement;
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'in_betrieb' });
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenLastCalledWith(1, 8, { status: 'in_betrieb' }),
    );
  });

  it('„Rückgängig“ nach „Stattdessen schließen“ stellt den Status davor her, nicht „in Betrieb“', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [
        {
          ...TURNHALLE,
          status: 'vorbereitet',
          belegung: { id: 30, belegt: 0, zeitpunkt_at: 'x' },
        },
      ],
    });
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'geschlossen' });
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Weitere Aktionen zu Stelle Turnhalle Ost' }),
      /Stornieren/,
    );
    const dialog = await dialogMit('Betreuungsstelle Turnhalle Ost stornieren?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stattdessen schließen' }));
    const hinweis = (
      await screen.findByText('Betreuungsstelle Turnhalle Ost: geschlossen')
    ).closest('.ant-message-notice') as HTMLElement;
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'vorbereitet' });
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenLastCalledWith(1, 8, { status: 'vorbereitet' }),
    );
  });

  it('eine leere Stelle schließt ohne Rückfrage; „In Betrieb nehmen“ und „Wieder öffnen“ ebenso', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [{ ...TURNHALLE, belegung: { id: 30, belegt: 0, zeitpunkt_at: 'x' } }],
    });
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, status: 'geschlossen' });
    const { unmount } = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Schließen' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(1, 8, { status: 'geschlossen' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();

    api.ladeBetreuung.mockResolvedValue({ stellen: [{ ...TURNHALLE, status: 'vorbereitet' }] });
    const zweite = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'In Betrieb nehmen' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenLastCalledWith(1, 8, { status: 'in_betrieb' }),
    );
    zweite.unmount();

    api.ladeBetreuung.mockResolvedValue({
      stellen: [{ ...TURNHALLE, status: 'geschlossen', belegung: undefined }],
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Wieder öffnen' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenLastCalledWith(1, 8, { status: 'in_betrieb' }),
    );
  });

  it('an einer geschlossenen Stelle ist „Belegung melden“ gesperrt, der Grund steht daneben', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [{ ...TURNHALLE, status: 'geschlossen', belegung: undefined }],
    });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Belegung melden' })).toBeDisabled();
    expect(screen.getByText('Stelle geschlossen')).toBeVisible();
  });

  it('LLH-1612: an einer namentlich geführten Stelle ist „Belegung melden“ gesperrt, der Grund steht daneben', async () => {
    api.ladeBetreuung.mockResolvedValue({
      ...MIT_DATEN,
      stellen: [{ ...TURNHALLE, belegungsart: 'namentlich' }, STADION],
    });
    api.ladeBelegungVerlauf.mockResolvedValue([
      {
        id: 30,
        belegt: 89,
        quelle: 'meldung',
        zeitpunkt_at: '2026-09-23 10:00:00',
        erfasst_at: '2026-09-23 10:00:00',
        erfasst_von: 'Leitung',
        aktuell: true,
      },
    ]);
    renderPage();
    const knopf = await screen.findByRole('button', { name: 'Belegung melden' });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription('Belegung kommt aus der Registrierung');
    expect(screen.getByText('Belegung kommt aus der Registrierung')).toBeVisible();
    // Auch eine Handmeldung von früher nimmt der Server an der namentlichen Stelle nicht zurück.
    expect(await screen.findByText('Namentlich geführt: Zurücknehmen gesperrt')).toBeVisible();
    expect(screen.queryByRole('button', { name: /zurücknehmen$/ })).toBeNull();
    // Die Stammdaten nennen die Art.
    expect(screen.getByText('namentlich geführt', { selector: 'dd *, dd' })).toBeInTheDocument();
  });

  it('LLH-1612: die Belegungsart wird in den Stammdaten bearbeitet, nur sie geht hinaus', async () => {
    api.aendereStelle.mockResolvedValue({ ...TURNHALLE, belegungsart: 'namentlich' });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    await waehle('Belegungsart', 'namentlich geführt');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(api.aendereStelle).toHaveBeenCalledWith(
        1,
        8,
        { belegungsart: 'namentlich' },
        { belegungsart: 'gezaehlt' },
      ),
    );
  });

  it('LLH-1612: Abschnitt „Registrierung“ mit Liste der Stelle; „Registrieren“ öffnet die Maske', async () => {
    server.use(
      http.get('/api/incidents/1/care/positions/8/registrations', () =>
        HttpResponse.json({
          stelle_id: 8,
          haushalte: [
            {
              id: 3,
              nummer: 1,
              bezugsperson_name: 'Weber, Anna',
              personen: [
                {
                  id: 21,
                  registrier_nr: 12,
                  name: 'Weber',
                  vorname: 'Anna',
                  kostform: 'vegetarisch',
                  erfasst_at: '2026-09-23 09:00:00',
                },
              ],
            },
          ],
          ohne_haushalt: [],
        }),
      ),
    );
    renderPage();
    expect(
      await screen.findByRole('button', { name: /H-1 · Weber, Anna · 1 Person/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Kostformen' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Registrieren' }));
    expect(
      await screen.findByRole('dialog', { name: /Registrieren · Turnhalle Ost/ }),
    ).toBeInTheDocument();
  });

  // Registrieren und Abmelden legen Personen an oder ändern sie: der Server fordert dazu das
  // Schreibrecht in Personen (LLH-2282). Die Beispielrolle „Betreuungsstelle“ schreibt Betreuung
  // und Verpflegung, aber nicht Personen.
  it('eigene Rolle „Betreuungsstelle“ ohne Schreibrecht in Personen: Registrieren gesperrt mit Grund (LLH-2282)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: ['module:betreuung:write', 'module:verpflegung:write'],
    };
    server.use(
      http.get('/api/incidents/1/care/positions/8/registrations', () =>
        HttpResponse.json({
          stelle_id: 8,
          haushalte: [
            {
              id: 3,
              nummer: 1,
              bezugsperson_name: 'Weber, Anna',
              personen: [
                {
                  id: 21,
                  registrier_nr: 12,
                  name: 'Weber',
                  vorname: 'Anna',
                  kostform: 'vegetarisch',
                  erfasst_at: '2026-09-23 09:00:00',
                },
              ],
            },
          ],
          ohne_haushalt: [],
        }),
      ),
    );
    renderPage();
    const haushalt = await screen.findByRole('button', { name: /H-1 · Weber, Anna · 1 Person/ });
    // Belegung melden bleibt: sie gehört der Betreuung.
    expect(screen.getByRole('button', { name: 'Belegung melden' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Registrieren' })).toBeDisabled();
    expect(screen.getByText('ohne Schreibrecht in Betroffene')).toBeInTheDocument();
    await userEvent.click(haushalt);
    expect(screen.queryByRole('button', { name: /abmelden/ })).toBeNull();
  });

  it('LLH-1612: ohne Personenrecht steht statt der Registrierung ein Grund, „Registrieren“ fehlt', async () => {
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, STADION] });
    renderPage();
    expect(await screen.findByText('Registrierung · Keine Berechtigung')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrieren' })).toBeNull();
  });

  it('Belegung melden: Dialog, Meldung an DIESE Stelle, Rückgängig im Toast', async () => {
    api.meldeBelegung.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
    api.nimmBelegungZurueck.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Belegung melden' }));
    const dialog = await dialogMit('Belegung melden: Turnhalle Ost');
    await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
    await waitFor(() => expect(api.meldeBelegung).toHaveBeenCalledTimes(1));
    expect(api.meldeBelegung.mock.calls[0].slice(0, 2)).toEqual([1, 8]);
    expect(api.meldeBelegung.mock.calls[0][2]).toMatchObject({ belegt: 95 });
    await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
    await waitFor(() => expect(api.nimmBelegungZurueck).toHaveBeenCalledWith(1, 91));
  });

  it('Betroffene hier: Serverfilter auf die Stelle, Sprung in die Person', async () => {
    renderPage();
    expect(await screen.findByText('R-007')).toBeInTheDocument();
    expect(personenAnfragen).toHaveLength(1);
    expect(personenAnfragen[0].searchParams.get('betreuungsstelle_id')).toBe('8');
    await userEvent.click(screen.getByText('R-007'));
    expect(await screen.findByTestId('ziel-person')).toHaveTextContent('/einsaetze/1/personen/10');
  });

  it('ohne Personenrecht: kein Paneel, keine Abfrage, der Grund steht als Zeile', async () => {
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, STADION] });
    renderPage();
    expect(await screen.findByText('Betroffene hier · Keine Berechtigung')).toBeInTheDocument();
    expect(screen.queryByText('Davon namentlich')).toBeNull();
    expect(personenAnfragen).toHaveLength(0);
  });

  it('Bedarf (LLH-1082): offene Nachforderungen der Stelle, „Bedarf anfordern“ führt in die Erfassung mit Bezug', async () => {
    freigaben.wert = freigabenFixture();
    server.use(
      http.get('/api/incidents/1/resource-requests', () =>
        HttpResponse.json([
          {
            id: 21,
            einsatz_id: 1,
            art: 'Feldbetten',
            bezeichnung: 'Feldbetten für die Nacht',
            anzahl: 40,
            adressat_kategorie: 'leitstelle',
            prioritaet: 'normal',
            status: 'zugesagt',
            angefordert_at: '2026-09-23 09:00:00',
            erstellt_von_id: 1,
            erstellt_at: '2026-09-23 09:00:00',
            ist_offen: true,
            material_ids: [],
            zusage_rufnamen: [],
            betreuungsstelle_id: 8,
          },
          {
            id: 22,
            einsatz_id: 1,
            art: 'Decken',
            bezeichnung: 'Decken für das Weserstadion',
            adressat_kategorie: 'leitstelle',
            prioritaet: 'normal',
            status: 'angefordert',
            angefordert_at: '2026-09-23 09:00:00',
            erstellt_von_id: 1,
            erstellt_at: '2026-09-23 09:00:00',
            ist_offen: true,
            material_ids: [],
            zusage_rufnamen: [],
            betreuungsstelle_id: 9,
          },
        ]),
      ),
    );
    renderPage();
    const paneel = await screen.findByRole('region', { name: 'Bedarf' });
    expect(await within(paneel).findByRole('link', { name: '40× Feldbetten' })).toBeInTheDocument();
    expect(within(paneel).getByText('Zugesagt')).toBeInTheDocument();
    expect(within(paneel).queryByText(/Decken/)).toBeNull();
    await userEvent.click(within(paneel).getByRole('link', { name: /Bedarf anfordern/ }));
    expect(await screen.findByTestId('ziel-nachforderungen')).toHaveTextContent(
      '/einsaetze/1/nachforderungen?neu=1&betreuungsstelle=8&stelle=8',
    );
  });

  it('Bedarf ohne Freigabe Nachforderungen: der Grund steht als Zeile', async () => {
    freigaben.wert = freigabenFixture({ nachforderungen: { zugriff: false } });
    renderPage();
    expect(await screen.findByText('Bedarf · Keine Berechtigung')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Bedarf' })).toBeNull();
  });

  // „Bedarf anfordern“ legt eine Nachforderung an: der Server fordert dort das Schreibrecht
  // (LLH-2525).
  it('eigene Rolle ohne Schreibrecht in Nachforderungen: kein „Bedarf anfordern“', async () => {
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: ['module:betreuung:write', 'module:verpflegung:write'],
    };
    server.use(
      http.get('/api/incidents/1/resource-requests', () =>
        HttpResponse.json([
          {
            id: 21,
            einsatz_id: 1,
            art: 'Feldbetten',
            bezeichnung: 'Feldbetten für die Nacht',
            anzahl: 40,
            adressat_kategorie: 'leitstelle',
            prioritaet: 'normal',
            status: 'angefordert',
            angefordert_at: '2026-09-23 09:00:00',
            erstellt_von_id: 1,
            erstellt_at: '2026-09-23 09:00:00',
            ist_offen: true,
            material_ids: [],
            zusage_rufnamen: [],
            betreuungsstelle_id: 8,
          },
        ]),
      ),
    );
    renderPage();
    const paneel = await screen.findByRole('region', { name: 'Bedarf' });
    expect(await within(paneel).findByRole('link', { name: '40× Feldbetten' })).toBeInTheDocument();
    expect(within(paneel).queryByRole('link', { name: /Bedarf anfordern/ })).toBeNull();
  });

  it('Verpflegung: Anteil an „in Betreuung“ und Sprung ins Modul', async () => {
    renderPage();
    expect(await screen.findByText(/in Betreuung/)).toHaveTextContent(
      'Belegt 89 von 229 in Betreuung',
    );
    await userEvent.click(screen.getByRole('button', { name: /Zur Verpflegung/ }));
    expect(await screen.findByTestId('ziel-verpflegung')).toBeInTheDocument();
  });

  it('Menü: unverortet „Auf Karte verorten“ mit Rückweg, Stornieren mit Rückfrage führt auf die Übersicht', async () => {
    api.storniereStelle.mockResolvedValue({ ...TURNHALLE, storniert_at: 'x' });
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Weitere Aktionen zu Stelle Turnhalle Ost' }),
      /Stornieren/,
    );
    const dialog = await dialogMit('Betreuungsstelle Turnhalle Ost stornieren?');
    expect(
      within(dialog).getByRole('button', { name: 'Stattdessen schließen' }),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stornieren' }));
    await waitFor(() => expect(api.storniereStelle).toHaveBeenCalledWith(1, 8));
    expect(await screen.findByTestId('ziel-uebersicht')).toHaveTextContent(
      /^\/einsaetze\/1\/betreuung$/,
    );
  });

  it('Menü: „Auf Karte verorten“ öffnet den Platziermodus mit Rückweg', async () => {
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Weitere Aktionen zu Stelle Turnhalle Ost' }),
      'Auf Karte verorten',
    );
    expect(await screen.findByTestId('ziel-lagekarte')).toHaveTextContent(
      '/einsaetze/1/lagekarte?platzieren=betreuungsstelle%3A8&zurueck=1',
    );
  });

  it('verortet: Koordinate mit „Auf Karte zeigen“; gesperrte Lagekarte sperrt den Menüeintrag mit Grund', async () => {
    freigaben.wert = freigabenFixture({ lagekarte: { zugriff: false } });
    api.ladeBetreuung.mockResolvedValue({ stellen: [{ ...TURNHALLE, lat: 53.07, lon: 8.8 }] });
    const { client } = renderPage();
    await waitFor(() => expect(client.getQueryData(einsatzKeys.modulFreigaben(1))).toBeDefined());
    expect(await screen.findByText('53.07000, 8.80000')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Auf Karte zeigen' })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Weitere Aktionen zu Stelle Turnhalle Ost' }),
    );
    expect(
      within(await offenesMenue()).getByRole('menuitem', {
        name: /Auf Karte zeigen \(Keine Berechtigung\)/,
      }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('Beobachter: keine Kopf-Handlungen und kein Bearbeiten, Hinweis mit Grund', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderPage();
    await screen.findByRole('group', { name: 'Belegung in Zahlen' });
    expect(screen.queryByRole('button', { name: 'Belegung melden' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Schließen' })).toBeNull();
    expect(screen.getByText(/Nur Ansicht/)).toBeInTheDocument();
  });

  // Spec `seiten-zustaende`, „Unbekannte Betreuungsstelle“ (LLH-1827, D4): kein stilles
  // `Navigate` mehr, die Adresse bleibt stehen und die Seite zeigt das Muster.
  it.each([
    ['unbekannte oder stornierte', '/einsaetze/1/betreuung/77'],
    ['unlesbare', '/einsaetze/1/betreuung/abc'],
  ])('eine %s Stelle zeigt das Muster, die Adresse bleibt', async (_, pfad) => {
    const { router } = renderPage(pfad);
    expect(
      await screen.findByText('Diese Betreuungsstelle gibt es nicht (mehr)'),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(pfad);
    expect(screen.queryByTestId('ziel-uebersicht')).toBeNull();
    await erwarteNichtGefunden({
      titel: 'Diese Betreuungsstelle gibt es nicht (mehr)',
      knopf: 'Zur Betreuung',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Zur Betreuung' }));
    expect(await screen.findByTestId('ziel-uebersicht')).toHaveTextContent(
      /^\/einsaetze\/1\/betreuung$/,
    );
  });

  describe('Belegungsverlauf (LLH-1347)', () => {
    const meldung = (id: number, belegt: number, zeit: string, aktuell = false) => ({
      id,
      belegt,
      zeitpunkt_at: zeit,
      erfasst_at: zeit,
      erfasst_von: 'Leitung',
      aktuell,
    });

    it('ab zwei Meldungen eine Stufenlinie als EIN Bild mit Aussage und Kapazität, darunter die Liste', async () => {
      api.ladeBelegungVerlauf.mockResolvedValue([
        meldung(31, 115, '2026-09-23 10:15:00', true),
        meldung(30, 40, '2026-09-23 09:00:00'),
      ]);
      renderPage();
      const linie = await screen.findByRole('img', { name: /^Belegung von 40 .* auf 115 / });
      expect(linie).toHaveAccessibleName(/2 Meldungen, Kapazität 150$/);
      const figur = linie.closest('[data-lfh="stelle-belegungslinie"]')!;
      expect(figur).not.toBeNull();
      // Stufe, keine Schräge: nur waagerechte und senkrechte Segmente.
      const d = figur.querySelector('[data-lfh="standlinie-stufen"]')!.getAttribute('d')!;
      expect(d).toMatch(/^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+$/);
      expect(figur.querySelector('[data-lfh="standlinie-bezug"]')).not.toBeNull();
      expect(await screen.findByText('115 untergebracht')).toBeInTheDocument();
      // Linie und Liste teilen den Abruf.
      expect(api.ladeBelegungVerlauf).toHaveBeenCalledTimes(1);
    });

    it('mit einer Meldung keine Linie', async () => {
      api.ladeBelegungVerlauf.mockResolvedValue([meldung(31, 115, '2026-09-23 10:15:00', true)]);
      renderPage();
      expect(await screen.findByText('115 untergebracht')).toBeInTheDocument();
      expect(document.querySelector('[data-lfh="stelle-belegungslinie"]')).toBeNull();
    });

    it('ohne Kapazität keine Bezugslinie', async () => {
      api.ladeBetreuung.mockResolvedValue({
        ...MIT_DATEN,
        stellen: [{ ...TURNHALLE, kapazitaet_personen: null }, STADION],
      });
      api.ladeBelegungVerlauf.mockResolvedValue([
        meldung(31, 115, '2026-09-23 10:15:00', true),
        meldung(30, 40, '2026-09-23 09:00:00'),
      ]);
      renderPage();
      const linie = await screen.findByRole('img', { name: /^Belegung von 40 / });
      expect(linie).toHaveAccessibleName(/2 Meldungen$/);
      expect(document.querySelector('[data-lfh="standlinie-bezug"]')).toBeNull();
    });
  });
});

describe('BetreuungsstelleDetailPage — Storno-Sperre (LLH-1832, Spec storno-sperre)', () => {
  beforeEach(() => {
    personenAnfragen = [];
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    freigaben.wert = undefined;
    api.ladeBetreuung.mockResolvedValue(MIT_DATEN);
    api.ladeBelegungVerlauf.mockResolvedValue([]);
  });
  afterEach(async () => {
    vi.clearAllMocks();
    await queueLeerenFuerTests();
  });

  it('fällt die gesehene Stelle wegen Storno heraus, bleibt sie gesperrt mit Banner stehen', async () => {
    api.loadBetreuungsstelleStand.mockResolvedValue({
      storniert_at: '2026-09-23 11:00:00',
      storniert_von_name: 'Anna Beispiel',
    });
    const { client } = renderPage();
    await screen.findByRole('heading', { level: 1, name: /Turnhalle Ost/ });
    expect(screen.getByRole('button', { name: 'Belegung melden' })).toBeInTheDocument();
    expect(screen.getByText('Unterkunft planen')).toBeInTheDocument();

    api.ladeBetreuung.mockResolvedValue({ ...MIT_DATEN, stellen: [STADION] });
    await client.invalidateQueries({ queryKey: einsatzKeys.betreuung(1) });

    expect(await screen.findByText(/^Storniert von Anna Beispiel (um|am) /)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /Turnhalle Ost/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Belegung melden' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(screen.queryByText('Unterkunft planen')).toBeNull();
    // Der Grund am gesperrten „Registrieren“ ist der Storno, nicht ein fehlendes Recht.
    expect(screen.getByText('Stelle storniert')).toBeInTheDocument();
    expect(screen.queryByText('Diese Betreuungsstelle gibt es nicht (mehr)')).toBeNull();
    expect(api.loadBetreuungsstelleStand).toHaveBeenCalledWith(1, 8);
  });

  it('ohne Storno (etwa fremde Stelle) zeigt sie wie bisher das Muster', async () => {
    api.loadBetreuungsstelleStand.mockResolvedValue({
      storniert_at: null,
      storniert_von_name: null,
    });
    const { client } = renderPage();
    await screen.findByRole('heading', { level: 1, name: /Turnhalle Ost/ });
    api.ladeBetreuung.mockResolvedValue({ ...MIT_DATEN, stellen: [STADION] });
    await client.invalidateQueries({ queryKey: einsatzKeys.betreuung(1) });
    expect(
      await screen.findByText('Diese Betreuungsstelle gibt es nicht (mehr)'),
    ).toBeInTheDocument();
  });

  it('ein Direktaufruf einer nicht geführten Stelle fragt keinen Stand ab', async () => {
    renderPage('/einsaetze/1/betreuung/77');
    expect(
      await screen.findByText('Diese Betreuungsstelle gibt es nicht (mehr)'),
    ).toBeInTheDocument();
    expect(api.loadBetreuungsstelleStand).not.toHaveBeenCalled();
  });
});

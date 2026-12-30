import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider } from 'antd';
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { waehle } from '../test/auswahlListe';
import type { Einsatzvorschlag, EinsatzVorlage, StichwortVorschlag } from '../api/types';
import EinsaetzePage from './EinsaetzePage';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';

/**
 * Einsatzvorschläge aus Alarmmeldungen auf „Einsätze“ (LLH-1192, ADR-0198): Band über den
 * Kacheln, „Einsatz anlegen“ öffnet den Anlegedialog vorbelegt und nimmt den Vorschlag mit dem
 * Anlegen an, „Verknüpfen …“ hängt ihn an einen laufenden Einsatz, „Verwerfen“ fragt nach.
 */

vi.mock('../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: () => <div data-testid="kartenausschnitt" />,
}));

const VORLAGEN: EinsatzVorlage[] = [
  { id: 3, bezeichnung: 'MANV', einsatzart: 'realeinsatz', ausgeblendet: [], sortier: 30 },
  {
    id: 2,
    bezeichnung: 'Sanitätsdienst',
    einsatzart: 'sanitaetsdienst',
    ausgeblendet: [],
    sortier: 20,
  },
];
const STICHWOERTER: StichwortVorschlag[] = [
  { id: 11, text: 'MANV15', vorlage_id: 3 },
  { id: 12, text: 'SAN', vorlage_id: 2 },
];

function vorschlag(over: Partial<Einsatzvorschlag> = {}): Einsatzvorschlag {
  return {
    id: 41,
    state: 'offen',
    created_at: '2026-12-24 08:00:05',
    last_message_at: '2026-12-24 08:00:05',
    alarmiert_at: '2026-12-24 08:00:00',
    einsatznummer: '2612240001',
    stichwort: 'MANV15',
    meldung: 'Verkehrsunfall mehrere Verletzte',
    ort: { strasse: 'Hauptstraße', hausnummer: '1', plz: '12345', gemeinde: 'Musterstadt' },
    ort_zeile: 'Hauptstraße 1, 12345 Musterstadt',
    lat: 52.1,
    lon: 9.9,
    einsatzmittel: [],
    zusatz: [],
    is_test: false,
    hint_earlier: false,
    message_count: 1,
    source: { kind: 'einwurf', access_id: 'z1', name: 'Leitstelle', profile: 'boswatch' },
    ...over,
  } as Einsatzvorschlag;
}

const laufend = {
  id: 9,
  bezeichnung: 'Stadtfest',
  stichwort: 'SAN',
  status: 'aktiv',
  begonnen_at: '2026-12-24 06:00:00',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
};

interface Lage {
  vorschlaege?: Einsatzvorschlag[];
  einsaetze?: unknown[];
  benutzer?: ReturnType<typeof adminFixture>;
  route?: string;
  amHub?: { name: string; adresse?: string; offen?: number };
}

/** Ziel des Sprungs in einen Einsatz; zeigt die Adresse, damit ein Link-Auftrag prüfbar ist. */
function Workspace() {
  const { pathname, search } = useLocation();
  return (
    <>
      <div>{`Workspace-${pathname.split('/').pop()}`}</div>
      <div data-testid="adresse">{`${pathname}${search}`}</div>
    </>
  );
}

function setup({
  vorschlaege = [vorschlag()],
  einsaetze = [],
  benutzer = adminFixture(),
  route,
  amHub,
}: Lage = {}) {
  const aufrufe: { pfad: string; body: unknown }[] = [];
  let stand = [...vorschlaege];
  server.use(
    meHandler(benutzer),
    http.get('/api/incidents', () => HttpResponse.json(einsaetze)),
    http.get('/api/incident-templates', () => HttpResponse.json(VORLAGEN)),
    http.get('/api/keyword-suggestions', () => HttpResponse.json(STICHWOERTER)),
    http.get('/api/incident-suggestions', () =>
      HttpResponse.json({ items: stand, ...(amHub ? { am_hub: amHub } : {}) }),
    ),
    http.get('/api/place-preview', () => new HttpResponse(null, { status: 404 })),
    http.get('/api/incident-suggestions/:id', ({ params }) => {
      const v = stand.find((x) => x.id === Number(params.id));
      return v
        ? HttpResponse.json({
            vorschlag: v,
            verlauf: [{ received_at: v.created_at, deutung: 'vorschlag', repeated: 0 }],
          })
        : new HttpResponse(null, { status: 404 });
    }),
    http.post('/api/incident-suggestions/:id/discard', ({ params }) => {
      aufrufe.push({ pfad: `verwerfen ${params.id}`, body: null });
      stand = stand.filter((x) => x.id !== Number(params.id));
      return HttpResponse.json({ ...vorschlag(), state: 'verworfen' });
    }),
    http.post('/api/incident-suggestions/:id/link', async ({ params, request }) => {
      aufrufe.push({ pfad: `verknuepfen ${params.id}`, body: await request.json() });
      stand = stand.filter((x) => x.id !== Number(params.id));
      return HttpResponse.json({ ...vorschlag(), state: 'verknuepft', incident_id: 9 });
    }),
    http.post('/api/incidents', async ({ request }) => {
      const body = await request.json();
      aufrufe.push({ pfad: 'anlegen', body });
      stand = [];
      return HttpResponse.json(
        {
          id: 77,
          bezeichnung: 'MANV15 Musterstadt',
          status: 'aktiv',
          begonnen_at: '2026-12-24 08:00:00',
          meine_rolle: 'einsatzleitung',
          meine_rechte: rechteFuer('einsatzleitung'),
        },
        { status: 201 },
      );
    }),
  );
  // Ohne Bewegung: jsdom meldet kein Ende einer Ausblendung, ein geschlossener Dialog bliebe sonst
  // sichtbar stehen.
  renderMitProviders(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <Routes>
        <Route path="/" element={<EinsaetzePage />} />
        <Route path="/einsaetze/:id" element={<Workspace />} />
      </Routes>
    </ConfigProvider>,
    { route },
  );
  return aufrufe;
}

const band = async (titel = 'MANV15') =>
  (
    await screen.findByText(titel, { selector: '[data-lfh="einsatzvorschlag-zeile"] *' })
  ).closest<HTMLElement>('[data-lfh="einsatzvorschlag-zeile"]')!;

describe('Einsätze · Einsatzvorschläge (LLH-1192)', () => {
  it('steht über den Kacheln mit Zeit, Quelle, Nummer, Stichwort und Ort', async () => {
    setup({ einsaetze: [laufend] });
    const zeile = (await screen.findByText('MANV15')).closest<HTMLElement>(
      '[data-lfh="einsatzvorschlag-zeile"]',
    )!;
    expect(zeile.textContent).toMatch(/Leitstelle · BOSWatch/);
    expect(zeile.textContent).toMatch(/Nr\. 2612240001/);
    expect(zeile.textContent).toMatch(/Hauptstraße 1, 12345 Musterstadt/);
    // Das Band steht vor dem Raster der Einsätze.
    const bandEl = document.querySelector('[data-lfh="einsatzvorschlag-band"]')!;
    const bereich = document.querySelector('[data-lfh="einsaetze-bereich"]')!;
    expect(bandEl.compareDocumentPosition(bereich) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ohne Vorschläge kein Band', async () => {
    setup({ vorschlaege: [], einsaetze: [laufend] });
    await screen.findByText('Stadtfest');
    expect(document.querySelector('[data-lfh="einsatzvorschlag-band"]')).toBeNull();
  });

  it('ohne Anlegerecht kein Band und keine Abfrage', async () => {
    let abgefragt = false;
    setup({ benutzer: benutzerFixture(), einsaetze: [laufend] });
    server.use(
      http.get('/api/incident-suggestions', () => {
        abgefragt = true;
        return HttpResponse.json({ items: [vorschlag()] });
      }),
    );
    await screen.findByText('Stadtfest');
    expect(screen.queryByText('MANV15')).toBeNull();
    expect(abgefragt).toBe(false);
  });

  it('zeigt Probe und „wie eine frühere Meldung“ als Marken', async () => {
    setup({ vorschlaege: [vorschlag({ is_test: true, hint_earlier: true, message_count: 3 })] });
    const zeile = (await screen.findByText('MANV15')).closest<HTMLElement>(
      '[data-lfh="einsatzvorschlag-zeile"]',
    )!;
    expect(within(zeile).getByText('Probe')).toBeInTheDocument();
    expect(within(zeile).getByText('wie eine frühere Meldung')).toBeInTheDocument();
    expect(zeile.textContent).toMatch(/3 Meldungen/);
  });

  it('„Einsatz anlegen“ belegt den Dialog vor und nimmt den Vorschlag mit dem Anlegen an', async () => {
    const aufrufe = setup();
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Einsatz anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    expect(
      within(dialog).getByText(/Aus Einsatzvorschlag · Leitstelle · BOSWatch/),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('MANV15 Musterstadt');
    // Das Stichwort wählt seine Vorlage wie getippt.
    await waitFor(() =>
      expect(
        within(dialog).getByRole('combobox', { name: 'Vorlage' }).closest('.ant-select')
          ?.textContent,
      ).toBe('MANV'),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aufrufe.map((a) => a.pfad)).toEqual(['anlegen']));
    const body = aufrufe[0].body as Record<string, unknown>;
    expect(body).toMatchObject({
      bezeichnung: 'MANV15 Musterstadt',
      stichwort: 'MANV15',
      einsatzart: 'realeinsatz',
      einsatzvorschlag_id: 41,
      vorlage_id: 3,
    });
    expect(body).toMatchObject({
      einsatzort: 'Hauptstraße 1, 12345 Musterstadt',
      einsatzort_lat: 52.1,
      einsatzort_lon: 9.9,
    });
    expect(await screen.findByText('Workspace-77')).toBeInTheDocument();
  });

  it('ein Probealarm wird eine Übung, auch wenn das Stichwort eine Vorlage wählt', async () => {
    const aufrufe = setup({ vorschlaege: [vorschlag({ is_test: true, stichwort: 'SAN' })] });
    const user = userEvent.setup();
    await user.click(within(await band('SAN')).getByRole('button', { name: 'Einsatz anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    await waitFor(() =>
      expect(
        within(dialog).getByRole('combobox', { name: 'Vorlage' }).closest('.ant-select')
          ?.textContent,
      ).toBe('Sanitätsdienst'),
    );
    expect(
      within(dialog).getByRole('combobox', { name: 'Einsatzart' }).closest('.ant-select')
        ?.textContent,
    ).toBe('Übung');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toMatchObject({ einsatzart: 'uebung', einsatzvorschlag_id: 41 });
  });

  it('„Neuer Einsatz“ danach ist wieder frei, ohne Vorschlag', async () => {
    const aufrufe = setup({ einsaetze: [laufend] });
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Einsatz anlegen' }));
    let dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Neuen Einsatz anlegen' })).toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: 'Neuer Einsatz' }));
    dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    expect(within(dialog).queryByText(/Aus Einsatzvorschlag/)).toBeNull();
    expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('');
    await user.type(within(dialog).getByLabelText('Bezeichnung'), 'Frei');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).not.toHaveProperty('einsatzvorschlag_id');
  });

  it('verknüpft mit dem einzigen laufenden Einsatz', async () => {
    const aufrufe = setup({ einsaetze: [laufend] });
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Verknüpfen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'MANV15 verknüpfen' });
    await user.click(within(dialog).getByRole('button', { name: 'Verknüpfen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([{ pfad: 'verknuepfen 41', body: { einsatz_id: 9 } }]),
    );
    await waitFor(() => expect(screen.queryByText('MANV15')).toBeNull());
  });

  it('wählt das Ziel bei mehreren laufenden Einsätzen erst aus', async () => {
    const aufrufe = setup({
      einsaetze: [laufend, { ...laufend, id: 10, bezeichnung: 'Hochwasser' }],
    });
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Verknüpfen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'MANV15 verknüpfen' });
    expect(within(dialog).getByRole('button', { name: 'Verknüpfen' })).toBeDisabled();
    await waehle('Laufender Einsatz', 'Hochwasser · SAN');
    await user.click(within(dialog).getByRole('button', { name: 'Verknüpfen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([{ pfad: 'verknuepfen 41', body: { einsatz_id: 10 } }]),
    );
  });

  it('verknüpft mit einem Einsatz, den ein ELW führt, solange sein Abgleich läuft (LLH-1679)', async () => {
    const spiegel = (beendet: boolean) => ({
      gegenstelle: 'ELW 1',
      beendet,
      antraege_ausstehend: 0,
      antraege_abgelehnt: 0,
      bruchstelle: 0,
    });
    const aufrufe = setup({
      einsaetze: [
        { ...laufend, spiegel: spiegel(false) },
        { ...laufend, id: 10, bezeichnung: 'Widerrufen', spiegel: spiegel(true) },
      ],
    });
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Verknüpfen …' }));
    const dialog = await screen.findByRole('dialog', { name: 'MANV15 verknüpfen' });
    // Nur der Spiegel mit laufendem Abgleich steht zur Wahl, mit der führenden Instanz.
    expect(within(dialog).getByText('Stadtfest · SAN · ELW 1')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Verknüpfen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([{ pfad: 'verknuepfen 41', body: { einsatz_id: 9 } }]),
    );
    expect(
      await screen.findByText('Mit „Stadtfest“ verknüpft · Eintrag ausstehend'),
    ).toBeInTheDocument();
  });

  it('ohne laufenden Einsatz kein Verknüpfen', async () => {
    setup();
    expect(within(await band()).getByRole('button', { name: 'Verknüpfen …' })).toBeDisabled();
  });

  it('verwirft erst nach Rückfrage', async () => {
    const aufrufe = setup();
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Verwerfen' }));
    expect(aufrufe).toEqual([]);
    const pop = await screen.findByRole('tooltip');
    await user.click(within(pop).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(aufrufe).toEqual([{ pfad: 'verwerfen 41', body: null }]));
    await waitFor(() => expect(screen.queryByText('MANV15')).toBeNull());
  });

  it('„Ansehen“ öffnet die Leseansicht mit Meldung und Verlauf', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Ansehen' }));
    const ansicht = await screen.findByRole('dialog', { name: /MANV15/ });
    expect(
      await within(ansicht).findByText('Verkehrsunfall mehrere Verletzte'),
    ).toBeInTheDocument();
    expect(within(ansicht).getByText('Verlauf')).toBeInTheDocument();
    expect(within(ansicht).getByText('Vorschlag')).toBeInTheDocument();
  });
});

/** Ein Vorschlag aus einer zugesagten Veranstaltung (LLH-1192 Teil 3). */
function veranstaltung(over: Partial<Einsatzvorschlag> = {}): Einsatzvorschlag {
  return vorschlag({
    id: 42,
    alarmiert_at: undefined,
    einsatznummer: undefined,
    stichwort: undefined,
    meldung: 'ÜBUNG – zwei Trupps',
    ort: { text: 'Marktplatz Musterstadt' },
    ort_zeile: 'Marktplatz Musterstadt',
    lat: undefined,
    lon: undefined,
    external_id: 'v1',
    source: { kind: 'veranstaltung', access_id: 'a1', name: 'Veranstaltungen' },
    veranstaltung: {
      name: 'Sanitätsdienst Stadtfest',
      art: 'sanitaetsdienst',
      veranstalter: 'Stadtmarketing Musterstadt',
      beginn_at: '2026-01-10 08:00:00',
      ende_at: '2026-01-10 17:00:00',
    },
    ...over,
  });
}

describe('Einsätze · Einsatzvorschläge aus Veranstaltungen (LLH-1192)', () => {
  it('zeigt Name, Zeitraum, Art und Quelle', async () => {
    setup({ vorschlaege: [veranstaltung()] });
    const zeile = await band('Sanitätsdienst Stadtfest');
    expect(zeile.textContent).toMatch(/Sanitätsdienst · Veranstaltungen/);
    expect(zeile.textContent).toMatch(/Marktplatz Musterstadt/);
    expect(zeile.textContent).toMatch(/ – /);
    expect(zeile.textContent).not.toMatch(/Meldungen/);
  });

  it('„Einsatz anlegen“ übernimmt Name, Art, Beginn und Ort', async () => {
    const aufrufe = setup({ vorschlaege: [veranstaltung({ message_count: 3 })] });
    const user = userEvent.setup();
    await user.click(
      within(await band('Sanitätsdienst Stadtfest')).getByRole('button', {
        name: 'Einsatz anlegen',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    expect(
      within(dialog).getByText(/Aus Einsatzvorschlag · Sanitätsdienst · Veranstaltungen/),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('Sanitätsdienst Stadtfest');
    expect(
      within(dialog).getByRole('combobox', { name: 'Einsatzart' }).closest('.ant-select')
        ?.textContent,
    ).toBe('Sanitätsdienst');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(aufrufe.map((a) => a.pfad)).toEqual(['anlegen']));
    expect(aufrufe[0].body).toMatchObject({
      bezeichnung: 'Sanitätsdienst Stadtfest',
      einsatzart: 'sanitaetsdienst',
      begonnen_at: '2026-01-10 08:00:00',
      einsatzort: 'Marktplatz Musterstadt',
      einsatzvorschlag_id: 42,
    });
    expect(aufrufe[0].body).not.toHaveProperty('stichwort');
  });

  it('„Ansehen“ zeigt Veranstalter, Beginn, Ende und Bemerkung, ohne Verlauf', async () => {
    setup({ vorschlaege: [veranstaltung()] });
    const user = userEvent.setup();
    await user.click(
      within(await band('Sanitätsdienst Stadtfest')).getByRole('button', { name: 'Ansehen' }),
    );
    const ansicht = await screen.findByRole('dialog', { name: /Sanitätsdienst Stadtfest/ });
    expect(await within(ansicht).findByText('Stadtmarketing Musterstadt')).toBeInTheDocument();
    expect(within(ansicht).getByText('Beginn')).toBeInTheDocument();
    expect(within(ansicht).getByText('Ende')).toBeInTheDocument();
    expect(within(ansicht).getByText('Bemerkung')).toBeInTheDocument();
    expect(within(ansicht).getByText('ÜBUNG – zwei Trupps')).toBeInTheDocument();
    expect(within(ansicht).queryByText('Verlauf')).toBeNull();
    expect(within(ansicht).queryByText('Stichwort')).toBeNull();
  });
});

/**
 * Weiter zu „Helfer alarmieren“ (LLH-2580): aus dem Anlegedialog eines Vorschlags und aus der
 * Leseansicht eines angenommenen. Beide springen nur in den Einsatz mit dem Link-Auftrag
 * `?helfer-alarm`; alarmiert wird dort per Klick (ADR-0176).
 */
describe('Einsätze · Einsatzvorschlag → Helfer alarmieren (LLH-2580)', () => {
  it('„Anlegen und Helfer alarmieren“ legt an und springt mit dem Auftrag in den Einsatz', async () => {
    const aufrufe = setup();
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Einsatz anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen und Helfer alarmieren' }));
    await waitFor(() => expect(aufrufe.map((a) => a.pfad)).toEqual(['anlegen']));
    expect(aufrufe[0].body).toMatchObject({ einsatzvorschlag_id: 41 });
    expect(await screen.findByTestId('adresse')).toHaveTextContent('/einsaetze/77?helfer-alarm=1');
  });

  it('„Anlegen“ springt ohne den Auftrag', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(within(await band()).getByRole('button', { name: 'Einsatz anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByTestId('adresse')).toHaveTextContent(/^\/einsaetze\/77$/);
  });

  it('ein Probealarm, eine Veranstaltung und ein freier Einsatz bieten es nicht an', async () => {
    setup({
      vorschlaege: [vorschlag({ is_test: true, stichwort: 'SAN' }), veranstaltung()],
      einsaetze: [laufend],
    });
    const user = userEvent.setup();
    for (const titel of ['SAN', 'Sanitätsdienst Stadtfest']) {
      await user.click(within(await band(titel)).getByRole('button', { name: 'Einsatz anlegen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
      expect(within(dialog).getByRole('button', { name: 'Anlegen' })).toBeInTheDocument();
      expect(
        within(dialog).queryByRole('button', { name: 'Anlegen und Helfer alarmieren' }),
      ).toBeNull();
      await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Neuen Einsatz anlegen' })).toBeNull(),
      );
    }
    await user.click(screen.getByRole('button', { name: 'Neuer Einsatz' }));
    const dialog = await screen.findByRole('dialog', { name: 'Neuen Einsatz anlegen' });
    expect(
      within(dialog).queryByRole('button', { name: 'Anlegen und Helfer alarmieren' }),
    ).toBeNull();
  });

  it('die Leseansicht eines angenommenen Vorschlags führt in den Einsatz und zum Helfer-Alarm', async () => {
    setup({
      vorschlaege: [vorschlag({ state: 'angenommen', incident_id: 9 })],
      einsaetze: [laufend],
      route: '/?vorschlag=41',
    });
    const user = userEvent.setup();
    const ansicht = await screen.findByRole('dialog', { name: /MANV15/ });
    const link = await within(ansicht).findByRole('link', { name: 'Stadtfest' });
    expect(link).toHaveAttribute('href', '/einsaetze/9');
    expect(within(ansicht).queryByRole('button', { name: 'Einsatz anlegen' })).toBeNull();
    await user.click(within(ansicht).getByRole('button', { name: 'Helfer alarmieren' }));
    expect(await screen.findByTestId('adresse')).toHaveTextContent('/einsaetze/9?helfer-alarm=1');
  });

  it('ohne Recht „Helfer“ im Einsatz nur der Link, kein Knopf', async () => {
    setup({
      vorschlaege: [vorschlag({ state: 'verknuepft', incident_id: 9 })],
      einsaetze: [{ ...laufend, meine_rolle: 'mitarbeit', meine_rechte: [] }],
      route: '/?vorschlag=41',
    });
    const ansicht = await screen.findByRole('dialog', { name: /MANV15/ });
    expect(await within(ansicht).findByRole('link', { name: 'Stadtfest' })).toBeInTheDocument();
    expect(within(ansicht).queryByRole('button', { name: 'Helfer alarmieren' })).toBeNull();
  });

  it('ein angenommener Probealarm führt in den Einsatz, aber nicht zum Helfer-Alarm', async () => {
    setup({
      vorschlaege: [vorschlag({ state: 'angenommen', incident_id: 9, is_test: true })],
      einsaetze: [laufend],
      route: '/?vorschlag=41',
    });
    const ansicht = await screen.findByRole('dialog', { name: /MANV15/ });
    expect(await within(ansicht).findByRole('link', { name: 'Stadtfest' })).toBeInTheDocument();
    expect(within(ansicht).queryByRole('button', { name: 'Helfer alarmieren' })).toBeNull();
  });
});

describe('Einsätze · Einsatzvorschläge am Hub (LLH-1679)', () => {
  it('nennt am gekoppelten ELW die Zahl am Hub und öffnet dessen Einsatzliste', async () => {
    setup({
      vorschlaege: [],
      amHub: { name: 'Hub Kreis', adresse: 'https://hub.example/', offen: 2 },
    });
    const zeile = await screen.findByText('2 Einsatzvorschläge am Hub Hub Kreis');
    const knopf = within(
      zeile.closest<HTMLElement>('[data-lfh="einsatzvorschlag-am-hub"]')!,
    ).getByRole('link', { name: 'Am Hub öffnen' });
    expect(knopf).toHaveAttribute('href', 'https://hub.example/einsaetze');
    expect(knopf).toHaveAttribute('target', '_blank');
  });

  it('ohne offene am Hub und ohne eigene kein Band', async () => {
    setup({
      vorschlaege: [],
      einsaetze: [laufend],
      amHub: { name: 'Hub Kreis', adresse: 'https://hub.example', offen: 0 },
    });
    await screen.findByText('Stadtfest');
    expect(document.querySelector('[data-lfh="einsatzvorschlag-band"]')).toBeNull();
  });

  it('ohne http(s)-Adresse nur die Zahl, kein Knopf', async () => {
    setup({
      vorschlaege: [],
      amHub: { name: 'Hub Kreis', adresse: 'javascript:alert(1)', offen: 1 },
    });
    await screen.findByText('1 Einsatzvorschlag am Hub Hub Kreis');
    expect(screen.queryByRole('link', { name: 'Am Hub öffnen' })).toBeNull();
  });
});

describe('Einsätze · Rückmeldungen und Verfügbarkeit aus Divera (LLH-2739)', () => {
  it('nennt am Vorschlag die Rückmeldungen je Status', async () => {
    setup({
      vorschlaege: [
        vorschlag({
          source: { kind: 'adapter', access_id: 'd1', name: 'Divera Wache 1', profile: 'divera' },
          rueckmeldungen: {
            status: [
              { name: 'Komme', anzahl: 8 },
              { name: 'Später', anzahl: 3 },
            ],
            beantwortet: 12,
            alarmiert: 40,
            geaendert_at: '2026-12-24 08:03:00',
          },
        }),
      ],
    });
    const zeile = await screen.findByLabelText('12 von 40 Rückmeldungen · Komme 8 · Später 3');
    expect(zeile.closest('[data-lfh="einsatzvorschlag-zeile"]')).not.toBeNull();
  });

  it('zeigt die Verfügbarkeit je Status und den ersten nach Qualifikation', async () => {
    setup({ vorschlaege: [] });
    server.use(
      http.get('/api/availability', () =>
        HttpResponse.json({
          items: [
            {
              adapter_id: 'd1',
              name: 'Divera Wache 1',
              verfuegbarkeit: {
                status: [
                  { name: 'Verfügbar', anzahl: 6 },
                  { name: 'Nicht verfügbar', anzahl: 2 },
                ],
                qualifikationen: [{ name: 'Sanitäter', anzahl: 3 }],
                geaendert_at: '2026-12-24 08:00:00',
              },
            },
          ],
        }),
      ),
    );
    const band = await screen.findByRole('group', { name: 'Verfügbarkeit' });
    expect(band.textContent).toMatch(/Verfügbar\s*6/);
    expect(band.textContent).toMatch(/Nicht verfügbar\s*2/);
    expect(screen.getByLabelText('Verfügbar nach Qualifikation').textContent).toMatch(
      /Sanitäter 3/,
    );
  });

  it('ohne Zahlen kein Paneel', async () => {
    setup({ vorschlaege: [], einsaetze: [laufend] });
    await screen.findByText('Stadtfest');
    expect(document.querySelector('[data-lfh="divera-verfuegbarkeit"]')).toBeNull();
  });
});

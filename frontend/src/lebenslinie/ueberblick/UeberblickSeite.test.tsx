import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UebernahmeAnzeige } from '../../api/types';
import { saveStartlisteAusgeblendet } from '../../pages/fuehrung/startlisteSpeicher';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { armRiegel } from '../../test/riegel';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { auftrag, empfaenger } from '../auftraege/auftragFixture';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { person } from '../betroffene/personFixture';
import { SchritteProvider } from '../kraefte/SchritteContext';
import { BESTAETIGT, meldung, PFLICHT_OFFEN, SOFORT, vor } from '../meldungen/meldungFixture';
import { SeiteProvider } from '../rahmen/SeiteContext';
import UeberblickSeite from './UeberblickSeite';

const API = '/api/incidents/7';
const EINSATZ = {
  id: 7,
  bezeichnung: 'Übung',
  status: 'aktiv',
  einsatzart: 'uebung',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
  lagekennzahlen: [],
};
const ZAEHLER = {
  auftraege: { offen: 0, in_arbeit: 0, ueberfaellig: 0 },
  meldungen: {
    offen: 0,
    ungesehen: 0,
    bestaetigung_ueberfaellig: 0,
    sofort_offen: 0,
    dringend_offen: 0,
  },
  nachforderungen: { offen: 0, angefordert: 0, zugesagt: 0, unterwegs: 0, ueberfaellig: 0 },
  erinnerungen: { faellig: 0 },
  lagemeldungen: { neu: 0 },
};
const KRITISCH = { id: 3, name: 'Nord', sortier: 1, lagezustand: 'kritisch', sprechgruppen: [] };

/** Was der Server je Pfad liefert; was fehlt, ist eine leere Liste. Eine Zahl ist sein Fehler. */
let stand: Record<string, unknown>;
let abrufe: string[];
let schritte: string[];

beforeEach(() => {
  localStorage.clear();
  setzeOnline(true);
  saveStartlisteAusgeblendet(7);
  abrufe = [];
  schritte = [];
  stand = {
    '': EINSATZ,
    '/module-access': freigabenFixture(),
    '/module-counts': ZAEHLER,
    '/reports/check-ins': { frist_min: 60, einheiten: [], abschnitte: [] },
  };
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/user-settings', () => HttpResponse.json({})),
    http.get(new RegExp(`${API}(/.*)?$`), ({ request }) => {
      const pfad = new URL(request.url).pathname.slice(API.length);
      abrufe.push(pfad);
      const da = stand[pfad] ?? [];
      return typeof da === 'number'
        ? HttpResponse.json({ error: 'Störung' }, { status: da })
        : HttpResponse.json(da);
    }),
  );
});

afterEach(() => vi.restoreAllMocks());

function Ort() {
  const { pathname, search } = useLocation();
  return <p data-testid="adresse">{decodeURIComponent(pathname + search)}</p>;
}
const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
const rendere = (ziel = 'ueberblick') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <Ort />
            <QuittungPlatz />
            <AblehnungPlatz onOeffnen={() => undefined} />
            <Routes>
              <Route path="/einsaetze/:id/ueberblick" element={<UeberblickSeite />} />
              <Route path="*" element={<p>woanders</p>} />
            </Routes>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}` },
  );
const gruppe = (name: string | RegExp) => screen.findByRole('region', { name });
/** Die Zeile, nicht ihre Taste, die sie beim Vorlesen auch nennt. */
const zeile = (text: RegExp) =>
  // Länger als die Seite auf den Rest wartet.
  screen.findByText(text, { selector: '.ll-auftrag-text' }, { timeout: 3000 });
const taste = (name: RegExp) => screen.findByRole('button', { name });
const uebernommen = (teil: Partial<UebernahmeAnzeige> = {}): UebernahmeAnzeige =>
  ({
    id: 90,
    reference_type: 'meldung',
    reference_id: 1,
    role: 'S2',
    user_name: 'M. Beispiel',
    mine: false,
    since: vor(2),
    until: '2099-01-01 00:00:00',
    ...teil,
  }) as UebernahmeAnzeige;

const gruppenNamen = () =>
  screen.getAllByRole('heading', { level: 2 }).map((h) => h.firstChild!.textContent);

describe('was dasteht', () => {
  it('eine Sofortmeldung steht vor „Einsatz starten“, mit ihrer Frist und nicht noch einmal als Termin', async () => {
    localStorage.clear();
    stand['/reports'] = [meldung(1, PFLICHT_OFFEN)];
    stand['/reminders'] = [
      {
        id: 5,
        einsatz_id: 7,
        titel: 'Sofortmeldung #1 unbestätigt',
        faellig_at: PFLICHT_OFFEN.bestaetigung_frist_at,
        status: 'offen',
        quelle: 'auto_frist',
        bezug_typ: 'meldung',
        bezug_id: 1,
      },
    ];
    rendere();
    expect(await screen.findByText(/bestätigen bis /)).toBeVisible();
    expect(gruppenNamen().slice(0, 2)).toEqual(['Offen', 'Einsatz starten']);
    expect(screen.getByText('Kein Termin.')).toBeVisible();
  });

  it('„Nichts wartet“ steht nur, wenn alles geladen ist', async () => {
    rendere();
    expect(await screen.findByText(/^Nichts wartet, Stand \d{4}\.$/)).toBeVisible();
  });

  it('fehlt eine Quelle, nennt die Seite sie, und der Rest steht trotzdem da', async () => {
    stand['/resource-requests'] = 500;
    stand['/reports'] = [meldung(1, SOFORT)];
    rendere();
    const offen = await gruppe(/^Offen/);
    expect(await zeile(/Wortlaut 1/)).toBeVisible();
    expect(await within(offen).findByText(/Nachforderungen/)).toHaveTextContent('nicht geladen');
    expect(screen.queryByText(/Nichts wartet/)).toBeNull();
  });

  it('Gesperrtes wird nicht gefragt und am Ende genannt', async () => {
    stand['/module-access'] = freigabenFixture({
      personen: { zugriff: false },
      meldungen: { zugriff: false },
    });
    rendere();
    expect(await screen.findByText(/^Nicht freigegeben: /)).toHaveTextContent('Meldungen');
    await screen.findByText(/^Nichts wartet/);
    expect(abrufe).not.toContain('/persons');
    expect(abrufe).not.toContain('/reports');
  });

  it('„Meine Stelle“ steht in der Adresse und lässt Alarme ohne Stelle stehen', async () => {
    stand['/sectors'] = [KRITISCH];
    stand['/reports'] = [meldung(1, { ...SOFORT, empfaenger_funktion: 's4' })];
    rendere();
    await zeile(/Wortlaut 1/);
    await userEvent.click(screen.getByRole('radio', { name: 'Meine Stelle' }));
    expect(ort()).toBe('ueberblick?vorgaenge=meine');
    await waitFor(() => expect(screen.queryByText(/Wortlaut 1/)).toBeNull());
    expect(await zeile(/^Nord ist kritisch$/)).toBeVisible();
  });

  it('ein neuer Einsatz beginnt mit dem, was noch fehlt, und lässt sich ausblenden', async () => {
    localStorage.clear();
    stand['/sectors'] = [{ ...KRITISCH, lagezustand: null }];
    rendere();
    const start = await gruppe('Einsatz starten');
    expect(within(start).getByText(/^Erledigt: Einsatzabschnitte/)).toBeVisible();
    expect(gruppenNamen()[0]).toBe('Einsatz starten');
    await userEvent.click(within(start).getByRole('button', { name: 'Ausblenden' }));
    expect(screen.queryByRole('region', { name: 'Einsatz starten' })).toBeNull();
  });

  it('wer nur liest, bekommt keine Taste an der Zeile und den Grund', async () => {
    stand[''] = { ...EINSATZ, meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') };
    stand['/reports'] = [meldung(1, PFLICHT_OFFEN)];
    rendere();
    await zeile(/Wortlaut 1/);
    expect(screen.queryByRole('button', { name: /^Empfang bestätigen/ })).toBeNull();
    expect(screen.getByText(/^Nur lesen, /)).toBeVisible();
  });
});

describe('der Schritt an der Zeile', () => {
  it('lädt eine Liste noch, fehlt ihre bloße Zahl; scheitert sie, steht die Zahl da', async () => {
    stand['/module-counts'] = {
      ...ZAEHLER,
      meldungen: { ...ZAEHLER.meldungen, sofort_offen: 2 },
    };
    stand['/sectors'] = [KRITISCH];
    let scheitere = () => {};
    const warten = new Promise<void>((r) => (scheitere = r));
    server.use(
      http.get(`${API}/reports`, async () => {
        await warten;
        return HttpResponse.json({ error: 'Störung' }, { status: 500 });
      }),
    );
    rendere();
    expect(await zeile(/^Nord ist kritisch$/)).toBeVisible();
    await waitFor(() => expect(abrufe).toContain('/module-counts'));
    expect(screen.queryByText(/2 Sofortmeldungen/)).toBeNull();
    scheitere();
    expect(await zeile(/2 Sofortmeldungen/)).toBeVisible();
  });

  it('ein Alarm steht da, auch wenn die Startliste noch lädt', async () => {
    localStorage.clear();
    stand['/reports'] = [meldung(1, PFLICHT_OFFEN), meldung(2, { prioritaet: 'dringend' })];
    server.use(http.get(`${API}/personnel`, () => new Promise<never>(() => undefined)));
    rendere();
    expect(await zeile(/Wortlaut 1/)).toBeVisible();
    // Der Rest kommt erst, wenn er ganz da ist: Sonst rückte alles nach.
    expect(screen.queryByText(/Wortlaut 2/)).toBeNull();
    expect(screen.queryByRole('button', { name: /weitere zeigen/ })).toBeNull();
    expect(gruppenNamen()).toEqual(['Offen']);
  });

  it('was jemand anders erledigt hat, verliert seine Taste, solange jemand auf die Liste zielt', async () => {
    const DRINGEND = { meldungsart: 'lagemeldung', prioritaet: 'dringend' } as const;
    stand['/reports'] = [meldung(1, DRINGEND)];
    const { client } = rendere();
    await userEvent.hover(await taste(/^Gelesen/));
    stand['/reports'] = [];
    await act(() => client.invalidateQueries());
    expect(await screen.findByText('nicht mehr offen')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Gelesen/ })).toBeNull();
  });

  it('was ich schon habe, biete ich mir nicht noch einmal an', async () => {
    stand['/reports'] = [meldung(1, { ...SOFORT, ...BESTAETIGT, status: 'gesichtet' })];
    stand['/takeovers'] = [uebernommen({ mine: true })];
    rendere();
    expect(await taste(/^Abgeben/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Ich übernehme das/ })).toBeNull();
  });

  it('scheitert der Pegel, heißt es nicht „kein Pegel“ und nicht „kein Termin“', async () => {
    stand['/gauges'] = 500;
    rendere();
    expect(await screen.findByText(/Pegel: Stand unbekannt/)).toBeVisible();
    expect(await screen.findByText(/^Noch nicht geladen: .*Pegel/)).toBeVisible();
    expect(screen.queryByText('Kein Termin.')).toBeNull();
  });

  it('eine abgelaufene Auftragsfrist bleibt stehen, bis der Server sie überfällig nennt', async () => {
    stand['/tasks'] = [
      auftrag(4, { frist_at: '2026-01-01 11:00:00', empfaenger: [empfaenger(1)] }),
    ];
    rendere();
    const termine = await gruppe('Nächste Termine');
    expect(await within(termine).findByText('überfällig')).toBeVisible();
  });

  it('eine unbestätigte Sofortmeldung wird hier bestätigt, mit Rückfrage', async () => {
    stand['/reports'] = [meldung(1, PFLICHT_OFFEN)];
    server.use(
      http.post(`${API}/reports/1/confirm`, () => {
        schritte.push('bestätigt');
        stand['/reports'] = [meldung(1, { ...SOFORT, ...BESTAETIGT, status: 'gesichtet' })];
        return HttpResponse.json(meldung(1, { ...SOFORT, ...BESTAETIGT, status: 'gesichtet' }));
      }),
    );
    rendere();
    await userEvent.click(await taste(/^Empfang bestätigen/));
    const tasten = screen.getAllByRole('button', { name: /^Empfang bestätigen/ });
    await new Promise((r) => setTimeout(r, 450));
    await userEvent.click(tasten[tasten.length - 1]);
    await waitFor(() => expect(schritte).toEqual(['bestätigt']));
  });

  it('war jemand schneller, steht da wer, und die Zeile zeigt es', async () => {
    stand['/persons'] = [person(9, { status: 'vermisst' })];
    server.use(
      http.post(`${API}/takeovers`, () => {
        stand['/takeovers'] = [uebernommen({ reference_type: 'person', reference_id: 109 })];
        return HttpResponse.json({ error: 'S2 hat das seit 14:02' }, { status: 409 });
      }),
    );
    rendere();
    await userEvent.click(await taste(/^Ich übernehme das/));
    expect(await screen.findByText(/S2 hat das seit 14:02/)).toBeVisible();
    // Solange jemand zielt, bleibt die Zeile, wo sie stand, und zeigt ihren neuen Stand.
    expect(await screen.findByText(/bei S2 seit/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Ich übernehme das/ })).toBeNull();
  });

  it('was ich übernommen habe, gebe ich hier wieder ab', async () => {
    stand['/persons'] = [person(9, { status: 'vermisst' })];
    stand['/takeovers'] = [
      uebernommen({ reference_type: 'person', reference_id: 109, mine: true }),
    ];
    server.use(
      http.post(`${API}/takeovers/90/return`, () => {
        stand['/takeovers'] = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    rendere();
    await userEvent.click(await taste(/^Abgeben/));
    expect(await taste(/^Ich übernehme das/)).toBeVisible();
  });

  it('der zweite Tipp eines Doppeltipps trifft die nachrückende Zeile nicht', async () => {
    stand['/persons'] = [1, 2].map((id) =>
      person(id, { status: 'vermisst', erfasst_at: vor(100 - id) }),
    );
    server.use(
      http.post(`${API}/takeovers`, async ({ request }) => {
        const { reference_id } = (await request.json()) as { reference_id: number };
        schritte.push(`übernimm ${reference_id}`);
        stand['/takeovers'] = [uebernommen({ reference_type: 'person', reference_id, mine: true })];
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    rendere();
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^Ich übernehme das/ })).toHaveLength(2),
    );
    const [erste, zweite] = screen.getAllByRole('button', { name: /^Ich übernehme das/ });
    armRiegel();
    await userEvent.click(erste);
    await userEvent.click(zweite);
    await taste(/^Abgeben/);
    expect(schritte).toEqual(['übernimm 101']);
  });

  it('„wird vermisst“ öffnet den Seitenblick und lädt niemanden einzeln', async () => {
    stand['/persons'] = [person(9, { status: 'vermisst' })];
    rendere();
    await userEvent.click(await zeile(/wird vermisst$/));
    expect(ort()).toBe('personen?blick=109');
    expect(abrufe.filter((p) => p.startsWith('/persons/'))).toEqual([]);
  });

  it('an der Lücke beim Auftrag steht seine Quittung, am kritischen Abschnitt ein neuer Auftrag', async () => {
    stand['/tasks'] = [
      auftrag(4, {
        frist_at: '2026-01-01 11:00:00',
        quittierfrist_ueberschritten: true,
        empfaenger: [empfaenger(1)],
      }),
    ];
    stand['/sectors'] = [KRITISCH];
    rendere();
    expect(await taste(/^Quittung eintragen/)).toBeVisible();
    await userEvent.click(await taste(/^Auftrag erteilen/));
    expect(ort()).toBe('auftraege?erteilen=frei');
  });

  it('ohne Netz ist jeder Schritt gesperrt, mit Grund', async () => {
    stand['/persons'] = [person(9, { status: 'vermisst' })];
    rendere();
    const uebernehmen = await taste(/^Ich übernehme das/);
    setzeOnline(false);
    await waitFor(() => expect(uebernehmen).toHaveAccessibleDescription('ohne Netz'));
    expect(uebernehmen).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('je Art die Taste und der Weg', () => {
  const LANGE_HER = '2026-01-01 10:00:00';
  const RUECKMELDUNGEN = (ids: number[]) => ({
    frist_min: 60,
    abschnitte: [],
    einheiten: ids.map((id) => ({
      bezug_id: id,
      meldung_id: id,
      lfd_nr: id,
      ereigniszeit: LANGE_HER,
      faellig_at: LANGE_HER,
      inhalt: 'ok',
      meldeweg: 'funk',
    })),
  });
  const erinnerung = {
    id: 5,
    einsatz_id: 7,
    titel: 'Wasser nachfüllen',
    faellig_at: LANGE_HER,
    status: 'offen',
    bezug_typ: null,
    bezug_id: null,
  };
  it.each([
    {
      art: 'dringend, ungelesen',
      daten: { '/reports': [meldung(1, { meldungsart: 'lagemeldung', prioritaet: 'dringend' })] },
      text: /^Wortlaut 1/,
      tasten: ['Gelesen'],
      ziel: 'meldungen?meldung=1',
    },
    {
      art: 'Erinnerung',
      daten: { '/reminders': [erinnerung] },
      text: /Wasser nachfüllen/,
      tasten: ['Erledigt'],
      ziel: 'erinnerungen?erinnerung=5',
    },
    {
      art: 'kritischer Abschnitt',
      daten: { '/sectors': [KRITISCH] },
      text: /^Nord ist kritisch$/,
      tasten: ['Auftrag erteilen'],
      ziel: 'einsatzabschnitte?abschnitt=3',
    },
    {
      art: 'vermisst',
      daten: { '/persons': [person(9, { status: 'vermisst' })] },
      text: /wird vermisst$/,
      tasten: ['Ich übernehme das'],
      ziel: 'personen?blick=109',
    },
  ])('$art: $tasten', async ({ daten, text, tasten, ziel }) => {
    Object.assign(stand, daten);
    rendere();
    const da = await zeile(text);
    const li = da.closest('li')!;
    expect(
      [...li.querySelectorAll('.ll-zeilen-neben button')].map((b) => b.firstChild!.textContent),
    ).toEqual(tasten);
    await userEvent.click(da);
    expect(ort()).toBe(ziel);
  });

  it('eine überfällige Rückmeldung wird bei einer Einheit eingetragen, bei mehreren angesehen', async () => {
    const einheit = (id: number) => ({ id, name: `Trupp ${id}`, aufgeloest_at: null });
    stand['/units'] = [einheit(1), einheit(2)];
    stand['/reports/check-ins'] = RUECKMELDUNGEN([1]);
    const { unmount } = rendere();
    expect(await taste(/^Rückmeldung eintragen/)).toBeVisible();
    unmount();
    stand['/reports/check-ins'] = RUECKMELDUNGEN([1, 2]);
    rendere();
    await zeile(/Trupp 1.*Trupp 2/);
    expect(screen.queryByRole('button', { name: /^Rückmeldung eintragen/ })).toBeNull();
  });
});

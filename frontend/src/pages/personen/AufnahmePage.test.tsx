import { http, HttpResponse } from 'msw';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { meHandler, server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { einsatzKeys } from '../../api/queryKeys';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../../offline/queue';
import AufnahmePage from './AufnahmePage';
import { benutzerFixture, einsatzFixture } from '../../test/fixtures';
import { FakeEventSource } from '../../test/eventSource';
import { beendeHuelle, type IosNachricht, starteIosHuelle } from '../../test/huelle';
import { rechteFuer } from '../../test/rechte';

/**
 * Vollseiten-Aufnahme. Die Maske selbst prüft `personen/AufnahmeFelder.test.tsx`; hier geht es um
 * das, was nur die Route kann: Serie ohne Ortswechsel, stehende Quittung, UHS-Auftrag im
 * Anlege-Request. Alle Schreibrequests werden über MSW gezählt, auch versehentliche Folge-Requests.
 */
// MapLibre läuft in jsdom nicht; die Vorschau des Fundorts (LLH-1407) zeigt nur den Punkt.
vi.mock('../../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: ({ punkt }: { punkt: { lat: number; lon: number } | null }) => (
    <div>{punkt && `${punkt.lat},${punkt.lon}`}</div>
  ),
}));

const schreibrequests: string[] = [];
function merkeRequest({ request }: { request: Request }) {
  if (request.method === 'POST') schreibrequests.push(new URL(request.url).pathname);
}

beforeEach(async () => {
  vi.stubGlobal('EventSource', FakeEventSource);
  setzeOnline(true);
  sessionStorage.clear();
  schreibrequests.length = 0;
  server.events.on('request:start', merkeRequest);
  await queueLeerenFuerTests();
});
afterEach(() => {
  vi.unstubAllGlobals();
  server.events.removeListener('request:start', merkeRequest);
});

const nutzer = benutzerFixture();
const einsatzAktiv = einsatzFixture();
const einsatzBeobachter = einsatzFixture({
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
});

const angelegt = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 47,
  status: 'betroffen',
  name: null,
  vorname: null,
  geschlecht: null,
  geburtsdatum: null,
  alter_geschaetzt: null,
  herkunft_adresse: null,
  antreff_ort: 'Sammelstelle',
  melder_kontakt: null,
  notiz: null,
  aktuelle_sichtung: 'sk2',
  aktuelle_sichtung_at: '2026-05-27 09:05:00',
  erfasst_at: '2026-05-27 09:05:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-27 09:05:00',
  geaendert_von: 1,
  storniert_at: null,
};

/**
 * Macht Pfad+Query im DOM sichtbar: die Marker-Route unten matcht jede `:uhsId`, nur die Adresse
 * belegt, dass `onFertig` zur richtigen UHS navigiert.
 */
function LocationProbe() {
  const loc = useLocation();
  return (
    <span data-testid="pfad">
      {loc.pathname}
      {loc.search}
    </span>
  );
}

function aktuellerPfad() {
  return screen.getByTestId('pfad').textContent;
}

function render(
  einsatzObj: typeof einsatzAktiv = einsatzAktiv,
  extra: Parameters<typeof server.use> = [],
  route = '/einsaetze/1/personen/aufnahme',
) {
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
  );
  if (extra.length > 0) server.use(...extra);
  return renderMitProviders(
    <>
      <LocationProbe />
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<div>PERSONENLISTE</div>} />
        <Route path="/einsaetze/:id/personen/aufnahme" element={<AufnahmePage />} />
        {/* Rückweg des UHS-Auftrags — Marker statt echter UhsDetailPage. */}
        <Route path="/einsaetze/:id/unfallhilfsstellen/:uhsId" element={<div>UHS-DETAIL</div>} />
      </Routes>
    </>,
    { route },
  );
}

/** Erste Auswahlfläche der Sichtung anklicken (Wrapper, nicht das ausgeblendete `input`). */
async function waehleSk(index: number) {
  const flaeche = within(screen.getByRole('radiogroup')).getAllByRole('radio')[index];
  await userEvent.click(flaeche);
}

describe('AufnahmePage', () => {
  it('trägt den Modulkopf und die Feldgruppe der Aufnahme', async () => {
    render();
    expect(await screen.findByRole('heading', { level: 1, name: /Aufnahme/ })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    // Der Breadcrumb trägt den Rückweg in die Liste — deshalb gibt es keinen Zurück-Knopf.
    expect(screen.getByRole('link', { name: 'Betroffene' })).toHaveAttribute(
      'href',
      '/einsaetze/1/personen',
    );
  });

  // Befund LLH-1771: der Startfokus lag auf „SK I akut“, ein verirrtes Enter wählte „akut“.
  it('legt den Startfokus auf die Sichtungsgruppe; ein verirrtes Enter wählt nichts und sendet nicht', async () => {
    let gesendet = 0;
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => {
        gesendet += 1;
        return HttpResponse.json(angelegt, { status: 201 });
      }),
    ]);
    const gruppe = await screen.findByRole('radiogroup');
    await waitFor(() => expect(gruppe).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    for (const radio of within(gruppe).getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(gruppe).toHaveFocus();
    expect(gesendet).toBe(0);
  });

  it('erfasst in Serie, ohne die Seite zu verlassen', async () => {
    let gesendet: { sichtung?: string } = {};
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', async ({ request }) => {
        gesendet = (await request.json()) as { sichtung?: string };
        return HttpResponse.json(angelegt, { status: 201 });
      }),
    ]);
    await screen.findByRole('radiogroup');

    await waehleSk(1);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    expect(await screen.findByText('Erfasst als R-047 · SK II')).toBeInTheDocument();
    expect(gesendet.sichtung).toBe('sk2');
    // Der Ort bleibt — ohne diese Zeile wäre der Fall auch bei einem Sprung in die Liste grün.
    expect(screen.queryByText('PERSONENLISTE')).not.toBeInTheDocument();
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
  });

  it('schickt Zustand und die Koordinate des Fundorts im selben POST (LFH-613, LLH-1407)', async () => {
    let gesendet: Record<string, unknown> = {};
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', async ({ request }) => {
        gesendet = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(angelegt, { status: 201 });
      }),
    ]);
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    await userEvent.type(await screen.findByLabelText('Zustand / Verdacht'), 'Beinfraktur');
    // Kein eigenes Koordinatenfeld mehr: die Koordinate steht im Fundort.
    expect(screen.queryByLabelText('Koordinate')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Fundort'), '52.2691/9.1342');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    await screen.findByText(/Erfasst als R-047/);
    expect(gesendet).toMatchObject({
      zustand: 'Beinfraktur',
      antreff_ort: '52.2691/9.1342',
      antreff_lat: 52.2691,
      antreff_lon: 9.1342,
    });
    expect(gesendet).not.toHaveProperty('koordinate');
  });

  it('leert die Felder nach dem Serien-Speichern und setzt den Fokus zurück', async () => {
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 })),
    ]);
    await screen.findByRole('radiogroup');

    await waehleSk(1);
    const gewaehlt = within(screen.getByRole('radiogroup')).getAllByRole('radio')[1];
    expect(gewaehlt).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await screen.findByText(/Erfasst als R-047/);

    await waitFor(() =>
      expect(within(screen.getByRole('radiogroup')).getAllByRole('radio')[1]).not.toBeChecked(),
    );
    // Der Fokus kehrt auf die Gruppe der Sichtung zurück, nicht auf „SK I“ (Spec `sichtungswahl`).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radiogroup')));
  });

  it('geht nach dem Primär-Knopf zurück in die Liste', async () => {
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 })),
    ]);
    await screen.findByRole('radiogroup');

    await waehleSk(0);
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText('PERSONENLISTE')).toBeInTheDocument();
  });

  /**
   * Der sitzungsweite Fundort gilt auch hier, nicht nur im Modal (`uebernahme` deckt nur einen
   * Lauf ab). Beide Richtungen, weil Schreiben ohne Lesen unsichtbar und Lesen ohne Schreiben leer
   * bliebe.
   */
  it('merkt den Fundort für die Sitzung und setzt ihn beim Wiederkommen ein', async () => {
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 })),
    ]);
    await screen.findByRole('radiogroup', { name: 'Sichtungskategorie' });

    await userEvent.type(screen.getByLabelText('Fundort'), 'Sammelstelle Süd');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await screen.findByText(/Erfasst als R-047/);
    expect(sessionStorage.getItem('lfh:erfassung:1:person:antreff_ort')).toBe('Sammelstelle Süd');

    // Die Seite frisch betreten — wie nach einem Abstecher in die Liste.
    cleanup();
    render(einsatzAktiv);
    await waitFor(() => expect(screen.getByLabelText('Fundort')).toHaveValue('Sammelstelle Süd'));
  });

  it('zeigt Beobachtern „Nur Ansicht · Grund“ statt der Maske (LFH-1078)', async () => {
    render(einsatzBeobachter);
    const hinweis = await screen.findByRole('status');
    expect(hinweis).toHaveTextContent('Nur Ansicht ohne Schreibrecht in Betroffene');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('nennt im abgeschlossenen Einsatz den Abschluss als Grund (LFH-1078)', async () => {
    render(einsatzFixture({ status: 'abgeschlossen' }));
    const hinweis = await screen.findByRole('status');
    expect(hinweis).toHaveTextContent('Nur Ansicht Einsatz abgeschlossen');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });
});

describe('AufnahmePage — UHS-Auftrag (LFH-341 · C6, Befund H38)', () => {
  it('zeigt im Breadcrumb den Weg zur beauftragenden UHS statt zu Personen', async () => {
    // Der Breadcrumb zeigt den Auftrag; der UHS-Name wird bewusst nicht
    // geladen, die Rückverlinkung ist die Zusicherung.
    render(einsatzAktiv, [], '/einsaetze/1/personen/aufnahme?uhs=7');
    await screen.findByRole('radiogroup');

    expect(screen.getByRole('link', { name: 'Unfallhilfsstelle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/unfallhilfsstellen/7',
    );
    expect(screen.queryByRole('link', { name: 'Betroffene' })).not.toBeInTheDocument();
  });

  // Eine eigene Rolle ohne Schreibrecht in Unfallhilfsstellen (LLH-2525): die Aufnahme mit
  // `uhs_id` belegte die UHS, der Server lehnte mit 403 ab. Statt der Maske steht der Grund.
  it('eigene Rolle ohne Schreibrecht in der UHS: Grund statt Maske', async () => {
    render(
      einsatzFixture({ meine_rechte: ['module:personen:write'] }),
      [],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    const hinweis = await screen.findByRole('status');
    expect(hinweis).toHaveTextContent('ohne Schreibrecht in Unfallhilfsstellen');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('erfasst Person und UHS-Eintritt mit genau einem Schreibrequest', async () => {
    let daten: Record<string, unknown> = {};
    const { client } = render(
      einsatzAktiv,
      [
        http.post('/api/incidents/1/persons', async ({ request }) => {
          daten = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            { ...angelegt, aktuelle_uhs_id: 7, aktueller_platz_id: null },
            { status: 201 },
          );
        }),
      ],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    // Der Test-Provider entsorgt unbeobachtete Queries sonst sofort (gcTime: 0).
    client.setQueryDefaults(einsatzKeys.uhs(1), { gcTime: Infinity });
    client.setQueryDefaults(einsatzKeys.uhsDetail(1, 7), { gcTime: Infinity });
    client.setQueryData(einsatzKeys.uhs(1), []);
    client.setQueryData(einsatzKeys.uhsDetail(1, 7), {});
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    expect(
      await screen.findByText('Erfasst als R-047 · SK II · im Wartebereich'),
    ).toBeInTheDocument();
    expect(client.getQueryState(einsatzKeys.uhs(1))?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.uhsDetail(1, 7))?.isInvalidated).toBe(true);
    expect(daten).toMatchObject({ uhs_id: 7, client_id: expect.any(String) });
    expect(schreibrequests).toEqual(['/api/incidents/1/persons']);
  });

  it.each(['', '?uhs=kaputt'])(
    'sendet ohne gültigen UHS-Auftrag kein uhs_id (%s)',
    async (query) => {
      let daten: Record<string, unknown> = {};
      render(
        einsatzAktiv,
        [
          http.post('/api/incidents/1/persons', async ({ request }) => {
            daten = (await request.json()) as Record<string, unknown>;
            return HttpResponse.json(angelegt, { status: 201 });
          }),
        ],
        `/einsaetze/1/personen/aufnahme${query}`,
      );
      await screen.findByRole('radiogroup');
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
      await screen.findByText('PERSONENLISTE');
      expect(daten).not.toHaveProperty('uhs_id');
      expect(schreibrequests).toEqual(['/api/incidents/1/persons']);
    },
  );

  it.each(['Erfassen', 'Speichern und nächste'])(
    'merkt die UHS offline ohne Handarbeitsvorbehalt vor: %s',
    async (aktion) => {
      render(einsatzAktiv, [], '/einsaetze/1/personen/aufnahme?uhs=7');
      await screen.findByRole('radiogroup');
      // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
      setzeOnline(false);
      await userEvent.click(screen.getByRole('button', { name: aktion }));
      if (aktion === 'Erfassen') {
        await waitFor(() => expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/7'));
      } else {
        expect(await screen.findByText('Offline vorgemerkt · R-…')).toBeInTheDocument();
      }
      const queue = await schreibaktionenLaden(1, 1);
      expect(queue).toHaveLength(1);
      expect(queue[0].aktion).toMatchObject({
        art: 'person',
        daten: { uhs_id: 7, client_id: expect.any(String) },
      });
      expect(screen.queryByText(/von Hand|Zuordnung.*fehlgeschlagen/)).not.toBeInTheDocument();
      expect(schreibrequests).toEqual([]);
    },
  );

  it('bleibt bei einem abgelehnten UHS-Eintritt ohne Erfolgsquittung im Formular', async () => {
    render(
      einsatzAktiv,
      [
        http.post('/api/incidents/1/persons', () =>
          HttpResponse.json({ error: 'UHS ist nicht aktiv' }, { status: 422 }),
        ),
      ],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('UHS ist nicht aktiv')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/personen/aufnahme?uhs=7');
    expect(screen.queryByText(/Erfasst als/)).not.toBeInTheDocument();
    expect(await schreibaktionenLaden(1, 1)).toHaveLength(0);
    expect(schreibrequests).toEqual(['/api/incidents/1/persons']);
  });

  it('liest den Wartebereich aus der Antwort, auch beim Replay nach einem Austritt', async () => {
    render(
      einsatzAktiv,
      [
        http.post('/api/incidents/1/persons', () =>
          HttpResponse.json(
            { ...angelegt, aktuelle_uhs_id: null, aktueller_platz_id: null },
            { status: 201 },
          ),
        ),
      ],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    expect(await screen.findByText('Erfasst als R-047 · SK II')).toBeInTheDocument();
  });

  it('kehrt mit „Erfassen" zur beauftragenden UHS zurück, nicht in die Personenliste', async () => {
    render(
      einsatzAktiv,
      [http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 }))],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    await screen.findByRole('radiogroup');

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText('UHS-DETAIL')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/7');
  });

  it('bestätigt „Erfassen“ nach dem Seitenwechsel mit der Quittung als Toast (LLH-1760)', async () => {
    render(
      einsatzAktiv,
      [http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 }))],
      '/einsaetze/1/personen/aufnahme?uhs=7',
    );
    await screen.findByRole('radiogroup');

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    // Die stehende Quittung geht mit der Seite; die Registriernummer steht danach im Toast.
    expect(await screen.findByText('UHS-DETAIL')).toBeInTheDocument();
    expect(await screen.findByText('Erfasst als R-047 · SK II')).toBeInTheDocument();
    expect(document.querySelector('.ant-message-success')).not.toBeNull();
  });

  it('nennt nach „Erfassen“ ohne Netz die Vormerkung als Toast, nicht als Erfolg (LLH-1760)', async () => {
    render();
    await screen.findByRole('radiogroup');
    setzeOnline(false);

    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText('PERSONENLISTE')).toBeInTheDocument();
    expect(await screen.findByText('Offline vorgemerkt · R-…')).toBeInTheDocument();
    expect(document.querySelector('.ant-message-success')).toBeNull();
  });
});

/**
 * Speicherfehler am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): eine Ablehnung
 * steht am Formular, bis zum nächsten Absenden, kein Toast. Eine Quittung der vorigen Person
 * stünde sonst neben der Ablehnung der nächsten und behauptete Erfolg.
 */
describe('AufnahmePage — Ablehnung am Formular (LFH-1077)', () => {
  const abgelehnt = () =>
    HttpResponse.json({ error: 'Sichtung passt nicht zum Status' }, { status: 422 });

  it('nennt den Grund am Formular, behält die Eingabe und zeigt keinen Toast', async () => {
    render(einsatzAktiv, [http.post('/api/incidents/1/persons', abgelehnt)]);
    await screen.findByRole('radiogroup');
    await userEvent.type(screen.getByLabelText('Fundort'), 'Sammelstelle Süd');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));

    const grund = await screen.findByRole('alert');
    expect(grund).toHaveTextContent('Person nicht erfasst');
    expect(grund).toHaveTextContent('Sichtung passt nicht zum Status');
    expect(grund.closest('form')).not.toBeNull();
    expect(screen.getByLabelText('Fundort')).toHaveValue('Sammelstelle Süd');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('das nächste Absenden räumt den Grund, solange die Antwort aussteht', async () => {
    let zweiter = false;
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', async () => {
        if (zweiter) return new Promise<never>(() => {});
        zweiter = true;
        return abgelehnt();
      }),
    ]);
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await screen.findByText('Sichtung passt nicht zum Status');

    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() =>
      expect(screen.queryByText('Sichtung passt nicht zum Status')).not.toBeInTheDocument(),
    );
  });

  it('räumt die Quittung der vorigen Person beim nächsten Absenden', async () => {
    let zweiter = false;
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => {
        if (zweiter) return abgelehnt();
        zweiter = true;
        return HttpResponse.json(angelegt, { status: 201 });
      }),
    ]);
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await screen.findByText(/Erfasst als R-047/);

    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await screen.findByText('Sichtung passt nicht zum Status');
    expect(screen.queryByText(/Erfasst als R-047/)).not.toBeInTheDocument();
  });
});

describe('AufnahmePage — Einsatzwechsel während des Anlegens (LFH-1077)', () => {
  /** Das Layout keyt sein `Outlet` nicht: nach dem Wechsel bleibt es dieselbe Seite. */
  function EinsatzWechsel() {
    const navigate = useNavigate();
    return (
      <button type="button" onClick={() => void navigate('/einsaetze/2/personen/aufnahme')}>
        Zu Einsatz B
      </button>
    );
  }

  it('ein laufendes Anlegen aus Einsatz A dreht in B nicht und meldet dort nichts', async () => {
    let antwortFreigeben!: () => void;
    const antwortGate = new Promise<void>((r) => (antwortFreigeben = r));
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:eid', ({ params }) =>
        HttpResponse.json({ ...einsatzAktiv, id: Number(params.eid) }),
      ),
      http.get('/api/incidents/:eid/persons', () => HttpResponse.json([])),
      http.post('/api/incidents/1/persons', async () => {
        await antwortGate;
        return HttpResponse.json({ error: 'Einsatz ist abgeschlossen' }, { status: 409 });
      }),
    );
    const { client } = renderMitProviders(
      <>
        <EinsatzWechsel />
        <Routes>
          <Route path="/einsaetze/:id/personen/aufnahme" element={<AufnahmePage />} />
        </Routes>
      </>,
      { route: '/einsaetze/1/personen/aufnahme' },
    );
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(client.isMutating()).toBe(1));

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    await waitFor(() => expect(client.getQueryData(einsatzKeys.einsatz(2))).toBeDefined());
    const knopf = await screen.findByRole('button', { name: /Speichern und nächste/ });
    expect(knopf).not.toHaveClass('ant-btn-loading');

    await act(async () => antwortFreigeben());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(screen.queryByText('Einsatz ist abgeschlossen')).toBeNull();
  });

  /**
   * LFH-1138: eine Antwort, die erst in B eintrifft, gehört A. Ihre Quittung trüge die
   * Registriernummer aus A, ihr Serien-Reset leerte die Felder von B, ihr Rückweg führte nach A.
   */
  async function spaeterErfolgNachWechsel(knopf: 'Erfassen' | 'Speichern und nächste') {
    let antwortFreigeben!: () => void;
    const antwortGate = new Promise<void>((r) => (antwortFreigeben = r));
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:eid', ({ params }) =>
        HttpResponse.json({ ...einsatzAktiv, id: Number(params.eid) }),
      ),
      http.get('/api/incidents/:eid/persons', () => HttpResponse.json([])),
      http.post('/api/incidents/1/persons', async () => {
        await antwortGate;
        return HttpResponse.json(angelegt, { status: 201 });
      }),
    );
    const { client } = renderMitProviders(
      <>
        <EinsatzWechsel />
        <LocationProbe />
        <Routes>
          <Route path="/einsaetze/:id/personen/aufnahme" element={<AufnahmePage />} />
        </Routes>
      </>,
      { route: '/einsaetze/1/personen/aufnahme' },
    );
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: knopf }));
    await waitFor(() => expect(client.isMutating()).toBe(1));

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    await waitFor(() => expect(client.getQueryData(einsatzKeys.einsatz(2))).toBeDefined());
    await userEvent.type(await screen.findByLabelText('Fundort'), 'Turnhalle B');

    await act(async () => antwortFreigeben());
    await waitFor(() => expect(client.isMutating()).toBe(0));
  }

  it('ein spät erfolgreiches Anlegen aus Einsatz A quittiert in B nicht', async () => {
    await spaeterErfolgNachWechsel('Speichern und nächste');
    expect(screen.queryByText(/Erfasst als/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('die Serie aus Einsatz A leert die Felder von B nicht', async () => {
    await spaeterErfolgNachWechsel('Speichern und nächste');
    expect(screen.getByLabelText('Fundort')).toHaveValue('Turnhalle B');
  });

  it('der Rückweg aus Einsatz A führt nicht aus B heraus', async () => {
    await spaeterErfolgNachWechsel('Erfassen');
    expect(aktuellerPfad()).toBe('/einsaetze/2/personen/aufnahme');
    expect(screen.getByLabelText('Fundort')).toHaveValue('Turnhalle B');
  });

  /**
   * LLH-1154: liegt der Kopf von B schon im Cache, bleibt die Formularhülle über den Wechsel
   * gemountet. Ihr Absende-Riegel aus A verwürfe ein Absenden in B dann still, bis die Antwort aus
   * A da ist, obwohl der Knopf in B nicht lädt.
   */
  it('ein laufendes Anlegen aus A hält das Absenden in B nicht zurück', async () => {
    let antwortFreigeben!: () => void;
    const antwortGate = new Promise<void>((r) => (antwortFreigeben = r));
    let inB = 0;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:eid', ({ params }) =>
        HttpResponse.json({ ...einsatzAktiv, id: Number(params.eid) }),
      ),
      http.get('/api/incidents/:eid/persons', () => HttpResponse.json([])),
      http.post('/api/incidents/1/persons', async () => {
        await antwortGate;
        return HttpResponse.json(angelegt, { status: 201 });
      }),
      http.post('/api/incidents/2/persons', () => {
        inB += 1;
        return HttpResponse.json({ ...angelegt, einsatz_id: 2 }, { status: 201 });
      }),
    );
    const { client } = renderMitProviders(
      <>
        <EinsatzWechsel />
        <Routes>
          <Route path="/einsaetze/:id/personen/aufnahme" element={<AufnahmePage />} />
        </Routes>
      </>,
      { route: '/einsaetze/1/personen/aufnahme' },
    );
    // Der Kopf von B liegt schon im Cache (der Test-Client räumt sonst sofort ab, `gcTime: 0`).
    client.setQueryDefaults(einsatzKeys.einsatz(2), { gcTime: Infinity });
    client.setQueryData(einsatzKeys.einsatz(2), { ...einsatzAktiv, id: 2 });
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(client.isMutating()).toBe(1));

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    const knopf = await screen.findByRole('button', { name: /Speichern und nächste/ });
    expect(knopf).not.toHaveClass('ant-btn-loading');
    await userEvent.click(knopf);

    // Ohne eigene Hülle je Einsatz käme in B kein POST an, solange A wartet.
    await waitFor(() => expect(inB).toBe(1));
    await act(async () => antwortFreigeben());
    await waitFor(() => expect(client.isMutating()).toBe(0));
  });
});

/** Haptik der iOS-Hülle (Change t39ltxxi, Spec `huellen-vertrag`, „Erfassungen geben haptische Rückmeldung“). */
describe('AufnahmePage — Haptik in der Hülle', () => {
  afterEach(beendeHuelle);

  function mitIosHuelle() {
    const nachrichten: IosNachricht[] = [];
    starteIosHuelle({ bruecke: { postMessage: (n) => nachrichten.push(n) } });
    return () => nachrichten.filter((n) => n.cmd === 'haptics').map((n) => n.kind);
  }

  it('meldet ohne Netz `tap`, nicht `success`: die Person ist nur vorgemerkt', async () => {
    const haptik = mitIosHuelle();
    render();
    await screen.findByRole('radiogroup');
    setzeOnline(false);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    expect(await screen.findByText('Offline vorgemerkt · R-…')).toBeInTheDocument();
    await waitFor(() => expect(haptik()).toEqual(['tap']));
  });

  it('meldet `success`, wenn der Server die Person annimmt, genau einmal', async () => {
    const haptik = mitIosHuelle();
    render(einsatzAktiv, [
      http.post('/api/incidents/1/persons', () => HttpResponse.json(angelegt, { status: 201 })),
    ]);
    await screen.findByRole('radiogroup');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await screen.findByText('PERSONENLISTE');
    expect(haptik()).toEqual(['success']);
  });
});

import { setzeOnline, sortTarget } from '../test/utils';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '../test/server';
import UnfallhilfsstellenPage from './UnfallhilfsstellenPage';
import UhsDetailPage from './uhs/UhsDetailPage';
import { liesLetzteUhs } from './uhs/uhsAuswahl';
import { AuthProvider } from '../auth/AuthContext';
import { einsatzKeys } from '../api/queryKeys';
import { App as AntApp } from 'antd';
import { useState, type ReactNode } from 'react';
import UhsAnlegenModal from './uhs/UhsAnlegenModal';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { AdresseSteht } from '../test/adresseSteht';
import { rechteFuer } from '../test/rechte';

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

function einsatzAntwort(rolle: 'einsatzleitung' | 'beobachter' = 'einsatzleitung') {
  return einsatzFixture({
    bezeichnung: 'Lage',
    meine_rolle: rolle,
    meine_rechte: rechteFuer(rolle),
  });
}

/** Eine UHS-Zeile — die Kennung `BHP 50` ist in mehreren Tests der Beleg „Zeile steht". */
const bhp50 = {
  id: 7,
  einsatz_id: 1,
  abschnitt_id: null,
  typ: 'behandlungsplatz',
  bezeichnung: 'BHP 50',
  standort: null,
  notiz: null,
  status: 'aktiv',
  erfasst_at: 'x',
  erfasst_von: 1,
  geaendert_at: 'x',
  geaendert_von: 1,
  storniert_at: null,
};

/** Die aktuelle Adresse im DOM: das Listengedächtnis schreibt Sortierung und Filter dorthin. */
function OrtAnzeige() {
  const ort = useLocation();
  return <span data-testid="liste-ort">{ort.pathname + ort.search}</span>;
}

function renderPage(
  route = '/einsaetze/1/unfallhilfsstellen/liste',
  {
    adresseSteht = false,
    daneben = null,
    vorbelegen,
  }: {
    /** Hält den Router-Commit an (LLH-1558); die Anzeige sieht die Adresse weiter. */
    adresseSteht?: boolean;
    /** Neben der Seite, etwa ein Link auf eine Adresse derselben Seite. */
    daneben?: ReactNode;
    /** Cache vor dem Rendern belegen, etwa den Einsatz aus dem vorgehaltenen Lagebild. */
    vorbelegen?: (qc: QueryClient) => void;
  } = {},
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vorbelegen?.(qc);
  const seite = (
    <Routes>
      <Route path="/einsaetze/:id/unfallhilfsstellen/liste" element={<UnfallhilfsstellenPage />} />
      <Route path="/einsaetze/:id/unfallhilfsstellen/:uhsId" element={<UhsDetailPage />} />
    </Routes>
  );
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <AntApp>
          <AuthProvider>
            <MemoryRouter initialEntries={[route]}>
              <OrtAnzeige />
              {adresseSteht ? <AdresseSteht>{seite}</AdresseSteht> : seite}
              {daneben}
            </MemoryRouter>
          </AuthProvider>
        </AntApp>
      </QueryClientProvider>,
    ),
  };
}

function UhsDialogHarness(props: { onClose: () => void; onAngelegt: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <UhsAnlegenModal
      einsatzId={1}
      open={open}
      onClose={() => {
        props.onClose();
        setOpen(false);
      }}
      onAngelegt={props.onAngelegt}
    />
  );
}

function UhsEinsatzWechselHarness() {
  const [einsatzId, setEinsatzId] = useState(1);
  return (
    <>
      <button type="button" onClick={() => setEinsatzId(2)}>
        Zu Einsatz B
      </button>
      <UhsAnlegenModal einsatzId={einsatzId} open onClose={() => {}} />
    </>
  );
}

function renderUhsDialog(onClose: () => void, onAngelegt: () => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AntApp>
        <CommandPaletteProvider>
          <UhsDialogHarness onClose={onClose} onAngelegt={onAngelegt} />
        </CommandPaletteProvider>
      </AntApp>
    </QueryClientProvider>,
  );
}

/** Schließt den Anlegen-Dialog über sein Kreuz und wartet, bis er zu ist. */
async function schliesseDialog() {
  await userEvent.click(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i }));
  await waitFor(() => expect(document.querySelector('.ant-modal:not(.ant-zoom-leave)')).toBeNull());
}

describe('UnfallhilfsstellenPage', () => {
  it('schließt den UHS-Dialog mit Provider per Escape genau einmal', async () => {
    const onClose = vi.fn();
    renderUhsDialog(onClose, vi.fn());
    await waitFor(() => expect(screen.getByLabelText('Bezeichnung')).toHaveFocus());

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('setzt beim Einsatzwechsel alle Werte des offenen UHS-Dialogs zurück', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AntApp>
          <UhsEinsatzWechselHarness />
        </AntApp>
      </QueryClientProvider>,
    );
    await userEvent.type(screen.getByLabelText('Bezeichnung'), 'UHS Einsatz A');
    await userEvent.type(screen.getByLabelText('Standort (optional)'), 'Standort A');
    await userEvent.type(screen.getByLabelText('Notiz (optional)'), 'Notiz A');

    fireEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));

    await waitFor(() => expect(screen.getByLabelText('Bezeichnung')).toHaveValue(''));
    expect(screen.getByLabelText('Standort (optional)')).toHaveValue('');
    expect(screen.getByLabelText('Notiz (optional)')).toHaveValue('');
    expect(screen.getByTitle('Behandlungsplatz')).toBeInTheDocument();
  });

  it('öffnet via ?neu=1 den Anlegen-Dialog (aktiver Einsatz)', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    renderPage('/einsaetze/1/unfallhilfsstellen/liste?neu=1');
    expect(await screen.findByText('Unfallhilfsstelle anlegen')).toBeInTheDocument();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen neu an
   * (Einsatz lädt neu), öffnet der Dialog nicht noch einmal. Bisher schützte davor nur, dass die
   * Seite den Parameter aus der Instanz des Routers löschte (gegen die Klon-Regel, LFH-156).
   */
  it('ein hängender Router-Commit öffnet den geschlossenen Dialog nach neuem Recht nicht wieder (LLH-1558)', async () => {
    let rolle: 'einsatzleitung' | 'beobachter' = 'einsatzleitung';
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort(rolle))),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    const { qc } = renderPage('/einsaetze/1/unfallhilfsstellen/liste?neu=1', {
      adresseSteht: true,
    });
    expect(await screen.findByText('Unfallhilfsstelle anlegen')).toBeInTheDocument();
    await schliesseDialog();
    const knopf = () => screen.getByRole('button', { name: 'Neu' });

    rolle = 'beobachter';
    await act(() => qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() => expect(knopf()).toBeDisabled());
    rolle = 'einsatzleitung';
    await act(() => qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() => expect(knopf()).toBeEnabled());
    expect(document.querySelector('.ant-modal:not(.ant-zoom-leave)')).toBeNull();
  });

  /**
   * „UHS anlegen“ aus der Aufnahme einer Person (LLH-2414): der Dialog trägt den getippten Namen,
   * nach dem Anlegen geht es mit der neuen UHS zurück, nach dem Abbrechen ohne.
   */
  describe('Rückweg in die Aufnahme (LLH-2414)', () => {
    const route =
      '/einsaetze/1/unfallhilfsstellen/liste?neu=1&bezeichnung=BHP%202&aufnahme=10&aufnahme_von=person';

    it('belegt die Bezeichnung vor und führt nach dem Anlegen mit der neuen UHS zur Person', async () => {
      let gesendet: Record<string, unknown> | null = null;
      server.use(
        http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
        http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
        http.post('/api/incidents/1/uhs', async ({ request }) => {
          gesendet = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            { ...bhp50, id: 7, bezeichnung: 'BHP 2', status: 'geplant' },
            { status: 201 },
          );
        }),
      );
      renderPage(route);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('BHP 2');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
      await waitFor(() =>
        expect(screen.getByTestId('liste-ort')).toHaveTextContent(
          /^\/einsaetze\/1\/personen\/10\?aufnahme_uhs=7$/,
        ),
      );
      expect(gesendet).toMatchObject({ bezeichnung: 'BHP 2' });
    });

    it('führt nach dem Abbrechen ohne Auftrag zurück', async () => {
      server.use(
        http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
        http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      );
      renderPage(route);
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() =>
        expect(screen.getByTestId('liste-ort')).toHaveTextContent(/^\/einsaetze\/1\/personen\/10$/),
      );
    });

    // LLH-2506 (Entscheidung 17.12.2026): darf hier niemand anlegen, geht es sofort mit Grund zurück;
    // geräumt stünde man sonst ohne Rückweg auf der Liste.
    it('führt bei abgeschlossenem Einsatz sofort mit Grund zur Person zurück', async () => {
      server.use(
        http.get('/api/incidents/1', () =>
          HttpResponse.json({ ...einsatzAntwort(), status: 'abgeschlossen' }),
        ),
        http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      );
      renderPage(route);
      await waitFor(() =>
        expect(screen.getByTestId('liste-ort')).toHaveTextContent(/^\/einsaetze\/1\/personen\/10$/),
      );
      expect(
        await screen.findByText('UHS nicht angelegt · Einsatz abgeschlossen'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('führt ohne Schreibrecht in die Betroffenenliste zurück, von der der Auftrag kam', async () => {
      server.use(
        http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort('beobachter'))),
        http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      );
      renderPage(
        '/einsaetze/1/unfallhilfsstellen/liste?neu=1&bezeichnung=BHP%202&aufnahme=10&aufnahme_von=liste',
      );
      await waitFor(() =>
        expect(screen.getByTestId('liste-ort')).toHaveTextContent(/^\/einsaetze\/1\/personen$/),
      );
      expect(await screen.findByText(/^UHS nicht angelegt · /)).toBeInTheDocument();
    });

    it('hält den Auftrag bei gescheitertem Einsatz-Abruf und öffnet den Dialog nach erneutem Abruf', async () => {
      let scheitern = true;
      server.use(
        http.get('/api/incidents/1', () =>
          scheitern
            ? HttpResponse.json({ error: 'x' }, { status: 500 })
            : HttpResponse.json(einsatzAntwort()),
        ),
        http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      );
      renderPage(route);
      const erneut = await screen.findByRole('button', { name: 'Erneut abrufen' });
      expect(screen.getByTestId('liste-ort')).toHaveTextContent('aufnahme=10');
      scheitern = false;
      await userEvent.click(erneut);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('textbox', { name: 'Bezeichnung' })).toHaveValue('BHP 2');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() =>
        expect(screen.getByTestId('liste-ort')).toHaveTextContent(/^\/einsaetze\/1\/personen\/10$/),
      );
    });
  });

  it('ein neuer Link ?neu=1 öffnet den Dialog wieder (LLH-1558)', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    renderPage('/einsaetze/1/unfallhilfsstellen/liste?neu=1', {
      daneben: <Link to="/einsaetze/1/unfallhilfsstellen/liste?neu=1">neuer-link</Link>,
    });
    expect(await screen.findByText('Unfallhilfsstelle anlegen')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('liste-ort')).toHaveTextContent(
        /^\/einsaetze\/1\/unfallhilfsstellen\/liste$/,
      ),
    );
    await schliesseDialog();

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    await waitFor(() =>
      expect(document.querySelector('.ant-modal:not(.ant-zoom-leave)')).not.toBeNull(),
    );
    await waitFor(() =>
      expect(screen.getByTestId('liste-ort')).toHaveTextContent(
        /^\/einsaetze\/1\/unfallhilfsstellen\/liste$/,
      ),
    );
  });

  it('rendert die UHS-Liste mit Status-Badge', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () =>
        HttpResponse.json([
          {
            id: 7,
            einsatz_id: 1,
            abschnitt_id: null,
            typ: 'behandlungsplatz',
            bezeichnung: 'BHP 50',
            standort: null,
            notiz: null,
            status: 'aktiv',
            erfasst_at: 'x',
            erfasst_von: 1,
            geaendert_at: 'x',
            geaendert_von: 1,
            storniert_at: null,
          },
        ]),
      ),
    );
    renderPage();
    await waitFor(() => expect(screen.getByText('BHP 50')).toBeInTheDocument());
    expect(screen.getByText('Behandlungsplatz')).toBeInTheDocument();
    expect(screen.getByText('aktiv')).toBeInTheDocument();
  });

  it('Neu-Button ist disabled für Beobachter', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort('beobachter'))),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    renderPage();
    const btn = await screen.findByRole('button', { name: 'Neu' });
    expect(btn).toBeDisabled();
  });

  /**
   * Regressionsklammer zur Ebenen-Trennung: die Listen-Query entscheidet an der Stelle der Liste,
   * nicht im Seitenguard. Der Leertext ist gleich dem aus `UnfallhilfsstellenDefault` — eine zweite
   * Formulierung für dieselbe Tatsache wäre ein Befund.
   */
  it('zeigt bei gescheitertem UHS-Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => new HttpResponse(null, { status: 500 })),
    );
    renderPage();
    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Unfallhilfsstellen erfasst')).not.toBeInTheDocument();
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`.
   *
   * Der Ablauf ist der echte: erst ein geglückter Abruf, dann eine gescheiterte Aktualisierung — im
   * Betrieb steht hinter den Zeilen immer ein erfolgreicher Abruf.
   *
   * Gemessen an der ungefilterten Menge; sonst kippte die Seite in den Fehlerzweig, sobald eine
   * engere Sicht 0 Treffer hat.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Zeilen im Cache scheitert', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([bhp50])),
    );
    const { qc } = renderPage();
    await screen.findByText('BHP 50');

    server.use(http.get('/api/incidents/1/uhs', () => new HttpResponse(null, { status: 500 })));
    await qc.refetchQueries({ queryKey: einsatzKeys.uhs(1) });

    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    // Die Zeile aus dem Zwischenspeicher bleibt stehen — der Fehler verdrängt sie nicht.
    expect(screen.getByText('BHP 50')).toBeInTheDocument();
    expect(
      screen.queryByText('Unfallhilfsstellen konnten nicht geladen werden'),
    ).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt „Noch keine Unfallhilfsstellen erfasst“', async () => {
      setzeOnline(false);
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Liste nicht.
      renderPage(undefined, {
        vorbelegen: (qc) => qc.setQueryData(einsatzKeys.einsatz(1), einsatzAntwort()),
      });
      expect(
        await screen.findByText('Unfallhilfsstellen konnten nicht geladen werden'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Noch keine Unfallhilfsstellen erfasst')).toBeNull();
    });
  });

  it('zeigt bei leerer Liste den Leertext und KEINEN Fehler', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    renderPage();
    expect(await screen.findByText('Noch keine Unfallhilfsstellen erfasst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
    // Leerzustand mit Weg hinaus: die Anlage öffnet denselben Dialog wie „Neu".
    await userEvent.click(
      await screen.findByRole('button', { name: 'Erste Unfallhilfsstelle anlegen' }),
    );
    expect(await screen.findByLabelText('Bezeichnung')).toBeInTheDocument();
  });

  it('ohne Schreibrecht ist die Anlage im Leerzustand gesperrt und nennt den Grund (LLH-2640)', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort('beobachter'))),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
    );
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Noch keine Unfallhilfsstellen erfasst' }),
    ).toBeInTheDocument();
    const kachel = screen.getByRole('button', { name: 'Erste Unfallhilfsstelle anlegen' });
    await waitFor(() => expect(kachel).toBeDisabled());
    const grund = document.getElementById(kachel.getAttribute('aria-describedby')!);
    expect(grund).toHaveTextContent(/Unfallhilfsstellen/);
  });

  it('mit Stellen keine Startfläche (LLH-2640)', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([bhp50])),
    );
    renderPage();
    await screen.findAllByText('BHP 50');
    expect(screen.queryByRole('button', { name: 'Erste Unfallhilfsstelle anlegen' })).toBeNull();
  });

  // Nach dem Anlegen in die neue Ansicht (LLH-1921, design.md D3), wie Bereitstellungsraum und
  // Switcher; `frontend/AGENTS.md`, „Bearbeiten in der Ansicht“, Punkt 7.
  it('springt nach dem Anlegen in die neue UHS', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      http.post('/api/incidents/1/uhs', () =>
        HttpResponse.json({ ...bhp50, id: 42, bezeichnung: 'PA 1' }, { status: 201 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Neu' }));
    await userEvent.type(screen.getByPlaceholderText('z. B. BHP 50'), 'PA 1{Enter}');
    await waitFor(() =>
      expect(screen.getByTestId('liste-ort')).toHaveTextContent(
        /^\/einsaetze\/1\/unfallhilfsstellen\/42/,
      ),
    );
  });

  it('fokussiert Bezeichnung und legt per Enter aus diesem Feld an', async () => {
    let body: unknown = null;
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      http.post('/api/incidents/1/uhs', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            id: 1,
            einsatz_id: 1,
            abschnitt_id: null,
            typ: 'patientenablage',
            bezeichnung: 'PA 1',
            standort: null,
            notiz: null,
            status: 'geplant',
            erfasst_at: 'x',
            erfasst_von: 1,
            geaendert_at: 'x',
            geaendert_von: 1,
            storniert_at: null,
          },
          { status: 201 },
        );
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Neu' }));
    const bezeichnung = screen.getByPlaceholderText('z. B. BHP 50');
    await waitFor(() => expect(bezeichnung).toHaveFocus());
    await userEvent.keyboard('PA 1{Enter}');
    await waitFor(() => expect(body).toMatchObject({ bezeichnung: 'PA 1' }));
  });

  it('lässt den Dialog und die Bezeichnung bei einem Anlegefehler stehen', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      http.post('/api/incidents/1/uhs', () =>
        HttpResponse.json({ error: 'UHS abgelehnt' }, { status: 500 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Neu' }));
    const bezeichnung = screen.getByPlaceholderText('z. B. BHP 50');
    await userEvent.type(bezeichnung, 'PA Fehler');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));

    expect(await screen.findByText('UHS abgelehnt')).toBeInTheDocument();
    expect(bezeichnung).toHaveValue('PA Fehler');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  // Schließen wartet auf die Antwort (LFH-1077, design.md D3): eine Ablehnung braucht den Dialog.
  it('sperrt das Schließen, solange das Anlegen läuft, und schließt beim Erfolg', async () => {
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    const postStart = new Promise<void>((resolve) => {
      postGestartet = resolve;
    });
    const antwortGate = new Promise<void>((resolve) => {
      antwortFreigeben = resolve;
    });
    const onClose = vi.fn();
    const onAngelegt = vi.fn();
    server.use(
      http.post('/api/incidents/1/uhs', async () => {
        postGestartet();
        await antwortGate;
        return HttpResponse.json(bhp50, { status: 201 });
      }),
    );
    renderUhsDialog(onClose, onAngelegt);

    await userEvent.type(screen.getByPlaceholderText('z. B. BHP 50'), 'PA 1{Enter}');
    await postStart;
    expect(screen.getByRole('button', { name: /Close|Schliessen|Schließen/i })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      antwortFreigeben();
    });
    await screen.findByText('UHS angelegt');

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onAngelegt).toHaveBeenCalledTimes(1);
  });
});

describe('UnfallhilfsstellenPage · Sortieren und Filtern (LLH-1096)', () => {
  const ablage = {
    ...bhp50,
    id: 8,
    typ: 'patientenablage',
    bezeichnung: 'PA Nord',
    status: 'geplant',
    standort: 'Turnhalle',
  };
  const bezeichnungen = () =>
    [...document.querySelectorAll('tbody tr[data-row-key]')].map(
      (z) => z.querySelector('td')?.textContent,
    );

  beforeEach(() => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([bhp50, ablage])),
    );
  });

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    renderPage();
    await screen.findByText('PA Nord');
    expect(bezeichnungen()).toEqual(['BHP 50', 'PA Nord']);

    await kopfFilterWaehlen('Typ', [/^Patientenablage/]);
    await waitFor(() => expect(bezeichnungen()).toEqual(['PA Nord']));
    await waitFor(() =>
      expect(screen.getByTestId('liste-ort')).toHaveTextContent(
        '/einsaetze/1/unfallhilfsstellen/liste?f.typ=patientenablage',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    // Status nach dem Lebenslauf: geplant vor aktiv.
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Status/ })));
    await waitFor(() => expect(bezeichnungen()).toEqual(['PA Nord', 'BHP 50']));
    await waitFor(() =>
      expect(screen.getByTestId('liste-ort')).toHaveTextContent(
        '/einsaetze/1/unfallhilfsstellen/liste?sort=status%3Aauf',
      ),
    );
  });

  it('eine Adresse mit Filter zeigt dieselbe Liste', async () => {
    renderPage('/einsaetze/1/unfallhilfsstellen/liste?f.status=aktiv');
    await screen.findByText('BHP 50');
    expect(screen.queryByText('PA Nord')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Filter Status: aktiv entfernen' }),
    ).toBeInTheDocument();
  });
});

describe('Grundriss DnD', () => {
  it('öffnet Detail und zeigt den Grundriss mit Plätzen', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () =>
        HttpResponse.json([
          {
            id: 7,
            einsatz_id: 1,
            abschnitt_id: null,
            typ: 'behandlungsplatz',
            bezeichnung: 'BHP 50',
            standort: null,
            notiz: null,
            status: 'aktiv',
            erfasst_at: 'x',
            erfasst_von: 1,
            geaendert_at: 'x',
            geaendert_von: 1,
            storniert_at: null,
          },
        ]),
      ),
      http.get('/api/incidents/1/uhs/7', () =>
        HttpResponse.json({
          id: 7,
          einsatz_id: 1,
          abschnitt_id: null,
          typ: 'behandlungsplatz',
          bezeichnung: 'BHP 50',
          standort: null,
          notiz: null,
          status: 'aktiv',
          erfasst_at: 'x',
          erfasst_von: 1,
          geaendert_at: 'x',
          geaendert_von: 1,
          storniert_at: null,
          plaetze: [
            {
              id: 1,
              uhs_id: 7,
              typ: 'bett',
              bezeichnung: 'Bett 3',
              pos_x: 100,
              pos_y: 50,
              verfuegbarkeit: 'frei',
              reserviert_fuer_person_id: null,
              storniert_at: null,
            },
          ],
          belegungen: [],
          material: [],
        }),
      ),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
    );
    renderPage();
    await userEvent.click(await screen.findByText('BHP 50'));
    // Der Grundriss ist immer sichtbar (keine Tabs) — die Mittelspalte trägt den Titel
    // „Unfallhilfsstelle" und zeigt die angelegten Plätze.
    expect(await screen.findByText('Unfallhilfsstelle')).toBeInTheDocument();
    expect(await screen.findByText('Bett 3')).toBeInTheDocument();
  });
});

describe('UhsDetailPage', () => {
  it('merkt die geöffnete UHS als zuletzt ausgewählt', async () => {
    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAntwort())),
      http.get('/api/incidents/1/uhs', () =>
        HttpResponse.json([
          {
            id: 7,
            einsatz_id: 1,
            abschnitt_id: null,
            typ: 'behandlungsplatz',
            bezeichnung: 'BHP 50',
            standort: null,
            notiz: null,
            status: 'aktiv',
            erfasst_at: 'x',
            erfasst_von: 1,
            geaendert_at: 'x',
            geaendert_von: 1,
            storniert_at: null,
          },
        ]),
      ),
      http.get('/api/incidents/1/uhs/7', () =>
        HttpResponse.json({
          id: 7,
          einsatz_id: 1,
          abschnitt_id: null,
          typ: 'behandlungsplatz',
          bezeichnung: 'BHP 50',
          standort: null,
          notiz: null,
          status: 'aktiv',
          erfasst_at: 'x',
          erfasst_von: 1,
          geaendert_at: 'x',
          geaendert_von: 1,
          storniert_at: null,
          plaetze: [],
          belegungen: [],
          material: [],
        }),
      ),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
    );
    renderPage('/einsaetze/1/unfallhilfsstellen/7');
    // Der Wechsler im Titel, nicht das ⋮ des Kopfs („Weitere Aktionen zu BHP 50“, LLH-1722).
    await screen.findByRole('button', { name: /^BHP 50/ });
    await waitFor(() => expect(liesLetzteUhs(1)).toBe(7));
  });
});

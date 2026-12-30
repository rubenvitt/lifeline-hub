import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Fragment } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router';
import MeldungenPage from './MeldungenPage';
import { AuthProvider } from '../auth/AuthContext';
import { HandyRahmen } from '../test/HandyRahmen';
import type { Meldung } from '../api/types';
import { ladeEinsatz } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { oeffne, optionenVon, waehle } from '../test/auswahlListe';
import {
  queueLeerenFuerTests,
  schreibaktionEinreihen,
  schreibaktionEntfernen,
  schreibaktionenLaden,
} from '../offline/queue';
import { meHandler, server } from '../test/server';
import { benutzerFixture } from '../test/fixtures';
import { setzeOnline } from '../test/utils';
import { warteAufMenueFokus } from '../test/menue';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { bestaetigeVerwerfen } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

vi.mock('../live/useEinsatzLiveStream', () => ({ useEinsatzLiveStream: () => {} }));
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn().mockResolvedValue({
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    // Erst beim Zugriff: `vi.mock`/`vi.hoisted` laufen vor den Importen.
    get meine_rechte() {
      return rechteFuer('einsatzleitung');
    },
  }),
  ladeMitglieder: vi.fn().mockResolvedValue([
    {
      benutzer_id: 2,
      anzeigename: 'Sani Schmidt',
      benutzername: 'sani',
      einsatz_rolle: 'fuehrungspersonal',
      get rechte() {
        return rechteFuer('fuehrungspersonal');
      },
      zugewiesen_at: '',
    },
  ]),
}));

const listeMeldungen = vi.fn();
const legeMeldungAn = vi.fn();
const setzeMeldungStatus = vi.fn();
const weiseBearbeiterZu = vi.fn();
const markiereLagerelevant = vi.fn();
const bestaetigeMeldung = vi.fn();
const erteileAuftragAusMeldung = vi.fn();
const verknuepfeAuftrag = vi.fn();
const loeseAuftrag = vi.fn();
/** Spion auf den Abruf der erledigten Meldungen mit überfälliger Bestätigung (LLH-2428). */
const erledigteUeberfaellig = vi.fn();
// Die Seite liest offen, abgeschlossen, Kennzahlen und Einzelabruf getrennt (LFH-940). Die
// Bestandstests geben weiter EINE Liste vor (`listeMeldungen`); die Attrappe schneidet daraus, was
// der Server je Abruf liefern würde. Eigene Aussagen zum Blättern: `MeldungenPage.blaettern.test`.
vi.mock('../api/meldungen', async () => {
  const echt = await vi.importActual<typeof import('../api/meldungen')>('../api/meldungen');
  const { meldungKennzahlen } = await vi.importActual<
    typeof import('../meldungen/meldungKennzahlen')
  >('../meldungen/meldungKennzahlen');
  const liste = async (id: number, richtung?: string) =>
    ((await listeMeldungen(id, { richtung })) ?? []) as Meldung[];
  return {
    MELDUNGEN_SEITE: echt.MELDUNGEN_SEITE,
    abschlussCursor: echt.abschlussCursor,
    listeOffeneMeldungen: async (id: number, richtung?: string) =>
      (await liste(id, richtung)).filter((m) => m.status !== 'erledigt'),
    listeAbgeschlosseneMeldungen: async (id: number, richtung?: string) =>
      (await liste(id, richtung))
        .filter((m) => m.status === 'erledigt')
        .sort((a, b) =>
          (b.erledigt_at ?? b.ereigniszeit).localeCompare(a.erledigt_at ?? a.ereigniszeit),
        ),
    listeErledigteBestaetigungUeberfaellig: async (id: number, richtung?: string) => {
      erledigteUeberfaellig(id, richtung);
      return (await liste(id, richtung)).filter(
        (m) =>
          m.status === 'erledigt' &&
          m.bestaetigung_pflicht &&
          !m.ist_bestaetigt &&
          (m.ist_ueberfaellig || m.eskaliert),
      );
    },
    ladeMeldungKennzahlen: async (id: number, richtung?: string) => {
      const k = meldungKennzahlen(await liste(id, richtung));
      return {
        unbearbeitet: k.unbearbeitet,
        in_arbeit: k.inArbeit,
        alarmiert: k.bestaetigungUeberfaellig,
        erledigt: k.erledigt,
      };
    },
    ladeMeldung: async (id: number, mid: number) => {
      const m = (await liste(id)).find((x) => x.id === mid);
      if (!m) throw new ApiError(404, 'Nicht gefunden');
      return m;
    },
    legeMeldungAn: (...a: unknown[]) => legeMeldungAn(...a),
    setzeMeldungStatus: (...a: unknown[]) => setzeMeldungStatus(...a),
    weiseBearbeiterZu: (...a: unknown[]) => weiseBearbeiterZu(...a),
    markiereLagerelevant: (...a: unknown[]) => markiereLagerelevant(...a),
    bestaetigeMeldung: (...a: unknown[]) => bestaetigeMeldung(...a),
    erteileAuftragAusMeldung: (...a: unknown[]) => erteileAuftragAusMeldung(...a),
    verknuepfeAuftrag: (...a: unknown[]) => verknuepfeAuftrag(...a),
    loeseAuftrag: (...a: unknown[]) => loeseAuftrag(...a),
    // Vorschläge des Maschinen-Eingangs (LLH-2112): eigene Aussagen in `MeldungVorschlaege.test`.
    listeMeldungVorschlaege: async () => ({ items: [], more: 0, by_access: [] }),
  };
});
// Auftrags-Ziele: MeldungenPage lädt sie für das Meldung→Auftrag-Formular.
vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn().mockResolvedValue([]) }));
const uebernehmeEinheit = vi.fn();
const weiseEinheitAb = vi.fn();
vi.mock('../api/einheiten', () => ({
  listeEinheiten: vi.fn().mockResolvedValue([]),
  uebernehmeEinheit: (...a: unknown[]) => uebernehmeEinheit(...a),
  weiseEinheitAb: (...a: unknown[]) => weiseEinheitAb(...a),
}));

const meldung = (over: Partial<Meldung> = {}): Meldung => ({
  id: 1,
  einsatz_id: 1,
  lfd_nr: 1,
  absender: 'Florian Nord 1',
  empfaenger: 'ELW 1',
  meldeweg: 'funk',
  inhalt: 'Deich instabil',
  meldungsart: 'sofortmeldung',
  prioritaet: 'normal',
  richtung: 'intern',
  status: 'neu',
  bearbeiter_id: null,
  bearbeiter_name: null,
  lagerelevant: false,
  ereigniszeit: '2026-06-12 09:00:00',
  eingang_at: '2026-06-12 09:05:00',
  etb_meldung_id: 7,
  auftrag_id: null,
  is_auftrag_aufgehoben: false,
  is_auftrag_verknuepft: false,
  erfasst_von_id: 1,
  erstellt_at: '2026-06-12 09:05:00',
  ist_offen: true,
  erledigt_at: null,
  bestaetigung_pflicht: false,
  bestaetigung_frist_at: null,
  eskaliert: false,
  bestaetigt_at: null,
  bestaetigt_von_id: null,
  bestaetigt_von_name: null,
  ist_bestaetigt: false,
  ist_ueberfaellig: false,
  ...over,
});

/**
 * Greift das geöffnete Dropdown-Portal der Aktionsbündelung. antd lässt die Portale geschlossener
 * Dropdowns im Baum stehen, und ein verlassendes Portal bekommt in jsdom nie `hidden` — deshalb
 * über `pointerEvents` filtern und genau einen Treffer verlangen. Bewusste Kopie aus
 * `meldungen/MeldungKarte.test.tsx`: ein Import aus einer fremden `.test.tsx` zöge deren Suite in
 * jeden Lauf dieser hier.
 *
 * Kommt erst zurück, wenn der späte `autoFocus` verbraucht ist: sonst zieht er den Fokus nach der
 * Wahl aus dem Dialog ins geschlossene Menü (LLH-1390, `test/menue.ts`).
 */
async function oeffneAktionsmenue(lfdNr = 1): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole('button', { name: `Aktionen zu Meldung ${lfdNr}` }));
  const offen = [...document.querySelectorAll<HTMLElement>('.ant-dropdown')].filter(
    (d) => !d.classList.contains('ant-dropdown-hidden') && d.style.pointerEvents !== 'none',
  );
  expect(offen).toHaveLength(1);
  const menue = offen[0].querySelector<HTMLElement>('[role="menu"]');
  if (!menue) throw new Error(`Das Aktionsmenü zu Meldung ${lfdNr} ließ sich nicht öffnen`);
  await warteAufMenueFokus();
  return menue;
}

/** Macht den aktuellen Query-String im DOM sichtbar (für apply-then-clean-Assertions). */
function LocationProbe() {
  return <span data-testid="loc-search">{useLocation().search}</span>;
}

/** Wechselt in einen anderen Einsatz, ohne die Seite neu einzuhängen (Route ohne `key`). */
function ZuEinsatz({ id }: { id: number }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(`/einsaetze/${id}/meldungen`)}>
      Zu Einsatz {id}
    </button>
  );
}

function renderPage(
  route = '/einsaetze/1/meldungen',
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  isHandyRahmen = false,
) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  server.use(meHandler(benutzerFixture({ anzeigename: 'Leitung' })));
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <LocationProbe />
            <ZuEinsatz id={1} />
            <ZuEinsatz id={2} />
            <Routes>
              <Route
                path="/einsaetze/:id/meldungen"
                element={
                  <Rahmen>
                    <MeldungenPage />
                  </Rahmen>
                }
              />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
}

describe('MeldungenPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([meldung()]);
  });

  it('zeigt eingegangene Meldungen im Posteingang', async () => {
    renderPage();
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.getByText('Deich instabil')).toBeInTheDocument();
    // Status-Chip „Neu" der Meldung (eindeutig über den Chip; „Neu" steht auch im Gruppenkopf).
    expect(screen.getByText('Neu', { selector: '[data-lfh="status"]' })).toBeInTheDocument();
  });

  it('erfasst eine Meldung mit Mindestfeldern (Absender, Inhalt, Meldeweg)', async () => {
    legeMeldungAn.mockResolvedValue(meldung());
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Inline-Formular: erst per Kopf-Knopf aufklappen (Icon → Name „plus …").
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Eingetroffen');
    // Der Kopf-Knopf heißt jetzt „Formular schließen" → „Erfassen" ist der Submit.
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(legeMeldungAn).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          absender: 'RTW 2',
          inhalt: 'Eingetroffen',
          meldeweg: 'funk',
        }),
        { offlineQueueBenutzerId: 1 },
      ),
    );
    // Ereigniszeit wird immer mitgesendet (Pflicht, leer ⇒ jetzt).
    expect(legeMeldungAn.mock.calls[0][1].ereigniszeit).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );
  });

  // LLH-1758: was vorgemerkt ist, steht als „Nicht gesendet“ über der Liste, nicht in ihr.
  it('zeigt eine vorgemerkte Meldung als „Nicht gesendet“ über der Liste, bis sie gesendet ist', async () => {
    await schreibaktionEinreihen(1, 1, {
      art: 'meldung',
      daten: {
        absender: 'RTW 9',
        meldeweg: 'funk',
        inhalt: 'Vorgemerkte Lage',
        ereigniszeit: '2026-11-20 12:00:00',
        client_id: 'm-vorgemerkt',
      },
    });
    renderPage();
    await screen.findByText('Florian Nord 1');
    const abschnitt = await screen.findByRole('region', { name: 'Nicht gesendet' });
    expect(within(abschnitt).getByText(/RTW 9 · Vorgemerkte Lage/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Beantragte Meldungen' })).not.toBeInTheDocument();

    const [zeile] = await schreibaktionenLaden(1, 1);
    await act(async () => {
      await schreibaktionEntfernen(1, zeile.id!);
    });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Nicht gesendet' })).not.toBeInTheDocument(),
    );
  });

  // LLH-1758: Netz ist da, der Server antwortet 500 — das ist kein „offline“.
  it('meldet einen Serverfehler beim Anlegen als Serverfehler, nicht als offline', async () => {
    legeMeldungAn.mockRejectedValueOnce(
      new ApiError(500, 'Interner Fehler', { vomAnwendungsserver: true }),
    );
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Lage');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(
      await screen.findByText('Server-Fehler – Meldung von RTW 2 vorgemerkt, wird erneut gesendet'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Offline vorgemerkt/)).not.toBeInTheDocument();
  });

  it('merkt den vollständigen Wortlaut offline sichtbar vor', async () => {
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
    setzeOnline(false);
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Offline-Lage');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText('Offline vorgemerkt: Meldung von RTW 2')).toBeInTheDocument();
    expect(legeMeldungAn).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(1, 1)).toEqual([
      expect.objectContaining({
        aktion: expect.objectContaining({
          art: 'meldung',
          daten: expect.objectContaining({ absender: 'RTW 2', inhalt: 'Offline-Lage' }),
        }),
      }),
    ]);
  });

  it('trennt Offen/Abgeschlossen und zeigt Offen als Default', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 1, status: 'neu', ist_offen: true }),
      meldung({ id: 2, lfd_nr: 2, absender: 'RTW 9', status: 'erledigt', ist_offen: false }),
    ]);
    renderPage();
    // Default-Ansicht „Offen": nur nicht-erledigte sichtbar.
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.queryByText('RTW 9')).not.toBeInTheDocument();
    // Umschalten auf „Abgeschlossen": nur erledigte sichtbar (eigener Abruf, LFH-940).
    await userEvent.click(screen.getByText(/Abgeschlossen \(/));
    expect(await screen.findByText('RTW 9')).toBeInTheDocument();
    expect(screen.queryByText('Florian Nord 1')).not.toBeInTheDocument();
  });

  it('zeigt eine erledigte Meldung im Abgeschlossen-View mit Erledigt-Zeitpunkt und Quittungs-Read-back', async () => {
    // Abgeschlossen zeigt den Erledigt-Zeitpunkt (erledigt_at); die Quittungs-Achse (bestaetigt_at)
    // bleibt daneben bestehen.
    listeMeldungen.mockResolvedValue([
      meldung({
        id: 2,
        lfd_nr: 2,
        absender: 'RTW 9',
        status: 'erledigt',
        ist_offen: false,
        erledigt_at: '2026-06-12 09:30:00',
        bestaetigung_pflicht: true,
        ist_bestaetigt: true,
        bestaetigt_at: '2026-06-12 09:06:00',
        bestaetigt_von_name: 'Leit',
      }),
    ]);
    renderPage();
    await screen.findByText(/Abgeschlossen \(/);
    await userEvent.click(screen.getByText(/Abgeschlossen \(/));
    expect(await screen.findByText('RTW 9')).toBeInTheDocument();
    expect(screen.getByText(/^Erledigt:/)).toBeInTheDocument();
    expect(screen.getByText(/✓ Quittiert von Leit/)).toBeInTheDocument();
  });

  it('filtert nach Richtung extern (LFH-87)', async () => {
    renderPage();
    await screen.findByText('Florian Nord 1');
    await waehle('Richtung', 'Extern');
    await waitFor(() =>
      expect(listeMeldungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ richtung: 'extern' }),
      ),
    );
  });

  it('hält beim Filterwechsel die vorherige Liste samt Zählern, bis die neue da ist (LFH-351)', async () => {
    // Beim ersten Wechsel auf einen Richtungsfilter ist der neue Key kalt; ohne `placeholderData`
    // zeigte die Seite für die Dauer des Requests „Keine Meldungen" und „0 offen".
    // Offene Liste und Kennzahlen fragen je einmal (LFH-940); beide warten auf dieselbe Antwort.
    const wartende: ((m: Meldung[]) => void)[] = [];
    const antworte = (m: Meldung[]) => wartende.forEach((r) => r(m));
    listeMeldungen.mockImplementation((_id: number, f: { richtung?: string }) =>
      f.richtung === 'extern'
        ? new Promise<Meldung[]>((resolve) => {
            wartende.push(resolve);
          })
        : Promise.resolve([meldung()]),
    );
    renderPage();
    await screen.findByText('Florian Nord 1');
    await waehle('Richtung', 'Extern');
    await waitFor(() =>
      expect(listeMeldungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ richtung: 'extern' }),
      ),
    );
    // Während der Request läuft: alte Liste und Zähler stehen, kein Leerzustand.
    expect(screen.getByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.getByText('1 offen · 0 abgeschlossen')).toBeInTheDocument();
    expect(screen.queryByText('Keine Meldungen')).not.toBeInTheDocument();
    // Gegenaussage: sobald die Antwort da ist, gilt sie — das Platzhalten ist kein Einfrieren.
    antworte([]);
    expect(await screen.findByText('Keine Meldungen')).toBeInTheDocument();
    expect(screen.queryByText('Florian Nord 1')).not.toBeInTheDocument();
  });

  /**
   * LLH-1823: Beim ersten Laden und bei einem gescheiterten Abruf ist die Lage unbekannt, nicht
   * leer. „0 offen“, „Offen (0)“ und „Keine Meldungen“ wären eine falsche Aussage.
   */
  describe('Laden und Fehler ohne Bestand (LLH-1823)', () => {
    const OHNE_PLATZHALTER = 'script, style, [data-lfh="meta-platzhalter"]';

    it('zeigt beim ersten Laden das Skelett, keine Null und keinen Leerzustand', async () => {
      listeMeldungen.mockImplementation(() => new Promise<Meldung[]>(() => {}));
      renderPage();
      expect(await screen.findByLabelText('Inhalt wird geladen')).toBeInTheDocument();
      expect(screen.queryByText('Keine Meldungen')).not.toBeInTheDocument();
      expect(screen.queryByText(/0 offen/, { ignore: OHNE_PLATZHALTER })).not.toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Offen' })).toBeInTheDocument();
      expect(screen.queryByRole('radio', { name: /Offen \(0\)/ })).not.toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Abgeschlossen' })).toBeInTheDocument();
    });

    it('zeigt bei 500 den Abruffehler mit „Erneut abrufen“ und keine Null', async () => {
      listeMeldungen.mockRejectedValue(new ApiError(500, 'Interner Fehler'));
      renderPage();
      expect(await screen.findByText('Meldungen konnten nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Keine Meldungen')).not.toBeInTheDocument();
      expect(screen.queryByText(/\b0 offen/, { ignore: OHNE_PLATZHALTER })).not.toBeInTheDocument();
      expect(screen.getByText('— offen · — abgeschlossen')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Offen' })).toBeInTheDocument();

      // Erneut abrufen holt die Liste; danach steht sie normal da.
      listeMeldungen.mockResolvedValue([meldung()]);
      await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
      expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    });

    // Review a12ms7g9 (F9): ein Kaltstart ohne Netz hält den Abruf an; das ist ein Abruffehler,
    // kein endloses Laden.
    it('zeigt ohne Netz und ohne Stand den Abruffehler mit „Erneut abrufen“ und „—“ im Kopf', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
      client.setQueryData(einsatzKeys.einsatz(1), await ladeEinsatz(1));
      setzeOnline(false);
      renderPage(undefined, client);
      expect(await screen.findByText('Meldungen konnten nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Inhalt wird geladen')).not.toBeInTheDocument();
      expect(screen.getByText('— offen · — abgeschlossen')).toBeInTheDocument();
    });

    // Ohne Netz nicht geladen ist nicht leer (LLH-2376): die Kennzahlen zeigen „Stand unbekannt“,
    // keine „0“.
    it('zeigt ohne Netz und ohne Stand die Kennzahlen als unbekannt, keine Null (LLH-2376)', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
      client.setQueryData(einsatzKeys.einsatz(1), await ladeEinsatz(1));
      setzeOnline(false);
      renderPage(undefined, client);
      const band = await screen.findByRole('group', { name: 'Meldungen in Zahlen' });
      const wert = (titel: string) =>
        within(band)
          .getByText(titel)
          .closest('[data-lfh="kennzahl"]')!
          .querySelector('[data-lfh="kennzahl-wert"]')!.textContent;
      await screen.findByText('Meldungen konnten nicht geladen werden');
      for (const titel of ['Unbearbeitet', 'In Arbeit', 'Bestätigung überfällig', 'Erledigt']) {
        expect(wert(titel)).toBe('?');
      }
      expect(within(band).getAllByText('Stand unbekannt')).toHaveLength(4);
    });

    it('zeigt bei einem Fehler mit Bestand die Zeilen und den veralteten Stand', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderPage(undefined, client);
      await screen.findByText('Florian Nord 1');
      listeMeldungen.mockRejectedValue(new ApiError(500, 'Interner Fehler'));
      await act(() =>
        client.refetchQueries({ queryKey: einsatzKeys.meldungenPhase(1, 'offen', 'alle') }),
      );
      expect(
        await screen.findByText('Aktualisierung fehlgeschlagen · Stand womöglich veraltet'),
      ).toBeInTheDocument();
      expect(screen.getByText('Florian Nord 1')).toBeInTheDocument();
    });

    it('zeigt im Normalfall Zahlen in Kopf und Segmenten wie bisher', async () => {
      renderPage();
      await screen.findByText('Florian Nord 1');
      expect(screen.getByText('1 offen · 0 abgeschlossen')).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Offen (1)' })).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Abgeschlossen (0)' })).toBeInTheDocument();
    });
  });

  /**
   * Schnellaktion „Meldung erfassen“ der Sprungpalette (Spec `meldungseingang`, „Das
   * Meldungsformular öffnet sich über die Adresse“). Als Paar mit der Gegenaussage unten.
   */
  it('?neu=1 öffnet das Meldungsformular und räumt den Parameter', async () => {
    renderPage('/einsaetze/1/meldungen?neu=1');
    expect(
      (await screen.findAllByRole('button', { name: 'Formular schließen' })).length,
    ).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByTestId('loc-search')).toHaveTextContent(/^$/));
  });

  it('ohne ?neu=1 bleibt das Formular zu', async () => {
    renderPage();
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Formular schließen' })).not.toBeInTheDocument();
  });

  /**
   * Der Riegel selbst (Review vor dem PR): ohne Recht verbraucht `?neu=1` den Auftrag, und ein
   * später ankommendes Schreibrecht öffnet das Formular nicht nachträglich.
   */
  it('?neu=1 ohne Recht öffnet das Formular auch nicht, wenn das Recht danach kommt', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage('/einsaetze/1/meldungen?neu=1', client);
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('loc-search')).toHaveTextContent(/^$/));

    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));

    expect(await screen.findByRole('button', { name: 'Meldung erfassen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Formular schließen' })).not.toBeInTheDocument();
  });

  it('?neu=1 öffnet für Beobachter nichts, räumt aber den Parameter', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage('/einsaetze/1/meldungen?neu=1');
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('loc-search')).toHaveTextContent(/^$/));
    expect(screen.queryByRole('button', { name: 'Formular schließen' })).not.toBeInTheDocument();
  });

  it('Beobachter sieht Posteingang, aber keine Erfassung', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage();
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Meldung erfassen' })).not.toBeInTheDocument();
  });

  // --- Mitarbeit (LLH-1817) ---

  function alsMitarbeit() {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'mitarbeit',
      meine_rechte: rechteFuer('mitarbeit'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
  }

  it('Mitarbeit erfasst eine Meldung, aber ohne die Art „Lagemeldung“ und ohne deren Vorbelegung', async () => {
    alsMitarbeit();
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    expect(screen.getByRole('button', { name: 'Sofortmeldung' })).toBeInTheDocument();
    await userEvent.click(screen.getByText(/Weitere Angaben/));
    expect(
      screen.queryByRole('button', { name: 'Lagemeldung an übergeordnete Stelle' }),
    ).not.toBeInTheDocument();
    await oeffne('Meldungsart');
    const arten = optionenVon('Meldungsart');
    expect(arten).toContain('Sofortmeldung');
    expect(arten).not.toContain('Lagemeldung');
  });

  it('Mitarbeit sieht an der Karte kein Sichten, Bestätigen oder Zuweisen', async () => {
    alsMitarbeit();
    listeMeldungen.mockResolvedValue([meldung({ bestaetigung_pflicht: true })]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.queryByRole('button', { name: 'Sichten' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bestätigen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Bearbeiter|Zuweisen/i })).toBeNull();
  });

  it('Mitarbeit korrigiert die eigene Meldung, ohne die Art „Lagemeldung“ zur Wahl', async () => {
    alsMitarbeit();
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Die einzige Aktion steht als Knopf, ein Menü braucht es erst ab drei.
    expect(screen.queryByRole('button', { name: /Aktionen zu Meldung/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bearbeiten' }));
    await oeffne('Meldungsart');
    const arten = optionenVon('Meldungsart');
    expect(arten).toContain('Rückmeldung');
    expect(arten).not.toContain('Lagemeldung');
  });

  it.each([
    ['eine fremde Meldung', { erfasst_von_id: 2 }],
    ['eine Meldung in der Lage', { lagerelevant: true }],
    ['eine Lagemeldung', { meldungsart: 'lagemeldung' as const, lagerelevant: true }],
  ])('Mitarbeit korrigiert %s nicht', async (_name, abweichung) => {
    alsMitarbeit();
    listeMeldungen.mockResolvedValue([meldung(abweichung)]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aktionen zu Meldung/ })).not.toBeInTheDocument();
  });

  // --- Sichten/Status/Beobachter ---

  it('sichtet eine neue Meldung', async () => {
    setzeMeldungStatus.mockResolvedValue(meldung({ status: 'gesichtet' }));
    renderPage();
    await screen.findByText('Florian Nord 1');
    // „Sichten" ist die Vorwärtsbewegung einer neuen Meldung und steht als sichtbarer Knopf, ohne
    // Rückfrage (der Schritt ist umkehrbar).
    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledWith(1, 1, 'gesichtet'));
  });

  it('setzt eine Meldung auf erledigt', async () => {
    setzeMeldungStatus.mockResolvedValue(meldung({ status: 'erledigt' }));
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Die Meldung ist `neu` → „Als erledigt melden" ist der Sprung und liegt im Menü. Die
    // Rückfrage dort ist ein Dialog, kein Popconfirm.
    const menue = await oeffneAktionsmenue();
    await userEvent.click(within(menue).getByRole('menuitem', { name: /Als erledigt melden/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Als erledigt melden' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledWith(1, 1, 'erledigt'));
  });

  it('Beobachter sieht keine Status-Aktionen', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.queryByRole('button', { name: 'Sichten' })).not.toBeInTheDocument();
    // Ohne Schreibrecht gibt es gar keinen Auslöser. „Der Menüeintrag fehlt" wäre schwächer: ein
    // Menü, das nie existiert, hat trivial keinen Eintrag.
    expect(screen.queryByRole('button', { name: /Aktionen zu Meldung/ })).not.toBeInTheDocument();
  });

  // --- Übernahme in die Lage ---

  it('übernimmt eine Meldung in die Lage (ohne Verortung)', async () => {
    markiereLagerelevant.mockResolvedValue(meldung({ lagerelevant: true }));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: /In die Lage übernehmen/ }),
    );
    // Modal öffnet sich; ohne Koordinate direkt übernehmen. Ein Wort für den Vorgang (LLH-1046):
    // Menü, Dialog und Rückmeldung sagen „übernehmen“, nie „übergeben“.
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('In die Lage übernehmen')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(markiereLagerelevant).toHaveBeenCalledTimes(1));
    const [eid, mid, daten] = markiereLagerelevant.mock.calls[0];
    expect(eid).toBe(1);
    expect(mid).toBe(1);
    expect((daten as { lat?: number }).lat).toBeUndefined();
    expect((daten as { lon?: number }).lon).toBeUndefined();
    expect(await screen.findByText('In die Lage übernommen')).toBeInTheDocument();
    expect(screen.queryByText(/übergeben/)).toBeNull();
  });

  it('übernimmt eine Meldung in die Lage MIT Verortung (Ort und lat/lon im Request)', async () => {
    markiereLagerelevant.mockResolvedValue(meldung({ lagerelevant: true }));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: /In die Lage übernehmen/ }),
    );
    // Das Ortsfeld (LLH-2307) erkennt eine getippte Koordinate ohne Server.
    const ort = await screen.findByLabelText('Ort (optional)');
    await userEvent.type(ort, '51.16040, 10.45140');
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(markiereLagerelevant).toHaveBeenCalledTimes(1));
    const [eid, mid, daten] = markiereLagerelevant.mock.calls[0];
    expect(eid).toBe(1);
    expect(mid).toBe(1);
    expect(daten).toMatchObject({ lat: 51.1604, lon: 10.4514, ort: '51.16040, 10.45140' });
  });

  it('zeigt lagerelevante Meldung als markiert, ohne erneute Übergabe-Aktion', async () => {
    listeMeldungen.mockResolvedValue([meldung({ lagerelevant: true })]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.getByText('In der Lage ✓')).toBeInTheDocument();
    expect(screen.queryByText(/Lagerelevant/)).toBeNull();
    // Die Aktion muss im geöffneten Menü fehlen. Vor dem ersten Öffnen ist
    // `queryByRole('menuitem')` immer `null` (rc-dropdown mountet lazy). Dass andere Einträge
    // dastehen, belegt, dass das Menü aufging.
    const menue = await oeffneAktionsmenue();
    expect(within(menue).getAllByRole('menuitem').length).toBeGreaterThan(0);
    expect(
      within(menue).queryByRole('menuitem', { name: /In die Lage übernehmen/ }),
    ).not.toBeInTheDocument();
  });

  it('weist einer Meldung einen Bearbeiter zu', async () => {
    weiseBearbeiterZu.mockResolvedValue(
      meldung({ bearbeiter_id: 2, bearbeiter_name: 'Sani Schmidt' }),
    );
    renderPage();
    await screen.findByText('Florian Nord 1');
    // antd Select über combobox-Rolle+Name öffnen, dann den echten Options-Knoten klicken (Commit
    // über onChange).
    await userEvent.click(screen.getByRole('combobox', { name: 'Bearbeiter für Meldung 1' }));
    await userEvent.click(await screen.findByText('Sani Schmidt'));
    await waitFor(() => expect(weiseBearbeiterZu).toHaveBeenCalledWith(1, 1, 2));
  });

  // --- Sofortmeldung bestätigungspflichtig ---

  it('zeigt überfällige Sofortmeldung hervorgehoben und bestätigt sie', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({
        bestaetigung_pflicht: true,
        ist_bestaetigt: false,
        ist_ueberfaellig: true,
        prioritaet: 'sofort',
      }),
    ]);
    bestaetigeMeldung.mockResolvedValue(
      meldung({ bestaetigung_pflicht: true, ist_bestaetigt: true }),
    );
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Auf der Karte; dasselbe Wort steht seit LFH-959 auch als Kennzahl im Band darüber.
    const karte = document.querySelector('[data-meldung-id="1"]') as HTMLElement;
    expect(within(karte).getByText(/Bestätigung überfällig/)).toBeInTheDocument();
    // Link-Button „Bestätigen" öffnet Popconfirm; OK-Knopf heißt ebenfalls „Bestätigen".
    await userEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    const popconfirms = await screen.findAllByRole('button', { name: 'Bestätigen' });
    await userEvent.click(popconfirms[popconfirms.length - 1]);
    await waitFor(() => expect(bestaetigeMeldung).toHaveBeenCalledWith(1, 1));
  });

  it('zeigt eskalierte (auch ohne ist_ueberfaellig) Sofortmeldung als (eskaliert)', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({
        bestaetigung_pflicht: true,
        ist_bestaetigt: false,
        ist_ueberfaellig: false,
        eskaliert: true,
        prioritaet: 'sofort',
      }),
    ]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.getByText(/Bestätigung überfällig \(eskaliert\)/)).toBeInTheDocument();
  });

  it('zeigt bestätigte Sofortmeldung ohne Bestätigen-Aktion', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({
        bestaetigung_pflicht: true,
        ist_bestaetigt: true,
        bestaetigt_at: '2026-06-12 09:06:00',
        bestaetigt_von_name: 'Leit',
      }),
    ]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Bestätigt → Quittungs-Achse (QuittungIndikator) statt Status-Badge.
    expect(screen.getByText(/✓ Quittiert/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bestätigen' })).not.toBeInTheDocument();
    // „Bestätigen" ist ein sichtbarer Knopf und gehört in kein Menü — die zweite Hälfte belegt,
    // dass die Aktion nicht bloß dorthin gewandert ist.
    expect(
      within(await oeffneAktionsmenue()).queryByRole('menuitem', { name: /Bestätigen/ }),
    ).not.toBeInTheDocument();
  });

  // --- Meldung→Auftrag ---

  it('erteilt aus einer Meldung einen Auftrag, vorbefüllt mit Absender + Inhalt', async () => {
    erteileAuftragAusMeldung.mockResolvedValue(meldung({ auftrag_id: 42 }));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: /Auftrag erteilen/ }),
    );
    // Auftragstext ist mit „Absender: Inhalt" vorbelegt (Meldungsvorblendung).
    const textfeld = await screen.findByLabelText('Auftrag / Was');
    expect(textfeld).toHaveValue('Florian Nord 1: Deich instabil');
    // Minimal validen Empfänger über das Funktions-Freitextfeld ergänzen.
    await userEvent.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    // Submit-Button des Formulars heißt ebenfalls „Auftrag erteilen".
    const buttons = await screen.findAllByRole('button', { name: 'Auftrag erteilen' });
    await userEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(erteileAuftragAusMeldung).toHaveBeenCalledWith(
        1,
        1,
        expect.objectContaining({ auftrag_text: 'Florian Nord 1: Deich instabil' }),
      ),
    );
  });

  it('öffnet „Patient anlegen“ auch ohne Netz, dann ohne vorbelegte Einheit (LLH-1567)', async () => {
    listeMeldungen.mockResolvedValue([meldung({ lat: 53.07, lon: 8.81 })]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    setzeOnline(false);
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: 'Patient anlegen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Zu Meldung #1/)).toBeInTheDocument();

    // Beim Wiederverbinden lädt die Abfrage nach; die Maske bleibt dabei offen, statt zu
    // schließen und beim Wiederöffnen neu vorzubelegen.
    const fundort = within(dialog).getByLabelText('Fundort');
    await userEvent.clear(fundort);
    await userEvent.type(fundort, 'Bühne 3');
    let freigeben!: () => void;
    const antwort = new Promise<void>((r) => (freigeben = r));
    let angefragt = false;
    server.use(
      http.get('/api/incidents/:eid/persons/units', async () => {
        angefragt = true;
        await antwort;
        return HttpResponse.json([]);
      }),
    );
    setzeOnline(true);
    await waitFor(() => expect(angefragt).toBe(true));
    freigeben();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByLabelText('Fundort')).toHaveValue('Bühne 3');
  });

  it('belegt mit Netz keine Einheit aus veraltetem Cache vor (LLH-1567)', async () => {
    listeMeldungen.mockResolvedValue([meldung({ einheit_id: 5 })]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Der Cache kennt die Einheit noch, der Server hat sie inzwischen aufgelöst.
    client.setQueryData(einsatzKeys.personenEinheiten(1), [
      { id: 5, name: 'Streife 1', abschnitt_name: null },
    ]);
    server.use(http.get('/api/incidents/:eid/persons/units', () => HttpResponse.json([])));
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: 'Patient anlegen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Zu Meldung #1/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Streife 1')).not.toBeInTheDocument();
  });

  it('fragt die Einheiten auch bei frischem Cache neu ab (LLH-1567)', async () => {
    listeMeldungen.mockResolvedValue([meldung({ einheit_id: 5 })]);
    // Wie in der App: zehn Sekunden gilt der Cache als frisch.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 10_000 } },
    });
    client.setQueryData(einsatzKeys.personenEinheiten(1), [
      { id: 5, name: 'Streife 1', abschnitt_name: null },
    ]);
    server.use(http.get('/api/incidents/:eid/persons/units', () => HttpResponse.json([])));
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: 'Patient anlegen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Zu Meldung #1/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Streife 1')).not.toBeInTheDocument();
  });

  it('belegt nach gescheitertem Abruf keine Einheit aus dem Cache vor (LLH-1567)', async () => {
    listeMeldungen.mockResolvedValue([meldung({ einheit_id: 5 })]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(einsatzKeys.personenEinheiten(1), [
      { id: 5, name: 'Streife 1', abschnitt_name: null },
    ]);
    server.use(
      http.get('/api/incidents/:eid/persons/units', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: 'Patient anlegen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Zu Meldung #1/)).toBeInTheDocument();
    expect(within(dialog).queryByText('Streife 1')).not.toBeInTheDocument();
  });

  it('eigene Rolle ohne Schreibrecht in Aufträgen: „Auftrag erteilen“ gesperrt, Verknüpfen bleibt (LLH-2282)', async () => {
    const eigeneRolle = {
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: ['module:meldungen:record', 'module:meldungen:write'],
    } as Awaited<ReturnType<typeof ladeEinsatz>>;
    vi.mocked(ladeEinsatz).mockResolvedValueOnce(eigeneRolle);
    renderPage();
    await screen.findByText('Florian Nord 1');
    const menue = await oeffneAktionsmenue();
    expect(within(menue).queryByRole('menuitem', { name: 'Auftrag erteilen' })).toBeNull();
    expect(
      within(menue).getByRole('menuitem', { name: 'Auftrag erteilen (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
    // Verknüpfen ändert nur den Verweis: der Server fordert dort nur die Freigabe.
    expect(
      within(menue).getByRole('menuitem', { name: 'Mit Auftrag verknüpfen …' }),
    ).not.toHaveAttribute('aria-disabled', 'true');
  });

  // Der Verweis R-n liest nur: er hängt an der Freigabe der Personen, nicht am Schreibrecht dort.
  // Mitgelieferte Rollen ohne Personen-Schreibrecht sehen ihn wie vorher (Spec Ziel 6).
  it.each(['mitarbeit', 'beobachter'] as const)(
    '%s sieht den Verweis R-n auf den Patienten wie vorher (LLH-2282)',
    async (rolle) => {
      const einsatz = {
        id: 1,
        bezeichnung: 'Lage',
        status: 'aktiv',
        meine_rolle: rolle,
        meine_rechte: rechteFuer(rolle),
      } as Awaited<ReturnType<typeof ladeEinsatz>>;
      vi.mocked(ladeEinsatz).mockResolvedValueOnce(einsatz);
      listeMeldungen.mockResolvedValue([meldung({ patienten: [{ id: 5, registrier_nr: 12 }] })]);
      renderPage();
      await screen.findByText('Florian Nord 1');
      expect(await screen.findByRole('link', { name: '› R-012' })).toHaveAttribute(
        'href',
        '/einsaetze/1/personen/5',
      );
    },
  );

  it('eigene Rolle ohne Schreibrecht in Personen: „Patient anlegen“ gesperrt, R-n bleibt Verweis (LLH-2282)', async () => {
    const eigeneRolle = {
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: ['module:meldungen:record', 'module:meldungen:write'],
    } as Awaited<ReturnType<typeof ladeEinsatz>>;
    vi.mocked(ladeEinsatz).mockResolvedValueOnce(eigeneRolle);
    listeMeldungen.mockResolvedValue([meldung({ patienten: [{ id: 5, registrier_nr: 12 }] })]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.getByRole('link', { name: '› R-012' })).toBeInTheDocument();
    const menue = await oeffneAktionsmenue();
    expect(
      within(menue).getByRole('menuitem', { name: 'Patient anlegen (Keine Berechtigung)' }),
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('zeigt bei verknüpfter Meldung einen Backlink zum Auftrag statt der Erteilen-Aktion', async () => {
    listeMeldungen.mockResolvedValue([meldung({ auftrag_id: 42 })]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    const backlink = screen.getByRole('link', { name: /Auftrag/ });
    // Der Backlink selektiert den ausgelösten Auftrag (?auftrag=) statt nur die Liste.
    expect(backlink).toHaveAttribute('href', '/einsaetze/1/auftraege?auftrag=42');
    expect(screen.queryByRole('button', { name: 'Auftrag erteilen' })).not.toBeInTheDocument();
    // Und auch nicht im Menü — sonst prüfte die Aussage nur den Kartenkörper, in dem die Aktion
    // ohnehin nicht steht.
    const menue = await oeffneAktionsmenue();
    expect(within(menue).getAllByRole('menuitem').length).toBeGreaterThan(0);
    expect(
      within(menue).queryByRole('menuitem', { name: /Auftrag erteilen/ }),
    ).not.toBeInTheDocument();
  });

  it('Fast-Path-Button erfasst Sofortmeldung mit Bestätigungspflicht', async () => {
    legeMeldungAn.mockResolvedValue(meldung());
    renderPage();
    await screen.findByText('Florian Nord 1');
    // Inline-Formular: erst aufklappen (Icon → Name „plus …"), dann Fast-Path + Submit.
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.click(screen.getByRole('button', { name: /Sofortmeldung/ }));
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'MANV');
    // Der Kopf-Knopf heißt jetzt „Formular schließen" → „Erfassen" ist der Submit.
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() =>
      expect(legeMeldungAn).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          meldungsart: 'sofortmeldung',
          prioritaet: 'sofort',
          bestaetigung_pflicht: true,
        }),
        { offlineQueueBenutzerId: 1 },
      ),
    );
  });

  // --- Serienerfassung im Inline-Formular ---

  /** Formular aufklappen und eine vollständige Meldung eintippen. */
  async function oeffneUndFuelle(inhalt = 'Eingetroffen') {
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), inhalt);
  }

  it('lässt das Inline-Formular nach dem Senden offen und behält den Serienzustand', async () => {
    legeMeldungAn.mockResolvedValue(meldung());
    renderPage();
    await screen.findByText('Florian Nord 1');
    await oeffneUndFuelle();
    // Der Schalter steht per Vorgabe aus; der Absender unten belegt die Übernahme nur, wenn er hier
    // eingeschaltet wurde.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Werte behalten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(legeMeldungAn).toHaveBeenCalledTimes(1));

    // Das Formular steht nach dem Senden noch; ein Zuklappen unmountete es samt Zähler und
    // Wertübernahme.
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toBeInTheDocument();
    // Zähler und Wertübernahme leben im Formular: nur sie belegen, dass es nicht bloß neu montiert
    // wurde. Der Nachlade-Lauf nach invalidiere() darf sie nicht kippen.
    expect(await screen.findByText(/Erfasst: 1/)).toBeInTheDocument();
    expect(screen.getByLabelText('Absender')).toHaveValue('RTW 2');
    // Die Umschaltung ist auch in der Einbettung ohne eigene Card sichtbar (`card={false}` ist der
    // einzige Produktivpfad; die Formular-Tests rendern die Default-Card).
    expect(screen.getByRole('checkbox', { name: 'Werte behalten' })).toBeInTheDocument();
  });

  it('schließt das Inline-Formular nur auf ausdrückliche Nutzeraktion', async () => {
    legeMeldungAn.mockResolvedValue(meldung());
    renderPage();
    await screen.findByText('Florian Nord 1');
    await oeffneUndFuelle();
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(legeMeldungAn).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toBeInTheDocument();
    // Das Kreuz an der Card trägt als einziges ein aria-label — der Kopf-Umschalter heißt gleich,
    // hat seinen Namen aber aus dem Text.
    await userEvent.click(screen.getByLabelText('Formular schließen'));
    await waitFor(() =>
      expect(screen.queryByLabelText('Inhalt / Wortlaut')).not.toBeInTheDocument(),
    );
  });

  it('lässt den Wortlaut stehen, wenn das Anlegen fehlschlägt', async () => {
    legeMeldungAn.mockRejectedValue(new Error('Netz weg'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await oeffneUndFuelle('Wichtiger Wortlaut');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(legeMeldungAn).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Inhalt / Wortlaut')).toHaveValue('Wichtiger Wortlaut');
    expect(screen.getByLabelText('Absender')).toHaveValue('RTW 2');
  });

  // --- Deeplink-Selektion ?meldung= ---

  it('?meldung=<id> hebt die Ziel-Meldung hervor und räumt den Param', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 1, inhalt: 'Andere Meldung' }),
      meldung({ id: 5, lfd_nr: 5, inhalt: 'Ziel-Meldung' }),
    ]);
    const { container } = renderPage('/einsaetze/1/meldungen?meldung=5');
    await screen.findByText('Ziel-Meldung');
    const karte = container.querySelector('[data-meldung-id="5"]');
    expect(karte).toBeTruthy();
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(container.querySelector('[data-meldung-id="1"]')).not.toHaveAttribute(
      'data-hervorgehoben',
    );
    // apply-then-clean: der Selektions-Param ist aus der URL geräumt.
    await waitFor(() => expect(screen.getByTestId('loc-search').textContent).toBe(''));
  });

  /** Spec `seiten-zustaende`, „Deeplink auf ein Objekt, das es nicht gibt“ (LLH-1827). */
  it('?meldung=<id> ohne Meldung (404 des Einzelabrufs) zeigt den Hinweis, hebt nichts hervor und räumt die Adresse', async () => {
    listeMeldungen.mockResolvedValue([meldung({ id: 1, inhalt: 'Andere Meldung' })]);
    const { container } = renderPage('/einsaetze/1/meldungen?meldung=99999');
    expect(await screen.findByText('Meldung #99999 gibt es nicht (mehr)')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('loc-search').textContent).toBe(''));
    expect(container.querySelector('[data-hervorgehoben="true"]')).toBeNull();
    expect(screen.getByText('Andere Meldung')).toBeInTheDocument();

    // Ein Klick auf eine Karte schließt den Hinweis.
    await userEvent.click(screen.getByText('Andere Meldung'));
    expect(screen.queryByText('Meldung #99999 gibt es nicht (mehr)')).not.toBeInTheDocument();
  });

  it('?meldung=<id> einer erledigten Meldung schaltet auf die Abgeschlossen-Ansicht', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 1, inhalt: 'Offene Meldung', status: 'neu', ist_offen: true }),
      meldung({
        id: 9,
        lfd_nr: 9,
        inhalt: 'Erledigte Meldung',
        status: 'erledigt',
        ist_offen: false,
        erledigt_at: '2026-06-12 12:00:00',
      }),
    ]);
    const { container } = renderPage('/einsaetze/1/meldungen?meldung=9');
    // Ohne Umschaltung wäre die erledigte Meldung in der Default-Offen-Ansicht unsichtbar.
    expect(await screen.findByText('Erledigte Meldung')).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelector('[data-meldung-id="9"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
  });

  /**
   * Die neuen Meldungen stehen unter eigenem Kopf: die erste Frage der Triage ist „was hat noch
   * niemand angefasst", nicht „was ist am dringendsten". Innerhalb jeder Gruppe bleibt die
   * bisherige Ordnung.
   */
  it('stellt die neuen Meldungen unter einen eigenen Kopf mit korrekter Zahl', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 1, lfd_nr: 1, status: 'neu', inhalt: 'Erste neue' }),
      meldung({ id: 2, lfd_nr: 2, status: 'neu', inhalt: 'Zweite neue' }),
      meldung({ id: 3, lfd_nr: 3, status: 'gesichtet', inhalt: 'Bereits gesichtet' }),
      meldung({ id: 4, lfd_nr: 4, status: 'in_bearbeitung', inhalt: 'Läuft schon' }),
      // Die erledigte liegt in der Abgeschlossen-Ansicht und zählt in keinem der beiden Köpfe mit.
      meldung({ id: 5, lfd_nr: 5, status: 'erledigt', ist_offen: false, inhalt: 'Fertig' }),
    ]);
    renderPage();
    expect(await screen.findByText('Neu (2)')).toBeInTheDocument();
    expect(screen.getByText('In Arbeit (2)')).toBeInTheDocument();
  });

  it('bietet nach dem Sichten den Rückweg auf den vorherigen Status an', async () => {
    setzeMeldungStatus.mockResolvedValue(meldung({ status: 'gesichtet' }));
    renderPage();
    await screen.findByText('Deich instabil');
    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledWith(1, 1, 'gesichtet'));

    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    // Zurück auf den Stand vor dem Klick, nicht auf einen erratenen Anfang.
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenLastCalledWith(1, 1, 'neu'));
  });

  /**
   * Wer aus einer Meldung einen Auftrag erteilt, hat sie bearbeitet: die Quellmeldung geht auf „In
   * Bearbeitung".
   */
  it('setzt die Quellmeldung auf „In Bearbeitung", wenn aus ihr ein Auftrag wird', async () => {
    erteileAuftragAusMeldung.mockResolvedValue({ id: 5 });
    setzeMeldungStatus.mockResolvedValue(meldung({ status: 'in_bearbeitung' }));
    renderPage();
    await screen.findByText('Deich instabil');

    const menue = await oeffneAktionsmenue();
    await userEvent.click(within(menue).getByText(/Auftrag erteilen/));
    const text = await screen.findByLabelText('Auftrag / Was');
    await userEvent.type(text, 'Riegelstellung');
    expect(text).toHaveValue('Florian Nord 1: Deich instabilRiegelstellung');
    await userEvent.type(screen.getByLabelText('Empfänger'), 'EA Nord{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    await waitFor(() => expect(erteileAuftragAusMeldung).toHaveBeenCalled());
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledWith(1, 1, 'in_bearbeitung'));
  });

  it('lässt eine bereits laufende Meldung beim Auftrag-Erteilen in Ruhe', async () => {
    listeMeldungen.mockResolvedValue([meldung({ status: 'in_bearbeitung' })]);
    erteileAuftragAusMeldung.mockResolvedValue({ id: 5 });
    renderPage();
    await screen.findByText('Deich instabil');

    const menue = await oeffneAktionsmenue();
    await userEvent.click(within(menue).getByText(/Auftrag erteilen/));
    const text = await screen.findByLabelText('Auftrag / Was');
    await userEvent.type(text, 'Riegelstellung');
    expect(text).toHaveValue('Florian Nord 1: Deich instabilRiegelstellung');
    await userEvent.type(screen.getByLabelText('Empfänger'), 'EA Nord{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    await waitFor(() => expect(erteileAuftragAusMeldung).toHaveBeenCalled());
    // Ohne diesen Riegel schriebe die Seite denselben Status noch einmal — ein PATCH samt
    // Invalidierung und Live-Ereignis für nichts.
    expect(setzeMeldungStatus).not.toHaveBeenCalled();
  });

  it('lässt eine leere Gruppe ganz weg, statt „Neu (0)" zu zeigen', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 3, lfd_nr: 3, status: 'gesichtet', inhalt: 'Bereits gesichtet' }),
    ]);
    renderPage();
    expect(await screen.findByText('In Arbeit (1)')).toBeInTheDocument();
    expect(screen.queryByText(/^Neu \(/)).not.toBeInTheDocument();
  });

  it('verdichtet die Mengen im Kennzahlenband — aus derselben Liste wie die Gruppen', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ id: 1, lfd_nr: 1, status: 'neu' }),
      meldung({
        id: 2,
        lfd_nr: 2,
        status: 'gesichtet',
        bestaetigung_pflicht: true,
        ist_ueberfaellig: true,
      }),
      meldung({ id: 3, lfd_nr: 3, status: 'erledigt' }),
    ]);
    renderPage();
    const band = await screen.findByRole('group', { name: 'Meldungen in Zahlen' });
    const wert = (titel: string) =>
      within(band)
        .getByText(titel)
        .closest('[data-lfh="kennzahl"]')!
        .querySelector('[data-lfh="kennzahl-wert"]')!.textContent;
    await waitFor(() => expect(wert('Unbearbeitet')).toBe('1'));
    expect(wert('In Arbeit')).toBe('1');
    // Derselbe Wortlaut wie Modulzähler und Lage-Dashboard (LFH-959).
    expect(wert('Bestätigung überfällig')).toBe('1');
    expect(wert('Erledigt')).toBe('1');
    expect(screen.queryByText(/Alarmiert/)).not.toBeInTheDocument();
    // Auf der Karte steht dasselbe Wort im Chip, kein eigenes „Alarm" daneben.
    const karte = document.querySelector('[data-meldung-id="2"]') as HTMLElement;
    expect(within(karte).getByText('Bestätigung überfällig')).toBeInTheDocument();
    expect(within(karte).queryByText(/^\s*Alarm\s*$/)).not.toBeInTheDocument();
  });
});

/**
 * Ablehnungen am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): Erfassen im Paneel,
 * Status, Bearbeiter und Bestätigen an der Karte, Lage-Übergabe und Auftrag im Dialog, Rückgängig
 * im Seitenhinweis; kein Fehler-Toast.
 */
describe('MeldungenPage · Ablehnung am Ort (LFH-1077)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([meldung()]);
  });
  afterEach(() => {
    for (const m of [
      legeMeldungAn,
      setzeMeldungStatus,
      weiseBearbeiterZu,
      markiereLagerelevant,
      bestaetigeMeldung,
      erteileAuftragAusMeldung,
    ])
      m.mockReset();
  });

  const karte = (id = 1) => document.querySelector(`[data-meldung-id="${id}"]`) as HTMLElement;
  const seitenHinweis = () =>
    waitFor(() => {
      const h = document.querySelector<HTMLElement>('[data-lfh="seiten-beschreibung"]');
      expect(h).not.toBeNull();
      return h as HTMLElement;
    });
  const paneel = () => within(screen.getByRole('region', { name: 'Neue Meldung erfassen' }));
  /** Der offene Dialog; rc-dialog lässt einen schließenden in jsdom stehen. */
  const offenerDialog = () =>
    waitFor(() => {
      const offen = screen
        .getAllByRole('dialog')
        .filter((d) => d.closest('.ant-zoom-leave') == null);
      expect(offen).toHaveLength(1);
      return offen[0];
    });

  async function erfasse() {
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    await userEvent.type(paneel().getByLabelText('Absender'), 'RTW 2');
    await userEvent.type(paneel().getByLabelText('Inhalt / Wortlaut'), 'Eingetroffen');
    await userEvent.click(paneel().getByRole('button', { name: 'Erfassen' }));
  }

  it('Erfassen: der Grund steht im Paneel, der Wortlaut bleibt, kein Toast', async () => {
    legeMeldungAn.mockRejectedValue(new ApiError(422, 'Absender unbekannt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await erfasse();

    const grund = await paneel().findByRole('alert');
    expect(grund).toHaveTextContent('Meldung nicht erfasst');
    expect(grund).toHaveTextContent('Absender unbekannt');
    expect(paneel().getByLabelText('Inhalt / Wortlaut')).toHaveValue('Eingetroffen');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Erfassen: das nächste Absenden räumt, das Paneel bleibt bis zur Antwort', async () => {
    legeMeldungAn
      .mockRejectedValueOnce(new ApiError(422, 'Absender unbekannt'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await erfasse();
    await paneel().findByText('Absender unbekannt');

    await userEvent.click(paneel().getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(legeMeldungAn).toHaveBeenCalledTimes(2));
    expect(paneel().queryByText('Absender unbekannt')).toBeNull();
    expect(paneel().getByRole('button', { name: 'Formular schließen' })).toBeDisabled();
  });

  it('Erfassen: Zuklappen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    legeMeldungAn.mockRejectedValue(new ApiError(422, 'Absender unbekannt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await erfasse();
    await paneel().findByText('Absender unbekannt');

    await userEvent.click(paneel().getByRole('button', { name: 'Formular schließen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
    expect(paneel().queryByRole('alert')).toBeNull();
  });

  it('Status: der Grund steht an genau dieser Karte, kein Toast', async () => {
    listeMeldungen.mockResolvedValue([meldung(), meldung({ id: 2, lfd_nr: 2, absender: 'B' })]);
    setzeMeldungStatus.mockRejectedValue(new ApiError(422, 'Übergang nicht erlaubt'));
    renderPage();
    await screen.findByText('B');
    await userEvent.click(within(karte(1)).getByRole('button', { name: 'Sichten' }));

    expect(await within(karte(1)).findByText('Übergang nicht erlaubt')).toHaveAttribute(
      'data-fehler',
    );
    expect(karte(2).querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /** `useMutation` verfolgt nur den letzten Aufruf; der Grund kommt aus den Callbacks. */
  it('Status: zwei Karten nebenläufig, die Ablehnung steht an ihrer Karte', async () => {
    listeMeldungen.mockResolvedValue([meldung(), meldung({ id: 2, lfd_nr: 2, absender: 'B' })]);
    let lehneAb: (e: Error) => void = () => {};
    setzeMeldungStatus.mockImplementation((_e: number, mid: number) =>
      mid === 1
        ? new Promise((_r, reject) => (lehneAb = reject))
        : Promise.resolve(meldung({ id: 2, status: 'gesichtet' })),
    );
    renderPage();
    await screen.findByText('B');
    await userEvent.click(within(karte(1)).getByRole('button', { name: 'Sichten' }));
    await userEvent.click(within(karte(2)).getByRole('button', { name: 'Sichten' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledTimes(2));
    await act(async () => lehneAb(new ApiError(409, 'Zwischenzeitlich geändert')));

    expect(await within(karte(1)).findByText('Zwischenzeitlich geändert')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(1);
    // Karte 2 hat Erfolg und damit ihren Rückgängig-Toast; ein Fehler-Toast fehlt.
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
  });

  it('Bearbeiter: der Grund steht an der Karte, die nächste Aktion dort räumt ihn', async () => {
    weiseBearbeiterZu.mockRejectedValue(new ApiError(422, 'Kein Mitglied'));
    setzeMeldungStatus.mockImplementation(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('combobox', { name: 'Bearbeiter für Meldung 1' }));
    await userEvent.click(await screen.findByText('Sani Schmidt'));

    expect(await within(karte()).findByText('Kein Mitglied')).toHaveAttribute('data-fehler');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    await userEvent.click(within(karte()).getByRole('button', { name: 'Sichten' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledTimes(1));
    expect(within(karte()).queryByText('Kein Mitglied')).toBeNull();
  });

  it('Bestätigen: der Grund steht an der Karte, kein Toast', async () => {
    listeMeldungen.mockResolvedValue([
      meldung({ bestaetigung_pflicht: true, ist_ueberfaellig: true }),
    ]);
    bestaetigeMeldung.mockRejectedValue(new ApiError(409, 'Bereits bestätigt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(within(karte()).getByRole('button', { name: 'Bestätigen' }));
    const pop = await screen.findByRole('tooltip');
    await userEvent.click(within(pop).getByRole('button', { name: 'Bestätigen' }));

    expect(await within(karte()).findByText('Bereits bestätigt')).toHaveAttribute('data-fehler');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Status: wechselt die Ansicht vor der Antwort, steht der Grund im Seitenhinweis', async () => {
    let lehneAb: (e: Error) => void = () => {};
    setzeMeldungStatus.mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneAb = reject)),
    );
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await userEvent.click(screen.getByText(/^Abgeschlossen \(/));
    await waitFor(() => expect(karte()).toBeNull());
    await act(async () => lehneAb(new ApiError(422, 'Übergang nicht erlaubt')));

    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Meldung #1 nicht geändert');
    expect(grund).toHaveTextContent('Übergang nicht erlaubt');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    await userEvent.click(screen.getByText(/^Offen \(/));
    expect(await within(karte()).findByText('Übergang nicht erlaubt')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();
  });

  /** Gewandert in „Abgeschlossen“ hat die Karte keine Aktion mehr, die den Grund räumte. */
  it('Status: wandert die Karte nach der Ablehnung, lässt sich der Hinweis schließen', async () => {
    setzeMeldungStatus.mockRejectedValue(new ApiError(409, 'Zwischenzeitlich erledigt'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(undefined, qc);
    await screen.findByText('Florian Nord 1');
    await userEvent.click(within(karte()).getByRole('button', { name: 'Sichten' }));
    await within(karte()).findByText('Zwischenzeitlich erledigt');

    // Ein fremder Abschluss kommt als Ereignis an: die Karte steht nun unter „Abgeschlossen“.
    listeMeldungen.mockResolvedValue([
      meldung({ status: 'erledigt', ist_offen: false, erledigt_at: '2026-06-12 09:30:00' }),
    ]);
    await act(() => qc.invalidateQueries());
    await waitFor(() => expect(karte()).toBeNull());

    const hinweis = await seitenHinweis();
    const grund = await within(hinweis).findByRole('alert');
    expect(grund).toHaveTextContent('Meldung #1 nicht geändert');
    expect(grund).toHaveTextContent('Zwischenzeitlich erledigt');

    await userEvent.click(within(hinweis).getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull(),
    );
    // Verworfen, nicht nur ausgeblendet: auch an der Karte steht er nicht mehr.
    await userEvent.click(screen.getByText(/^Abgeschlossen \(/));
    await waitFor(() => expect(karte()).not.toBeNull());
    expect(karte().querySelector('[data-fehler]')).toBeNull();
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();
  });

  it('Status: alle Gründe ohne gezeigte Karte stehen im Seitenhinweis', async () => {
    listeMeldungen.mockResolvedValue([meldung(), meldung({ id: 2, lfd_nr: 2, absender: 'B' })]);
    setzeMeldungStatus
      .mockRejectedValueOnce(new ApiError(422, 'Übergang nicht erlaubt'))
      .mockRejectedValueOnce(new ApiError(409, 'Zwischenzeitlich geändert'));
    renderPage();
    await screen.findByText('B');
    await userEvent.click(within(karte(1)).getByRole('button', { name: 'Sichten' }));
    await userEvent.click(within(karte(2)).getByRole('button', { name: 'Sichten' }));
    await within(karte(2)).findByText('Zwischenzeitlich geändert');

    await userEvent.click(screen.getByText(/^Abgeschlossen \(/));
    await waitFor(() => expect(karte(1)).toBeNull());
    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Meldung #1 · Übergang nicht erlaubt');
    expect(grund).toHaveTextContent('Meldung #2 · Zwischenzeitlich geändert');
  });

  it('Status: solange die andere Ansicht lädt, springt kein Grund in den Seitenhinweis', async () => {
    setzeMeldungStatus.mockRejectedValue(new ApiError(422, 'Übergang nicht erlaubt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(within(karte()).getByRole('button', { name: 'Sichten' }));
    await within(karte()).findByText('Übergang nicht erlaubt');

    const aufrufe = listeMeldungen.mock.calls.length;
    let liefere: (l: Meldung[]) => void = () => {};
    listeMeldungen.mockImplementationOnce(() => new Promise((r) => (liefere = r)));
    await userEvent.click(screen.getByText(/^Abgeschlossen \(/));
    await waitFor(() => expect(listeMeldungen.mock.calls.length).toBeGreaterThan(aufrufe));
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();

    await act(async () => liefere([meldung()]));
    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Übergang nicht erlaubt');
  });

  it('Rückgängig: abgelehnte Rücknahme im Seitenhinweis, die nächste räumt', async () => {
    setzeMeldungStatus
      .mockResolvedValueOnce(meldung({ status: 'gesichtet' }))
      .mockRejectedValueOnce(new ApiError(422, 'Rücknahme nicht erlaubt'))
      .mockResolvedValueOnce(meldung({ status: 'gesichtet' }))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));

    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht zurückgenommen');
    expect(grund).toHaveTextContent('Rücknahme nicht erlaubt');
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(0);
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledTimes(3));
    const rueckgaengig = await screen.findAllByRole('button', { name: 'Rückgängig' });
    await userEvent.click(rueckgaengig[rueckgaengig.length - 1]);
    await waitFor(() => expect(setzeMeldungStatus).toHaveBeenCalledTimes(4));
    expect(screen.queryByText('Rücknahme nicht erlaubt')).toBeNull();
  });

  async function oeffneLage() {
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: /In die Lage übernehmen/ }),
    );
    return offenerDialog();
  }

  it('Lage: der Dialog bleibt bei einer Ablehnung offen, mit Text und Grund', async () => {
    markiereLagerelevant.mockRejectedValue(new ApiError(409, 'Schon übergeben'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await oeffneLage();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht übernommen');
    expect(grund).toHaveTextContent('Schon übergeben');
    expect(within(dialog).getByLabelText('Lage-Text')).toHaveValue('Deich instabil');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Lage: wartet auf die Antwort, sperrt Abbrechen, das nächste Absenden räumt', async () => {
    markiereLagerelevant
      .mockRejectedValueOnce(new ApiError(409, 'Schon übergeben'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await oeffneLage();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(markiereLagerelevant).toHaveBeenCalledTimes(2));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
  });

  it('Lage: Abbrechen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    markiereLagerelevant.mockRejectedValue(new ApiError(409, 'Schon übergeben'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await oeffneLage();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    const wieder = await oeffneLage();
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });

  async function erteileAuftrag() {
    await userEvent.click(within(await oeffneAktionsmenue()).getByText(/Auftrag erteilen/));
    const dialog = await offenerDialog();
    const text = within(dialog).getByLabelText('Auftrag / Was');
    await userEvent.type(text, 'Riegelstellung');
    expect(text).toHaveValue('Florian Nord 1: Deich instabilRiegelstellung');
    await userEvent.type(within(dialog).getByLabelText('Empfänger'), 'EA Nord{Enter}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
    return dialog;
  }

  it('Auftrag: der Dialog bleibt bei einer Ablehnung offen, mit Grund, kein Toast', async () => {
    erteileAuftragAusMeldung.mockRejectedValue(new ApiError(422, 'Empfänger unbekannt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await erteileAuftrag();

    const grund = await within(dialog).findByRole('alert');
    expect(grund).toHaveTextContent('Auftrag nicht erteilt');
    expect(grund).toHaveTextContent('Empfänger unbekannt');
    expect(within(dialog).getByLabelText('Auftrag / Was')).toHaveValue(
      'Florian Nord 1: Deich instabilRiegelstellung',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    expect(setzeMeldungStatus).not.toHaveBeenCalled();
  });

  it('Auftrag: wartet auf die Antwort, ohne Ausweg, und das nächste Absenden räumt', async () => {
    erteileAuftragAusMeldung
      .mockRejectedValueOnce(new ApiError(422, 'Empfänger unbekannt'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await erteileAuftrag();
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(erteileAuftragAusMeldung).toHaveBeenCalledTimes(2));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(dialog.closest('.ant-zoom-leave')).toBeNull();
  });

  it('Auftrag: Schließen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    erteileAuftragAusMeldung.mockRejectedValue(new ApiError(422, 'Empfänger unbekannt'));
    renderPage();
    await screen.findByText('Florian Nord 1');
    const dialog = await erteileAuftrag();
    await within(dialog).findByRole('alert');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    await userEvent.click(within(await oeffneAktionsmenue()).getByText(/Auftrag erteilen/));
    const wieder = await offenerDialog();
    expect(within(wieder).queryByRole('alert')).toBeNull();
  });

  /** Die Route hat keinen `key`: ein offener Dialog schriebe sonst mit der alten Meldung hierher. */
  it.each([
    ['Lage', /In die Lage übernehmen/],
    ['Auftrag', /Auftrag erteilen/],
  ])('%s: ein Einsatzwechsel schließt den offenen Dialog', async (_name, eintrag) => {
    renderPage();
    await screen.findByText('Florian Nord 1');
    await userEvent.click(within(await oeffneAktionsmenue()).getByText(eintrag));
    await offenerDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
    await waitFor(() => expect(listeMeldungen).toHaveBeenCalledWith(2, expect.anything()));
    await screen.findByText('Florian Nord 1');
    await waitFor(() =>
      expect(
        screen.queryAllByRole('dialog').filter((d) => d.closest('.ant-zoom-leave') == null),
      ).toHaveLength(0),
    );
  });

  it('Auftrag: eine Antwort aus dem vorigen Einsatz sperrt und meldet den Dialog nicht', async () => {
    let lehneAb: ((e: Error) => void) | null = null;
    erteileAuftragAusMeldung.mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneAb = reject)),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    await erteileAuftrag();
    await waitFor(() => expect(lehneAb).not.toBeNull());

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
    await waitFor(() => expect(listeMeldungen).toHaveBeenCalledWith(2, expect.anything()));
    await screen.findByText('Florian Nord 1');
    await userEvent.click(within(await oeffneAktionsmenue()).getByText(/Auftrag erteilen/));
    const dialog = await offenerDialog();
    // Das laufende Erteilen des vorigen Einsatzes sperrt hier kein Schließen.
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeEnabled();
    act(() => lehneAb?.(new ApiError(422, 'Empfänger unbekannt')));
    await waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('meldet Ablehnungen aus dem vorigen Einsatz nicht im neuen', async () => {
    let lehneStatusAb: (e: Error) => void = () => {};
    let lehneAnlegenAb: (e: Error) => void = () => {};
    setzeMeldungStatus.mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneStatusAb = reject)),
    );
    legeMeldungAn.mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneAnlegenAb = reject)),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(undefined, client);
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Sichten' }));
    await erfasse();
    await waitFor(() => expect(legeMeldungAn).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
    await waitFor(() => expect(listeMeldungen).toHaveBeenCalledWith(2, expect.anything()));
    act(() => {
      lehneStatusAb(new ApiError(422, 'Übergang nicht erlaubt'));
      lehneAnlegenAb(new ApiError(422, 'Absender unbekannt'));
    });
    // Erst prüfen, wenn beide Ablehnungen angekommen sind und die Beobachter sie gesehen haben.
    await waitFor(() =>
      expect(
        client.getMutationCache().findAll({ predicate: (m) => m.state.status === 'error' }),
      ).toHaveLength(2),
    );
    await act(() => new Promise((r) => setTimeout(r, 20)));
    await screen.findByText('Florian Nord 1');
    expect(screen.queryByText('Übergang nicht erlaubt')).toBeNull();
    expect(screen.queryByText('Absender unbekannt')).toBeNull();
    // Das laufende Erfassen des vorigen Einsatzes hält das Paneel hier nicht offen.
    expect(paneel().getByRole('button', { name: 'Formular schließen' })).toBeEnabled();
  });

  // ── Mutationsproben (LFH-1140) ───────────────────────────────────────────────────

  /**
   * Die vorläufige Liste nach einem Richtungswechsel ist noch die alte (`placeholderData`): fehlt die
   * Karte dort, hat ihr Grund trotzdem keinen Ort verloren.
   */
  it('Status: solange die neue Richtung vorläufig die alte Liste zeigt, springt kein Grund in den Seitenhinweis', async () => {
    const intern = meldung();
    const extern = meldung({ id: 2, lfd_nr: 2, absender: 'Pumpe Süd', richtung: 'extern' });
    // Offene Liste und Kennzahlen fragen je einmal; beide warten auf dieselbe Antwort.
    const wartende: ((l: Meldung[]) => void)[] = [];
    listeMeldungen.mockImplementation((_id: number, f: { richtung?: string }) =>
      f.richtung === 'extern'
        ? Promise.resolve([extern])
        : f.richtung === 'intern'
          ? new Promise<Meldung[]>((r) => {
              wartende.push(r);
            })
          : Promise.resolve([intern, extern]),
    );
    setzeMeldungStatus.mockRejectedValue(new ApiError(422, 'Übergang nicht erlaubt'));
    renderPage();
    await screen.findByText('Pumpe Süd');
    await userEvent.click(within(karte(1)).getByRole('button', { name: 'Sichten' }));
    await within(karte(1)).findByText('Übergang nicht erlaubt');

    // In „Extern“ fehlt die Karte wirklich: der Grund steht im Seitenhinweis.
    await waehle('Richtung', 'Extern');
    await waitFor(() => expect(karte(1)).toBeNull());
    await within(await seitenHinweis()).findByRole('alert');

    // „Intern“ lädt, bis dahin steht die Liste aus „Extern“ — ohne die Karte, aber nur vorläufig.
    await waehle('Richtung', 'Intern');
    await waitFor(() =>
      expect(listeMeldungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ richtung: 'intern' }),
      ),
    );
    expect(karte(2)).not.toBeNull();
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();

    await act(async () => wartende.forEach((r) => r([intern])));
    await waitFor(() => expect(karte(1)).not.toBeNull());
    expect(await within(karte(1)).findByText('Übergang nicht erlaubt')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();
  });

  /**
   * Ein Erfolg schließt nur den Dialog, aus dem er kam (`ohneDialogZu`). Abbrechen ist während des
   * Laufs gesperrt; ein anderer Dialog öffnet sich nur über einen Einsatzwechsel. Zwei Wege, je
   * einer für die beiden Hälften der Prüfung: dieselbe Meldungsnummer im anderen Einsatz und eine
   * andere Meldung nach der Rückkehr in den alten Einsatz.
   */
  describe.each([
    {
      dialog: 'Lage',
      mutation: markiereLagerelevant,
      oeffne: async (lfdNr: number) => {
        await userEvent.click(
          within(await oeffneAktionsmenue(lfdNr)).getByRole('menuitem', {
            name: /In die Lage übernehmen/,
          }),
        );
        return offenerDialog();
      },
      sende: (dialog: HTMLElement) =>
        userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' })),
      ergebnis: () => meldung({ lagerelevant: true }),
    },
    {
      dialog: 'Auftrag',
      mutation: erteileAuftragAusMeldung,
      oeffne: async (lfdNr: number) => {
        await userEvent.click(
          within(await oeffneAktionsmenue(lfdNr)).getByText(/Auftrag erteilen/),
        );
        return offenerDialog();
      },
      sende: async (dialog: HTMLElement) => {
        const text = within(dialog).getByLabelText('Auftrag / Was');
        await userEvent.type(text, 'Riegelstellung');
        expect(text).toHaveValue('Florian Nord 1: Deich instabilRiegelstellung');
        await userEvent.type(within(dialog).getByLabelText('Empfänger'), 'EA Nord{Enter}');
        await userEvent.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
      },
      ergebnis: () => ({ id: 30 }),
    },
  ])(
    '$dialog: eine späte Antwort schließt keinen fremden Dialog',
    ({ mutation, oeffne, sende, ergebnis }) => {
      async function sendeUndWechsle() {
        let liefere: (() => void) | null = null;
        mutation.mockImplementationOnce(() => new Promise((r) => (liefere = () => r(ergebnis()))));
        setzeMeldungStatus.mockResolvedValue(meldung({ status: 'in_bearbeitung' }));
        listeMeldungen.mockResolvedValue([
          meldung(),
          meldung({ id: 2, lfd_nr: 2, absender: 'Pumpe Süd' }),
        ]);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        renderPage(undefined, client);
        await screen.findByText('Pumpe Süd');
        await sende(await oeffne(1));
        await waitFor(() => expect(liefere).not.toBeNull());
        await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
        await waitFor(() => expect(listeMeldungen).toHaveBeenCalledWith(2, expect.anything()));
        await screen.findByText('Pumpe Süd');
        return { liefere: () => liefere!(), client };
      }

      async function nachDerAntwort(client: QueryClient, dialog: HTMLElement) {
        await waitFor(() =>
          expect(client.getMutationCache().getAll()[0]?.state.status).toBe('success'),
        );
        await act(() => new Promise((r) => setTimeout(r, 20)));
        expect(dialog.closest('.ant-zoom-leave')).toBeNull();
        expect(
          screen.queryAllByRole('dialog').filter((d) => d.closest('.ant-zoom-leave') == null),
        ).toHaveLength(1);
      }

      it('dieselbe Meldungsnummer im anderen Einsatz bleibt offen', async () => {
        const { liefere, client } = await sendeUndWechsle();
        const dialog = await oeffne(1);
        act(() => liefere());
        await nachDerAntwort(client, dialog);
      });

      it('eine andere Meldung nach der Rückkehr bleibt offen', async () => {
        const { liefere, client } = await sendeUndWechsle();
        await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 1' }));
        await screen.findByText('Pumpe Süd');
        const dialog = await oeffne(2);
        act(() => liefere());
        await nachDerAntwort(client, dialog);
      });
    },
  );
});

describe('MeldungenPage · Übernahme an der Meldung (LLH-1075, design.md D14)', () => {
  const neu = {
    id: 20,
    einsatz_id: 1,
    name: 'Florian Nachbar 3',
    abschnitt_id: null,
    abschnitt_name: null,
    ueber_einheit_id: null,
    unangemeldet: true,
    nicht_uebernommen_seit: '2026-10-16 12:00:00',
    fahrzeug_mitglieder: [],
  };
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([
      meldung({ id: 5, lfd_nr: 5, absender: 'BR Alpha', einheit_id: 20 }),
      meldung({ id: 6, lfd_nr: 6, absender: 'Florian Süd', einheit_id: null }),
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([neu] as never);
  });

  it('die Meldung trägt „Übernehmen“ und „Abweisen“, die übrige nicht', async () => {
    renderPage();
    const karte = (await screen.findByText('BR Alpha')).closest('[data-meldung-id]') as HTMLElement;
    expect(await within(karte).findByRole('button', { name: 'Übernehmen' })).toBeInTheDocument();
    expect(within(karte).getByRole('button', { name: 'Abweisen' })).toBeInTheDocument();
    const andere = screen.getByText('Florian Süd').closest('[data-meldung-id]') as HTMLElement;
    expect(within(andere).queryByRole('button', { name: 'Übernehmen' })).toBeNull();
  });

  it('nach der Übernahme verschwinden die Knöpfe', async () => {
    uebernehmeEinheit.mockResolvedValue({ ...neu, nicht_uebernommen_seit: null });
    renderPage();
    const karte = (await screen.findByText('BR Alpha')).closest('[data-meldung-id]') as HTMLElement;
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...neu, nicht_uebernommen_seit: null },
    ] as never);
    await userEvent.click(await within(karte).findByRole('button', { name: 'Übernehmen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(uebernehmeEinheit).toHaveBeenCalledWith(1, 20, {}));
    await waitFor(() =>
      expect(within(karte).queryByRole('button', { name: 'Abweisen' })).toBeNull(),
    );
  });

  // Abweisen entlässt die Fahrzeuge (Server: Schreibrecht Fahrzeuge, LLH-2525). Eine eigene Rolle,
  // die Meldungen und Einheiten schreibt, aber nicht Fahrzeuge, übernimmt nur.
  it('eigene Rolle ohne Schreibrecht in Fahrzeugen: „Übernehmen“ ja, „Abweisen“ nicht (LLH-2525)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: null,
      meine_rechte: ['module:meldungen:write', 'module:einheiten:write'],
    } as unknown as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage();
    const karte = (await screen.findByText('BR Alpha')).closest('[data-meldung-id]') as HTMLElement;
    expect(await within(karte).findByRole('button', { name: 'Übernehmen' })).toBeInTheDocument();
    expect(within(karte).queryByRole('button', { name: 'Abweisen' })).toBeNull();
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
  });

  it('ohne Einheitenrecht nur der Sprung zur Einheit', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage();
    const karte = (await screen.findByText('BR Alpha')).closest('[data-meldung-id]') as HTMLElement;
    expect(await within(karte).findByRole('link', { name: /Florian Nachbar 3/ })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/20',
    );
    expect(within(karte).queryByRole('button', { name: 'Übernehmen' })).toBeNull();
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
  });
});

/** LLH-1826: Sicht und Richtung stehen in der Adresse und überleben Weg und Zurück. */
describe('MeldungenPage — Sicht und Richtung in der Adresse (LLH-1826)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([meldung()]);
  });

  it('„Extern“ steht nach der Wahl in der Adresse', async () => {
    renderPage();
    await screen.findByText('Florian Nord 1');
    await waehle('Richtung', 'Extern');
    await waitFor(() =>
      expect(screen.getByTestId('loc-search').textContent).toBe('?richtung=extern'),
    );
  });

  it('?richtung=extern&sicht=abgeschlossen zeigt die gewählte Sicht', async () => {
    renderPage('/einsaetze/1/meldungen?richtung=extern&sicht=abgeschlossen');
    await waitFor(() =>
      expect(listeMeldungen).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ richtung: 'extern' }),
      ),
    );
    expect(await screen.findByRole('radio', { name: /Abgeschlossen/ })).toBeChecked();
  });

  it('die Vorgabe steht nicht in der Adresse', async () => {
    renderPage('/einsaetze/1/meldungen?richtung=extern');
    await screen.findByText('Florian Nord 1');
    await waehle('Richtung', 'Alle Richtungen');
    await waitFor(() => expect(screen.getByTestId('loc-search').textContent).toBe(''));
  });

  it('der Filter eines Einsatzes gilt nicht im anderen', async () => {
    renderPage('/einsaetze/1/meldungen?richtung=extern');
    await screen.findByText('Florian Nord 1');
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
    await waitFor(() =>
      expect(listeMeldungen).toHaveBeenCalledWith(
        2,
        expect.not.objectContaining({ richtung: 'extern' }),
      ),
    );
    expect(screen.getByTestId('loc-search').textContent).toBe('');
  });
});

describe('MeldungenPage — ?nur= grenzt auf die Betroffenen eines Hinweises ein (LLH-2428)', () => {
  const sofort = (over: Partial<Meldung> = {}) =>
    meldung({ id: 1, lfd_nr: 1, inhalt: 'Sofort offen', ...over });
  const dringend = (over: Partial<Meldung> = {}) =>
    meldung({
      id: 2,
      lfd_nr: 2,
      meldungsart: 'lagemeldung',
      prioritaet: 'dringend',
      inhalt: 'Dringend offen',
      ...over,
    });
  const bestaetigt = () =>
    meldung({ id: 3, lfd_nr: 3, ist_bestaetigt: true, inhalt: 'Sofort bestätigt' });
  const normal = () =>
    meldung({ id: 4, lfd_nr: 4, meldungsart: 'lagemeldung', inhalt: 'Normal offen' });
  const offenUeberfaellig = (over: Partial<Meldung> = {}) =>
    meldung({
      id: 5,
      lfd_nr: 5,
      meldungsart: 'lagemeldung',
      bestaetigung_pflicht: true,
      ist_ueberfaellig: true,
      inhalt: 'Offen überfällig',
      ...over,
    });
  const erledigtUeberfaellig = () =>
    meldung({
      id: 6,
      lfd_nr: 6,
      meldungsart: 'lagemeldung',
      status: 'erledigt',
      ist_offen: false,
      erledigt_at: '2026-06-12 09:30:00',
      bestaetigung_pflicht: true,
      eskaliert: true,
      inhalt: 'Erledigt überfällig',
    });
  const band = () => document.querySelector('[data-lfh="filterhinweis"]');
  const adresse = () => screen.getByTestId('loc-search').textContent;
  const scroll = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('nur=sofort zeigt nur offene, unbestätigte Sofortmeldungen und das Band', async () => {
    listeMeldungen.mockResolvedValue([
      sofort(),
      sofort({ id: 7, lfd_nr: 7 }),
      dringend(),
      bestaetigt(),
      normal(),
    ]);
    renderPage('/einsaetze/1/meldungen?nur=sofort');
    expect(await screen.findAllByText('Sofort offen')).toHaveLength(2);
    expect(screen.queryByText('Dringend offen')).not.toBeInTheDocument();
    expect(screen.queryByText('Sofort bestätigt')).not.toBeInTheDocument();
    expect(screen.queryByText('Normal offen')).not.toBeInTheDocument();
    expect(band()).toHaveTextContent('Sofortmeldungen');
    expect(screen.getByText('Neu (2)')).toBeInTheDocument();
    // Ein Filter bleibt in der Adresse stehen (kein Deeplink-Ziel).
    expect(adresse()).toBe('?nur=sofort');
    expect(erledigteUeberfaellig).not.toHaveBeenCalled();
  });

  it('nur=dringend zeigt nur ungesichtete, unbestätigte dringende Meldungen (LLH-2471)', async () => {
    listeMeldungen.mockResolvedValue([
      sofort(),
      dringend(),
      dringend({ id: 8, lfd_nr: 8, status: 'gesichtet', inhalt: 'Dringend gesichtet' }),
      dringend({ id: 9, lfd_nr: 9, status: 'in_bearbeitung', inhalt: 'Dringend in Arbeit' }),
      normal(),
    ]);
    renderPage('/einsaetze/1/meldungen?nur=dringend');
    expect(await screen.findByText('Dringend offen')).toBeInTheDocument();
    expect(screen.queryByText('Dringend gesichtet')).not.toBeInTheDocument();
    expect(screen.queryByText('Dringend in Arbeit')).not.toBeInTheDocument();
    expect(screen.queryByText('Sofort offen')).not.toBeInTheDocument();
    expect(screen.queryByText('Normal offen')).not.toBeInTheDocument();
    expect(band()).toHaveTextContent('dringend');
  });

  it('nur=bestaetigung zeigt offene Treffer und die erledigten in einer eigenen Gruppe', async () => {
    listeMeldungen.mockResolvedValue([sofort(), offenUeberfaellig(), erledigtUeberfaellig()]);
    renderPage('/einsaetze/1/meldungen?nur=bestaetigung');
    expect(await screen.findByText('Offen überfällig')).toBeInTheDocument();
    expect(await screen.findByText('Erledigt überfällig')).toBeInTheDocument();
    expect(screen.getByText('Erledigt, Bestätigung überfällig (1)')).toBeInTheDocument();
    expect(screen.queryByText('Sofort offen')).not.toBeInTheDocument();
    expect(band()).toHaveTextContent('Bestätigung überfällig');
    expect(erledigteUeberfaellig).toHaveBeenCalledWith(1, undefined);
  });

  it('nur=bestaetigung neben einer Richtung: beide Merkmale im Band, der Abruf folgt der Richtung', async () => {
    listeMeldungen.mockResolvedValue([offenUeberfaellig(), erledigtUeberfaellig()]);
    renderPage('/einsaetze/1/meldungen?nur=bestaetigung&richtung=intern');
    await screen.findByText('Offen überfällig');
    expect(band()).toHaveTextContent('Bestätigung überfällig');
    expect(band()).toHaveTextContent('Intern');
    await waitFor(() => expect(erledigteUeberfaellig).toHaveBeenCalledWith(1, 'intern'));
  });

  it('genau ein Treffer ist hervorgehoben und einmal in den Blick gerollt', async () => {
    listeMeldungen.mockResolvedValue([sofort(), dringend(), normal()]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort');
    await screen.findByText('Sofort offen');
    const karte = container.querySelector('[data-meldung-id="1"]');
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    expect(adresse()).toBe('?nur=sofort');
  });

  it('genau ein Treffer unter den erledigten Bestätigungen ist hervorgehoben', async () => {
    listeMeldungen.mockResolvedValue([sofort(), erledigtUeberfaellig()]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=bestaetigung');
    await screen.findByText('Erledigt überfällig');
    await waitFor(() =>
      expect(container.querySelector('[data-meldung-id="6"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
  });

  it('mehrere Treffer: keine Karte ist hervorgehoben', async () => {
    listeMeldungen.mockResolvedValue([sofort(), sofort({ id: 7, lfd_nr: 7 })]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort');
    await screen.findAllByText('Sofort offen');
    expect(container.querySelector('[data-hervorgehoben="true"]')).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
  });

  it.each([
    ['sofort', 'Keine offenen Sofortmeldungen'],
    ['dringend', 'Keine ungesichteten dringenden Meldungen'],
    ['bestaetigung', 'Keine Bestätigung überfällig'],
  ])('nur=%s ohne Treffer nennt die leere Menge, das Band bleibt', async (nur, text) => {
    listeMeldungen.mockResolvedValue([normal()]);
    renderPage(`/einsaetze/1/meldungen?nur=${nur}`);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText('Normal offen')).not.toBeInTheDocument();
    expect(band()).not.toBeNull();
  });

  it('„Filter zurücksetzen“ löscht nur und Richtung und zeigt die ganze Liste', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    renderPage('/einsaetze/1/meldungen?nur=sofort&richtung=intern');
    await screen.findByText('Sofort offen');
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(await screen.findByText('Normal offen')).toBeInTheDocument();
    expect(adresse()).toBe('');
    expect(band()).toBeNull();
  });

  it('der Wechsel auf „Abgeschlossen“ löscht nur', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    renderPage('/einsaetze/1/meldungen?nur=sofort');
    await screen.findByText('Sofort offen');
    await userEvent.click(screen.getByRole('radio', { name: /Abgeschlossen/ }));
    await waitFor(() => expect(adresse()).toBe('?sicht=abgeschlossen'));
    expect(band()).toBeNull();
  });

  it('ein Einzel-Deeplink gewinnt und löscht nur', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort&meldung=4');
    await screen.findByText('Normal offen');
    await waitFor(() =>
      expect(container.querySelector('[data-meldung-id="4"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
    await waitFor(() => expect(adresse()).toBe(''));
    expect(band()).toBeNull();
  });

  it('gerollt wird zur angesprungenen Karte, nicht zum einzigen Treffer der Eingrenzung', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort&meldung=4');
    await screen.findByText('Normal offen');
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    await waitFor(() => expect(adresse()).toBe(''));
    expect(scroll.mock.contexts).toEqual([container.querySelector('[data-meldung-id="4"]')]);
  });

  it('ein unbekannter Wert grenzt nicht ein', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    renderPage('/einsaetze/1/meldungen?nur=quatsch');
    expect(await screen.findByText('Normal offen')).toBeInTheDocument();
    expect(screen.getByText('Sofort offen')).toBeInTheDocument();
    expect(band()).toBeNull();
  });

  it('in der Sicht „Abgeschlossen“ gilt nur nicht', async () => {
    listeMeldungen.mockResolvedValue([sofort(), erledigtUeberfaellig()]);
    renderPage('/einsaetze/1/meldungen?nur=sofort&sicht=abgeschlossen');
    expect(await screen.findByText('Erledigt überfällig')).toBeInTheDocument();
    expect(band()).toBeNull();
  });

  it('ohne nur bleibt die Seite, wie sie ist: kein Band, auch mit Richtung', async () => {
    listeMeldungen.mockResolvedValue([sofort(), normal()]);
    renderPage('/einsaetze/1/meldungen?richtung=intern');
    await screen.findByText('Normal offen');
    expect(band()).toBeNull();
    expect(erledigteUeberfaellig).not.toHaveBeenCalled();
  });

  describe('Erfassen unter der Eingrenzung (LLH-2476)', () => {
    const erfasse = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Meldung erfassen' }));
      await userEvent.type(screen.getByLabelText('Absender'), 'RTW 2');
      await userEvent.type(screen.getByLabelText('Inhalt / Wortlaut'), 'Eingetroffen');
      await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    };

    it('eine nicht passende neue Meldung hebt nur auf, die Richtung bleibt', async () => {
      listeMeldungen.mockResolvedValue([sofort()]);
      const neu = { ...normal(), richtung: 'intern' as const };
      legeMeldungAn.mockImplementationOnce(async () => {
        listeMeldungen.mockResolvedValue([sofort(), neu]);
        return neu;
      });
      const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort&richtung=intern');
      await screen.findByText('Sofort offen');
      await erfasse();
      await waitFor(() => expect(adresse()).toBe('?richtung=intern'));
      expect(band()).toBeNull();
      await waitFor(() => expect(container.querySelector('[data-meldung-id="4"]')).not.toBeNull());
    });

    it('eine passende neue Meldung lässt die Eingrenzung stehen', async () => {
      listeMeldungen.mockResolvedValue([sofort()]);
      legeMeldungAn.mockResolvedValue(sofort({ id: 9, lfd_nr: 9, inhalt: 'Eingetroffen' }));
      renderPage('/einsaetze/1/meldungen?nur=sofort');
      await screen.findByText('Sofort offen');
      await erfasse();
      expect(await screen.findByText('Meldung #9 erfasst')).toBeInTheDocument();
      expect(adresse()).toBe('?nur=sofort');
      expect(band()).toHaveTextContent('Sofortmeldungen');
    });
  });

  it('ohne Netz nennt die erledigte Gruppe den Ladefehler statt dauernd das Skelett (LLH-2476)', async () => {
    listeMeldungen.mockResolvedValue([offenUeberfaellig(), erledigtUeberfaellig()]);
    function ZuBestaetigung() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/einsaetze/1/meldungen?nur=bestaetigung')}>
          Zu überfälligen Bestätigungen
        </button>
      );
    }
    server.use(meHandler(benutzerFixture({ anzeigename: 'Leitung' })));
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AntApp>
          <AuthProvider>
            <MemoryRouter initialEntries={['/einsaetze/1/meldungen']}>
              <ZuBestaetigung />
              <Routes>
                <Route path="/einsaetze/:id/meldungen" element={<MeldungenPage />} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </AntApp>
      </QueryClientProvider>,
    );
    await screen.findByText('Offen überfällig');
    // Die offenen stehen, dann fällt das Netz weg: die erledigten wurden nie geladen.
    setzeOnline(false);
    await userEvent.click(screen.getByRole('button', { name: 'Zu überfälligen Bestätigungen' }));
    expect(
      await screen.findByText(
        'Erledigte Meldungen mit überfälliger Bestätigung konnten nicht geladen werden',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Offen überfällig')).toBeInTheDocument();
    expect(erledigteUeberfaellig).not.toHaveBeenCalled();
    // Mit dem Netz lädt die angehaltene Abfrage von selbst nach.
    act(() => setzeOnline(true));
    expect(await screen.findByText('Erledigt überfällig')).toBeInTheDocument();
  });

  it('aus zwei Treffern wird einer: hervorgehoben, aber kein Sprung; aus einem keiner: Leertext', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    listeMeldungen.mockResolvedValue([
      sofort(),
      sofort({ id: 7, lfd_nr: 7, inhalt: 'Sofort zwei' }),
    ]);
    const { container } = renderPage('/einsaetze/1/meldungen?nur=sofort', client);
    await screen.findByText('Sofort zwei');

    listeMeldungen.mockResolvedValue([
      sofort(),
      sofort({ id: 7, lfd_nr: 7, ist_bestaetigt: true }),
    ]);
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.meldungen(1) }));
    await waitFor(() =>
      expect(container.querySelector('[data-meldung-id="1"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
    expect(scroll).not.toHaveBeenCalled();

    listeMeldungen.mockResolvedValue([sofort({ ist_bestaetigt: true })]);
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.meldungen(1) }));
    expect(await screen.findByText('Keine offenen Sofortmeldungen')).toBeInTheDocument();
    expect(band()).toHaveTextContent('Sofortmeldungen');
  });
});

/**
 * LLH-2411: „Vom Auftrag lösen“ fragt nicht nach, der Rückweg steht im Hinweis: „Rückgängig“
 * verknüpft denselben Auftrag wieder. Eine Ablehnung der Rücknahme steht im Seitenhinweis.
 */
describe('MeldungenPage — Meldung vom Auftrag lösen (LLH-2411)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([meldung({ auftrag_id: 31, is_auftrag_verknuepft: true })]);
    loeseAuftrag.mockResolvedValue(meldung({ auftrag_id: null }));
  });
  afterEach(() => {
    verknuepfeAuftrag.mockReset();
    loeseAuftrag.mockReset();
  });
  const loese = async () => {
    renderPage();
    await screen.findByText('Deich instabil');
    await userEvent.click(
      within(await oeffneAktionsmenue()).getByRole('menuitem', { name: 'Vom Auftrag lösen' }),
    );
    await waitFor(() => expect(loeseAuftrag).toHaveBeenCalledWith(1, 1));
  };

  it('löst ohne Rückfrage, „Rückgängig“ verknüpft denselben Auftrag wieder', async () => {
    verknuepfeAuftrag.mockResolvedValue(meldung({ auftrag_id: 31, is_auftrag_verknuepft: true }));
    await loese();
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(verknuepfeAuftrag).toHaveBeenCalledWith(1, 1, 31));
  });

  it('eine abgelehnte Rücknahme steht mit Grund im Seitenhinweis', async () => {
    verknuepfeAuftrag.mockRejectedValue(
      new ApiError(409, 'Auftrag ist schon mit Meldung #2 verknüpft'),
    );
    await loese();
    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    const hinweis = await waitFor(() => {
      const h = document.querySelector<HTMLElement>('[data-lfh="seiten-beschreibung"]');
      expect(h).not.toBeNull();
      return h as HTMLElement;
    });
    expect(await within(hinweis).findByRole('alert')).toHaveTextContent(
      'Auftrag ist schon mit Meldung #2 verknüpft',
    );
  });
});

/**
 * Die Kennzahlen „Unbearbeitet“ und „Bestätigung überfällig“ führen auf das Gezählte (LLH-2463,
 * `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): `?nur=` mit der Regel der Zählung am
 * Server, die Richtung der Zählung geht mit. Bei 0 bleibt die Zahl ein reiner Wert.
 */
describe('MeldungenPage — Kennzahlen führen auf die gezählten Meldungen (LLH-2463)', () => {
  const neu = (over: Partial<Meldung> = {}) =>
    meldung({ id: 1, lfd_nr: 1, meldungsart: 'lagemeldung', inhalt: 'Neu eins', ...over });
  const gesichtet = () =>
    meldung({
      id: 2,
      lfd_nr: 2,
      meldungsart: 'lagemeldung',
      status: 'gesichtet',
      inhalt: 'Schon gesichtet',
    });
  const ueberfaellig = () =>
    meldung({
      id: 3,
      lfd_nr: 3,
      meldungsart: 'lagemeldung',
      status: 'gesichtet',
      bestaetigung_pflicht: true,
      ist_ueberfaellig: true,
      inhalt: 'Bestätigung fehlt',
    });
  const erledigt = () =>
    meldung({
      id: 4,
      lfd_nr: 4,
      meldungsart: 'lagemeldung',
      status: 'erledigt',
      ist_offen: false,
      erledigt_at: '2026-06-12 09:30:00',
      inhalt: 'Erledigt ruhig',
    });
  const band = () => document.querySelector('[data-lfh="filterhinweis"]');
  const adresse = () => screen.getByTestId('loc-search').textContent;
  const kennzahlen = () => screen.findByRole('group', { name: 'Meldungen in Zahlen' });
  const link = async (titel: string) =>
    within(await kennzahlen()).findByRole('link', { name: new RegExp(titel) });

  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
  });

  it('„Unbearbeitet“ öffnet die Liste auf die unbearbeiteten Meldungen', async () => {
    listeMeldungen.mockResolvedValue([
      neu(),
      neu({ id: 5, lfd_nr: 5, inhalt: 'Neu zwei' }),
      gesichtet(),
      erledigt(),
    ]);
    renderPage('/einsaetze/1/meldungen?sicht=abgeschlossen');
    const ziel = await link('Unbearbeitet');
    expect(ziel).toHaveAttribute('href', '/einsaetze/1/meldungen?nur=unbearbeitet');
    await userEvent.click(ziel);
    expect(await screen.findByText('Neu zwei')).toBeInTheDocument();
    expect(screen.getByText('Neu eins')).toBeInTheDocument();
    expect(screen.queryByText('Schon gesichtet')).not.toBeInTheDocument();
    expect(screen.queryByText('Erledigt ruhig')).not.toBeInTheDocument();
    expect(band()).toHaveTextContent('unbearbeitet');
    expect(adresse()).toBe('?nur=unbearbeitet');
  });

  it('„Bestätigung überfällig“ öffnet die Liste auf die überfälligen Bestätigungen', async () => {
    listeMeldungen.mockResolvedValue([neu(), ueberfaellig()]);
    renderPage();
    const ziel = await link('Bestätigung überfällig');
    expect(ziel).toHaveAttribute('href', '/einsaetze/1/meldungen?nur=bestaetigung');
    await userEvent.click(ziel);
    await waitFor(() => expect(screen.queryByText('Neu eins')).not.toBeInTheDocument());
    expect(screen.getAllByText('Bestätigung fehlt').length).toBeGreaterThan(0);
    expect(band()).toHaveTextContent('Bestätigung überfällig');
  });

  it('die Richtung der Zählung geht mit', async () => {
    listeMeldungen.mockResolvedValue([neu(), ueberfaellig()]);
    renderPage('/einsaetze/1/meldungen?richtung=intern');
    expect(await link('Unbearbeitet')).toHaveAttribute(
      'href',
      '/einsaetze/1/meldungen?nur=unbearbeitet&richtung=intern',
    );
    expect(await link('Bestätigung überfällig')).toHaveAttribute(
      'href',
      '/einsaetze/1/meldungen?nur=bestaetigung&richtung=intern',
    );
  });

  it('bei 0 ist die Kennzahl kein Link; „In Arbeit“ und „Erledigt“ nie', async () => {
    listeMeldungen.mockResolvedValue([gesichtet(), erledigt()]);
    renderPage();
    const gruppe = await kennzahlen();
    await screen.findByText('Schon gesichtet');
    await waitFor(() =>
      expect(
        within(gruppe)
          .getByText('In Arbeit')
          .closest('[data-lfh="kennzahl"]')!
          .querySelector('[data-lfh="kennzahl-wert"]')!.textContent,
      ).toBe('1'),
    );
    expect(within(gruppe).queryAllByRole('link')).toHaveLength(0);
  });

  it('nur=unbearbeitet ohne Treffer nennt die leere Menge, das Band bleibt', async () => {
    listeMeldungen.mockResolvedValue([gesichtet()]);
    renderPage('/einsaetze/1/meldungen?nur=unbearbeitet');
    expect(await screen.findByText('Keine unbearbeiteten Meldungen')).toBeInTheDocument();
    expect(screen.queryByText('Schon gesichtet')).not.toBeInTheDocument();
    expect(band()).not.toBeNull();
  });
});

/** Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg des Kopfes in „Offen“. */
describe('MeldungenPage · Startfläche (LLH-2640)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([]);
  });

  it('zeigt den Weg statt Leertext und Nullen; er öffnet das Formular', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Keine Meldungen' })).toBeInTheDocument();
    expect(
      screen.queryByText('0 offen · 0 abgeschlossen', {
        ignore: 'script, style, [data-lfh="meta-platzhalter"]',
      }),
    ).toBeNull();
    // Auch das Kennzahlenband trägt keine Nullen.
    expect(screen.queryByText('Unbearbeitet')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erste Meldung erfassen' }));
    expect(await screen.findByText('Neue Meldung erfassen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erste Meldung erfassen' })).toBeNull();
  });

  it('ohne Erfassungsrecht steht der Weg gesperrt mit Grund', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      id: 1,
      bezeichnung: 'Lage',
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    renderPage();
    const kachel = await screen.findByRole('button', { name: 'Erste Meldung erfassen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Meldungen keine Startfläche', async () => {
    listeMeldungen.mockResolvedValue([meldung()]);
    renderPage();
    await screen.findByText('Florian Nord 1');
    expect(screen.queryByRole('button', { name: 'Erste Meldung erfassen' })).toBeNull();
  });
});

describe('MeldungenPage am Handy im neuen Rahmen', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    setzeOnline(true);
    await queueLeerenFuerTests();
    listeMeldungen.mockResolvedValue([meldung()]);
  });

  const amHandy = (route?: string) => renderPage(route, undefined, true);
  const FILTER = /^Filter( \(\d+\))?$/;

  it('stellt Ansicht und Richtung hinter eine Taste „Filter“', async () => {
    amHandy();
    await screen.findByText('Florian Nord 1');
    expect(screen.getAllByRole('button', { name: /^Filter/ })).toHaveLength(1);
    expect(screen.queryByRole('radiogroup', { name: 'Ansicht' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: FILTER }));
    expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Richtung' })).toBeInTheDocument();
  });

  it('trägt „Filter“ in der Kopfzeile, zugeklappt ohne leere Leiste über der Liste', async () => {
    amHandy();
    await screen.findByText('Florian Nord 1');
    const taste = screen.getByRole('button', { name: FILTER });
    expect(taste.closest('[data-lfh="seitenkopf-aktionen"]')).not.toBeNull();
    expect(screen.queryByRole('group', { name: 'Meldungen filtern' })).toBeNull();
    await userEvent.click(taste);
    expect(screen.getByRole('group', { name: 'Meldungen filtern' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: /^Abgeschlossen/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Ansicht: Abgeschlossen aufheben' }));
    expect(screen.getByRole('button', { name: FILTER })).toHaveFocus();
  });

  it('nennt die Eingrenzung einmal, als Text des Bausteins, und hebt sie einzeln auf', async () => {
    amHandy('/einsaetze/1/meldungen?nur=unbearbeitet&richtung=extern');
    const gesetzt = await screen.findByRole('group', { name: 'Gesetzte Filter' });
    expect(screen.getByRole('button', { name: FILTER })).toHaveAccessibleName('Filter (2)');
    expect(gesetzt).toHaveTextContent('Nur unbearbeitet');
    expect(gesetzt).toHaveTextContent('Richtung: Extern');
    expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
    await userEvent.click(within(gesetzt).getByRole('button', { name: /^Nur .* aufheben$/ }));
    expect(screen.getByTestId('loc-search')).toHaveTextContent(/^\?richtung=extern$/);
  });

  it('nennt die Ansicht „Abgeschlossen“ und führt von dort zurück', async () => {
    amHandy('/einsaetze/1/meldungen?sicht=abgeschlossen');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ansicht: Abgeschlossen aufheben' }),
    );
    expect(screen.getByTestId('loc-search')).toBeEmptyDOMElement();
  });
});

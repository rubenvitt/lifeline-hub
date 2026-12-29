import { modulName } from '../einsatz/modulRegistry';
import { Fragment } from 'react';
import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { meHandler, server } from '../test/server';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeViewportBreite } from '../test/viewport';
import { neuerQueryClient, renderMitProviders, setzeOnline, sortTarget } from '../test/utils';
import { AdresseSteht } from '../test/adresseSteht';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, Person } from '../api/types';
import { ZWECK_BILDSCHIRM } from '../personen/passListe';
import PersonenPage from './PersonenPage';
import PersonenDetailPage from './PersonenDetailPage';
import {
  personErfassungsQuittungenLaden,
  queueLeerenFuerTests,
  queueZaehlerLaden,
  schreibaktionPersonAbschliessen,
  schreibaktionEinreihen,
  schreibaktionenLaden,
} from '../offline/queue';
import {
  meldeOfflineSchreibaktionGesendet,
  offlineQuittungsKanalZuruecksetzenFuerTests,
  OFFLINE_SCHREIBAKTION_GESENDET_EVENT,
} from '../offline/ereignisse';
import { useOfflineSync } from '../offline/useOfflineSync';
import type { KartenflaecheProps } from './lagekarte/Kartenflaeche';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import * as dateiSpeichern from '../components/dateiSpeichern';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { offenesMenue, waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import { rechteFuer } from '../test/rechte';

/**
 * Die echte Karte braucht WebGL, jsdom hat keins — Stub nach dem Muster von
 * `LagekartePage.test.tsx`. Er zeigt, was die Kartenansicht an die Karte übergibt (Marker samt
 * Beschriftung, Startausschnitt), und bietet je Marker einen Knopf, der den Klick wie die echte
 * Karte meldet. Ob die Marker gezeichnet werden, belegt `e2e/betroffene-karte.spec.ts`.
 */
vi.mock('./lagekarte/Kartenflaeche', () => ({
  default: (props: Partial<KartenflaecheProps>) => (
    <div data-testid="kartenflaeche-stub">
      <div data-testid="startansicht">{JSON.stringify(props.startAnsicht ?? null)}</div>
      {(props.markers ?? []).map((m) => (
        <button key={m.schluessel} onClick={() => props.onMarkerKlick?.(m.schluessel)}>
          marker-{m.schluessel}: {m.label}
        </button>
      ))}
    </div>
  ),
}));

class FakeBroadcastChannel {
  static instanzen: FakeBroadcastChannel[] = [];
  readonly postMessage = vi.fn();
  readonly name: string;
  private readonly listener = new Set<(event: MessageEvent<unknown>) => void>();

  constructor(name: string) {
    this.name = name;
    FakeBroadcastChannel.instanzen.push(this);
  }

  addEventListener(_typ: string, listener: (event: MessageEvent<unknown>) => void) {
    this.listener.add(listener);
  }

  removeEventListener(_typ: string, listener: (event: MessageEvent<unknown>) => void) {
    this.listener.delete(listener);
  }

  sendeAusAnderemTab(daten: unknown) {
    for (const listener of this.listener) listener({ data: daten } as MessageEvent<unknown>);
  }

  close() {
    this.listener.clear();
  }
}

beforeEach(async () => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  FakeBroadcastChannel.instanzen = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
  setzeOnline(true);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  // Die Seite lädt die Unfallhilfsstellen für `@UHS` und die Verbleib-Spalte; ohne eigene Angabe
  // gibt es keine.
  server.use(http.get('/api/incidents/:einsatzId/uhs', () => HttpResponse.json([])));
  await queueLeerenFuerTests();
});
afterEach(() => {
  offlineQuittungsKanalZuruecksetzenFuerTests();
  vi.unstubAllGlobals();
});

// Normaler Benutzer (kein System-Admin): geprüft wird die Einsatz-Rolle; dass die Systemrolle
// fürs Schreiben nicht zählt, deckt schreibrecht.test.ts ab.
const nutzer = benutzerFixture();
const einsatzAktiv = einsatzFixture();
const einsatzBeobachter = einsatzFixture({
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
});

const person: Person = {
  id: 10,
  einsatz_id: 1,
  registrier_nr: 1,
  status: 'erfasst',
  name: 'Mustermann',
  vorname: 'Max',
  geschlecht: 'maennlich',
  geburtsdatum: null,
  alter_geschaetzt: 40,
  herkunft_adresse: null,
  antreff_ort: 'Brücke',
  melder_kontakt: null,
  notiz: null,
  erfasst_at: '2026-05-27 09:00:00',
  erfasst_von: 1,
  geaendert_at: '2026-05-27 09:00:00',
  geaendert_von: 1,
  storniert_at: null,
  versorgung: 'offen',
};
const unbekannt = {
  ...person,
  id: 11,
  registrier_nr: 2,
  name: null,
  vorname: null,
  status: 'vermisst',
};

/**
 * Zeilenfolge der Registriernummern in Dokumentordnung. Die Folge statt eines gerenderten
 * Zeitstrings: ohne `EinsatzAnzeigeProvider` fällt `useAnzeigeKonventionen` auf Lokalzeit zurück,
 * eine Zeitbehauptung prüfte die Zeitzone des Testrechners.
 *
 * `getAllByText` vergleicht nur direkte Textkinder, die verschachtelte Titelzelle
 * (`<a><span><strong>R-001</strong></span></a>`) liefert also einen Treffer je Zeile.
 */
function regFolge(): string[] {
  return screen.getAllByText(/^R-\d{3}$/).map((e) => e.textContent ?? '');
}

function quittungSchliessenButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('.ant-alert-close-icon');
}

function render(
  einsatzObj: typeof einsatzAktiv,
  personen: unknown[],
  route = '/einsaetze/1/personen',
  optionen: { isHandyRahmen?: boolean } = {},
) {
  const Rahmen = optionen.isHandyRahmen ? HandyRahmen : Fragment;
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    http.get('/api/incidents/1/persons', () => HttpResponse.json(personen)),
    http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
    http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
  );
  return renderMitProviders(
    <Routes>
      <Route
        path="/einsaetze/:id/personen"
        element={
          <Rahmen>
            <PersonenPage />
          </Rahmen>
        }
      />
      <Route path="/einsaetze/:id/personen/:personId" element={<PersonenDetailPage />} />
      <Route path="/einsaetze/:id/personen/druck" element={<DruckZiel />} />
    </Routes>,
    // Data Router: die Detailseite trägt den Verlassen-Schutz der Personendaten (`useBlocker`).
    { route, datenRouter: true },
  );
}

/** Stand-in der Druckansicht: zeigt die Adresse, auf die der Nebenweg führt. */
function DruckZiel() {
  const ort = useLocation();
  return <div data-testid="druck-ziel">{`${ort.pathname}${ort.search}`}</div>;
}

const WEITERE = 'Weitere Aktionen zu den Betroffenen';

function seitenkopf(): Promise<HTMLElement> {
  return waitFor(() => {
    const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
    expect(k).not.toBeNull();
    return k!;
  });
}

/**
 * Die Nebenwege der Betroffenen stehen immer hinter „Weitere“ (LLH-2420, `weitere.gebuendelt`):
 * öffnet das Menü und gibt es zurück, nachdem es den Fokus genommen hat.
 */
async function oeffneNebenwege(): Promise<HTMLElement> {
  const kopf = await seitenkopf();
  await userEvent.click(within(kopf).getByRole('button', { name: WEITERE }));
  const menue = await waitFor(() => offenesMenue());
  await warteAufMenueFokus();
  return menue;
}

/** Wählt einen Nebenweg der Betroffenen hinter „Weitere“. */
async function waehleNebenweg(eintrag: string | RegExp) {
  const kopf = await seitenkopf();
  await waehleMenueEintrag(within(kopf).getByRole('button', { name: WEITERE }), eintrag);
}

function EinsatzNavigation() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate('/einsaetze/1/personen')}>Zu Einsatz A</button>
      <button onClick={() => navigate('/einsaetze/2/personen')}>Zu Einsatz B</button>
    </>
  );
}

function renderMitEinsatzNavigation(route = '/einsaetze/1/personen') {
  return renderMitProviders(
    <Routes>
      <Route
        path="/einsaetze/:id/personen"
        element={
          <>
            <EinsatzNavigation />
            <PersonenPage />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

function OfflineSyncTest({ benutzerId }: { benutzerId: number }) {
  useOfflineSync(benutzerId);
  return null;
}

/** Zahl im Kopf einer Board-Spalte (LLH-1332). */
const boardSpalte = (sk: string) =>
  screen.getAllByTestId('board-spalte').find((s) => s.dataset.sichtung === sk)!;
const boardZahl = (sk: string) => within(boardSpalte(sk)).getByTestId('board-zahl').textContent;
const boardKarten = (sk: string) =>
  within(boardSpalte(sk))
    .queryAllByTestId('board-karte')
    .map((k) => /R-\d+/.exec(k.textContent ?? '')?.[0]);

describe('PersonenPage', () => {
  it('LLH-1830: zeigt, solange der Einsatz lädt, schon den Seitenkopf mit Modulnamen', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => new Promise<never>(() => {})),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
      </Routes>,
      { route: '/einsaetze/1/personen', datenRouter: true },
    );
    const gerippe = await screen.findByTestId('modul-gerippe');
    expect(
      within(gerippe).getByRole('heading', { level: 1, name: modulName('personen') }),
    ).toBeInTheDocument();
  });

  it('zeigt in der Vorgabe ALLE Personen; der Filter „Erfasst" zeigt nur erfasste', async () => {
    // Vorgabe „Alle": eine mit Sichtung erfasste Person hebt der Server auf `betroffen` — unter
    // „Erfasst" verschwände sie beim Erfassen.
    render(einsatzAktiv, [person, unbekannt]);
    expect(await screen.findByText('R-001')).toBeInTheDocument();
    expect(screen.getByText('R-002')).toBeInTheDocument();
    expect(screen.getByText('Mustermann, Max')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Erfasst' }));
    await waitFor(() => expect(screen.queryByText('R-002')).not.toBeInTheDocument());
    expect(screen.getByText('R-001')).toBeInTheDocument();
  });

  it('filtert per Tab auf Vermisst und zeigt „unbekannt"', async () => {
    render(einsatzAktiv, [person, unbekannt]);
    await screen.findByText('R-001');
    await userEvent.click(screen.getByRole('tab', { name: 'Vermisst' }));
    expect(await screen.findByText('R-002')).toBeInTheDocument();
    expect(screen.getByText('unbekannt')).toBeInTheDocument();
  });

  it('nimmt den Suchbegriff nicht in den nächsten Reiter mit', async () => {
    /**
     * Eine `Datensicht` bedient fünf Reiter. Bei konstantem `key` reichte React beim Reiterwechsel
     * dieselbe Instanz weiter, und `suchbegriff` lebt in der Sicht: der Begriff aus „Vermisst"
     * filterte danach die Menge von „Betroffen".
     *
     * Drei Schritte: Schritt 1 zeigt, dass der Begriff wirkt (sonst bliebe „das Feld ist leer" auch
     * ohne filternde Suche grün); Schritt 3 prüft die fremde Menge.
     */
    const mueller = {
      ...person,
      id: 60,
      registrier_nr: 11,
      status: 'vermisst' as const,
      name: 'Müller',
      vorname: 'Anna',
    };
    const krause = {
      ...person,
      id: 61,
      registrier_nr: 12,
      status: 'vermisst' as const,
      name: 'Krause',
      vorname: 'Bernd',
    };
    const schmidt = {
      ...person,
      id: 62,
      registrier_nr: 13,
      status: 'betroffen' as const,
      name: 'Schmidt',
      vorname: 'Carla',
    };
    render(einsatzAktiv, [mueller, krause, schmidt]);
    await userEvent.click(await screen.findByRole('tab', { name: 'Vermisst' }));
    expect(await screen.findByText('Krause, Bernd')).toBeInTheDocument();

    // 1. Die Suche wirkt überhaupt: die nicht passende Zeile fällt heraus.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Suche in Personen' }), 'Müller');
    await waitFor(() => expect(screen.queryByText('Krause, Bernd')).not.toBeInTheDocument());
    expect(screen.getByText('Müller, Anna')).toBeInTheDocument();

    // 2. + 3. Reiterwechsel: die fremde Menge steht ungefiltert da, das Feld ist leer.
    await userEvent.click(screen.getByRole('tab', { name: 'Betroffen' }));
    expect(await screen.findByText('Schmidt, Carla')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Suche in Personen' })).toHaveValue('');
  });

  /**
   * Der Seitenkopf kommt aus `EinsatzSeite`, nicht aus einem handgebauten Block. Die zweite Zeile
   * ist die tragende: „level 1 da" allein wäre auch mit Handbau daneben grün.
   */
  it('trägt den Seitenkopf „Betroffene" mit Mono-Meta „n gesamt"', async () => {
    render(einsatzAktiv, [person, unbekannt]);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Betroffene' }),
    ).toBeInTheDocument();
    // „gesamt“, nicht „erfasst“: „erfasst“ ist ein Personenstatus (LFH-963).
    expect(await screen.findByText('2 gesamt')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Einsätze' })).toBeInTheDocument();
  });

  it('Einsatzleitung sieht die Erfassungszeile, EINE Maske und „Vermisst melden"', async () => {
    render(einsatzAktiv, []);
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    await screen.findByRole('heading', { name: /Betroffene/ });
    expect(screen.getByRole('textbox', { name: 'Kurzeingabe Person' })).toBeInTheDocument();
    expect(
      within(document.querySelector<HTMLElement>('[data-lfh="schnellerfassung"]')!).getByRole(
        'button',
        {
          name: 'Erfassen',
        },
      ),
    ).toBeInTheDocument();
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('button', { name: 'Betroffene erfassen' })).toHaveClass(
      'ant-btn-primary',
    );
    expect(within(kopf).getByRole('button', { name: 'Vermisst melden' })).toBeInTheDocument();
    // Die alten Doppelwege sind fort (LFH-963, Entscheidung 9).
    expect(screen.queryByRole('button', { name: 'Schnellerfassung' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Betroffene/n erfassen' })).not.toBeInTheDocument();
    // Genau eine Primäraktion im Kopf.
    expect(kopf.querySelectorAll('.ant-btn-primary')).toHaveLength(1);
  });

  /**
   * EINE Maske (LFH-963): Kopfknopf und `?neu=1` öffnen dieselbe, sie nennt den Folgestatus und
   * legt mit `erfasst` an — vorher hing der Status unsichtbar am gewählten Knopf.
   */
  it('die Maske nennt den Folgestatus und legt mit Status „erfasst" an', async () => {
    let gesendet: { status?: string } = {};
    server.use(
      http.post('/api/incidents/1/persons', async ({ request }) => {
        gesendet = (await request.json()) as { status?: string };
        return HttpResponse.json({ ...person, id: 50, registrier_nr: 50 }, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Betroffene erfassen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Betroffene erfassen' });
    expect(dialog).toHaveTextContent('Status: erfasst · mit Sichtung → betroffen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('Erfasst als R-050')).toBeInTheDocument();
    expect(gesendet.status).toBe('erfasst');
  });

  /** Der leichte Fall (LLH-1572, design.md D1/D2): Kopfknopf, Anlass, „Entlassen“ — ein POST. */
  it('„Versorgt und entlassen“ legt in drei Griffen betroffen und entlassen an', async () => {
    let gesendet: Record<string, unknown> = {};
    server.use(
      http.post('/api/incidents/1/persons', async ({ request }) => {
        gesendet = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            ...person,
            id: 51,
            registrier_nr: 51,
            status: 'betroffen',
            aktuelle_verbleib_art: 'entlassung',
          },
          { status: 201 },
        );
      }),
    );
    render(einsatzAktiv, []);
    await waehleNebenweg('Versorgt und entlassen');
    const dialog = await screen.findByRole('dialog', { name: 'Versorgt und entlassen' });
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Hitze / Kälte' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entlassen' }));
    expect(await screen.findByText('Entlassen als R-051')).toBeInTheDocument();
    expect(gesendet).toEqual(
      expect.objectContaining({ status: 'betroffen', entlassen: true, anlass: 'hitze_kaelte' }),
    );
    expect(gesendet).not.toHaveProperty('sichtung');
  });

  it('stellt unter xl die Sichtungszeile über den Statusfilter', async () => {
    // Vitest-Vorgabe 1024 px: unter `xl` steht die Seitenleiste unter der Liste.
    render(einsatzAktiv, [{ ...person, aktuelle_sichtung: 'sk1' as const }, unbekannt]);
    const zeile = await screen.findByRole('list', { name: 'Sichtungszahlen' });
    expect(zeile).toHaveTextContent('2 gesamt');
    expect(zeile).toHaveTextContent('1 SK I');
    const filter = screen.getByRole('tablist', { name: 'Personen nach Status filtern' });
    // Über dem Filter, also vor ihm im Dokument.
    expect(zeile.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('ab xl steht die Sichtungszeile nicht: die Seitenleiste trägt die Zahlen daneben', async () => {
    setzeViewportBreite(1366);
    render(einsatzAktiv, [{ ...person, aktuelle_sichtung: 'sk1' as const }, unbekannt]);
    expect(await screen.findByRole('region', { name: 'Sichtungsbild' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Sichtungszahlen' })).not.toBeInTheDocument();
  });

  it('bestätigt die Registriernummer, macht die neue Person sichtbar und hebt sie hervor', async () => {
    const vermisst = {
      ...person,
      id: 47,
      registrier_nr: 47,
      status: 'vermisst' as const,
      name: 'Neu',
    };
    server.use(
      http.post('/api/incidents/1/persons', async ({ request }) => {
        const body = (await request.json()) as { status?: string; client_id?: string };
        expect(body.status).toBe('vermisst');
        expect(body.client_id).toBeTruthy();
        return HttpResponse.json(vermisst, { status: 201 });
      }),
    );
    // Ein Filter, der die neue Person verbirgt: er muss auf „Alle" zurückfallen, sonst stünde die
    // Hervorhebung an einer unsichtbaren Zeile. Er kommt aus der Adresse (LLH-1826): der Klick auf
    // den Reiter kostete unter Last Zeit, ohne hier etwas zu belegen (LLH-2737).
    render(einsatzAktiv, [person], '/einsaetze/1/personen?filter=erfasst');
    expect(await screen.findByRole('tab', { name: 'Erfasst', selected: true })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    // Eine Vermisstmeldung braucht mindestens eine Angabe; der Fundort steht vorn. Er geht in einem
    // Zug hinein: Tippen rendert die Maske je Zeichen neu, und der Wortlaut ist hier nicht Thema.
    fireEvent.change(screen.getByLabelText('Fundort'), { target: { value: 'Brücke' } });
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );

    expect(await screen.findByText('Erfasst als R-047')).toBeInTheDocument();
    // Der Filter steht in der Adresse (LLH-1826) und kommt mit der Navigation, kurz nach der Quittung.
    expect(await screen.findByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    const kennung = await screen.findByText('R-047');
    expect(kennung.closest('tr')).toHaveClass('zeile-hervorgehoben');
  });

  /**
   * Die Quittung nennt die Sichtung aus der Antwort, nicht aus den gesendeten Werten: das Backend
   * kann sie mit 422 verwerfen, aus dem Formularwert gelesen behauptete die Quittung dann eine
   * Kategorie, die es nie gab.
   */
  it('nennt die vergebene Sichtung in der Quittung', async () => {
    const gesichtet = {
      ...person,
      id: 48,
      registrier_nr: 48,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
    };
    let gesendet: { sichtung?: string } = {};
    server.use(
      http.post('/api/incidents/1/persons', async ({ request }) => {
        gesendet = (await request.json()) as { sichtung?: string };
        return HttpResponse.json(gesichtet, { status: 201 });
      }),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Betroffene erfassen' }));
    const skZwei = within(
      screen.getByRole('radiogroup', { name: 'Sichtungskategorie' }),
    ).getAllByRole('radio')[1];
    await userEvent.click(skZwei);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );

    expect(await screen.findByText('Erfasst als R-048 · SK II')).toBeInTheDocument();
    expect(gesendet.sichtung).toBe('sk2');
  });

  it('lässt die Quittung ohne Sichtung bei der reinen Registriernummer', async () => {
    // Die Gegenhälfte: ohne sie wäre der Fall oben auch grün, wenn dort immer ein Zusatz stünde —
    // etwa ein „undefined" aus einem fehlenden Nachschlag.
    server.use(
      http.post('/api/incidents/1/persons', () =>
        HttpResponse.json({ ...person, id: 49, registrier_nr: 49 }, { status: 201 }),
      ),
    );
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Betroffene erfassen' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );

    expect(await screen.findByText('Erfasst als R-049')).toBeInTheDocument();
  });

  it('cancelt den alten GET und hält die Antwort im Overlay, ohne einen Singleton-Cache zu erfinden', async () => {
    const alt = {
      ...person,
      id: 46,
      registrier_nr: 46,
      status: 'vermisst' as const,
      name: 'Alt',
    };
    const neu = {
      ...person,
      id: 47,
      registrier_nr: 47,
      status: 'vermisst' as const,
      name: 'Neu',
    };
    let ersterAbrufGestartet!: () => void;
    let ersterAbrufFreigeben!: () => void;
    let zweiterAbrufGestartet!: () => void;
    let zweiterAbrufFreigeben!: () => void;
    const ersterStart = new Promise<void>((resolve) => {
      ersterAbrufGestartet = resolve;
    });
    const ersterGate = new Promise<void>((resolve) => {
      ersterAbrufFreigeben = resolve;
    });
    const zweiterStart = new Promise<void>((resolve) => {
      zweiterAbrufGestartet = resolve;
    });
    const zweiterGate = new Promise<void>((resolve) => {
      zweiterAbrufFreigeben = resolve;
    });
    let abrufe = 0;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', async () => {
        abrufe += 1;
        if (abrufe === 1) {
          ersterAbrufGestartet();
          await ersterGate;
          return HttpResponse.json([alt]);
        }
        zweiterAbrufGestartet();
        await zweiterGate;
        return HttpResponse.json([alt, neu]);
      }),
      http.post('/api/incidents/1/persons', () => HttpResponse.json(neu, { status: 201 })),
    );
    const { client } = renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
      </Routes>,
      { route: '/einsaetze/1/personen' },
    );

    await ersterStart;
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await userEvent.type(screen.getByLabelText('Fundort'), 'Neu');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );
    await zweiterStart;

    expect(await screen.findByText('R-047')).toBeInTheDocument();
    expect(client.getQueryData(einsatzKeys.personen(1))).toBeUndefined();
    await act(async () => {
      ersterAbrufFreigeben();
    });
    expect(client.getQueryData(einsatzKeys.personen(1))).toBeUndefined();

    await act(async () => {
      zweiterAbrufFreigeben();
    });
    await waitFor(() => expect(client.getQueryData(einsatzKeys.personen(1))).toEqual([alt, neu]));
    expect(await screen.findByText('R-046')).toBeInTheDocument();
    expect(screen.getByText('R-047')).toBeInTheDocument();
  });

  it('lässt eine verspätete Online-Antwort aus Einsatz A in B weder Ansicht noch Modal ändern', async () => {
    const personA = {
      ...person,
      id: 77,
      registrier_nr: 77,
      status: 'vermisst' as const,
      name: 'Person A',
      vorname: null,
    };
    const personB = {
      ...person,
      id: 77,
      einsatz_id: 2,
      registrier_nr: 88,
      status: 'erfasst' as const,
      name: 'Person B',
      vorname: null,
    };
    let postGestartet!: () => void;
    let antwortFreigeben!: () => void;
    const postStart = new Promise<void>((resolve) => {
      postGestartet = resolve;
    });
    const antwortGate = new Promise<void>((resolve) => {
      antwortFreigeben = resolve;
    });
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Einsatz ${id}` });
      }),
      http.get('/api/incidents/:einsatzId/persons', ({ params }) =>
        HttpResponse.json(params.einsatzId === '2' ? [personB] : []),
      ),
      http.post('/api/incidents/1/persons', async () => {
        postGestartet();
        await antwortGate;
        return HttpResponse.json(personA, { status: 201 });
      }),
    );
    const { container } = renderMitEinsatzNavigation();

    await userEvent.click(await screen.findByRole('button', { name: 'Vermisst melden' }));
    await userEvent.type(screen.getByLabelText('Fundort'), 'Person A');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );
    await postStart;
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    expect(await screen.findByText('Person B')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Betroffene erfassen' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Betroffene erfassen');

    await act(async () => {
      antwortFreigeben();
    });
    await waitFor(() => expect(screen.queryByText('Erfasst als R-077')).not.toBeInTheDocument());
    expect(screen.getByText('Person B')).toBeInTheDocument();
    expect(screen.queryByText('Person A')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelector('[data-row-key="77"]')).not.toHaveClass('zeile-hervorgehoben');
    expect(screen.getByRole('dialog')).toHaveTextContent('Betroffene erfassen');
  });

  it('ersetzt die Offline-Warnung nach korreliertem Flush durch Registriernummer und Highlight', async () => {
    const vermisst = {
      ...person,
      id: 48,
      registrier_nr: 48,
      status: 'vermisst' as const,
      name: 'Offline Neu',
    };
    const { client } = render(einsatzAktiv, []);
    const vermisstMelden = await screen.findByRole('button', { name: 'Vermisst melden' });
    // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
    setzeOnline(false);
    await userEvent.click(vermisstMelden);
    await userEvent.type(screen.getByLabelText('Fundort'), 'Offline Neu');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );
    expect(await screen.findByText(/Offline vorgemerkt/)).toBeInTheDocument();

    const [vorgemerkt] = await schreibaktionenLaden(1, 1);
    if (vorgemerkt.aktion.art !== 'person') throw new Error('Personenaktion erwartet');
    const clientId = vorgemerkt.aktion.daten.client_id;
    await act(async () => {
      client.setQueryData(einsatzKeys.personen(1), [vermisst]);
      window.dispatchEvent(
        new CustomEvent(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, {
          detail: {
            art: 'person',
            benutzerId: 1,
            einsatzId: 1,
            clientId,
            daten: vermisst,
          },
        }),
      );
    });

    expect(await screen.findByText('Erfasst als R-048')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect((await screen.findByText('R-048')).closest('tr')).toHaveClass('zeile-hervorgehoben');
  });

  it('liefert die Personen-Quittung nach Unmount und globalem Flush beim Remount genau einmal aus', async () => {
    const vermisst = {
      ...person,
      id: 49,
      registrier_nr: 49,
      status: 'vermisst' as const,
      name: 'Nach Reload',
    };
    const post = vi.fn();
    server.use(
      http.post('/api/incidents/1/persons', async ({ request }) => {
        const body = (await request.json()) as { client_id?: string; status?: string };
        post(body);
        return HttpResponse.json(vermisst, { status: 201 });
      }),
    );

    const ersteSeite = render(einsatzAktiv, []);
    const vermisstMelden = await screen.findByRole('button', { name: 'Vermisst melden' });
    // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
    setzeOnline(false);
    await userEvent.click(vermisstMelden);
    await userEvent.type(screen.getByLabelText('Fundort'), 'Nach Reload');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );
    expect(await screen.findByText(/Offline vorgemerkt/)).toBeInTheDocument();
    ersteSeite.unmount();

    setzeOnline(true);
    const globalerSync = renderMitProviders(<OfflineSyncTest benutzerId={nutzer.id} />);
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    await waitFor(async () =>
      expect(await queueZaehlerLaden(nutzer.id, 1)).toMatchObject({ ausstehend: 0 }),
    );
    await waitFor(async () =>
      expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(1),
    );
    expect(await personErfassungsQuittungenLaden(2, 1)).toHaveLength(0);
    expect(await personErfassungsQuittungenLaden(nutzer.id, 2)).toHaveLength(0);
    globalerSync.unmount();

    const zweiteSeite = render(einsatzAktiv, [vermisst]);
    expect(await screen.findByText('Erfasst als R-049')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect((await screen.findByText('R-049')).closest('tr')).toHaveClass('zeile-hervorgehoben');
    // Render allein ist kein globaler Ack: ein anderer sichtbarer Tab muss die Quittung nach seinem
    // datenarmen Signal noch aus IDB lesen können.
    expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(1);
    const schliessen = quittungSchliessenButton();
    if (!schliessen) throw new Error('Schließen-Knopf der Quittung fehlt');
    await userEvent.click(schliessen);
    await waitFor(async () =>
      expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(0),
    );
    zweiteSeite.unmount();

    render(einsatzAktiv, [vermisst]);
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    await screen.findByRole('heading', { name: /Betroffene/ });
    expect(screen.queryByText('Erfasst als R-049')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
  });

  it('sendet tabübergreifend ausschließlich den Receipt-Scope ohne Personendaten', () => {
    const kanalPerson: Person = {
      ...person,
      id: 50,
      registrier_nr: 50,
      status: 'vermisst' as const,
      name: 'Nicht im Kanal',
    };
    meldeOfflineSchreibaktionGesendet({
      art: 'person',
      benutzerId: nutzer.id,
      einsatzId: 1,
      clientId: 'nicht-im-kanal',
      daten: kanalPerson,
      sicht: 'vermisst',
    });

    expect(FakeBroadcastChannel.instanzen).toHaveLength(1);
    expect(FakeBroadcastChannel.instanzen[0].postMessage).toHaveBeenCalledWith({
      typ: 'person-erfassungsquittung',
      benutzerId: nutzer.id,
      einsatzId: 1,
    });
    const payload = FakeBroadcastChannel.instanzen[0].postMessage.mock.calls[0][0];
    expect(JSON.stringify(payload)).not.toContain('Nicht im Kanal');
    expect(JSON.stringify(payload)).not.toContain('nicht-im-kanal');
    expect(Object.keys(payload)).toEqual(['typ', 'benutzerId', 'einsatzId']);
  });

  it('liest im bereits gemounteten Zweittab nach Scope-Signal aus IDB und quittiert erst explizit', async () => {
    const crossTabPerson: Person = {
      ...person,
      id: 50,
      registrier_nr: 50,
      status: 'vermisst' as const,
      name: 'Aus anderem Tab',
    };
    render(einsatzAktiv, []);
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    await screen.findByRole('heading', { name: /Betroffene/ });
    await schreibaktionEinreihen(nutzer.id, 1, {
      art: 'person',
      daten: { name: 'Aus anderem Tab', status: 'vermisst', client_id: 'cross-tab-50' },
    });
    const [pending] = await schreibaktionenLaden(nutzer.id, 1);
    expect(
      await schreibaktionPersonAbschliessen(nutzer.id, pending, crossTabPerson),
    ).not.toBeNull();
    // Der andere Tab hat die Person auf den Server gebracht; dieser Tab kennt sie noch nicht.
    // Die Quittung trägt nur Kennungen (LFH-941): erst das Nachladen der Liste zeigt die Zeile.
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([crossTabPerson])));

    const kanal = FakeBroadcastChannel.instanzen[0];
    await act(async () => {
      kanal.sendeAusAnderemTab({
        typ: 'person-erfassungsquittung',
        benutzerId: 2,
        einsatzId: 1,
      });
      kanal.sendeAusAnderemTab({
        typ: 'person-erfassungsquittung',
        benutzerId: nutzer.id,
        einsatzId: 2,
      });
    });
    expect(screen.queryByText('Erfasst als R-050')).not.toBeInTheDocument();

    await act(async () => {
      kanal.sendeAusAnderemTab({
        typ: 'person-erfassungsquittung',
        benutzerId: nutzer.id,
        einsatzId: 1,
      });
    });
    expect(await screen.findByText('Erfasst als R-050')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect((await screen.findByText('R-050')).closest('tr')).toHaveClass('zeile-hervorgehoben');

    // Wiederholtes Signal und konkurrierender Re-Read bleiben idempotent; erst das explizite
    // Schließen ist der persistente Ack.
    await act(async () => {
      kanal.sendeAusAnderemTab({
        typ: 'person-erfassungsquittung',
        benutzerId: nutzer.id,
        einsatzId: 1,
      });
    });
    expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(1);
    expect(screen.getAllByText('Erfasst als R-050')).toHaveLength(1);
    const schliessen = quittungSchliessenButton();
    if (!schliessen) throw new Error('Schließen-Knopf der Quittung fehlt');
    await userEvent.click(schliessen);
    await waitFor(async () =>
      expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(0),
    );
  });

  it('behält das Receipt im Hintergrund und lädt/quittiert es erst nach visible erneut', async () => {
    const hintergrundPerson: Person = {
      ...person,
      id: 51,
      registrier_nr: 51,
      status: 'betroffen' as const,
      name: 'Im Hintergrund',
    };
    await schreibaktionEinreihen(nutzer.id, 1, {
      art: 'person',
      daten: { name: 'Im Hintergrund', status: 'betroffen', client_id: 'hidden-51' },
    });
    const [pending] = await schreibaktionenLaden(nutzer.id, 1);
    await schreibaktionPersonAbschliessen(nutzer.id, pending, hintergrundPerson);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });

    render(einsatzAktiv, [person]);
    expect(await screen.findByText('Erfasst als R-051')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect(quittungSchliessenButton()).not.toBeInTheDocument();
    expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(quittungSchliessenButton()).toBeInTheDocument());
    const schliessen = quittungSchliessenButton();
    if (!schliessen) throw new Error('Schließen-Knopf der Quittung fehlt');
    // visibilitychange hat erneut aus IDB gelesen, aber nicht automatisch gelöscht.
    expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(1);
    await userEvent.click(schliessen);
    await waitFor(async () =>
      expect(await personErfassungsQuittungenLaden(nutzer.id, 1)).toHaveLength(0),
    );
  });

  it('ordnet auch einen Offline-Abschluss nach dem Routewechsel ausschließlich Einsatz A zu', async () => {
    const personA = {
      ...person,
      id: 78,
      registrier_nr: 78,
      status: 'vermisst' as const,
      name: 'Offline A',
      vorname: null,
    };
    const personB = {
      ...person,
      id: 78,
      einsatz_id: 2,
      registrier_nr: 89,
      status: 'erfasst' as const,
      name: 'Person B',
      vorname: null,
    };
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/:einsatzId', ({ params }) => {
        const id = Number(params.einsatzId);
        return HttpResponse.json({ ...einsatzAktiv, id, bezeichnung: `Einsatz ${id}` });
      }),
      http.get('/api/incidents/:einsatzId/persons', ({ params }) =>
        HttpResponse.json(params.einsatzId === '2' ? [personB] : []),
      ),
    );
    const { container } = renderMitEinsatzNavigation();
    const vermisstMelden = await screen.findByRole('button', { name: 'Vermisst melden' });
    // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
    setzeOnline(false);
    await userEvent.click(vermisstMelden);
    await userEvent.type(screen.getByLabelText('Fundort'), 'Offline A');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
    );
    expect(await screen.findByText(/Offline vorgemerkt/)).toBeInTheDocument();
    const [vorgemerkt] = await schreibaktionenLaden(1, 1);
    if (vorgemerkt.aktion.art !== 'person') throw new Error('Personenaktion erwartet');
    const clientId = vorgemerkt.aktion.daten.client_id;

    // Das Netz ist zurück, bevor Einsatz B geladen wird.
    setzeOnline(true);
    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    expect(await screen.findByText('Person B')).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, {
          detail: {
            art: 'person',
            benutzerId: 1,
            einsatzId: 1,
            clientId,
            daten: personA,
          },
        }),
      );
    });

    expect(screen.queryByText('Erfasst als R-078')).not.toBeInTheDocument();
    expect(screen.queryByText('Offline A')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelector('[data-row-key="78"]')).not.toHaveClass('zeile-hervorgehoben');

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz A' }));
    expect(await screen.findByText('Offline A')).toBeInTheDocument();
    expect(screen.getByText('Erfasst als R-078')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
    expect(container.querySelector('[data-row-key="78"]')).toHaveClass('zeile-hervorgehoben');
  });

  it('Beobachter sieht keine Schreibaktionen', async () => {
    render(einsatzBeobachter, [person]);
    await screen.findByText('R-001');
    expect(screen.queryByRole('button', { name: 'Betroffene erfassen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Kurzeingabe Person' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erfassen' })).not.toBeInTheDocument();
  });

  it('leitet den Alt-Deep-Link ?person=<id> auf die Detailseite um', async () => {
    server.use(http.get('/api/incidents/1/persons/10', () => HttpResponse.json(person)));
    render(einsatzAktiv, [person], '/einsaetze/1/personen?person=10');
    // Redirect → Detailseite rendert die Überschrift:
    expect(await screen.findByRole('heading', { name: /R-001/ })).toBeInTheDocument();
  });

  it('zeigt die Sichtung als BBK-Etikett und zählt das Sichtungsbild der Seitenleiste', async () => {
    const gesichtet = {
      ...person,
      id: 12,
      registrier_nr: 3,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
      aktuelle_sichtung_at: '2026-05-27 09:30:00',
    };
    render(einsatzAktiv, [person, unbekannt, gesichtet]);
    await screen.findByText('R-001');
    // Das Etikett in der Zeile ist der `SichtungsTag` (BBK-Farbfeld), keine Designfarbe.
    const zeile = (await screen.findByText('R-003')).closest('tr')!;
    expect(zeile.querySelector('[data-sichtung="sk2"]')).toHaveTextContent('SK II');

    const bild = screen.getByRole('region', { name: 'Sichtungsbild' });
    expect(bild.querySelector('[data-lfh="summe"]')).toHaveTextContent('3');
    const reihe = (k: string) => bild.querySelector(`[data-sichtung-zeile="${k}"]`)!;
    expect(reihe('sk2')).toHaveTextContent(/SK II.*schwer.*1$/);
    expect(reihe('ohne')).toHaveTextContent(/ohne Sichtung.*2$/);
    expect(reihe('sk1')).toHaveTextContent(/0$/);
    expect(within(bild).getByRole('img')).toHaveAccessibleName(
      'Betroffene nach Sichtung: SK I 0, SK II 1, SK III 0, SK IV 0, tot 0, unverletzt 0, ohne Sichtung 2',
    );
  });

  it('zählt Verbleib und offene Felder nur über angetroffene Personen', async () => {
    const mitVerbleib = {
      ...person,
      id: 21,
      registrier_nr: 21,
      status: 'betroffen' as const,
      aktueller_verbleib: 'Transport → KH Nord',
      aktuelle_verbleib_art: 'transport' as const,
    };
    const inUhs = {
      ...person,
      id: 22,
      registrier_nr: 22,
      status: 'betroffen' as const,
      aktuelle_uhs_id: 7,
      antreff_ort: null,
    };
    server.use(
      http.get('/api/incidents/:einsatzId/uhs', () =>
        HttpResponse.json([
          { id: 7, einsatz_id: 1, bezeichnung: 'Weserstadion', typ: 'uhs', status: 'aktiv' },
        ]),
      ),
    );
    // `person` (erfasst, ohne Verbleib) ist offen; `unbekannt` (vermisst) zählt nicht.
    render(einsatzAktiv, [person, unbekannt, mitVerbleib, inUhs]);
    await screen.findByText('R-001');

    const verbleib = screen.getByRole('region', { name: 'Verbleib' });
    await waitFor(() =>
      expect(verbleib.querySelector('[data-verbleib="uhs:7"]')).toHaveTextContent('Weserstadion1'),
    );
    expect(verbleib.querySelector('[data-verbleib="transport"]')).toHaveTextContent('Transport1');
    expect(verbleib.querySelector('[data-verbleib="offen"]')).toHaveTextContent('offen1');

    const offen = screen.getByRole('region', { name: 'Offene Felder' });
    expect(offen.querySelector('[data-lfh="offene-felder"]')).toHaveTextContent(
      /^1 ohne Verbleib, 1 ohne Fundort — 2 Datensätze$/,
    );
    // Die Verbleib-Zelle nennt die UHS beim Namen.
    expect((await screen.findByText('R-022')).closest('tr')).toHaveTextContent('UHS Weserstadion');
  });

  it('nennt Lücken als Wort ohne Zeilentönung; „Nur Lücken zeigen" filtert darauf', async () => {
    const vollstaendig = {
      ...person,
      id: 23,
      registrier_nr: 23,
      status: 'betroffen' as const,
      aktueller_verbleib: 'entlassen',
      aktuelle_verbleib_art: 'entlassung' as const,
    };
    render(einsatzAktiv, [person, vollstaendig, unbekannt]);
    const offen = (await screen.findByText('R-001')).closest('tr')!;
    // Der gelbe Zeilengrund entfällt (LLH-2420): Wort und Zelle sagen es.
    expect(offen).not.toHaveClass('zeile-luecke');
    expect(offen).toHaveTextContent('Verbleib offen');
    const voll = screen.getByText('R-023').closest('tr')!;
    // Regex statt Teilstring: „betroffen" enthält „offen".
    expect(voll).not.toHaveTextContent(/(Verbleib|Fundort) offen/);
    // Vermisst ist keine Lücke — sie hat naturgemäß weder Fundort noch Verbleib.
    expect(screen.getByText('R-002').closest('tr')).not.toHaveTextContent(
      /(Verbleib|Fundort) offen/,
    );

    const knopf = screen.getByRole('button', { name: 'Nur Lücken zeigen' });
    expect(knopf).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(regFolge()).toEqual(['R-001']));

    // Gegenhälfte: aus wieder an → alle drei zurück.
    await userEvent.click(knopf);
    await waitFor(() => expect(regFolge()).toHaveLength(3));
  });

  it.each([
    ['ohne Status', undefined],
    ['mit unbekanntem Status', 'xyz'],
  ])(
    'zeichnet eine Person %s als „unbekannt“, ohne Absturz der Liste (LLH-1957)',
    async (_fall, status) => {
      // Nachgestellt am Stand vom 12.11.2026: `StatusTag` las `STATUS_META[status].rolle`, und
      // „Cannot read properties of undefined (reading 'rolle')“ ersetzte die ganze Liste.
      const kaputt = { ...person, status };
      render(einsatzAktiv, [kaputt, unbekannt]);
      expect(await screen.findByText('R-001')).toBeInTheDocument();
      const marken = Array.from(document.querySelectorAll('[data-lfh="status"]')).map(
        (m) => m.textContent,
      );
      expect(marken).toContain('unbekannt');
      expect(marken).toContain('vermisst');
    },
  );

  it('zeichnet eine Person mit unbekannter Sichtung in Zeilen und Raster wie „ohne Sichtung“ (LLH-1998)', async () => {
    // Nachgestellt am Stand vom 19.11.2026: `SK_META['xyz'].label` riss die Zeilenansicht
    // („reading 'label'“), und im Raster fehlte die Person, weil es keine Spalte „xyz“ gibt.
    const kaputt = {
      ...person,
      aktuelle_sichtung: 'xyz',
      aktuelle_sichtung_at: '2026-05-27 09:30:00',
    };
    render(einsatzAktiv, [kaputt, unbekannt]);
    expect(await screen.findByText('R-001')).toBeInTheDocument();
    expect(screen.getByText('R-002')).toBeInTheDocument();

    const ansicht = screen.getByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Sichtungsraster' }));
    await screen.findByRole('region', { name: 'Betroffene nach Sichtungskategorie' });
    expect(boardKarten('ohne')).toContain('R-001');
  });

  it('Sichtungsraster gruppiert ALLE Personen nach Sichtung, samt unverletzt und ohne Sichtung', async () => {
    const sk2 = {
      ...person,
      id: 12,
      registrier_nr: 3,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
      aktuelle_sichtung_at: '2026-05-27 09:30:00',
    };
    const totVerstorben = {
      ...person,
      id: 13,
      registrier_nr: 4,
      status: 'verstorben' as const,
      aktuelle_sichtung: 'tot' as const,
      aktuelle_sichtung_at: '2026-05-27 09:40:00',
    };
    const unverletzt = {
      ...person,
      id: 14,
      registrier_nr: 5,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'unverletzt' as const,
      aktuelle_sichtung_at: '2026-05-27 09:50:00',
    };
    render(einsatzAktiv, [person, sk2, totVerstorben, unverletzt]);
    await screen.findByText('R-001');
    const ansicht = screen.getByRole('radiogroup', { name: 'Ansicht' });
    expect(within(ansicht).getByRole('radio', { name: 'Zeilen' })).toBeChecked();
    // Die dritte Ansicht ist die Karte der Fundorte — eigener Test unten.
    expect(within(ansicht).getByRole('radio', { name: 'Karte' })).not.toBeChecked();

    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Sichtungsraster' }));
    expect(
      await screen.findByRole('region', { name: 'Betroffene nach Sichtungskategorie' }),
    ).toBeInTheDocument();
    // Ein Board (LLH-1332, Spec `sichtungsboard`): eine Spalte je Kategorie mit Zahl, keine Tabelle.
    expect(screen.queryByRole('table')).toBeNull();
    expect(boardZahl('sk2')).toBe('1');
    expect(boardZahl('tot')).toBe('1');
    expect(boardZahl('unverletzt')).toBe('1');
    expect(boardZahl('ohne')).toBe('1');
    expect(boardKarten('sk2')).toEqual(['R-003']);
    expect(boardKarten('ohne')).toEqual(['R-001']);
    // Der Statusfilter gilt auch im Board.
    await userEvent.click(screen.getByRole('tab', { name: 'Verstorben' }));
    await waitFor(() => expect(boardKarten('tot')).toEqual(['R-004']));
    expect(boardKarten('sk2')).toEqual([]);
  });

  it('öffnet via ?neu=1 die Maske „Betroffene erfassen“ (nicht die Zeile)', async () => {
    render(einsatzAktiv, [], '/einsaetze/1/personen?neu=1');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Betroffene erfassen');
  });

  it('öffnet via ?neu=1 die Maske NICHT für Beobachter', async () => {
    render(einsatzBeobachter, [], '/einsaetze/1/personen?neu=1');
    // Seite lädt durch (Tabelle leer, kein Spinner mehr)
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    await screen.findByRole('heading', { name: /Betroffene/ });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sortiert die Liste selbst, statt die Lieferreihenfolge zu übernehmen', async () => {
    // Die Fixture liegt absichtlich verdreht: das Backend liefert `ORDER BY registrier_nr`
    // aufsteigend, msw gibt das Array unverändert heraus. In Backend-Reihenfolge wäre der Test auch
    // ohne Sortiercode grün.
    const drei = [
      { ...person, id: 30, registrier_nr: 3, status: 'betroffen' as const },
      { ...person, id: 31, registrier_nr: 1 },
      { ...person, id: 32, registrier_nr: 2, status: 'vermisst' as const },
    ];
    render(einsatzAktiv, drei);
    await screen.findByText('R-001');
    await waitFor(() => expect(regFolge()).toHaveLength(3));
    // Jüngste Registrierung oben: die zuletzt Erfasste steht dort, wo die Erfassungszeile ist.
    expect(regFolge()).toEqual(['R-003', 'R-002', 'R-001']);
  });

  it('zeigt die Zeit und ordnet im Board dieselbe SK ältester-zuerst', async () => {
    /**
     * Alle Bestandsfixtures teilen `erfasst_at`; eine Zeitsortier-Behauptung über gleiche
     * Zeitstempel wäre eine Attrappe. Diese beiden tragen verschiedene Sichtungszeitpunkte, die
     * spätere wird zuerst geliefert.
     */
    const spaet = {
      ...person,
      id: 40,
      registrier_nr: 8,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
      aktuelle_sichtung_at: '2026-05-27 09:40:00',
    };
    const frueh = {
      ...person,
      id: 41,
      registrier_nr: 9,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
      aktuelle_sichtung_at: '2026-05-27 09:10:00',
    };
    render(einsatzAktiv, [spaet, frueh]);
    await userEvent.click(await screen.findByRole('radio', { name: 'Sichtungsraster' }));
    await waitFor(() => expect(boardKarten('sk2')).toHaveLength(2));
    // Jede Karte sagt, wie lange die Sichtung her ist …
    expect(screen.getAllByText(/gesichtet vor \d+/)).toHaveLength(2);
    // … und die ältere Sichtung steht oben, obwohl die jüngere zuerst geliefert wurde.
    expect(boardKarten('sk2')).toEqual(['R-009', 'R-008']);
  });

  it('zeigt jede Kategorie als Spalte, leere mit 0 (Spec „Leere Kategorie“)', async () => {
    const sk2 = {
      ...person,
      id: 50,
      registrier_nr: 3,
      status: 'betroffen' as const,
      aktuelle_sichtung: 'sk2' as const,
      aktuelle_sichtung_at: '2026-05-27 09:30:00',
    };
    render(einsatzAktiv, [sk2]);
    await userEvent.click(await screen.findByRole('radio', { name: 'Sichtungsraster' }));
    await waitFor(() => expect(boardZahl('sk2')).toBe('1'));
    expect(boardZahl('sk1')).toBe('0');
    expect(boardZahl('sk3')).toBe('0');
    expect(boardZahl('ohne')).toBe('0');
  });

  it('trägt die Zeit in den Kartenzweig und ersetzt dort die Abgleich-Zelle durch einen Dialog', async () => {
    /**
     * Zwei Aussagen, die denselben Zweig brauchen:
     *
     * 1. Unter `md` rendert `Datensicht` den Kartenzweig, und die Zeit kommt dort aus dem
     *    `sekundaer`-Tupel — ein fehlender Slot wäre in jeder Tabellenprüfung unsichtbar.
     * 2. Die Abgleichspalte trägt ein 200 px breites Auswahlfeld, auf einer 390-px-Karte nicht
     *    bedienbar; der Aktions-Deskriptor ersetzt es durch Knopf plus Dialog.
     *
     * Breite vor dem Rendern setzen: antds Beobachter liest beim Abonnieren synchron.
     */
    setzeViewportBreite(390);
    const gefunden = { ...person, id: 20, registrier_nr: 7, status: 'betroffen' as const };
    const schmal = render(einsatzAktiv, [unbekannt, gefunden]);
    // Unter `md` steht der Statusfilter hinter „Filter“ (LLH-1786).
    await userEvent.click(await screen.findByRole('button', { name: 'Filter' }));
    await userEvent.click(await screen.findByRole('tab', { name: 'Vermisst' }));
    await screen.findByRole('region', { name: 'Personen' });
    // Genau ein Zweig im Baum.
    expect(schmal.container.querySelector('.ant-table')).toBeNull();
    // Etikett und Wert — das Etikett ist der zweite Kanal der Karte.
    expect(screen.getByText('Zeit')).toBeInTheDocument();
    expect(screen.getByText(/^\d{6}$/)).toBeInTheDocument();
    // Das Tastaturziel der Zeile ist der Titel-Link, nicht die Kartenfläche.
    expect(screen.getByRole('link', { name: 'R-002' })).toHaveAttribute(
      'href',
      '/einsaetze/1/personen/11',
    );
    // Und die Primäraktion führt in den Dialog statt in eine 24-px-Zelle.
    await userEvent.click(screen.getByRole('button', { name: /Abgleich vorschlagen/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('R-002');
    expect(screen.getByRole('combobox', { name: 'Gefundene Person' })).toBeInTheDocument();
  });

  it('navigiert beim Klick auf eine Zeile zur Detailseite', async () => {
    server.use(http.get('/api/incidents/1/persons/10', () => HttpResponse.json(person)));
    render(einsatzAktiv, [person]);
    await userEvent.click((await screen.findAllByText('Mustermann, Max'))[0]);
    // Die Detailseite zeigt den Personen-Titel als Überschrift:
    expect(await screen.findByRole('heading', { name: /R-001/ })).toBeInTheDocument();
  });

  it('rendert genau einen Datensatz-Link pro Personenzeile', async () => {
    render(einsatzAktiv, [person, unbekannt]);

    const links = await screen.findAllByRole('link', { name: /^R-00[12]$/ });
    expect(links).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'R-001' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'R-002' })).toHaveLength(1);
  });

  /**
   * Partnerpaar: die negative Hälfte allein belegte nichts; erst der Fall darunter mit gleichem
   * Literal macht daraus eine Aussage über die Zustandsweiche.
   *
   * Beide Leertexte der Seite stehen im Paar: die Listensicht bedient fünf Reiter, der
   * Patienten-Zweig hat einen eigenen Text — die Fehlerweiche muss beide verdrängen.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT die Leertexte', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
      </Routes>,
      { route: '/einsaetze/1/personen' },
    );

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.getByText('Personen konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine Personen in dieser Sicht')).not.toBeInTheDocument();
    expect(screen.queryByText('Noch keine Person erfasst')).not.toBeInTheDocument();
    // Die Seitenleiste zählt aus derselben Menge — über dem Fehler meldete sie „0 erfasst", eine
    // nie erhobene Zahl.
    expect(screen.queryByRole('region', { name: 'Sichtungsbild' })).not.toBeInTheDocument();
  });

  it('zeigt bei leerer Menge Startfläche und Leertext und KEINEN Fehler', async () => {
    render(einsatzAktiv, []);

    // Die Zeilen zeigen die Startfläche (LLH-2640), das Sichtungsraster seinen Leertext.
    expect(await screen.findByText('Noch keine Person erfasst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Sichtungsraster' }));
    expect(await screen.findByText('Keine Personen in dieser Sicht')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt Leertext, keine Seitenleiste mit Nullen', async () => {
      setzeOnline(false);
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Personen nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(1), einsatzAktiv);
      server.use(meHandler(nutzer));
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
        </Routes>,
        { route: '/einsaetze/1/personen', client },
      );

      expect(await screen.findByText('Personen konnten nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText('Keine Personen in dieser Sicht')).toBeNull();
      expect(screen.queryByRole('complementary', { name: 'Lagebild der Betroffenen' })).toBeNull();
    });
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`.
   *
   * Der Ablauf ist der echte: erst ein geglückter Abruf, dann eine gescheiterte Aktualisierung. Ein
   * bloß vorbefüllter Zwischenspeicher ließe ungeprüft, ob TanStack nach einem
   * Hintergrund-Fehlschlag auf `error` stellt (statt nur `isRefetchError`); er tut es und behält
   * `data` — genau die Lage des Banners.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Zeilen im Cache scheitert', async () => {
    const { client } = render(einsatzAktiv, [person]);
    await screen.findByText('R-001');

    server.use(http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 500 })));
    await client.refetchQueries({ queryKey: einsatzKeys.personen(1) });

    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    // Die Zeilen aus dem Zwischenspeicher bleiben stehen — der Fehler verdrängt sie nicht.
    expect(screen.getByText('R-001')).toBeInTheDocument();
    expect(screen.queryByText('Personen konnten nicht geladen werden')).not.toBeInTheDocument();
  });

  /** Rechteentzug (LFH-723, design.md D6): eine 403 ist kein „veralteter Stand" — der
   *  entzogene Stand verschwindet, statt unter einem Hinweis stehen zu bleiben. */
  it('zeigt nach einer 403 den Fehler statt des entzogenen Stands', async () => {
    const { client } = render(einsatzAktiv, [person]);
    await screen.findByText('R-001');

    server.use(
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    await client.refetchQueries({ queryKey: einsatzKeys.personen(1) });

    expect(await screen.findByText('Personen konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('R-001')).not.toBeInTheDocument();
    expect(screen.queryByText(/Aktualisierung fehlgeschlagen/)).not.toBeInTheDocument();
  });

  describe('Erfassungszeile /person', () => {
    const feld = () => screen.getByRole('textbox', { name: 'Kurzeingabe Person' });

    it('der Entwurf übersteht den Reiterwechsel (die Liste montiert neu, LLH-2420)', async () => {
      render(einsatzAktiv, [person]);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Kowalski sk3',
      );
      await userEvent.click(screen.getByRole('tab', { name: /^Erfasst/ }));
      expect(await screen.findByRole('tab', { name: /^Erfasst/, selected: true })).toBeVisible();
      expect(feld()).toHaveValue('Kowalski sk3');
      await userEvent.click(screen.getByRole('tab', { name: /^Alle/ }));
      expect(feld()).toHaveValue('Kowalski sk3');
    });

    it('erfasst in Serie: EIN POST mit Sichtung und client_id, Feld leer, Fokus bleibt, Quittung aus der Antwort', async () => {
      const koerper: Record<string, unknown>[] = [];
      const antworten = [
        {
          ...person,
          id: 60,
          registrier_nr: 60,
          status: 'betroffen',
          name: 'Kowalski',
          vorname: 'Anna',
          geschlecht: 'weiblich',
          alter_geschaetzt: 34,
          aktuelle_sichtung: 'sk3',
          antreff_ort: null,
        },
        {
          ...person,
          id: 61,
          registrier_nr: 61,
          status: 'betroffen',
          name: 'Hoffmann',
          vorname: null,
          aktuelle_sichtung: 'sk2',
          antreff_ort: null,
        },
      ];
      server.use(
        http.post('/api/incidents/1/persons', async ({ request }) => {
          koerper.push((await request.json()) as Record<string, unknown>);
          return HttpResponse.json(antworten[koerper.length - 1], { status: 201 });
        }),
      );
      render(einsatzAktiv, []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Kowalski, Anna w 34 sk3',
      );
      // Erkannte Teile stehen als Marken darunter — die Sichtung als BBK-`SichtungsTag`.
      const erkannt = document.querySelector('[data-lfh="erkannt"]')!;
      expect(erkannt).toHaveTextContent('Kowalski, Anna');
      expect(erkannt.querySelector('[data-sichtung="sk3"]')).toHaveTextContent('SK III');

      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(feld()).toHaveValue(''));
      expect(koerper[0]).toMatchObject({
        name: 'Kowalski',
        vorname: 'Anna',
        geschlecht: 'weiblich',
        alter_geschaetzt: 34,
        sichtung: 'sk3',
        status: 'erfasst',
        client_id: expect.any(String),
      });
      expect(koerper[0]).not.toHaveProperty('uhs_id');
      await waitFor(() => expect(feld()).toHaveFocus());
      const zuletzt = document.querySelector('[data-lfh="zuletzt"]')!;
      expect(zuletzt).toHaveTextContent(/^Zuletzt: (\d{2})?\d{4} R-060 Kowalski, Anna · SK III$/);
      // Die Zeile quittiert an sich selbst — kein Alert je Person, der weggeklickt werden müsste.
      expect(screen.queryByText(/Erfasst als R-060/)).not.toBeInTheDocument();
      // … und die neue Zeile steht hervorgehoben in der Liste.
      expect((await screen.findByText('R-060')).closest('tr')).toHaveClass('zeile-hervorgehoben');

      // Zweiter Datensatz, direkt weiter — per Knopf statt Enter, derselbe Weg.
      await userEvent.type(feld(), 'Hoffmann SK II');
      await userEvent.click(
        within(document.querySelector<HTMLElement>('[data-lfh="schnellerfassung"]')!).getByRole(
          'button',
          {
            name: 'Erfassen',
          },
        ),
      );
      await waitFor(() => expect(koerper).toHaveLength(2));
      expect(koerper[1]).toMatchObject({ name: 'Hoffmann', sichtung: 'sk2' });
      expect(koerper[1].client_id).not.toBe(koerper[0].client_id);
      await waitFor(() =>
        expect(document.querySelector('[data-lfh="zuletzt"]')).toHaveTextContent(
          /R-061 Hoffmann · SK II$/,
        ),
      );
    });

    it('löst „@" auf eine UHS auf und schickt uhs_id im SELBEN POST', async () => {
      let koerper: Record<string, unknown> | undefined;
      server.use(
        http.get('/api/incidents/:einsatzId/uhs', () =>
          HttpResponse.json([
            { id: 7, einsatz_id: 1, bezeichnung: 'Weserstadion', typ: 'uhs', status: 'aktiv' },
          ]),
        ),
        http.post('/api/incidents/1/persons', async ({ request }) => {
          koerper = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            { ...person, id: 62, registrier_nr: 62, aktuelle_uhs_id: 7 },
            { status: 201 },
          );
        }),
      );
      render(einsatzAktiv, []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Bauer sk3 @weser',
      );
      await waitFor(() =>
        expect(document.querySelector('[data-lfh="erkannt"]')).toHaveTextContent(
          '→ UHS Weserstadion',
        ),
      );
      await userEvent.keyboard('{Enter}');
      await waitFor(() =>
        expect(koerper).toMatchObject({ name: 'Bauer', sichtung: 'sk3', uhs_id: 7 }),
      );
    });

    // Eine eigene Rolle ohne Schreibrecht in Unfallhilfsstellen (LLH-2525): die Anlage mit
    // `uhs_id` belegte die UHS, der Server lehnte mit 403 ab. Die Zeile nennt den Grund.
    it('eigene Rolle ohne Schreibrecht in der UHS: „@“ sendet nicht und nennt den Grund', async () => {
      const post = vi.fn();
      server.use(
        http.get('/api/incidents/:einsatzId/uhs', () =>
          HttpResponse.json([
            { id: 7, einsatz_id: 1, bezeichnung: 'Weserstadion', typ: 'uhs', status: 'aktiv' },
          ]),
        ),
        http.post('/api/incidents/1/persons', () => {
          post();
          return HttpResponse.json(person, { status: 201 });
        }),
      );
      render(einsatzFixture({ meine_rechte: ['module:personen:write'] }), []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Bauer sk3 @weser',
      );
      await userEvent.keyboard('{Enter}');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /ohne Schreibrecht in Unfallhilfsstellen/,
      );
      expect(post).not.toHaveBeenCalled();
    });

    it('sendet bei unerkanntem Kürzel NICHT und sagt warum; der Wortlaut bleibt stehen', async () => {
      const post = vi.fn();
      server.use(
        http.post('/api/incidents/1/persons', () => {
          post();
          return HttpResponse.json(person, { status: 201 });
        }),
      );
      render(einsatzAktiv, []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Meier #52.1 sk3',
      );
      await userEvent.keyboard('{Enter}');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Nicht erfasst: .*Koordinate unbrauchbar/,
      );
      expect(post).not.toHaveBeenCalled();
      expect(feld()).toHaveValue('Meier #52.1 sk3');
    });

    it('der Kürzel-Hinweis bleibt beim Tippen stehen, unsichtbar und aus der Beschreibung genommen (LFH-650)', async () => {
      /**
       * Der mehrzeilige Hinweis und die kürzere Erkennungszeile liegen gestapelt, damit der Inhalt
       * darunter mit dem ersten Zeichen nicht springt. Die Höhe misst
       * `e2e/betroffene-layout.spec.ts`; hier steht die Struktur samt Gegenhälfte, dass Vorlesende
       * den verdeckten Hinweis nicht hören.
       */
      render(einsatzAktiv, []);
      const zeile = await screen.findByRole('textbox', { name: 'Kurzeingabe Person' });
      expect(zeile).toHaveAccessibleDescription(/Fundort: #52\.2691\/9\.1342/);
      // Die Buchstaben-Kürzel stehen aufgelöst da, ebenso das „@“ (LFH-948, Legende LLH-1767).
      expect(zeile).toHaveAccessibleDescription(/skt = tot · sku = unverletzt/);
      expect(zeile).toHaveAccessibleDescription(/@ Unfallhilfsstelle/);
      await userEvent.type(zeile, 'Kowalski sk2');
      // Die Ebene des Stapels: über der Legende (die unter `md` einklappt, LFH-963).
      const hinweis = document.querySelector('[data-lfh="kuerzel"]')!.parentElement!;
      expect(hinweis).toHaveStyle({ visibility: 'hidden' });
      expect(hinweis).toHaveAttribute('aria-hidden', 'true');
      expect(zeile).toHaveAccessibleDescription(/^erkannt:/);
      expect(zeile).not.toHaveAccessibleDescription(/Kürzel/);
    });

    it('schickt die Koordinate aus „#lat/lon“ im SELBEN POST (LFH-613, Spec-Szenario)', async () => {
      let koerper: Record<string, unknown> | undefined;
      server.use(
        http.post('/api/incidents/1/persons', async ({ request }) => {
          koerper = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(
            {
              ...person,
              id: 63,
              registrier_nr: 63,
              status: 'betroffen',
              name: 'Kowalski',
              vorname: 'Anna',
              aktuelle_sichtung: 'sk3',
              antreff_lat: 52.2691,
              antreff_lon: 9.1342,
            },
            { status: 201 },
          );
        }),
      );
      render(einsatzAktiv, []);
      const zeile = await screen.findByRole('textbox', { name: 'Kurzeingabe Person' });
      // Die leere Zeile nennt das Kürzel — sonst wäre es nur über den Code auffindbar.
      expect(screen.getByText('Fundort: #52.2691/9.1342')).toBeInTheDocument();
      await userEvent.type(zeile, 'Kowalski, Anna w 34 sk3 #52.2691/9.1342');
      expect(document.querySelector('[data-lfh="erkannt"]')).toHaveTextContent('#52.2691/9.1342');
      await userEvent.keyboard('{Enter}');
      await waitFor(() => expect(koerper).toBeDefined());
      expect(koerper).toMatchObject({
        name: 'Kowalski',
        vorname: 'Anna',
        geschlecht: 'weiblich',
        alter_geschaetzt: 34,
        sichtung: 'sk3',
        antreff_lat: 52.2691,
        antreff_lon: 9.1342,
        client_id: expect.any(String),
      });
      // Der Name bleibt frei von der Koordinate.
      expect(koerper!.name).toBe('Kowalski');
    });

    it('tut bei leerer Eingabe nichts — kein POST, keine Meldung', async () => {
      const post = vi.fn();
      server.use(http.post('/api/incidents/1/persons', () => (post(), HttpResponse.json(person))));
      render(einsatzAktiv, []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        '   {Enter}',
      );
      expect(post).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('zeigt 422 mit dem Wortlaut des Servers an der Zeile und behält die Eingabe', async () => {
      server.use(
        http.post('/api/incidents/1/persons', () =>
          HttpResponse.json({ error: 'Sichtung passt nicht zum Status' }, { status: 422 }),
        ),
      );
      render(einsatzAktiv, []);
      await userEvent.type(
        await screen.findByRole('textbox', { name: 'Kurzeingabe Person' }),
        'Meier sk1{Enter}',
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Nicht erfasst: Sichtung passt nicht zum Status',
      );
      expect(feld()).toHaveValue('Meier sk1');
      // Weitertippen räumt die Meldung.
      await userEvent.type(feld(), 'x');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('merkt offline vor (client_id, Sichtung in der vorgemerkten Anlage) und leert das Feld', async () => {
      render(einsatzAktiv, []);
      // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz. Geladen heißt: die leere
      // Liste steht. Die Kurzeingabe steht schon beim Laden; wer vorher tippt, prüft das Ende des
      // Ladens mit (LLH-2676, abgesichert in `Datensicht.test.tsx`).
      await screen.findByRole('heading', { name: 'Noch keine Person erfasst' });
      const kurzeingabe = screen.getByRole('textbox', { name: 'Kurzeingabe Person' });
      setzeOnline(false);
      await userEvent.type(kurzeingabe, 'Neumann, Ilse w 84 sk2{Enter}');
      await waitFor(() => expect(feld()).toHaveValue(''));
      expect(document.querySelector('[data-lfh="zuletzt"]')).toHaveTextContent(
        'Zuletzt: offline vorgemerkt · Neumann, Ilse · SK II',
      );
      expect(await screen.findByText(/Offline vorgemerkt/)).toBeInTheDocument();
      const [vorgemerkt] = await schreibaktionenLaden(nutzer.id, 1);
      if (vorgemerkt.aktion.art !== 'person') throw new Error('Personenaktion erwartet');
      expect(vorgemerkt.aktion.daten).toMatchObject({
        name: 'Neumann',
        vorname: 'Ilse',
        sichtung: 'sk2',
        client_id: expect.any(String),
      });
    });
  });
});

/**
 * CSV-Export (LFH-728). Der Endpunkt verlangt nur Lesezugriff auf das Modul — dasselbe Recht wie
 * die Liste —, schreibt aber je Abruf einen Audit-Eintrag. Ein Abruf je Klick, nie beim Laden.
 */
describe('PersonenPage — CSV-Export (LFH-728)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lädt erst auf Klick, genau einmal, und speichert unter einem Dateinamen mit Einsatz', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/1/persons/export', () => {
        abrufe += 1;
        return new HttpResponse('registrier_nr;status\nR-001;"erfasst"\n');
      }),
    );
    render(einsatzAktiv, [person]);
    const menue = await oeffneNebenwege();
    const knopf = within(menue).getByRole('menuitem', { name: 'CSV exportieren' });
    expect(abrufe).toBe(0);

    await userEvent.click(knopf);
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect(abrufe).toBe(1);
    const [datei, name] = speichern.mock.calls[0];
    expect(await (datei as Blob).text()).toContain('R-001');
    expect(name).toMatch(/^personen-einsatz-1-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
  });

  it('steht auch für Beobachter im Kopf', async () => {
    render(einsatzBeobachter, [person]);
    const kopf = await seitenkopf();
    expect(within(kopf).queryByRole('button', { name: 'Betroffene erfassen' })).toBeNull();
    const menue = await oeffneNebenwege();
    expect(within(menue).getByRole('menuitem', { name: 'CSV exportieren' })).toBeInTheDocument();
  });

  it('zeigt den Fehler an der Seite neben dem Abschluss-Hinweis, nicht im Toast', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    server.use(
      http.get('/api/incidents/1/persons/export', () =>
        HttpResponse.json({ error: 'Kein Zugriff auf das Modul Personen' }, { status: 403 }),
      ),
    );
    render(einsatzFixture({ status: 'abgeschlossen' }), [person]);
    await waehleNebenweg('CSV exportieren');

    const meldung = await screen.findByText('Kein Zugriff auf das Modul Personen');
    expect(meldung.closest('.ant-message')).toBeNull();
    expect(meldung.closest('.ant-alert')).not.toBeNull();
    expect(screen.getByText('Export fehlgeschlagen')).toBeInTheDocument();
    expect(screen.getByText('Einsatz abgeschlossen')).toBeInTheDocument();
    expect(speichern).not.toHaveBeenCalled();
  });
});

/**
 * Schließt die Maske und wartet, bis sie aus dem Bild ist: jsdom meldet kein Bewegungsende, das
 * Modal bliebe sonst in seiner Schließbewegung stehen.
 */
async function schliesseMaske(dialog: HTMLElement) {
  await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
  await waitFor(() => {
    const modal = document.querySelector<HTMLElement>('.ant-modal');
    if (modal) {
      fireEvent.animationEnd(modal);
      fireEvent.transitionEnd(modal);
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
}

/**
 * Die Sicht ist Zustand der Adresse (LLH-1826, Entwurf D4): Sprungmarken „Patienten“ und
 * „Vermisste“ (LFH-620) sind gewöhnliche Adressen, die Parameter bleiben stehen und überleben so
 * Weg und Zurück. Was nicht in der Adresse steht, gilt als Vorgabe.
 */
describe('PersonenPage — Sicht in der Adresse (LFH-620, LLH-1826)', () => {
  function Suche() {
    return <output data-testid="suche">{useLocation().search}</output>;
  }

  function renderMitSuche(route: string) {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([person, unbekannt])),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/personen"
          element={
            <>
              <Suche />
              <PersonenPage />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }

  it('?filter=vermisst setzt den Statusfilter und lässt ihn in der Adresse', async () => {
    renderMitSuche('/einsaetze/1/personen?filter=vermisst&ansicht=zeilen');
    expect(await screen.findByText('R-002')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Vermisst', selected: true })).toBeInTheDocument();
    // Die erfasste Person steht unter „Vermisst" nicht — die Vorgabe wirkt auf die Zeilen.
    expect(screen.queryByText('R-001')).not.toBeInTheDocument();
    expect(screen.getByTestId('suche')).toHaveTextContent('?filter=vermisst&ansicht=zeilen');
  });

  it('?ansicht=raster öffnet das Sichtungsraster über alle Personen', async () => {
    renderMitSuche('/einsaetze/1/personen?ansicht=raster&filter=alle');
    expect(
      await screen.findByRole('region', { name: 'Betroffene nach Sichtungskategorie' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect(screen.getByTestId('suche')).toHaveTextContent('?ansicht=raster&filter=alle');
  });

  it('?ansicht=karte öffnet die Kartenansicht und lässt den Parameter stehen', async () => {
    server.use(
      http.get('/api/map/config', () => HttpResponse.json({})),
      http.get('/api/incidents/1/map-views', () => HttpResponse.json([])),
    );
    renderMitSuche('/einsaetze/1/personen?ansicht=karte');
    // Keine Person trägt eine Koordinate, der Einsatz keinen Ort: Leerzustand, und die Lücke ist
    // gezählt — nur die angetroffene, die vermisste hat keinen Fundort.
    expect(await screen.findByText('Keine Person mit Koordinate')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Karte' })).toBeChecked();
    expect(screen.getByText('1 Person ohne Koordinate — nicht auf der Karte')).toBeInTheDocument();
    expect(screen.getByTestId('suche')).toHaveTextContent('?ansicht=karte');
  });

  it('ein unbrauchbarer Wert gilt als Vorgabe', async () => {
    renderMitSuche('/einsaetze/1/personen?filter=patienten&x=1');
    await screen.findByText('R-001');
    expect(screen.getByRole('tab', { name: 'Alle', selected: true })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Zeilen' })).toBeChecked();
  });

  it('die Wahl des Sichtungsrasters steht in der Adresse, die Vorgabe nicht', async () => {
    renderMitSuche('/einsaetze/1/personen');
    await screen.findByText('R-001');
    await userEvent.click(screen.getByRole('radio', { name: 'Sichtungsraster' }));
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent('?ansicht=raster'));
    await userEvent.click(screen.getByRole('radio', { name: 'Zeilen' }));
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
  });

  it('der Statusfilter steht in der Adresse', async () => {
    renderMitSuche('/einsaetze/1/personen');
    await screen.findByText('R-001');
    await userEvent.click(screen.getByRole('tab', { name: 'Vermisst' }));
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent('?filter=vermisst'));
  });

  it('die Sprungmarke „Vermisste“ zeigt genau ihre Sicht, auch aus dem Raster', async () => {
    function Sprungmarke() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/einsaetze/1/personen?filter=vermisst')}>
          Vermisste
        </button>
      );
    }
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([person, unbekannt])),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/personen"
          element={
            <>
              <Sprungmarke />
              <PersonenPage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/personen?ansicht=raster' },
    );
    expect(
      await screen.findByRole('region', { name: 'Betroffene nach Sichtungskategorie' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Vermisste' }));
    expect(await screen.findByRole('radio', { name: 'Zeilen' })).toBeChecked();
    expect(screen.getByRole('tab', { name: 'Vermisst', selected: true })).toBeInTheDocument();
  });

  /**
   * Zwei Aufträge eines Links räumen gemeinsam (LLH-1558): Steht der Einsatz schon im Cache, laufen
   * Sichtvorgabe und `?neu=1` im selben Durchgang. Bisher rechnete das zweite Räumen vom Stand des
   * Renders aus und stellte `?filter=` wieder her; die Seite navigierte ein zweites Mal.
   */
  it('?filter= und ?neu=1 räumen gemeinsam, ohne den ersten Parameter zurückzuholen (LLH-1558)', async () => {
    const gesehen: string[] = [];
    function Protokoll() {
      const { search } = useLocation();
      if (gesehen[gesehen.length - 1] !== search) gesehen.push(search);
      return null;
    }
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([person, unbekannt])),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.einsatz(1), einsatzAktiv);
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/personen"
          element={
            <>
              <Protokoll />
              <Suche />
              <PersonenPage />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/personen?filter=vermisst&neu=1', client },
    );
    expect(await screen.findByRole('dialog', { name: 'Betroffene erfassen' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Vermisst', selected: true })).toBeInTheDocument();
    // `?neu=1` ist ein Auftrag und geht, der Filter ist Zustand und bleibt (LLH-1826).
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent('?filter=vermisst'));
    expect(gesehen.slice(1).filter((s) => s.includes('neu='))).toEqual([]);
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen neu an
   * (Einsatz lädt neu), öffnet die Maske nicht noch einmal. Die Positivhälfte (Kopfknopf wieder da)
   * steht vor der Negativaussage.
   */
  it('ein hängender Router-Commit öffnet die geschlossene Maske nach neuem Recht nicht wieder (LLH-1558)', async () => {
    let einsatz = einsatzAktiv;
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/1/personen?neu=1' },
    );
    const dialog = await screen.findByRole('dialog', { name: 'Betroffene erfassen' });
    await schliesseMaske(dialog);
    const kopfknopf = () => screen.queryByRole('button', { name: 'Betroffene erfassen' });

    einsatz = einsatzBeobachter;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() => expect(kopfknopf()).not.toBeInTheDocument());
    einsatz = einsatzAktiv;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() => expect(kopfknopf()).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ein neuer Link ?neu=1 öffnet die Maske wieder (LLH-1558)', async () => {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
    );
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
        </Routes>
        <Suche />
        <Link to="/einsaetze/1/personen?neu=1">neuer-link</Link>
      </>,
      { route: '/einsaetze/1/personen?neu=1' },
    );
    const dialog = await screen.findByRole('dialog', { name: 'Betroffene erfassen' });
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    await schliesseMaske(dialog);

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    expect(await screen.findByRole('dialog', { name: 'Betroffene erfassen' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
  });
});

/**
 * Kartenansicht der Betroffenen, mit gestubbter `Kartenflaeche` (Kopf der Datei). Die
 * Marker-Auswahl prüft `personen/personenKarte.test.ts` ohne Render; hier geht es um den Weg durch
 * die Seite: wählbar, lazy geladen, die richtigen Marker übergeben, die Lücke genannt, der Klick
 * führt zur Detailseite.
 */
describe('PersonenPage — Kartenansicht (LFH-613)', () => {
  function Ort() {
    return <output data-testid="ort">{useLocation().pathname}</output>;
  }

  function renderKarte(personen: unknown[], einsatzObj: EinsatzAnzeige = einsatzAktiv) {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json(personen)),
      http.get('/api/incidents/1/animals', () => HttpResponse.json([])),
      http.get('/api/incidents/1/damages', () => HttpResponse.json([])),
      http.get('/api/map/config', () => HttpResponse.json({})),
      http.get('/api/incidents/1/map-views', () => HttpResponse.json([])),
    );
    return renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/personen" element={<PersonenPage />} />
          <Route path="/einsaetze/:id/personen/:personId" element={<p>Detailseite</p>} />
        </Routes>
      </>,
      { route: '/einsaetze/1/personen' },
    );
  }

  const mitKoordinate = (id: number, reg: number, extra: Partial<Person> = {}): Person => ({
    ...person,
    id,
    registrier_nr: reg,
    status: 'betroffen',
    antreff_lat: 52.26 + id / 1000,
    antreff_lon: 9.13,
    ...extra,
  });

  async function waehleKarte() {
    await screen.findByText('R-001');
    const ansicht = screen.getByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Karte' }));
  }

  it('zeigt eine Person mit unbekannter Sichtung als Marker „ohne Sichtung“ (LLH-1998)', async () => {
    renderKarte([person, mitKoordinate(20, 4, { aktuelle_sichtung: 'xyz' as never })]);
    await waehleKarte();
    expect(
      await screen.findByRole('button', { name: 'marker-person-20: R-004 · ohne Sichtung' }),
    ).toBeInTheDocument();
  });

  it('zeigt zwei Marker mit Registriernummer und Sichtung und nennt „3 ohne Koordinate“ (Spec-Szenario)', async () => {
    const personen = [
      person, // R-001, ohne Koordinate
      { ...unbekannt }, // R-002, vermisst: kein Fundort, also auch keine Lücke
      { ...person, id: 12, registrier_nr: 7 }, // R-007, ohne Koordinate
      { ...person, id: 15, registrier_nr: 3, antreff_lat: 52.1, antreff_lon: null }, // halbes Paar
      mitKoordinate(20, 4, { aktuelle_sichtung: 'sk2' }),
      mitKoordinate(21, 5),
      // Storniert: weder Marker noch Lücke.
      mitKoordinate(22, 6, { storniert_at: '2026-05-27 10:00:00' }),
    ];
    renderKarte(personen);
    await waehleKarte();

    expect(await screen.findByTestId('kartenflaeche-stub')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'marker-person-20: R-004 · SK II' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'marker-person-21: R-005 · ohne Sichtung' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /marker-person-22/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^marker-person-/ })).toHaveLength(2);
    expect(
      screen.getByText('3 Personen ohne Koordinate — nicht auf der Karte'),
    ).toBeInTheDocument();
    // Startausschnitt: Rahmen um die zwei Personen, nicht die Weltübersicht.
    expect(JSON.parse(screen.getByTestId('startansicht').textContent ?? 'null')).toMatchObject({
      art: 'rahmen',
    });
    // Die Liste ist in dieser Ansicht nicht gerendert — die Karte ersetzt sie.
    expect(screen.queryByRole('region', { name: 'Personen' })).not.toBeInTheDocument();
  });

  it('ohne Lücke SAGT die Hinweiszeile es, statt zu verschwinden — kein Kartensprung (LFH-650)', async () => {
    /**
     * Die Zeile steht immer, nicht nur bei `> 0`: sonst spränge die Karte um eine Zeile, wenn die
     * letzte Person live verortet wird. Die e2e-Spec misst den Sprung.
     */
    // Beide angetroffenen Personen tragen eine Koordinate — R-001 bleibt der Anker von
    // `waehleKarte`.
    renderKarte([mitKoordinate(person.id, person.registrier_nr), mitKoordinate(20, 4)]);
    await waehleKarte();
    await screen.findByTestId('kartenflaeche-stub');
    expect(
      screen.getByText('Alle angetroffenen Personen dieser Auswahl stehen auf der Karte'),
    ).toBeInTheDocument();
  });

  it('ohne Lücke und ohne Marker behauptet der Hinweis KEINE vollständige Karte (Review LFH-650)', async () => {
    // Filter „Vermisst": keine angetroffene Person in der Auswahl. „Alle stehen auf der Karte" über
    // einer leeren Karte wäre falsch.
    renderKarte([mitKoordinate(person.id, person.registrier_nr), { ...unbekannt }], {
      ...einsatzAktiv,
      einsatzort_lat: 52.3,
      einsatzort_lon: 9.2,
    });
    await waehleKarte();
    await userEvent.click(screen.getByRole('tab', { name: 'Vermisst' }));
    expect(
      await screen.findByText('Keine angetroffene Person in dieser Auswahl'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/stehen auf der Karte/)).not.toBeInTheDocument();
  });

  it('der Markerklick führt zur Detailseite der Person', async () => {
    renderKarte([person, mitKoordinate(20, 4)]);
    await waehleKarte();
    await userEvent.click(await screen.findByRole('button', { name: /marker-person-20/ }));
    expect(await screen.findByText('Detailseite')).toBeInTheDocument();
    expect(screen.getByTestId('ort')).toHaveTextContent('/einsaetze/1/personen/20');
  });

  it('der Statusfilter gilt auch auf der Karte', async () => {
    renderKarte([
      person,
      mitKoordinate(20, 4, { status: 'betroffen' }),
      mitKoordinate(21, 5, { status: 'verstorben' }),
    ]);
    await waehleKarte();
    await screen.findByTestId('kartenflaeche-stub');
    expect(screen.getAllByRole('button', { name: /^marker-person-/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole('tab', { name: 'Verstorben' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^marker-person-/ })).toHaveLength(1),
    );
    expect(screen.getByRole('button', { name: /marker-person-21/ })).toBeInTheDocument();
  });

  it('ohne Person mit Koordinate steht der Einsatzort als Startausschnitt, nicht der Leerzustand', async () => {
    renderKarte([person], { ...einsatzAktiv, einsatzort_lat: 52.3, einsatzort_lon: 9.2 });
    await waehleKarte();
    await screen.findByTestId('kartenflaeche-stub');
    expect(screen.queryByText('Keine Person mit Koordinate')).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId('startansicht').textContent ?? 'null')).toMatchObject({
      art: 'punkt',
      lat: 52.3,
      lng: 9.2,
    });
    // Der Einsatzort ist kein Personenziel: sein Klick navigiert nicht.
    await userEvent.click(screen.getByRole('button', { name: /^marker-einsatzort/ }));
    expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/personen$/);
    expect(screen.getByText('1 Person ohne Koordinate — nicht auf der Karte')).toBeInTheDocument();
  });

  it('ohne Koordinate und ohne Einsatzort: Leerzustand statt einer leeren Karte', async () => {
    renderKarte([person]);
    await waehleKarte();
    expect(await screen.findByText('Keine Person mit Koordinate')).toBeInTheDocument();
    expect(screen.queryByTestId('kartenflaeche-stub')).not.toBeInTheDocument();
  });
});

/**
 * Einstieg in den Druck (LFH-727, design.md D7): ein sekundärer Link-Knopf im Kopf, der den
 * aktiven Seitenfilter mitnimmt — auch für Lesende, denn Drucken ist Lesen.
 */
describe('PersonenPage — Einstieg in den Druck (LFH-727)', () => {
  async function kopf(): Promise<HTMLElement> {
    return waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
  }

  it('verlinkt im Kopf auf die Druckansicht mit dem aktiven Statusfilter', async () => {
    render(einsatzAktiv, [person, unbekannt], '/einsaetze/1/personen?filter=vermisst');
    await screen.findByText('R-002');
    // Hinter „Weitere“ (LLH-2420); die Wahl führt auf die Druckansicht mit dem Filter.
    expect(within(await kopf()).queryByRole('link', { name: 'Druckansicht' })).toBeNull();
    await waehleNebenweg('Druckansicht');
    expect(await screen.findByTestId('druck-ziel')).toHaveTextContent(
      '/einsaetze/1/personen/druck?filter=vermisst',
    );
  });

  it('steht auch für Beobachter ohne Schreibrecht da', async () => {
    render(einsatzBeobachter, [person]);
    await screen.findByText('R-001');
    await waehleNebenweg('Druckansicht');
    expect(await screen.findByTestId('druck-ziel')).toHaveTextContent(
      '/einsaetze/1/personen/druck',
    );
  });
});

/**
 * Einsicht in die Listenzugriffe (LFH-916, Spec `personen-zugriffsprotokoll`): nur die
 * Einsatzleitung sieht den Kopf-Knopf; er öffnet die Schnellansicht und lädt erst dann.
 */
describe('PersonenPage — Listenzugriffe (LFH-916)', () => {
  it('öffnet für die Einsatzleitung die Listenzugriffe erst auf Klick', async () => {
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/1/persons/list-accesses', () => {
        abrufe += 1;
        return HttpResponse.json([
          {
            id: 1,
            person_id: null,
            benutzer_id: 1,
            benutzer_name: 'Erika Leitung',
            art: 'export',
            zugriff_at: '2026-05-27 10:00:00',
          },
        ]);
      }),
    );
    render(einsatzAktiv, [person]);
    const menue = await oeffneNebenwege();
    const knopf = within(menue).getByRole('menuitem', { name: 'Listenzugriffe' });
    expect(abrufe).toBe(0);

    await userEvent.click(knopf);
    const ansicht = await screen.findByRole('dialog', { name: 'Listenzugriffe' });
    expect(await within(ansicht).findByText('Liste exportiert')).toBeInTheDocument();
    expect(abrufe).toBe(1);
  });

  it.each([
    ['Führungspersonal', 'fuehrungspersonal'],
    ['Beobachter', 'beobachter'],
  ] as const)('zeigt %s keinen Zugang', async (_name, rolle) => {
    render(einsatzFixture({ meine_rolle: rolle, meine_rechte: rechteFuer(rolle) }), [person]);
    const menue = await oeffneNebenwege();
    expect(within(menue).getByRole('menuitem', { name: 'CSV exportieren' })).toBeInTheDocument();
    expect(within(menue).queryByRole('menuitem', { name: 'Listenzugriffe' })).toBeNull();
  });
});

describe('PersonenPage — Abgeschlossene (LLH-1332)', () => {
  const entlassen: Person = {
    ...person,
    id: 12,
    registrier_nr: 3,
    name: 'Entlassen',
    status: 'betroffen',
    versorgung: 'abgeschlossen',
    aktuelle_verbleib_art: 'entlassung',
    aktueller_verbleib: 'Entlassung vor Ort',
  };

  it('ohne Abgeschlossene fehlt der Schalter', async () => {
    render(einsatzAktiv, [person]);
    expect(await screen.findByText('Mustermann, Max')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Abgeschlossene zeigen/ })).toBeNull();
  });

  it('mit Abgeschlossenen nennt der Schalter die Zahl und holt sie zurück', async () => {
    render(einsatzAktiv, [person, entlassen]);
    const schalter = await screen.findByRole('checkbox', { name: 'Abgeschlossene zeigen (1)' });
    expect(screen.queryByText(/^Entlassen/)).toBeNull();
    await userEvent.click(schalter);
    expect(await screen.findByText(/^Entlassen/)).toBeInTheDocument();
  });
});

/**
 * Ansichtswahl und Filter am Handschirm hinter EINEM Knopf (LLH-1786, Spec
 * `einsatztauglichkeit-layout`, „Filter und Ansichtswahl am Handschirm hinter einem Knopf“).
 */
describe('PersonenPage — Filter am Handschirm (LLH-1786)', () => {
  const entlassen: Person = {
    ...person,
    id: 12,
    registrier_nr: 3,
    name: 'Entlassen',
    status: 'betroffen',
    versorgung: 'abgeschlossen',
    aktuelle_verbleib_art: 'entlassung',
    aktueller_verbleib: 'Entlassung vor Ort',
  };

  it('unter md: „Filter“ im Kopf, Ansicht und Status erst nach dem Antippen, die Zahl zählt mit', async () => {
    setzeViewportBreite(390);
    render(einsatzAktiv, [person, entlassen]);
    await screen.findByText('Mustermann, Max');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    const knopf = within(kopf).getByRole('button', { name: 'Filter' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('radiogroup', { name: 'Ansicht' })).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Personen nach Status filtern' })).toBeNull();

    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeInTheDocument();
    expect(
      screen.getByRole('tablist', { name: 'Personen nach Status filtern' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Abgeschlossene zeigen/ }));
    // Die Wahl wirkt sofort, der Knopf zählt sie.
    expect(await screen.findByText(/^Entlassen/)).toBeInTheDocument();
    expect(within(kopf).getByRole('button', { name: 'Filter (1)' })).toBeInTheDocument();
  });

  it.each([390, 844])(
    'Handy im neuen Rahmen, %i px: eine Taste „Filter“, Gesetztes steht als Text da',
    async (breite) => {
      setzeViewportBreite(breite);
      render(
        einsatzAktiv,
        [person, { ...entlassen, versorgung: null, aktuelle_verbleib_art: null }],
        '/einsaetze/1/personen?filter=betroffen&luecken=1&sort=reg:auf&abgeschlossen=1',
        { isHandyRahmen: true },
      );
      await screen.findByText(/^Entlassen/);
      const gesetzt = () => screen.getByRole('group', { name: 'Gesetzte Filter' });
      expect(gesetzt()).toHaveTextContent('Status: Betroffen');
      expect(gesetzt()).toHaveTextContent('Nur Lücken');
      // Sortierung und „Mit Abgeschlossenen“ verbergen nichts: Sie zählen nicht mit.
      expect(gesetzt()).toHaveTextContent('Mit Abgeschlossenen');
      expect(screen.getByRole('button', { name: /^Filter/ })).toHaveAccessibleName('Filter (2)');
      expect(screen.queryByRole('tablist', { name: 'Personen nach Status filtern' })).toBeNull();
      expect(screen.queryByRole('radiogroup', { name: 'Ansicht' })).toBeNull();
      expect(screen.getByRole('searchbox')).toBeVisible();

      await userEvent.click(screen.getByRole('button', { name: 'Alle aufheben' }));
      expect(await screen.findByText('Mustermann, Max')).toBeVisible();
      expect(gesetzt()).not.toHaveTextContent(/Status|Nur Lücken/);
      expect(gesetzt()).toHaveTextContent('Mit Abgeschlossenen');
      const knopf = screen.getByRole('button', { name: 'Filter' });
      expect(knopf).toHaveFocus();
      await userEvent.click(knopf);
      expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeVisible();
      expect(screen.getByRole('tablist', { name: 'Personen nach Status filtern' })).toBeVisible();
    },
  );

  it('Handy im neuen Rahmen: Raster, Karte und Anmeldung nennen die Wahl ebenso', async () => {
    setzeViewportBreite(390);
    render(einsatzAktiv, [person], '/einsaetze/1/personen?ansicht=anmeldung', {
      isHandyRahmen: true,
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ansicht: Anmeldung aufheben' }),
    );
    expect(await screen.findByText('Mustermann, Max')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveFocus();
  });

  it('ab md ohne Knopf, Ansicht im Kopf und Status über der Liste', async () => {
    setzeViewportBreite(1180);
    render(einsatzAktiv, [person]);
    await screen.findByText('Mustermann, Max');
    expect(screen.queryByRole('button', { name: /^Filter( \(\d+\))?$/ })).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeInTheDocument();
    expect(
      screen.getByRole('tablist', { name: 'Personen nach Status filtern' }),
    ).toBeInTheDocument();
  });

  it('ab md stehen die Statusreiter in der Werkzeugzeile der Liste, neben der Suche', async () => {
    setzeViewportBreite(1180);
    render(einsatzAktiv, [person]);
    await screen.findByText('Mustermann, Max');
    const werkzeuge = document.querySelector<HTMLElement>('[data-lfh="datensicht-werkzeuge"]')!;
    expect(
      within(werkzeuge).getByRole('tablist', { name: 'Personen nach Status filtern' }),
    ).toBeInTheDocument();
    expect(within(werkzeuge).getByRole('searchbox')).toBeInTheDocument();
  });

  it('der Fokus bleibt nach einem Reiterwechsel auf dem gewählten Reiter', async () => {
    setzeViewportBreite(1180);
    render(einsatzAktiv, [person]);
    await screen.findByText('Mustermann, Max');
    await userEvent.click(screen.getByRole('tab', { name: 'Vermisst' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Vermisst' })),
    );
  });
});

/**
 * Sortieren und Filtern im Spaltenkopf (LLH-1096, Rollout des Musters aus LLH-1086): Sichtung,
 * Status, Verbleib und Abschnitt filtern, jede vergleichbare Spalte sortiert, Sortierung und Filter
 * stehen in der Adresse. Die Suche nicht: sie trägt Namen von Betroffenen.
 */
describe('PersonenPage · Sortieren und Filtern (LLH-1096)', () => {
  const ort = { aktuell: '' };
  function Ortsfuehler() {
    const l = useLocation();
    ort.aktuell = `${l.pathname}${l.search}`;
    return null;
  }
  const uhs = { id: 5, bezeichnung: 'UHS Nord', abschnitt_id: 30 };
  const rot: Person = {
    ...person,
    id: 20,
    registrier_nr: 20,
    name: 'Rot',
    status: 'betroffen',
    aktuelle_sichtung: 'sk1',
    aktuelle_uhs_id: 5,
  };
  const gruen: Person = {
    ...person,
    id: 21,
    registrier_nr: 21,
    name: 'Grün',
    status: 'betroffen',
    aktuelle_sichtung: 'sk3',
  };
  function rendereMitOrt(route = '/einsaetze/1/personen') {
    server.use(
      meHandler(nutzer),
      http.get('/api/incidents/1', () => HttpResponse.json(einsatzAktiv)),
      http.get('/api/incidents/1/persons', () => HttpResponse.json([rot, gruen])),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([uhs])),
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([{ id: 30, name: 'EA Nord' }])),
    );
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/personen"
          element={
            <>
              <Ortsfuehler />
              <PersonenPage />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    setzeViewportBreite(1600);
    rendereMitOrt();
    await screen.findByText('Grün, Max');

    await kopfFilterWaehlen('Sichtung', ['SK I (1)']);
    await waitFor(() => expect(screen.queryByText('Grün, Max')).toBeNull());
    expect(screen.getByText('Rot, Max')).toBeInTheDocument();
    await waitFor(() => expect(ort.aktuell).toBe('/einsaetze/1/personen?f.sk=sk1'));

    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(regFolge()).toEqual(['R-021', 'R-020']));
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Sichtung/ })));
    await waitFor(() => expect(regFolge()).toEqual(['R-020', 'R-021']));
    await waitFor(() => expect(ort.aktuell).toBe('/einsaetze/1/personen?sort=sk%3Aauf'));
  });

  it('der Abschnitt ist der der aktuellen UHS', async () => {
    setzeViewportBreite(1600);
    // Die Spalte ist seit LLH-2420 nicht in der Vorgabe; gemerkt eingeschaltet wie über „Spalten“.
    localStorage.setItem(
      'lfh:spalten:personen:alle',
      JSON.stringify({ aus: [], an: ['abschnitt'] }),
    );
    rendereMitOrt();
    await screen.findByText('Grün, Max');
    await kopfFilterWaehlen('Abschnitt', ['EA Nord (1)']);
    await waitFor(() => expect(screen.queryByText('Grün, Max')).toBeNull());
    expect(screen.getByText('Rot, Max')).toBeInTheDocument();
  });

  it('Verbleib filtert nach seiner Klasse; die Suche bleibt aus der Adresse', async () => {
    setzeViewportBreite(1600);
    rendereMitOrt();
    await screen.findByText('Grün, Max');
    await kopfFilterWaehlen('Verbleib', ['Offen (1)']);
    await waitFor(() => expect(screen.queryByText('Rot, Max')).toBeNull());
    await waitFor(() => expect(ort.aktuell).toBe('/einsaetze/1/personen?f.verbleib=offen'));

    await userEvent.type(screen.getByRole('searchbox', { name: 'Suche in Personen' }), 'Grün');
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(ort.aktuell).toBe('/einsaetze/1/personen?f.verbleib=offen');
  });

  it('eine Adresse mit Filter zeigt dieselbe Liste', async () => {
    setzeViewportBreite(1600);
    rendereMitOrt('/einsaetze/1/personen?f.status=betroffen&f.sk=sk3');
    await screen.findByText('Grün, Max');
    expect(screen.queryByText('Rot, Max')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Filter Sichtung: SK III entfernen' }),
    ).toBeInTheDocument();
  });

  it('am Handy stehen Sichtung, Status und Verbleib nicht als Auswahlfeld über der Liste', async () => {
    setzeViewportBreite(390);
    rendereMitOrt('/einsaetze/1/personen?f.sk=sk1');
    expect(await screen.findByText('Rot, Max')).toBeInTheDocument();
    expect(screen.queryByText('Grün, Max')).toBeNull();
    for (const feld of ['Sichtung', 'Status', 'Verbleib']) {
      expect(screen.queryByRole('combobox', { name: feld })).toBeNull();
    }
    expect(
      screen.getByRole('button', { name: 'Filter Sichtung: SK I entfernen' }),
    ).toBeInTheDocument();
  });
});

/**
 * PASS-Liste (LLH-1198, Entwurf `2026-11-24-sco62ku3-pass-liste`): nur die Einsatzverwaltung sieht den
 * einen Einstieg „PASS-Liste“; sein Dialog nennt die Zweckbindung und bietet Druckansicht und CSV.
 * Das CSV lädt erst auf „Als CSV exportieren“, genau einmal.
 */
describe('PersonenPage — PASS-Liste (LLH-1198)', () => {
  afterEach(() => vi.restoreAllMocks());

  function zaehlePassAbrufe() {
    const abrufe = { pass: 0 };
    server.use(
      http.get('/api/incidents/1/persons/export', ({ request }) => {
        if (new URL(request.url).searchParams.get('profile') === 'pass') abrufe.pass += 1;
        return new HttpResponse('\uFEFFKennung;Name\r\n"R-001";"Muster"\r\n');
      }),
    );
    return abrufe;
  }

  async function oeffnePassDialog() {
    await waehleNebenweg('PASS-Liste');
    return screen.findByRole('dialog', { name: 'PASS-Liste' });
  }

  it('die Einsatzleitung sieht genau einen PASS-Eintrag im Kopf', async () => {
    const abrufe = zaehlePassAbrufe();
    render(einsatzAktiv, [person]);
    const menue = await oeffneNebenwege();
    expect(within(menue).getAllByRole('menuitem', { name: /PASS/ })).toHaveLength(1);
    // Die gewohnte Druckansicht bleibt daneben stehen.
    expect(within(menue).getByRole('menuitem', { name: 'Druckansicht' })).toBeInTheDocument();
    expect(abrufe.pass).toBe(0);
  });

  it.each([
    ['Führungspersonal', 'fuehrungspersonal'],
    ['Beobachter', 'beobachter'],
  ] as const)('%s sieht keinen PASS-Eintrag', async (_name, rolle) => {
    render(einsatzFixture({ meine_rolle: rolle, meine_rechte: rechteFuer(rolle) }), [person]);
    const menue = await oeffneNebenwege();
    expect(within(menue).getByRole('menuitem', { name: 'CSV exportieren' })).toBeInTheDocument();
    expect(within(menue).queryByRole('menuitem', { name: 'PASS-Liste' })).toBeNull();
  });

  it('der Dialog nennt die Zweckbindung und führt zur Druckansicht', async () => {
    const abrufe = zaehlePassAbrufe();
    render(einsatzAktiv, [person]);
    const dialog = await oeffnePassDialog();
    expect(dialog).toHaveTextContent(ZWECK_BILDSCHIRM);
    expect(within(dialog).getByRole('link', { name: 'Druckansicht' })).toHaveAttribute(
      'href',
      '/einsaetze/1/personen/pass-druck',
    );
    expect(abrufe.pass).toBe(0);
    await schliesseMaske(dialog);
    expect(abrufe.pass).toBe(0);
  });

  it('„Als CSV exportieren“ lädt genau einmal und schließt den Dialog', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    const abrufe = zaehlePassAbrufe();
    render(einsatzAktiv, [person]);
    const dialog = await oeffnePassDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Als CSV exportieren' }));
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    expect(abrufe.pass).toBe(1);
    expect(speichern.mock.calls[0][1]).toMatch(
      /^pass-liste-einsatz-1-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/,
    );
  });

  it('ein Fehler des PASS-Exports steht an der Seite', async () => {
    vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    server.use(
      http.get('/api/incidents/1/persons/export', () =>
        HttpResponse.json({ error: 'Nur für die Einsatzleitung' }, { status: 403 }),
      ),
    );
    render(einsatzAktiv, [person]);
    const dialog = await oeffnePassDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Als CSV exportieren' }));
    const meldung = await screen.findByText('Nur für die Einsatzleitung');
    expect(meldung.closest('.ant-alert')).not.toBeNull();
    expect(screen.getByText('Export fehlgeschlagen')).toBeInTheDocument();
  });
});

/**
 * Startfläche der leeren Gesamtmenge (LLH-2640, Variante A): die zwei Wege des Kopfes, die eine
 * Person in den Einsatz bringen; die Kurzeingabe bleibt darüber.
 */
describe('PersonenPage · Startfläche der leeren Liste (LLH-2640)', () => {
  it('zeigt die Wege statt Suche, Spaltenköpfen und „0 gesamt“', async () => {
    render(einsatzAktiv, []);
    expect(
      await screen.findByRole('heading', { name: 'Noch keine Person erfasst' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Betroffene Person erfassen' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Vermisste Person melden' })).toBeEnabled();
    expect(screen.queryByRole('columnheader')).toBeNull();
    expect(screen.queryByText('0 gesamt', { ignore: '[data-lfh="meta-platzhalter"]' })).toBeNull();
  });

  it('„Betroffene Person erfassen“ öffnet „Betroffene erfassen“', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Betroffene Person erfassen' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Betroffene erfassen' })).toBeInTheDocument();
  });

  it('„Vermisste Person melden“ öffnet „Vermisst melden“', async () => {
    render(einsatzAktiv, []);
    await userEvent.click(await screen.findByRole('button', { name: 'Vermisste Person melden' }));
    expect(await screen.findByRole('dialog', { name: 'Vermisst melden' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht stehen die Wege gesperrt, der Grund einmal darunter', async () => {
    render({ ...einsatzAktiv, status: 'abgeschlossen' }, []);
    const erfassen = await screen.findByRole('button', { name: 'Betroffene Person erfassen' });
    expect(erfassen).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Vermisste Person melden' })).toBeDisabled();
    expect(document.getElementById(erfassen.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Personen keine Startfläche', async () => {
    render(einsatzAktiv, [person]);
    await screen.findAllByText('Mustermann, Max');
    expect(screen.queryByRole('heading', { name: 'Noch keine Person erfasst' })).toBeNull();
  });
});

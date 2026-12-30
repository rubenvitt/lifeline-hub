import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router';
import AbloesungPage, { SCHICHT_HERVORHEBUNG_MS } from './AbloesungPage';
import { ApiError } from '../api/client';
import { ladeModulFreigaben } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { AuthProvider } from '../auth/AuthContext';
import type { Abloesung, ModulFreigaben } from '../api/types';
import { freigabenFixture } from '../test/fixtures';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeViewportBreite } from '../test/viewport';
import { setzeOnline } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import { gewaehlteOptionen, waehle } from '../test/auswahlListe';
import { listeQualifikationen } from '../api/qualifikationen';
import { offenesMenue, waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import { rechteFuer } from '../test/rechte';

dayjs.extend(utc);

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
const freigaben = vi.hoisted(() => ({ wert: undefined as ModulFreigaben | undefined }));
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(() => Promise.resolve(einsatz.wert)),
  ladeModulFreigaben: vi.fn(() => Promise.resolve(freigaben.wert)),
}));
const listeEinsatzPersonal = vi.fn();
vi.mock('../api/einsatzPersonal', () => ({
  listeEinsatzPersonal: (...a: unknown[]) => listeEinsatzPersonal(...a),
}));
const EINHEITEN = [
  {
    id: 11,
    name: 'Florian 1',
    abschnitt_id: 7,
    personal_mitglieder: [{ ep_id: 20, name: 'Anna Alt', ist_fuehrer: false }],
  },
  { id: 12, name: 'Florian 2', abschnitt_id: null },
  { id: 13, name: 'Florian 3', abschnitt_id: 7 },
];
const einheiten = vi.hoisted(() => ({ wert: undefined as unknown[] | undefined }));
vi.mock('../api/einheiten', () => ({
  listeEinheiten: vi.fn(() => Promise.resolve(einheiten.wert ?? EINHEITEN)),
}));

// Räume für die Klammer der Kartenzeile zum Ablöser (LLH-1131 Teil II).
const listeBr = vi.fn();
vi.mock('../api/einsatzBereitstellungsraum', () => ({
  listeBr: (...a: unknown[]) => listeBr(...a),
}));

const listeEinheitenPerioden = vi.fn();
vi.mock('../api/kraefteZeitachse', () => ({
  listeEinheitenPerioden: (...a: unknown[]) => listeEinheitenPerioden(...a),
  listePersonalPerioden: () => Promise.resolve([]),
  ladeZeitachseGrenzwerte: () =>
    Promise.resolve({
      max_dienst_minuten: 720,
      min_ruhe_minuten: 480,
      max_dienst_eigen: false,
      min_ruhe_eigen: false,
    }),
}));

const listeAbloesungen = vi.fn();
const listeAbloesungVorgaben = vi.fn();
const beginneSchicht = vi.fn();
const vollzieheAbloesung = vi.fn();
const nimmVollzugZurueck = vi.fn();
const aendereSchicht = vi.fn();
const setzeAbloesungVorgabe = vi.fn();
const fetchEinsatzSchichtmodell = vi.fn();
const ladePlanVorlage = vi.fn();
vi.mock('../api/abloesungen', () => ({
  ladePlanVorlage: (...a: unknown[]) => ladePlanVorlage(...a),
  fetchEinsatzSchichtmodell: (...a: unknown[]) => fetchEinsatzSchichtmodell(...a),
  listeAbloesungen: (...a: unknown[]) => listeAbloesungen(...a),
  listeAbloesungVorgaben: (...a: unknown[]) => listeAbloesungVorgaben(...a),
  beginneSchicht: (...a: unknown[]) => beginneSchicht(...a),
  vollzieheAbloesung: (...a: unknown[]) => vollzieheAbloesung(...a),
  nimmVollzugZurueck: (...a: unknown[]) => nimmVollzugZurueck(...a),
  aendereSchicht: (...a: unknown[]) => aendereSchicht(...a),
  setzeAbloesungVorgabe: (...a: unknown[]) => setzeAbloesungVorgabe(...a),
}));

// Schichtplan (LLH-1554): Plan, UHS, Stamm-Personal und Qualifikationen der Ansicht „Schichtplan“.
const fetchSchichtplan = vi.fn();
const createSchichtplanHelfer = vi.fn();
vi.mock('../api/schichtplan', async (orig) => ({
  ...(await orig<typeof import('../api/schichtplan')>()),
  fetchSchichtplan: (...a: unknown[]) => fetchSchichtplan(...a),
  createSchichtplanHelfer: (...a: unknown[]) => createSchichtplanHelfer(...a),
}));
vi.mock('../api/einsatzUhs', async (orig) => ({
  ...(await orig<typeof import('../api/einsatzUhs')>()),
  listeUhs: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../api/personal', async (orig) => ({
  ...(await orig<typeof import('../api/personal')>()),
  listePersonal: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../api/qualifikationen', async (orig) => ({
  ...(await orig<typeof import('../api/qualifikationen')>()),
  listeQualifikationen: vi.fn(() => Promise.resolve([])),
}));

/** Wire-Zeit (UTC ohne Zone) relativ zu jetzt. */
const inMinuten = (m: number) => dayjs.utc().add(m, 'minute').format('YYYY-MM-DD HH:mm:ss');

const schicht = (over: Partial<Abloesung> & { id: number }): Abloesung => ({
  einsatz_id: 1,
  einheit_id: 10 + over.id,
  einheit_name: `Florian ${over.id}`,
  abschnitt_id: 7,
  abschnitt_name: 'Deichwache Nord',
  beginn_at: inMinuten(-300),
  rhythmus_minuten: 360,
  vorwarnung_minuten: 30,
  rhythmus_quelle: 'abschnitt',
  faellig_at: inMinuten(60),
  status: 'laufend',
  ruecknehmbar: false,
  erbende_einheiten: [],
  abloeser: [],
  folgeschichten: [],
  uebernommen_bei_vollzug: false,
  art: 'einheit',
  besatzung: [],
  besatzung_plan: [],
  nach_besatzungswechsel: [],
  verbleib: 'ruhe' as const,
  beginn_quelle: 'hand' as const,
  abschnitt_uebergeben: false,
  planung_warnungen: [],
  faellig_laut_plan: false,
  angelegt_at: inMinuten(-300),
  ...over,
});

/** Springt im laufenden Router, wie ein Klick auf einen Toast der AlarmZentrale. */
const springe: { zu: (pfad: string) => void } = { zu: () => {} };
function Springer() {
  const navigate = useNavigate();
  springe.zu = (pfad) => void navigate(pfad);
  return null;
}
/** Die Suche der aktuellen Adresse, damit ein Test das Räumen des Parameters sieht. */
const adresse = { suche: '', pfad: '' };
function Adresse() {
  const ort = useLocation();
  adresse.suche = ort.search;
  adresse.pfad = ort.pathname;
  return null;
}

function renderPage(
  route = '/einsaetze/1/abloesung',
  vorbelegen?: (c: QueryClient) => void,
  { isHandyRahmen = false } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vorbelegen?.(client);
  const seite = isHandyRahmen ? (
    <HandyRahmen>
      <AbloesungPage />
    </HandyRahmen>
  ) : (
    <AbloesungPage />
  );
  const ergebnis = render(
    <QueryClientProvider client={client}>
      <AntApp>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <Springer />
            <Adresse />
            <Routes>
              <Route path="/einsaetze/:id/abloesung" element={seite} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
  return { ...ergebnis, client };
}

const kartenNamen = () => screen.getAllByRole('article').map((k) => k.getAttribute('aria-label'));
const sammelbanner = () => document.querySelector('[data-lfh="sammelbanner"]');

/** Stellt die Server-Antwort für „laufend" um; „abgelöst" bleibt leer. */
function laufendLiefert(schichten: Abloesung[]) {
  listeAbloesungen.mockImplementation((_e: number, status: string) =>
    Promise.resolve(status === 'laufend' ? schichten : []),
  );
}

describe('AbloesungPage (LFH-635)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    // Server-Ordnung: nach Fälligkeit — die Seite zeigt sie unverändert.
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(
        status === 'laufend'
          ? [
              schicht({ id: 1, faellig_at: inMinuten(-12) }),
              schicht({ id: 2, faellig_at: inMinuten(20) }),
              schicht({ id: 3, faellig_at: inMinuten(240), rhythmus_quelle: 'einheit' }),
            ]
          : [],
      ),
    );
    listeEinheitenPerioden.mockResolvedValue([]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([
      {
        abschnitt_id: 7,
        abschnitt_name: 'Deichwache Nord',
        rhythmus_minuten: 360,
        laufende_schichten: 3,
      },
    ]);
  });

  /** LLH-1826: abgelöst/beendet steht neben der Ansicht in der Adresse. */
  it('„Beendet“ steht in der Adresse, „Abgelöst“ nicht (LLH-1826)', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('radio', { name: 'Vergangen' }));
    await userEvent.click(await screen.findByRole('radio', { name: 'Beendet' }));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=vergangen&vergangen=beendet'));
    await userEvent.click(screen.getByRole('radio', { name: 'Abgelöst' }));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=vergangen'));
  });

  it('?ansicht=vergangen&vergangen=beendet zeigt die beendeten (LLH-1826)', async () => {
    renderPage('/einsaetze/1/abloesung?ansicht=vergangen&vergangen=beendet');
    expect(await screen.findByRole('radio', { name: 'Beendet' })).toBeChecked();
  });

  it('zeigt die Schichten in Fälligkeitsordnung, überfällig mit Wort, Rand und ohne Animation', async () => {
    renderPage();
    const karten = await screen.findAllByRole('article');
    expect(karten.map((k) => k.getAttribute('aria-label'))).toEqual([
      'Schicht Florian 1',
      'Schicht Florian 2',
      'Schicht Florian 3',
    ]);
    const [ueber, bald, plan] = karten;
    expect(ueber).toHaveAttribute('data-alarm', 'true');
    expect(ueber).toHaveAttribute('data-einstufung', 'ueberfaellig');
    expect(within(ueber).getByText('überfällig')).toBeInTheDocument();
    expect(within(ueber).getByText(/^seit 1\d min$/)).toBeInTheDocument();
    expect(bald).toHaveAttribute('data-einstufung', 'vorwarnung');
    expect(within(bald).getByText('Ablösung bald fällig')).toBeInTheDocument();
    expect(plan).toHaveAttribute('data-einstufung', 'planmaessig');
    expect(plan).not.toHaveAttribute('data-alarm');
    // Kein Blinken: keine Animation an der Karte.
    expect(ueber.style.animation).toBe('');
    // Kopf nennt Zahl der laufenden und der fälligen (Vorwarnung + überfällig).
    expect(screen.getByText('3 laufend · 2 fällig')).toBeInTheDocument();
    // Herkunft der Schichtlänge in Klammern, in einer eigenen Zeile (LFH-708, LLH-2418): eine
    // fremde Änderung berührt nur diese Zeile, nicht den Umbruch von Abschnitt und Beginn.
    const rhythmus = (k: HTMLElement) =>
      k.querySelector<HTMLElement>('[data-lfh="abloesung-takt"]');
    expect(rhythmus(bald)).toHaveTextContent(/^Schichtlänge 6 h \(Deichwache Nord\)$/);
    expect(rhythmus(plan)).toHaveTextContent(/^Schichtlänge 6 h \(eigen\)$/);
    const herkunft = within(bald).getByText(/^Deichwache Nord · im Einsatz seit$/);
    expect(herkunft).toHaveTextContent(/^Deichwache Nord · im Einsatz seit \d{4,6}$/);
    expect(herkunft).not.toContainElement(rhythmus(bald));
  });

  it('eine Schicht nach der Vorgabe des Einsatzes nennt „(Einsatz)“ (LLH-1122, LLH-2418)', async () => {
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(
        status === 'laufend'
          ? [
              schicht({ id: 1, rhythmus_quelle: 'einsatz', rhythmus_minuten: 450 }),
              schicht({ id: 2, faellig_at: inMinuten(90) }),
            ]
          : [],
      ),
    );
    renderPage();
    const [einsatzKarte, abschnittKarte] = await screen.findAllByRole('article');
    // Dauer als „7 h 30 min“, nie „7.5“ oder „7:30 h“ (LLH-1122, LLH-1750).
    expect(einsatzKarte.querySelector('[data-lfh="abloesung-takt"]')).toHaveTextContent(
      /^Schichtlänge 7 h 30 min \(Einsatz\)$/,
    );
    // Die Abschnittsvorgabe nennt den Abschnitt als Herkunft (LLH-2418).
    expect(abschnittKarte.querySelector('[data-lfh="abloesung-takt"]')).toHaveTextContent(
      /^Schichtlänge 6 h \(Deichwache Nord\)$/,
    );
  });

  it('Vorgaben stehen nur in den Einstellungen: keine Paneele, „Vorgaben“ unter den weiteren Aktionen (LLH-2418, A4)', async () => {
    renderPage();
    await screen.findAllByRole('article');
    expect(screen.queryByRole('region', { name: 'Vorgabe des Einsatzes' })).toBeNull();
    expect(screen.queryByRole('region', { name: /je Abschnitt$/ })).toBeNull();
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('link', { name: 'Vorgaben' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einstellungen/abloesung',
    );
  });

  it('Schicht beginnen: die Vorgabe des Einsatzes macht den Rhythmus entbehrlich (LLH-1122)', async () => {
    fetchEinsatzSchichtmodell.mockResolvedValue({
      schichtmodell: {
        bezeichnung: 'Sanitätsdienst',
        typ: 'rhythmus',
        rhythmus_minuten: 720,
        vorwarnung_minuten: 30,
        planungsvorlauf_minuten: 120,
        geaendert_at: inMinuten(-60),
      },
      vorwarnung_minuten: 30,
      laufende_schichten: 0,
    });
    listeAbloesungen.mockResolvedValue([]);
    beginneSchicht.mockResolvedValue(schicht({ id: 2 }));
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
    const dialog = await screen.findByRole('dialog');
    // Florian 2 hat keinen Abschnitt, also gilt die Vorgabe des Einsatzes.
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Einheit' }));
    await userEvent.click(await screen.findByTitle('Florian 2'));
    const feld = within(dialog).getByRole('textbox', { name: 'Schichtlänge' });
    await waitFor(() => expect(feld).toHaveAttribute('placeholder', '12 h (Vorgabe Einsatz)'));
    expect(feld).not.toBeRequired();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schicht beginnen' }));
    await waitFor(() =>
      expect(beginneSchicht).toHaveBeenCalledWith(1, {
        einheit_id: 12,
        beginn_at: undefined,
        rhythmus_minuten: undefined,
      }),
    );
  });

  it('Rhythmus einer Schicht: nur die Vorgabe des Einsatzes erlaubt ein leeres Feld (LLH-1122)', async () => {
    fetchEinsatzSchichtmodell.mockResolvedValue({
      schichtmodell: {
        bezeichnung: 'Hochwasser',
        typ: 'wechselzeiten',
        wechselzeiten: ['06:00', '18:00'],
        mindestdauer_minuten: 240,
        vorwarnung_minuten: 30,
        planungsvorlauf_minuten: 120,
        geaendert_at: inMinuten(-60),
      },
      vorwarnung_minuten: 30,
      laufende_schichten: 1,
    });
    laufendLiefert([
      schicht({
        id: 4,
        abschnitt_id: undefined,
        abschnitt_name: undefined,
        rhythmus_quelle: 'einheit',
        rhythmus_minuten: 450,
      }),
    ]);
    aendereSchicht.mockResolvedValue(schicht({ id: 4 }));
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Florian 4' }));
    await warteAufMenueFokus(); // LLH-1390: sonst stiehlt der späte autoFocus den Fokus
    const menu = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement;
    await userEvent.click(within(menu).getByText('Schichtlänge ändern'));
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('textbox', { name: 'Schichtlänge' });
    // Der eigene Wert steht als Dauer im Feld, nie „7.5“.
    expect(feld).toHaveValue('7 h 30 min');
    expect(feld).toHaveAttribute('placeholder', 'Wechsel 0600/1800 (Vorgabe Einsatz)');
    expect(feld).not.toBeRequired();
    await userEvent.clear(feld);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(aendereSchicht).toHaveBeenCalledWith(1, 4, { rhythmus_minuten: null }),
    );
  });

  it('der Beginn steht in Mono mit festen Ziffern (LFH-771)', async () => {
    // Zeiten sind immer Mono mit `tabular-nums` (`frontend/AGENTS.md`, Gestaltungssprache).
    // In der Textschrift hing die Breite von `seit HHmm` an den Ziffern (Archivo hat
    // proportionale Ziffern): dieselbe Karte brach je nach Beginn anders um.
    renderPage();
    const karten = await screen.findAllByRole('article');
    for (const k of karten) {
      const beginn = k.querySelector<HTMLElement>('[data-lfh="abloesung-beginn"]')!;
      expect(beginn).toHaveTextContent(/^\d{4,6}$/);
      expect(beginn.style.fontFamily).toContain('JetBrains Mono');
      expect(beginn.style.fontVariantNumeric).toBe('tabular-nums');
    }
  });

  it('die Zeit trägt die Mindestbreite von sechs Ziffern (6ch)', async () => {
    // `kurz` zeigt heute `HHmm`, sonst `DDHHmm`. Wüchse die Spalte mit dem Text, bräche die
    // Karte kurz vor Mitternacht anders um als am Tag (LFH-708, Kriterium 12). jsdom misst
    // nicht; die Breite gegen sechs Ziffern belegt `e2e/abloesung-zufluss.spec.ts`.
    renderPage();
    const karten = await screen.findAllByRole('article');
    for (const k of karten) {
      const zeit = k.querySelector<HTMLElement>('[data-lfh="abloesung-zeit"]')!;
      expect(zeit.style.minWidth).toBe('6ch');
    }
  });

  it('ohne Schreibrecht: Grund im Kopf, Primäraktion gesperrt, keine Kartenaktionen', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderPage();
    await screen.findAllByRole('article');
    expect(screen.getByText('ohne Schreibrecht in Ablösung')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Schicht beginnen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Ablösung vollziehen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aktionen zu/ })).toBeNull();
  });

  it('Vollzug: Dialog vorbelegt, POST, Rückgängig ruft die Rücknahme', async () => {
    const a = schicht({ id: 1, faellig_at: inMinuten(-12), abloesende_einheit_id: 12 });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    const folge = schicht({ id: 2, einheit_id: 12, einheit_name: 'Florian 2' });
    vollzieheAbloesung.mockResolvedValue({
      abgeloest: { ...a, status: 'abgeloest', ruecknehmbar: true },
      folgeschicht: folge,
      folgeschichten: [folge],
    });
    nimmVollzugZurueck.mockResolvedValue(a);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    // Struktur, aus der „Enter sendet" folgt: Knopf im <form>, kein antd-Fuß. Ein Select-Feld nimmt
    // Enter selbst — die Zusicherung ist die Struktur.
    const knopf = within(dialog).getByRole('button', { name: 'Vollziehen' });
    expect(knopf.closest('form')).not.toBeNull();
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    await userEvent.click(knopf);
    // Vorbelegt mit der Planung (Spiegel), als Liste (LLH-1132); die Schicht hat keinen
    // Abschnitt, also nichts zu übergeben.
    await waitFor(() =>
      expect(vollzieheAbloesung).toHaveBeenCalledWith(1, 1, {
        vollzogen_at: undefined,
        abloeser_ids: [12],
        abschnitt_uebergeben: false,
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
    await waitFor(() => expect(nimmVollzugZurueck).toHaveBeenCalledWith(1, 1));
  });

  /** LLH-1319: ein geplanter Besatzungswechsel belegt den Vollzug vor, sobald das Personal lädt. */
  it('Besatzungswechsel geplant: Vollzug vorbelegt mit Art und Personen', async () => {
    const a = schicht({
      id: 1,
      faellig_at: inMinuten(-12),
      besatzung_plan: [{ personal_id: 21, name: 'Cora Neu' }],
    });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    listeEinsatzPersonal.mockResolvedValue([
      { id: 20, name: 'Anna Alt', einheit_id: 11 },
      { id: 21, name: 'Cora Neu', einheit_id: null },
    ]);
    renderPage();
    expect(
      await screen.findByText('Besatzungswechsel geplant · neu: Cora Neu'),
    ).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: 'Besatzungswechsel' })).toBeChecked();
    await waitFor(() =>
      expect(dialog.querySelector('.ant-select-selection-item[title="Cora Neu"]')).not.toBeNull(),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vollziehen' }));
    await waitFor(() =>
      expect(vollzieheAbloesung).toHaveBeenCalledWith(1, 1, {
        vollzogen_at: undefined,
        art: 'besatzung',
        besatzung: [{ personal_id: 21 }],
      }),
    );
  });

  /** LLH-1150: Besatzungswechsel aus dem Dialog, die neue Besatzung aus dem Personal. */
  it('Besatzungswechsel: bisherige Besatzung vorbelegt, neue gewählt, POST und Hinweis', async () => {
    const a = schicht({ id: 1, faellig_at: inMinuten(-12) });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    listeEinsatzPersonal.mockResolvedValue([
      { id: 20, name: 'Anna Alt', einheit_id: 11 },
      { id: 21, name: 'Cora Neu', einheit_id: null },
    ]);
    const folge = schicht({ id: 2, einheit_id: 11, einheit_name: 'Florian 1', vorgaenger_id: 1 });
    vollzieheAbloesung.mockResolvedValue({
      abgeloest: {
        ...a,
        status: 'abgeloest',
        ruecknehmbar: true,
        art: 'besatzung',
        besatzung: [
          { personal_id: 20, name: 'Anna Alt', rolle: 'alt' },
          { personal_id: 21, name: 'Cora Neu', rolle: 'neu' },
        ],
      },
      folgeschicht: folge,
      folgeschichten: [folge],
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Besatzungswechsel' }));
    expect(
      await within(dialog).findByText('Bisherige Besatzung: Anna Alt', { exact: false }),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Neue Besatzung' }));
    await userEvent.click(await screen.findByTitle('Cora Neu'));
    // Die bisherige Besatzung ist nicht wählbar.
    expect(document.querySelector('.ant-select-item-option[title="Anna Alt"]')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vollziehen' }));
    await waitFor(() =>
      expect(vollzieheAbloesung).toHaveBeenCalledWith(1, 1, {
        vollzogen_at: undefined,
        art: 'besatzung',
        besatzung: [{ personal_id: 21 }],
      }),
    );
    expect(
      await screen.findByText('Besatzungswechsel vollzogen: Florian 1, neu Cora Neu'),
    ).toBeInTheDocument();
    expect(listeEinsatzPersonal).toHaveBeenCalledWith(1);
  });

  /** LLH-2418, A1: „Planung aufheben“ an der Karte, ohne Dialog; ein Fehler steht an der Karte. */
  describe('„Planung aufheben“', () => {
    const geplant = () =>
      schicht({
        id: 1,
        faellig_at: inMinuten(10),
        faellig_laut_plan: true,
        plan_folgeblock: { id: 40, von: inMinuten(10), bis: inMinuten(130), personen: 2 },
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
      } as Partial<Abloesung> & { id: number });
    const hebeAuf = async () => {
      const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
      await userEvent.click(within(karte).getByRole('button', { name: 'Planung aufheben' }));
      return karte;
    };

    it('leert die Ablöser und meldet Erfolg', async () => {
      laufendLiefert([geplant()]);
      aendereSchicht.mockResolvedValue(schicht({ id: 1 }));
      renderPage();
      await hebeAuf();
      await waitFor(() => expect(aendereSchicht).toHaveBeenCalledWith(1, 1, { abloeser_ids: [] }));
      expect(await screen.findByText('Planung aufgehoben')).toBeInTheDocument();
    });

    it('eine Ablehnung steht an der Karte, nicht stumm', async () => {
      laufendLiefert([geplant()]);
      aendereSchicht.mockRejectedValue(new ApiError(409, 'Schicht bereits abgelöst'));
      renderPage();
      const karte = await hebeAuf();
      expect(await within(karte).findByText('Schicht bereits abgelöst')).toHaveAttribute(
        'data-fehler',
      );
    });
  });

  /** LLH-1555: Laut Plan holt der Vollzug die Vorlage des Servers und schickt sie ab. */
  it('Vollzug laut Plan: Vorlage geladen, Art „Laut Plan“, POST mit Folgeblock', async () => {
    const a = schicht({
      id: 1,
      faellig_at: inMinuten(10),
      faellig_laut_plan: true,
      plan_folgeblock: { id: 40, von: inMinuten(10), bis: inMinuten(130), personen: 1 },
    });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    listeEinsatzPersonal.mockResolvedValue([]);
    ladePlanVorlage.mockResolvedValue({
      folgeblock_id: 40,
      wechsel_at: inMinuten(10),
      kommen: [{ plan_helfer_id: 9, name: 'Cem', einheit_id: 11 }],
      bleiben: [],
      gehen: [{ personal_id: 20, name: 'Anna Alt' }],
      fehlen: [],
    });
    vollzieheAbloesung.mockResolvedValue({
      abgeloest: { ...a, status: 'abgeloest', art: 'besatzung', besatzung: [] },
      folgeschichten: [],
    });
    renderPage();
    expect(await screen.findByText(/^Laut Plan · danach /)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByRole('radio', { name: 'Laut Plan' })).toBeChecked(),
    );
    expect(ladePlanVorlage).toHaveBeenCalledWith(1, 1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Vollziehen' }));
    await waitFor(() =>
      expect(vollzieheAbloesung).toHaveBeenCalledWith(1, 1, {
        vollzogen_at: undefined,
        art: 'besatzung',
        besatzung: [],
        uebernahme: [{ plan_helfer_id: 9 }],
        plan_block_id: 40,
      }),
    );
  });

  it('Vollzug laut Plan ohne Freigabe Personal: keine Vorlage, der gewohnte Dialog', async () => {
    freigaben.wert = freigabenFixture({ personal: { zugriff: false } });
    const a = schicht({ id: 1, faellig_at: inMinuten(10), faellig_laut_plan: true });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('radio', { name: 'Laut Plan' })).toBeNull();
    expect(ladePlanVorlage).not.toHaveBeenCalled();
  });

  it('Besatzungswechsel ohne Freigabe des Moduls Personal: gesperrt mit Grund, keine Anfrage', async () => {
    freigaben.wert = freigabenFixture({ personal: { zugriff: false } });
    renderPage();
    const knoepfe = await screen.findAllByRole('button', { name: 'Ablösung vollziehen' });
    await userEvent.click(knoepfe[0]);
    const dialog = await screen.findByRole('dialog');
    const wechsel = within(dialog).getByRole('radio', { name: 'Besatzungswechsel' });
    // Die Segmentleiste sperrt über `aria-disabled`, damit der Grund am Segment erreichbar bleibt.
    await waitFor(() => expect(wechsel).toHaveAttribute('aria-disabled', 'true'));
    expect(
      within(dialog)
        .getAllByText('Modul Personal gesperrt')
        .filter((el) => el.closest('[hidden]') == null),
    ).toHaveLength(1);
    expect(listeEinsatzPersonal).not.toHaveBeenCalled();
  });

  it('Schicht beginnen: Enter-Struktur und Rhythmus als Dauer → Minuten', async () => {
    listeAbloesungen.mockResolvedValue([]);
    beginneSchicht.mockResolvedValue(schicht({ id: 2 }));
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
    const dialog = await screen.findByRole('dialog');
    const knopf = within(dialog).getByRole('button', { name: 'Schicht beginnen' });
    expect(knopf.closest('form')).not.toBeNull();
    expect(dialog.querySelector('.ant-modal-footer')).toBeNull();
    // Einheit wählen (Florian 2 hat keine Abschnittsvorgabe → Rhythmus ist Pflicht)
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Einheit' }));
    await userEvent.click(await screen.findByTitle('Florian 2'));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Schichtlänge' }), '4:30');
    await userEvent.click(knopf);
    await waitFor(() =>
      expect(beginneSchicht).toHaveBeenCalledWith(1, {
        einheit_id: 12,
        beginn_at: undefined,
        rhythmus_minuten: 270,
      }),
    );
  });

  // ── LFH-1078: zeigen statt erklären ──
  it('leer: kein Anleitungssatz, „Schicht beginnen“ steht im Kopf', async () => {
    listeAbloesungen.mockResolvedValue([]);
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    expect(screen.queryByText(/Mit „Schicht beginnen/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Schicht beginnen' })).toBeEnabled();
  });

  it('Schicht beginnen: Beginn-Platzhalter aus dem Eintreffen der offenen Periode', async () => {
    listeAbloesungen.mockResolvedValue([]);
    listeEinheitenPerioden.mockResolvedValue([
      {
        einheit_id: 12,
        perioden: [
          { anker: 'alarmierung', beginn_at: inMinuten(-90), eintreffen_at: inMinuten(-60) },
        ],
      },
    ]);
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Einheit' }));
    await userEvent.click(await screen.findByTitle('Florian 2'));
    const beginn = within(dialog).getByRole('textbox', { name: 'Im Einsatz seit' });
    await waitFor(() => expect(beginn.getAttribute('placeholder')).toMatch(/^Eintreffen /));
  });

  it('Schicht beginnen: ohne Freigabe des Moduls Einheiten gesperrt, mit Grund, ohne Abruf (LLH-1462)', async () => {
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    listeAbloesungen.mockResolvedValue([]);
    vi.mocked(listeEinheiten).mockClear();
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    // Ohne Einheitenliste gibt es keine Einheit zur Wahl; die Liste antwortete mit 403.
    const knopf = screen.getByRole('button', { name: 'Schicht beginnen' });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription(
      'Schicht beginnen, Ohne Schicht · Modul Einheiten gesperrt',
    );
    expect(listeEinheiten).not.toHaveBeenCalled();
    expect(listeEinheitenPerioden).not.toHaveBeenCalled();
  });

  it('Vollzug ohne Freigabe des Moduls Einheiten: die Planung mit Namen, Grund an der Auswahl, ohne Abruf (LLH-1542)', async () => {
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    laufendLiefert([
      schicht({
        id: 1,
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
      }),
    ]);
    vi.mocked(listeEinheiten).mockClear();
    renderPage();
    // Planmäßig steht der Vollzug im ⋮ der Karte, der Knopf erst, wenn es ansteht (LLH-2418, A6).
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: /^Aktionen zu / }),
      'Ablösung vollziehen',
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('combobox', { name: 'Ablösende Einheiten' }),
    ).toHaveAccessibleDescription('Modul Einheiten gesperrt');
    expect(await gewaehlteOptionen('Ablösende Einheiten')).toEqual(['Florian 2']);
    expect(listeEinheiten).not.toHaveBeenCalled();
  });

  it('Ablösung planen ohne Freigabe des Moduls Einheiten: keine leere Auswahl ohne Grund (LLH-1542)', async () => {
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    laufendLiefert([
      schicht({
        id: 1,
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
      }),
    ]);
    vi.mocked(listeEinheiten).mockClear();
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Florian 1' }));
    await warteAufMenueFokus(); // LLH-1390: sonst stiehlt der späte autoFocus den Fokus
    const menu = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement;
    await userEvent.click(within(menu).getByText('Ablösung planen'));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('combobox', { name: 'Ablösende Einheiten' }),
    ).toHaveAccessibleDescription('Modul Einheiten gesperrt');
    // Der Besatzungswechsel ist aus demselben Grund gesperrt; der Grund steht einmal.
    // Sichtbar steht er einmal; das Segment trägt ihn zusätzlich als verborgene Beschreibung.
    expect(
      within(dialog)
        .getAllByText('Modul Einheiten gesperrt')
        .filter((el) => el.closest('[hidden]') == null),
    ).toHaveLength(1);
    expect(await gewaehlteOptionen('Ablösende Einheiten')).toEqual(['Florian 2']);
    expect(listeEinheiten).not.toHaveBeenCalled();
  });

  it('Schicht beginnen: gesperrt, solange die Freigaben gescheitert sind (LLH-1462)', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValueOnce(new ApiError(500, 'kaputt'));
    listeAbloesungen.mockResolvedValue([]);
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    // Der Dialog öffnete sonst ohne wählbare Einheit: die Einheitenliste fragt erst mit Freigabe.
    expect(screen.getByRole('button', { name: 'Schicht beginnen' })).toBeDisabled();
  });

  it('Rhythmus einer Schicht: die Abschnittsvorgabe steht als Platzhalter, kein „Leer:“', async () => {
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Florian 1' }));
    await warteAufMenueFokus(); // LLH-1390: sonst stiehlt der späte autoFocus den Fokus
    const menu = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement;
    await userEvent.click(within(menu).getByText('Schichtlänge ändern'));
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('textbox', { name: 'Schichtlänge' });
    expect(feld).toHaveAttribute('placeholder', '6 h (Vorgabe Abschnitt)');
    expect(within(dialog).queryByText(/Leer/)).toBeNull();
  });

  it('Planen: eine Warnung des Servers erscheint als Meldung, die Planung gilt (LLH-1131)', async () => {
    laufendLiefert([schicht({ id: 1 })]);
    aendereSchicht.mockResolvedValue(
      schicht({
        id: 1,
        abloesende_einheit_id: 12,
        abloesende_einheit_name: 'Florian 2',
        planung_warnungen: [
          {
            art: 'schon_geplant',
            einheit_id: 12,
            einheit_name: 'Florian 2',
            abloesung_id: 5,
            abloesung_einheit_name: 'Florian 5',
          },
        ],
      }),
    );
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Florian 1' }));
    await warteAufMenueFokus(); // LLH-1390: sonst stiehlt der späte autoFocus den Fokus
    const menu = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement;
    await userEvent.click(within(menu).getByText('Ablösung planen'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Ablösende Einheiten' }));
    await userEvent.click(await screen.findByTitle('Florian 2'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    expect(
      await screen.findByText('Florian 2 schon für Schicht Florian 5 geplant'),
    ).toBeInTheDocument();
    // Nur die geänderte Liste geht hinaus (LLH-1319); ein Besatzungswechsel war nicht geplant.
    expect(aendereSchicht).toHaveBeenCalledWith(1, 1, { abloeser_ids: [12] });
  });

  // ── Fremde Neuzugänge per Sammelbanner (LFH-647) ──
  describe('Live-Zufluss (LFH-647)', () => {
    const eins = () => schicht({ id: 1, faellig_at: inMinuten(-12) });
    const zwei = () => schicht({ id: 2, faellig_at: inMinuten(20) });
    const drei = () => schicht({ id: 3, faellig_at: inMinuten(240), rhythmus_quelle: 'einheit' });
    // Die fremde Schicht ist die überfälligste und steht oben; landete sie unten, verschöbe sich
    // auch ohne Schleuse nichts.
    const fremd = () =>
      schicht({ id: 9, einheit_id: 19, einheit_name: 'Florian 9', faellig_at: inMinuten(-40) });

    it('eine fremd angelegte Schicht verschiebt keine Karte, bis das Banner bedient wird', async () => {
      const { client } = renderPage();
      await screen.findAllByRole('article');
      expect(sammelbanner()).toBeNull();

      laufendLiefert([fremd(), eins(), zwei(), drei()]);
      await client.invalidateQueries();

      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      expect(sammelbanner()).toHaveTextContent('1 neue Schicht, davon 1 fällig');
      expect(kartenNamen()).toEqual([
        'Schicht Florian 1',
        'Schicht Florian 2',
        'Schicht Florian 3',
      ]);
      // Der Kopf zählt die zurückgehaltene mit, nur die Karte wartet.
      expect(screen.getByText('4 laufend · 3 fällig')).toBeInTheDocument();

      await userEvent.click(
        within(sammelbanner() as HTMLElement).getByRole('button', { name: 'anzeigen' }),
      );
      expect(kartenNamen()).toEqual([
        'Schicht Florian 9',
        'Schicht Florian 1',
        'Schicht Florian 2',
        'Schicht Florian 3',
      ]);
      expect(sammelbanner()).toBeNull();
    });

    it('Änderungen an vorhandenen Karten erscheinen sofort, ohne Banner', async () => {
      const { client } = renderPage();
      await screen.findAllByRole('article');
      laufendLiefert([
        eins(),
        schicht({
          id: 2,
          faellig_at: inMinuten(20),
          abloesende_einheit_id: 17,
          abloesende_einheit_name: 'Florian 17',
        }),
        drei(),
      ]);
      await client.invalidateQueries();
      const karte = await screen.findByRole('article', { name: 'Schicht Florian 2' });
      await within(karte).findByText('Ablösung geplant durch Florian 17');
      expect(sammelbanner()).toBeNull();
    });

    it('eine eigene neue Schicht steht sofort an ihrem Fälligkeitsplatz', async () => {
      // Florian 2 (Einheit 12) ist frei, damit der Dialog ihn anbietet.
      laufendLiefert([eins(), drei()]);
      const eigene = schicht({
        id: 9,
        einheit_id: 12,
        einheit_name: 'Florian 2',
        faellig_at: inMinuten(-40),
      });
      beginneSchicht.mockImplementation(() => {
        laufendLiefert([eigene, eins(), drei()]);
        return Promise.resolve(eigene);
      });
      renderPage();
      await screen.findAllByRole('article');
      await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('combobox', { name: 'Einheit' }));
      await userEvent.click(await screen.findByTitle('Florian 2'));
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Schichtlänge' }), '4');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Schicht beginnen' }));

      await waitFor(() =>
        expect(kartenNamen()).toEqual([
          'Schicht Florian 2',
          'Schicht Florian 1',
          'Schicht Florian 3',
        ]),
      );
      expect(sammelbanner()).toBeNull();
    });

    it('trifft der Datenstand VOR der eigenen Antwort ein, rückt die Karte mit der Antwort nach', async () => {
      laufendLiefert([eins(), drei()]);
      const eigene = schicht({
        id: 9,
        einheit_id: 12,
        einheit_name: 'Florian 2',
        faellig_at: inMinuten(-40),
      });
      let antworte: (a: Abloesung) => void = () => {};
      beginneSchicht.mockImplementation(() => new Promise<Abloesung>((r) => (antworte = r)));
      const { client } = renderPage();
      await screen.findAllByRole('article');
      await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('combobox', { name: 'Einheit' }));
      await userEvent.click(await screen.findByTitle('Florian 2'));
      await userEvent.type(within(dialog).getByRole('textbox', { name: 'Schichtlänge' }), '4');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Schicht beginnen' }));
      await waitFor(() => expect(beginneSchicht).toHaveBeenCalled());

      // Das Live-Ereignis war schneller als die Antwort: noch ist die Id nicht als eigene bekannt.
      laufendLiefert([eigene, eins(), drei()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      expect(kartenNamen()).toEqual(['Schicht Florian 1', 'Schicht Florian 3']);

      antworte(eigene);
      await waitFor(() =>
        expect(kartenNamen()).toEqual([
          'Schicht Florian 2',
          'Schicht Florian 1',
          'Schicht Florian 3',
        ]),
      );
      expect(sammelbanner()).toBeNull();
    });

    it('das Banner steht in der Segmentzeile, die immer gerendert wird', async () => {
      // Nähme das Banner eine eigene Zeile, schöbe es die Karten weg, die es schützen soll. Die
      // Höhe misst e2e.
      const { client } = renderPage();
      await screen.findAllByRole('article');
      const zeile = document.querySelector('[data-lfh="abloesung-werkzeugzeile"]');
      expect(zeile).not.toBeNull();
      laufendLiefert([fremd(), eins(), zwei(), drei()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      expect(sammelbanner()!.parentElement).toBe(zeile);
    });

    // ── Handschirm (LFH-694): neben der Segmentleiste trägt nur die Kurzform ──
    it('auf dem Handschirm ist das Banner ein Knopf „1 neu“, der volle Satz bleibt im Status', async () => {
      setzeViewportBreite(390);
      const { client } = renderPage();
      await screen.findAllByRole('article');
      laufendLiefert([fremd(), eins(), zwei(), drei()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());

      const banner = sammelbanner() as HTMLElement;
      expect(banner).toHaveTextContent('1 neue Schicht, davon 1 fällig');
      const knopf = within(banner).getByRole('button', { name: '1 neu anzeigen' });
      expect(knopf).toHaveTextContent(/^1 neu$/);
      expect(banner.parentElement).toBe(
        document.querySelector('[data-lfh="abloesung-werkzeugzeile"]'),
      );

      await userEvent.click(knopf);
      expect(kartenNamen()[0]).toBe('Schicht Florian 9');
      expect(sammelbanner()).toBeNull();
    });

    // ── Eine fremde Änderung von Rhythmus/Beginn ordnet nicht unter dem Cursor um (LFH-660) ──
    // Gezeigt: 1 überfällig, 4 planmäßig (2 h, eigener Rhythmus), 3 planmäßig (4 h, folgt der
    // Vorgabe). Fremd wird 3 auf „seit 30 min überfällig" gezogen — die Server-Ordnung stellte sie
    // über 4.
    const vier = (m = 120) =>
      schicht({ id: 4, faellig_at: inMinuten(m), rhythmus_quelle: 'einheit' });
    const dreiVorgezogen = () =>
      schicht({
        id: 3,
        faellig_at: inMinuten(-30),
        rhythmus_minuten: 30,
        rhythmus_quelle: 'abschnitt',
      });

    it('eine fremde Rhythmusänderung verschiebt keine Karte, bis das Banner bedient wird (LFH-660)', async () => {
      laufendLiefert([eins(), vier(), drei()]);
      const { client } = renderPage();
      await screen.findAllByRole('article');
      expect(kartenNamen()).toEqual([
        'Schicht Florian 1',
        'Schicht Florian 4',
        'Schicht Florian 3',
      ]);

      laufendLiefert([dreiVorgezogen(), eins(), vier()]);
      await client.invalidateQueries();

      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      // Die fällige Karte, die unter einer planmäßigen gehalten wird, wird genannt.
      expect(sammelbanner()).toHaveTextContent(
        'Reihenfolge geändert, 1 fällige Schicht steht weiter unten',
      );
      expect(kartenNamen()).toEqual([
        'Schicht Florian 1',
        'Schicht Florian 4',
        'Schicht Florian 3',
      ]);
      // Folge eingefroren, Inhalt frisch: die Karte trägt ihre neue Einstufung schon jetzt.
      expect(screen.getByRole('article', { name: 'Schicht Florian 3' })).toHaveAttribute(
        'data-einstufung',
        'ueberfaellig',
      );
      expect(screen.getByText('3 laufend · 2 fällig')).toBeInTheDocument();

      await userEvent.click(
        within(sammelbanner() as HTMLElement).getByRole('button', { name: 'anzeigen' }),
      );
      expect(kartenNamen()).toEqual([
        'Schicht Florian 3',
        'Schicht Florian 1',
        'Schicht Florian 4',
      ]);
      expect(sammelbanner()).toBeNull();
    });

    it('auf dem Handschirm meldet eine reine Umordnung „umgeordnet“ statt einer Zahl (LFH-694)', async () => {
      setzeViewportBreite(390);
      laufendLiefert([eins(), vier(), drei()]);
      const { client } = renderPage();
      await screen.findAllByRole('article');
      laufendLiefert([dreiVorgezogen(), eins(), vier()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      expect(
        within(sammelbanner() as HTMLElement).getByRole('button', { name: 'umgeordnet anzeigen' }),
      ).toHaveTextContent(/^umgeordnet$/);
    });

    it('eine fremde Änderung, die die Folge nicht berührt, zeigt kein Banner', async () => {
      laufendLiefert([eins(), vier(), drei()]);
      const { client } = renderPage();
      await screen.findAllByRole('article');
      // 149,5 statt 150: `abstandText` rundet ab, `inMinuten` schneidet auf Sekunden. Fielen Anlage
      // und Rendern in dieselbe Millisekunde, stünde „in 2 h 30 min" da, und die Erwartung liefe in
      // den Timeout.
      laufendLiefert([eins(), schicht({ id: 4, faellig_at: inMinuten(149.5) }), drei()]);
      await client.invalidateQueries();
      await waitFor(() =>
        expect(
          within(screen.getByRole('article', { name: 'Schicht Florian 4' })).getByText(
            /^in 2 h 2\d min$/,
          ),
        ).toBeInTheDocument(),
      );
      expect(sammelbanner()).toBeNull();
    });

    it('die eigene Rhythmusänderung ordnet ihre Karte sofort ein; ein zurückgehaltener fremder Neuzugang bleibt zurück', async () => {
      laufendLiefert([eins(), vier(), drei()]);
      aendereSchicht.mockImplementation(() => {
        laufendLiefert([fremd(), dreiVorgezogen(), eins(), vier()]);
        return Promise.resolve(dreiVorgezogen());
      });
      const { client } = renderPage();
      await screen.findAllByRole('article');
      laufendLiefert([fremd(), eins(), vier(), drei()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Florian 3' }));
      await warteAufMenueFokus(); // LLH-1390: sonst stiehlt der späte autoFocus den Fokus
      const menu = document.querySelector(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      ) as HTMLElement;
      await userEvent.click(within(menu).getByText('Schichtlänge ändern'));
      const dialog = await screen.findByRole('dialog');
      const feld = within(dialog).getByRole('textbox', { name: 'Schichtlänge' });
      await userEvent.clear(feld);
      await userEvent.type(feld, '0.5');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

      await waitFor(() =>
        expect(kartenNamen()).toEqual([
          'Schicht Florian 3',
          'Schicht Florian 1',
          'Schicht Florian 4',
        ]),
      );
      // Keine Umordnung gemeldet — nur der fremde Neuzugang wartet weiter.
      expect(sammelbanner()).toHaveTextContent(/^1 neue Schicht, davon 1 fällig/);
      expect(sammelbanner()).not.toHaveTextContent('Reihenfolge');
    });

    it('ein Ansichtswechsel gibt die zurückgehaltenen frei', async () => {
      const { client } = renderPage();
      await screen.findAllByRole('article');
      laufendLiefert([fremd(), eins(), zwei(), drei()]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      // „Abgelöst“ ist die Vorgabe unter „Vergangen“ (LLH-1128).
      await userEvent.click(screen.getByRole('radio', { name: 'Vergangen' }));
      await screen.findByText('Noch keine Ablösung vollzogen');
      await userEvent.click(screen.getByRole('radio', { name: /^Laufend/ }));
      await waitFor(() => expect(kartenNamen()).toHaveLength(4));
      expect(sammelbanner()).toBeNull();
    });
  });
});

/**
 * Speicherfehler am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): die Rücknahme an
 * der Karte meldet an der Karte, Rückgängig aus dem Toast im Hinweis der Seite. Kein Fehler-Toast.
 */
describe('AbloesungPage — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    freigaben.wert = freigabenFixture();
    listeAbloesungen.mockResolvedValue([]);
    listeAbloesungVorgaben.mockResolvedValue([]);
    listeEinheitenPerioden.mockResolvedValue([]);
    listeBr.mockResolvedValue([]);
  });
  afterEach(() => setzeOnline(true));

  /** Einsatz und Freigaben kommen beim Kaltstart aus dem vorgehaltenen Lagebild, die Listen nicht. */
  const ausLagebild = (c: QueryClient) => {
    c.setQueryData(einsatzKeys.einsatz(1), einsatz.wert);
    c.setQueryData(einsatzKeys.modulFreigaben(1), freigabenFixture());
  };

  it('Laufend: Ladefehler statt „Keine laufenden Schichten“, keine Nullen im Kopf', async () => {
    setzeOnline(false);
    renderPage('/einsaetze/1/abloesung', ausLagebild);
    expect(await screen.findByText('Ablösungen konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Keine laufenden Schichten')).toBeNull();
    // Der unsichtbare Platzhalter der Meta (LLH-1463) hält nur ihre Breite, er zählt nicht.
    expect(screen.queryByText(/0 laufend/, { ignore: '[data-lfh="meta-platzhalter"]' })).toBeNull();
    expect(listeAbloesungen).not.toHaveBeenCalled();
  });

  it('Ohne Schicht: Ladefehler mit erneutem Abruf statt endlosem Laden', async () => {
    setzeOnline(false);
    renderPage('/einsaetze/1/abloesung?ansicht=ohne-schicht', ausLagebild);
    expect(
      await screen.findByText('Einheiten ohne Schicht konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).toBeNull();
    expect(screen.queryByText('Keine Einheit ohne Schicht')).toBeNull();
  });
});

describe('AbloesungPage — Rücknahme abgelehnt (LFH-1077)', () => {
  const karte = (name: string) => screen.getByRole('article', { name: `Schicht ${name}` });
  const seitenHinweis = () =>
    waitFor(() => {
      const h = document.querySelector<HTMLElement>('[data-lfh="seiten-beschreibung"]');
      expect(h).not.toBeNull();
      return h as HTMLElement;
    });

  beforeEach(() => {
    vi.clearAllMocks();
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    listeEinheitenPerioden.mockResolvedValue([]);
    listeAbloesungVorgaben.mockResolvedValue([]);
  });

  describe('Rückgängig aus dem Toast', () => {
    const a = schicht({ id: 1, faellig_at: inMinuten(-12), abloesende_einheit_id: 12 });
    beforeEach(() => {
      laufendLiefert([a]);
      vollzieheAbloesung.mockResolvedValue({
        abgeloest: { ...a, status: 'abgeloest', ruecknehmbar: true },
        folgeschicht: null,
        folgeschichten: [],
      });
    });
    async function vollzieheUndNimmZurueck() {
      await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Vollziehen' }));
      const rueckgaengig = await screen.findAllByRole('button', { name: /Rückgängig/ });
      await userEvent.click(rueckgaengig[rueckgaengig.length - 1]);
    }

    it('der Grund steht im Seitenhinweis, kein Fehler-Toast', async () => {
      nimmVollzugZurueck.mockRejectedValue(new ApiError(409, 'Folgeschicht bereits abgelöst'));
      renderPage();
      await vollzieheUndNimmZurueck();

      const hinweis = await seitenHinweis();
      expect(await within(hinweis).findByRole('alert')).toHaveTextContent(
        'Folgeschicht bereits abgelöst',
      );
      expect(document.querySelectorAll('[data-fehler]')).toHaveLength(0);
      expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
    });

    it('die nächste Rücknahme räumt den Hinweis', async () => {
      nimmVollzugZurueck
        .mockRejectedValueOnce(new ApiError(409, 'Folgeschicht bereits abgelöst'))
        .mockImplementationOnce(() => new Promise(() => {}));
      renderPage();
      await vollzieheUndNimmZurueck();
      await screen.findByText('Folgeschicht bereits abgelöst');

      await vollzieheUndNimmZurueck();
      await waitFor(() => expect(nimmVollzugZurueck).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(screen.queryByText('Folgeschicht bereits abgelöst')).not.toBeInTheDocument(),
      );
    });
  });

  describe('Rücknahme an der Karte', () => {
    beforeEach(() => {
      listeAbloesungen.mockImplementation((_e: number, status: string) =>
        Promise.resolve(
          status === 'laufend'
            ? []
            : [
                schicht({ id: 1, status: 'abgeloest', ruecknehmbar: true }),
                schicht({ id: 2, status: 'abgeloest', ruecknehmbar: true }),
              ],
        ),
      );
    });
    async function zeigeAbgeloeste() {
      renderPage();
      await screen.findByText('Keine laufenden Schichten');
      await userEvent.click(screen.getByRole('radio', { name: 'Vergangen' }));
      expect(screen.getByRole('radio', { name: 'Abgelöst' })).toBeChecked();
      await screen.findByRole('article', { name: 'Schicht Florian 2' });
    }
    const nimmZurueck = (name: string) =>
      userEvent.click(within(karte(name)).getByRole('button', { name: 'Vollzug zurücknehmen' }));

    it('der Grund steht an genau dieser Karte, kein Toast', async () => {
      nimmVollzugZurueck.mockRejectedValue(new ApiError(409, 'Folgeschicht bereits abgelöst'));
      await zeigeAbgeloeste();
      await nimmZurueck('Florian 1');

      expect(
        await within(karte('Florian 1')).findByText('Folgeschicht bereits abgelöst'),
      ).toHaveAttribute('data-fehler');
      expect(karte('Florian 2').querySelector('[data-fehler]')).toBeNull();
      expect(document.querySelector('[data-lfh="seiten-beschreibung"]')).toBeNull();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('zwei Karten nebenläufig: die Ablehnung steht an ihrer Karte', async () => {
      let lehneAb: (e: Error) => void = () => {};
      nimmVollzugZurueck.mockImplementation((_e: number, id: number) =>
        id === 1
          ? new Promise((_r, reject) => (lehneAb = reject))
          : Promise.resolve(schicht({ id: 2 })),
      );
      await zeigeAbgeloeste();
      await nimmZurueck('Florian 1');
      await nimmZurueck('Florian 2');
      await waitFor(() => expect(nimmVollzugZurueck).toHaveBeenCalledTimes(2));
      await act(async () => lehneAb(new ApiError(409, 'Folgeschicht bereits abgelöst')));

      expect(
        await within(karte('Florian 1')).findByText('Folgeschicht bereits abgelöst'),
      ).toHaveAttribute('data-fehler');
      expect(karte('Florian 2').querySelector('[data-fehler]')).toBeNull();
      // Karte 2 hat Erfolg und damit ihren Erfolgs-Toast; ein Fehler-Toast fehlt.
      expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
    });

    it('die nächste Rücknahme an derselben Karte räumt den Grund', async () => {
      nimmVollzugZurueck
        .mockRejectedValueOnce(new ApiError(409, 'Folgeschicht bereits abgelöst'))
        .mockImplementationOnce(() => new Promise(() => {}));
      await zeigeAbgeloeste();
      await nimmZurueck('Florian 1');
      await within(karte('Florian 1')).findByText('Folgeschicht bereits abgelöst');

      await nimmZurueck('Florian 1');
      await waitFor(() => expect(karte('Florian 1').querySelector('[data-fehler]')).toBeNull());
    });
  });
});

/**
 * LLH-1128 Teil II: Einheiten im Einsatz ohne Schicht, beendete Schichten, Vererbung.
 * Einheiten aus dem Mock oben: 11 „Florian 1“, 12 „Florian 2“, 13 „Florian 3“.
 */
describe('AbloesungPage — Ohne Schicht und beendet (LLH-1128)', () => {
  const offen = (einheit_id: number, beginnVor: number, eintreffenVor?: number) => ({
    einheit_id,
    perioden: [
      {
        anker: 'alarmierung',
        beginn_at: inMinuten(-beginnVor),
        eintreffen_at: eintreffenVor != null ? inMinuten(-eintreffenVor) : null,
      },
    ],
  });
  // Florian 1 trägt die Schicht und vererbt sie an Florian 3; Florian 2 ist ohne Schicht.
  const traeger = () =>
    schicht({
      id: 1,
      erbende_einheiten: [{ einheit_id: 13, einheit_name: 'Florian 3' }],
    });
  const segment = (name: RegExp | string) => screen.getByRole('radio', { name });
  const ohneKarten = () =>
    [...document.querySelectorAll('[data-lfh="abloesung-ohne-schicht"]')].map((k) =>
      k.getAttribute('aria-label'),
    );

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    laufendLiefert([traeger()]);
    listeEinheitenPerioden.mockResolvedValue([offen(11, 300), offen(12, 90, 60), offen(13, 300)]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([]);
  });

  it('zählt Einheiten mit offener Periode ohne eigene oder geerbte Schicht', async () => {
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('Ohne Schicht (1)'));
    expect(screen.getByText('1 laufend · 0 fällig · 1 ohne Schicht')).toBeInTheDocument();
    await userEvent.click(segment(/^Ohne Schicht/));
    const bereich = await screen.findByRole('region', { name: 'Einheiten ohne Schicht' });
    // Florian 3 erbt vom Träger und steht deshalb nicht da.
    expect(ohneKarten()).toEqual(['Florian 2 ohne Schicht']);
    const karte = within(bereich).getByRole('article', { name: 'Florian 2 ohne Schicht' });
    expect(within(karte).getByText('eingetroffen')).toBeInTheDocument();
  });

  it('?ansicht=ohne-schicht öffnet die Ansicht direkt (LLH-1312)', async () => {
    renderPage('/einsaetze/1/abloesung?ansicht=ohne-schicht');
    expect(await screen.findByRole('region', { name: 'Einheiten ohne Schicht' })).toBeVisible();
    expect(segment(/^Ohne Schicht/)).toBeChecked();
    await waitFor(() => expect(ohneKarten()).toEqual(['Florian 2 ohne Schicht']));
    expect(adresse.suche).toBe('?ansicht=ohne-schicht');
  });

  it('der Segmentwechsel schreibt die Ansicht in die Adresse, „Laufend“ ohne Parameter', async () => {
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
    await userEvent.click(segment(/^Ohne Schicht/));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=ohne-schicht'));
    await userEvent.click(segment('Vergangen'));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=vergangen'));
    await userEvent.click(segment(/^Laufend/));
    await waitFor(() => expect(adresse.suche).toBe(''));
  });

  it('ein unbekannter Wert in ?ansicht= zeigt „Laufend“', async () => {
    renderPage('/einsaetze/1/abloesung?ansicht=ohne');
    await screen.findAllByRole('article');
    expect(segment(/^Laufend/)).toBeChecked();
  });

  it('die tragende Schicht nennt ihre Erben', async () => {
    renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    expect(karte.querySelector('[data-lfh="abloesung-erben"]')).toHaveTextContent(
      'gilt auch für: Florian 3',
    );
  });

  it('„Schicht beginnen“ an der Zeile öffnet den Dialog mit der Einheit vorbelegt', async () => {
    beginneSchicht.mockResolvedValue(schicht({ id: 2, einheit_id: 12, einheit_name: 'Florian 2' }));
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
    await userEvent.click(segment(/^Ohne Schicht/));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Schicht beginnen für Florian 2' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Schicht beginnen' });
    expect(within(dialog).getByTitle('Florian 2')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Schichtlänge' }), '6');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schicht beginnen' }));
    await waitFor(() =>
      expect(beginneSchicht).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ einheit_id: 12, rhythmus_minuten: 360 }),
      ),
    );
  });

  it('der Kopfknopf belegt nichts vor, auch nach einer Zeile', async () => {
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
    await userEvent.click(segment(/^Ohne Schicht/));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Schicht beginnen für Florian 2' }),
    );
    let dialog = await screen.findByRole('dialog', { name: 'Schicht beginnen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Schicht beginnen' }));
    dialog = await screen.findByRole('dialog', { name: 'Schicht beginnen' });
    expect(within(dialog).queryByTitle('Florian 2')).toBeNull();
  });

  it('ein geplanter Ablöser steht ohne Schicht, aber ohne „Schicht beginnen“', async () => {
    laufendLiefert([
      { ...traeger(), abloesende_einheit_id: 12, abloesende_einheit_name: 'Florian 2' },
    ]);
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
    await userEvent.click(segment(/^Ohne Schicht/));
    const karte = await screen.findByRole('article', { name: 'Florian 2 ohne Schicht' });
    expect(within(karte).getByText('als Ablöser geplant für Florian 1')).toBeInTheDocument();
    expect(within(karte).queryByRole('button')).toBeNull();
  });

  it('ohne Schreibrecht: die Zeilen tragen keinen Knopf', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderPage();
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
    await userEvent.click(segment(/^Ohne Schicht/));
    const karte = await screen.findByRole('article', { name: 'Florian 2 ohne Schicht' });
    expect(within(karte).queryByRole('button')).toBeNull();
  });

  it('ohne Freigabe des Moduls Einheiten ist das Segment gesperrt und nennt den Grund', async () => {
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    renderPage();
    await screen.findAllByRole('article');
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveAttribute('aria-disabled', 'true'));
    expect(segment(/^Ohne Schicht/)).toHaveAccessibleDescription('Modul Einheiten gesperrt');
    // Der Grund steht auch sichtbar, nicht nur im Tooltip des Segments (LLH-1462).
    expect(
      screen.getByText('Schicht beginnen, Ohne Schicht · Modul Einheiten gesperrt'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 laufend · 0 fällig')).toBeInTheDocument();
    await userEvent.click(segment(/^Ohne Schicht/));
    expect(segment(/^Laufend/)).toBeChecked();
    expect(listeEinheitenPerioden).not.toHaveBeenCalled();
  });

  it('Beobachter ohne Freigabe der Einheiten: der Grund steht sichtbar, ohne Abruf (LLH-1462)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    vi.mocked(listeEinheiten).mockClear();
    renderPage();
    await screen.findAllByRole('article');
    expect(await screen.findByText('Ohne Schicht · Modul Einheiten gesperrt')).toBeInTheDocument();
    expect(listeEinheiten).not.toHaveBeenCalled();
  });

  it('?ansicht=ohne-schicht ohne Freigabe der Einheiten zeigt „Laufend“ (LLH-1312)', async () => {
    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    renderPage('/einsaetze/1/abloesung?ansicht=ohne-schicht');
    await screen.findAllByRole('article');
    await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveAttribute('aria-disabled', 'true'));
    expect(segment(/^Laufend/)).toBeChecked();
    expect(listeEinheitenPerioden).not.toHaveBeenCalled();
  });

  it('scheitern direkt unter ?ansicht=ohne-schicht die Freigaben, steht der Fehler mit erneutem Abruf', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValueOnce(new ApiError(500, 'kaputt'));
    renderPage('/einsaetze/1/abloesung?ansicht=ohne-schicht');
    expect(
      await screen.findByText('Einheiten ohne Schicht konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    await waitFor(() => expect(ohneKarten()).toEqual(['Florian 2 ohne Schicht']));
    expect(screen.queryByText('Einheiten ohne Schicht konnten nicht geladen werden')).toBeNull();
  });

  it('scheitert die Zeitachse, steht der Fehler statt eines ewigen Ladens', async () => {
    listeEinheitenPerioden.mockRejectedValue(new ApiError(500, 'kaputt'));
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(segment(/^Ohne Schicht/));
    expect(
      await screen.findByText('Einheiten ohne Schicht konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).toBeNull();
  });

  it('„Dienstzeit“ steht unter der Liste der laufenden Schichten, nicht unter „Vergangen“ (LLH-2362)', async () => {
    renderPage();
    const liste = await screen.findByRole('region', { name: 'Laufende Schichten' });
    const paneel = await screen.findByRole('region', { name: 'Dienstzeit' });
    expect(liste.compareDocumentPosition(paneel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(segment(/^Vergangen/));
    expect(screen.queryByRole('region', { name: 'Dienstzeit' })).toBeNull();
  });

  it('auf dem Handschirm stehen die Zahlen im Kopf, nicht in den Segmenten', async () => {
    setzeViewportBreite(390);
    renderPage();
    await screen.findByText('1 laufend · 0 fällig · 1 ohne Schicht');
    // Schichten und Plan in einer eigenen Leiste darüber (LLH-1554), die Werkzeugzeile mit dem
    // Banner trägt weiter drei Segmente; „Einheiten | Personen“ gehört zum Paneel „Dienstzeit“
    // unter der Liste (LLH-2362).
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Schichten',
      'Plan',
      'Laufend',
      'Ohne Schicht',
      'Vergangen',
      'Einheiten',
      'Personen',
    ]);
  });

  it('im neuen Rahmen am Handy steht „Schichten | Plan“ im Kopf, die Liste beginnt höher (nj8658vv)', async () => {
    setzeViewportBreite(390);
    laufendLiefert([
      schicht({ id: 1, faellig_at: inMinuten(-12) }),
      schicht({ id: 2, faellig_at: inMinuten(240) }),
    ]);
    renderPage(undefined, undefined, { isHandyRahmen: true });
    await screen.findAllByRole('article');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(within(kopf).getAllByRole('radio')).toHaveLength(2);
    // Neben der Ansicht passt oft nur der erste Teil: Was drängt, steht vorn.
    expect(kopf).toHaveTextContent(/1 fällig, 2 laufend/);
    await userEvent.click(within(kopf).getByRole('radio', { name: 'Plan' }));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=plan'));
    expect(within(kopf).getByRole('radio', { name: 'Schichten' })).toBeInTheDocument();
  });

  it('Vergangen → Beendet lädt den Status „beendet“ und zeigt den Grund', async () => {
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(
        status === 'laufend'
          ? [traeger()]
          : status === 'beendet'
            ? [
                schicht({
                  id: 4,
                  einheit_name: 'Florian 4',
                  status: 'beendet',
                  beendet_grund: 'entlassung',
                  beendet_at: inMinuten(-30),
                }),
              ]
            : [],
      ),
    );
    renderPage();
    await screen.findAllByRole('article');
    await userEvent.click(segment('Vergangen'));
    await screen.findByText('Noch keine Ablösung vollzogen');
    await userEvent.click(segment('Beendet'));
    const bereich = await screen.findByRole('region', { name: 'Beendete Schichten' });
    const karte = within(bereich).getByRole('article', { name: 'Schicht Florian 4' });
    expect(karte.querySelector('[data-lfh="abloesung-ende"]')).toHaveTextContent(
      /^beendet · entlassen \d{4,6}$/,
    );
    expect(listeAbloesungen).toHaveBeenCalledWith(1, 'beendet');
  });

  describe('Live-Zufluss (Regeln aus abloesung/zufluss.ts)', () => {
    async function zeigeOhne() {
      const ergebnis = renderPage();
      await waitFor(() => expect(segment(/^Ohne Schicht/)).toHaveTextContent('(1)'));
      await userEvent.click(segment(/^Ohne Schicht/));
      await screen.findByRole('article', { name: 'Florian 2 ohne Schicht' });
      return ergebnis;
    }

    it('eine neue Einheit ohne Schicht wartet hinter dem Banner, der Zähler stimmt sofort', async () => {
      const { client } = await zeigeOhne();
      // Der Träger ist entlassen: Florian 1 ist ohne Schicht und länger im Einsatz als
      // Florian 2, stünde also oben. Florian 3 erbt nicht mehr, hat aber auch keine Periode mehr.
      laufendLiefert([]);
      listeEinheitenPerioden.mockResolvedValue([offen(11, 300), offen(12, 90, 60)]);
      await client.invalidateQueries();
      await waitFor(() => expect(sammelbanner()).not.toBeNull());
      expect(sammelbanner()).toHaveTextContent('1 neue Einheit ohne Schicht');
      expect(segment(/^Ohne Schicht/)).toHaveTextContent('Ohne Schicht (2)');
      expect(ohneKarten()).toEqual(['Florian 2 ohne Schicht']);
      await userEvent.click(
        within(sammelbanner() as HTMLElement).getByRole('button', { name: 'anzeigen' }),
      );
      expect(ohneKarten()).toEqual(['Florian 1 ohne Schicht', 'Florian 2 ohne Schicht']);
      expect(sammelbanner()).toBeNull();
    });

    it('eine Einheit, die eine Schicht bekommt, fällt sofort weg, ohne Banner', async () => {
      const { client } = await zeigeOhne();
      laufendLiefert([traeger(), schicht({ id: 2 })]);
      await client.invalidateQueries();
      await screen.findByText('Keine Einheit ohne Schicht');
      expect(sammelbanner()).toBeNull();
      expect(segment(/^Ohne Schicht/)).toHaveTextContent('Ohne Schicht (0)');
    });
  });
});

describe('AbloesungPage — Hinweise an der Karte und Sprung zur Schicht (LLH-1131 Teil II)', () => {
  const geplant = () =>
    schicht({
      id: 1,
      abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
    });
  const zeile = (k: HTMLElement) => k.querySelector<HTMLElement>('[data-lfh="abloesung-abloeser"]');

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    einheiten.wert = undefined;
    laufendLiefert([geplant(), schicht({ id: 2, faellig_at: inMinuten(120) })]);
    listeEinheitenPerioden.mockResolvedValue([]);
    listeBr.mockResolvedValue([{ id: 4, bezeichnung: 'BR Sportplatz', abrufe: [] }]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([]);
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('die Kartenzeile zum Ablöser kommt aus seiner Zeitachse, der Raum aus der Raumliste', async () => {
    einheiten.wert = [EINHEITEN[0], { ...EINHEITEN[1], aktueller_br_id: 4 }];
    listeEinheitenPerioden.mockResolvedValue([
      {
        einheit_id: 12,
        perioden: [
          { anker: 'alarmierung', beginn_at: inMinuten(-40), eintreffen_at: inMinuten(-10) },
        ],
      },
    ]);
    renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() =>
      expect(zeile(karte)).toHaveTextContent(
        /^Ablösung: Florian 2 · alarmiert \d{4,6} · eingetroffen \d{4,6} \(BR Sportplatz\)$/,
      ),
    );
    expect(listeBr).toHaveBeenCalledWith(1);
  });

  it('abgerufen (LLH-1309) kommt aus den Abrufen der Raumliste', async () => {
    einheiten.wert = [EINHEITEN[0], { ...EINHEITEN[1], aktueller_br_id: 4 }];
    listeEinheitenPerioden.mockResolvedValue([
      {
        einheit_id: 12,
        perioden: [
          { anker: 'alarmierung', beginn_at: inMinuten(-40), eintreffen_at: inMinuten(-10) },
        ],
      },
    ]);
    listeBr.mockResolvedValue([
      {
        id: 4,
        bezeichnung: 'BR Sportplatz',
        abrufe: [{ einheit_id: 12, seit_at: inMinuten(-2) }],
      },
    ]);
    renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() =>
      expect(zeile(karte)).toHaveTextContent(
        /^Ablösung: Florian 2 · alarmiert \d{4,6} · eingetroffen \d{4,6} · abgerufen \d{4,6} \(BR Sportplatz\)$/,
      ),
    );
  });

  it('scheitert die Raumliste, steht ein Hinweis statt eines stillen Fehlens', async () => {
    einheiten.wert = [EINHEITEN[0], { ...EINHEITEN[1], aktueller_br_id: 4 }];
    listeBr.mockRejectedValue(new Error('kaputt'));
    const { client } = renderPage();
    expect(
      await screen.findByText('Bereitstellungsräume konnten nicht geladen werden'),
    ).toBeInTheDocument();

    // Rückt der letzte Ablöser aus dem Raum aus, braucht die Seite die Raumliste nicht mehr.
    einheiten.wert = [EINHEITEN[0], { ...EINHEITEN[1], aktueller_br_id: null }];
    await client.invalidateQueries();
    await waitFor(() =>
      expect(
        screen.queryByText('Bereitstellungsräume konnten nicht geladen werden'),
      ).not.toBeInTheDocument(),
    );
  });

  it('scheitert die Raumliste, nennt der Vollzug-Dialog den Grund unter „Danach“ (LLH-1308)', async () => {
    const a = schicht({ id: 1, faellig_at: inMinuten(-12), abloesende_einheit_id: 12 });
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(status === 'laufend' ? [a] : []),
    );
    listeBr.mockRejectedValue(new Error('kaputt'));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(dialog.querySelector('[data-lfh="vollzug-raum-gesperrt"]')).toHaveTextContent(
        'Bereitstellungsräume konnten nicht geladen werden',
      ),
    );
    expect(listeBr).toHaveBeenCalledWith(1);
  });

  it('live: ein neues Ereignis der Zeitachse ändert die Zeile über die bestehende Invalidierung', async () => {
    const { client } = renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() =>
      expect(zeile(karte)).toHaveTextContent(/^Ablösung geplant durch Florian 2$/),
    );
    // Kein Ablöser in einem Raum: keine Raumabfrage.
    expect(listeBr).not.toHaveBeenCalled();
    listeEinheitenPerioden.mockResolvedValue([
      { einheit_id: 12, perioden: [{ anker: 'alarmierung', beginn_at: inMinuten(-2) }] },
    ]);
    // Wie die Ereignisse `fahrzeug` und `einheit` es tun (`api/queryKeys.ts`).
    await act(() => client.invalidateQueries({ queryKey: ['einsatz-kraefte-zeitachse', 1] }));
    await waitFor(() =>
      expect(zeile(karte)).toHaveTextContent(/^Ablösung: Florian 2 · alarmiert \d{4,6}$/),
    );
  });

  it('ohne Freigabe der Bereitstellungsräume keine Raumabfrage und keine Klammer', async () => {
    freigaben.wert = freigabenFixture({ bereitstellungsraeume: { zugriff: false } });
    einheiten.wert = [EINHEITEN[0], { ...EINHEITEN[1], aktueller_br_id: 4 }];
    listeEinheitenPerioden.mockResolvedValue([
      { einheit_id: 12, perioden: [{ anker: 'eintreffen', beginn_at: inMinuten(-10) }] },
    ]);
    renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() =>
      expect(zeile(karte)).toHaveTextContent(/^Ablösung: Florian 2 · eingetroffen \d{4,6}$/),
    );
    expect(listeBr).not.toHaveBeenCalled();
  });

  it('die Warnungen zur Planung stehen dezent an der Karte', async () => {
    laufendLiefert([
      schicht({
        id: 1,
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
        planung_warnungen: [
          {
            art: 'schon_geplant',
            einheit_id: 12,
            einheit_name: 'Florian 2',
            abloesung_id: 5,
            abloesung_einheit_name: 'Florian 5',
          },
        ],
      }),
    ]);
    renderPage();
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    expect(karte.querySelector('[data-lfh="abloesung-planung-warnung"]')).toHaveTextContent(
      'Florian 2 schon für Schicht Florian 5 geplant',
    );
  });

  it('?schicht= hebt die laufende Schicht hervor, rollt sie ins Bild und räumt den Parameter', async () => {
    renderPage('/einsaetze/1/abloesung?schicht=2');
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 2' });
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(karte.scrollIntoView).toHaveBeenCalledWith({ block: 'center' });
    expect(screen.getByRole('article', { name: 'Schicht Florian 1' })).not.toHaveAttribute(
      'data-hervorgehoben',
    );
    await waitFor(() => expect(adresse.suche).toBe(''));
  });

  it('die Hervorhebung vergeht nach kurzer Zeit, ohne Animation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage('/einsaetze/1/abloesung?schicht=2');
      const karte = await screen.findByRole('article', { name: 'Schicht Florian 2' });
      await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
      expect(karte.style.animation).toBe('');
      expect(karte.style.transition).toBe('');
      act(() => void vi.advanceTimersByTime(SCHICHT_HERVORHEBUNG_MS - 500));
      expect(karte).toHaveAttribute('data-hervorgehoben', 'true');
      act(() => void vi.advanceTimersByTime(1000));
      expect(karte).not.toHaveAttribute('data-hervorgehoben');
    } finally {
      vi.useRealTimers();
    }
  });

  it('eine abgelöste Schicht: die Seite wechselt nach „Vergangen → Abgelöst“', async () => {
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(
        status === 'laufend'
          ? [geplant()]
          : status === 'abgeloest'
            ? [schicht({ id: 7, status: 'abgeloest', vollzogen_at: inMinuten(-30) })]
            : [],
      ),
    );
    renderPage('/einsaetze/1/abloesung?schicht=7');
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 7' });
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(screen.getByRole('radio', { name: 'Vergangen' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Abgelöst' })).toBeChecked();
  });

  it('eine beendete Schicht: die Seite wechselt nach „Vergangen → Beendet“', async () => {
    listeAbloesungen.mockImplementation((_e: number, status: string) =>
      Promise.resolve(
        status === 'laufend'
          ? [geplant()]
          : status === 'beendet'
            ? [
                schicht({
                  id: 8,
                  status: 'beendet',
                  beendet_grund: 'aufloesung',
                  beendet_at: inMinuten(-30),
                }),
              ]
            : [],
      ),
    );
    renderPage('/einsaetze/1/abloesung?schicht=8');
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 8' });
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(screen.getByRole('radio', { name: 'Beendet' })).toBeChecked();
    // Ansicht und „beendet“ stehen beide in der Adresse, `?schicht=` ist geräumt (LLH-1826).
    await waitFor(() => {
      const p = new URLSearchParams(adresse.suche);
      expect([p.get('ansicht'), p.get('vergangen'), p.has('schicht')]).toEqual([
        'vergangen',
        'beendet',
        false,
      ]);
    });
  });

  it('eine unbekannte Schicht ändert die Ansicht nicht und zeigt den Hinweis (LLH-1827)', async () => {
    renderPage('/einsaetze/1/abloesung?schicht=99');
    await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() => expect(adresse.suche).toBe(''));
    await waitFor(() => expect(listeAbloesungen).toHaveBeenCalledWith(1, 'beendet'));
    await waitFor(() => expect(listeAbloesungen).toHaveBeenCalledWith(1, 'abgeloest'));
    expect(screen.getByRole('radio', { name: /^Laufend/ })).toBeChecked();
    expect(document.querySelector('[data-hervorgehoben="true"]')).toBeNull();
    expect(await screen.findByText('Schicht #99 gibt es nicht (mehr)')).toBeInTheDocument();
  });

  it('ein Sprung auf der offenen Seite gibt eine zurückgehaltene Schicht frei und hebt sie hervor', async () => {
    const { client } = renderPage();
    await screen.findByRole('article', { name: 'Schicht Florian 1' });
    // Fremd angelegt: wartet hinter dem Banner.
    laufendLiefert([
      schicht({ id: 9, faellig_at: inMinuten(-5) }),
      geplant(),
      schicht({ id: 2, faellig_at: inMinuten(120) }),
    ]);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(sammelbanner()).not.toBeNull());
    expect(screen.queryByRole('article', { name: 'Schicht Florian 9' })).toBeNull();
    // Der Toast „Ablösung fällig“ springt zu ihr.
    act(() => springe.zu('/einsaetze/1/abloesung?schicht=9'));
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 9' });
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(sammelbanner()).toBeNull();
  });

  it('von „Ohne Schicht“ aus wechselt der Sprung zurück auf „Laufend“', async () => {
    // Florian 2 ist geplanter Ablöser ohne eigene Schicht, steht also unter „Ohne Schicht“.
    laufendLiefert([geplant()]);
    listeEinheitenPerioden.mockResolvedValue([
      { einheit_id: 12, perioden: [{ anker: 'alarmierung', beginn_at: inMinuten(-30) }] },
    ]);
    renderPage();
    await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^Ohne Schicht/ })).toHaveTextContent('(1)'),
    );
    await userEvent.click(screen.getByRole('radio', { name: /^Ohne Schicht/ }));
    await screen.findByRole('article', { name: 'Florian 2 ohne Schicht' });
    act(() => springe.zu('/einsaetze/1/abloesung?schicht=1'));
    const karte = await screen.findByRole('article', { name: 'Schicht Florian 1' });
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    expect(screen.getByRole('radio', { name: /^Laufend/ })).toBeChecked();
  });
});

describe('AbloesungPage — Schichtplan (LLH-1554)', () => {
  const segment = (name: RegExp | string) => screen.getByRole('radio', { name });
  const PLAN = {
    bloecke: [
      {
        id: 1,
        von: inMinuten(-30),
        bis: inMinuten(90),
        posten: { art: 'einheit', einheit_id: 11, bezeichnung: 'Florian 1', aufgeloest: false },
        befunde: [],
        offene_anforderungen: [],
        offene_plaetze: 1,
        personen: [],
        personen_anzahl: 0,
        soll_anzahl: 1,
        version: 1,
      },
    ],
    grenzwerte: {
      max_dienst_eigen: false,
      max_dienst_minuten: 720,
      min_ruhe_eigen: false,
      min_ruhe_minuten: 600,
    },
    helfer: [],
    wechsel: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Stadtfest',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      einsatzart: 'sanitaetsdienst',
      begonnen_at: inMinuten(-120),
    } as typeof einsatz.wert;
    laufendLiefert([]);
    listeEinheitenPerioden.mockResolvedValue([]);
    listeEinsatzPersonal.mockResolvedValue([]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([
      { abschnitt_id: 7, abschnitt_name: 'Deichwache Nord', rhythmus_minuten: 360 },
    ]);
    fetchSchichtplan.mockResolvedValue(PLAN);
  });

  it('ein Sanitätsdienst öffnet die Ablösung auf dem Schichtplan, ohne Parameter', async () => {
    renderPage();
    const raster = await screen.findByRole('region', { name: 'Schichtplan' });
    expect(segment('Schichtplan')).toBeChecked();
    expect(adresse.suche).toBe('');
    // Zeilen nach Abschnitt, der Block mit Ampel und Wort.
    const block = await within(raster).findByRole('button', { name: /^Florian 1 / });
    expect(block).toHaveAttribute('data-ampel', 'luecke');
    expect(block).toHaveAccessibleName(/1 offen$/);
    expect(within(raster).getByText('Deichwache Nord')).toBeInTheDocument();
    // Rhythmus und Vorgabe gehören zu den laufenden Schichten, nicht zum Plan.
    expect(screen.queryByText('Rhythmus je Abschnitt')).toBeNull();
    // „Laufend“ ist hier die Abweichung und steht in der Adresse.
    await userEvent.click(segment(/^Laufend/));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=laufend'));
    await userEvent.click(segment('Schichtplan'));
    await waitFor(() => expect(adresse.suche).toBe(''));
  });

  it('im Plan kein „Schicht beginnen“, keine Grenzwertzeile; „Mehr“ trägt die selteneren Wege (LLH-2418, A2)', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    expect(screen.queryByRole('button', { name: 'Schicht beginnen' })).toBeNull();
    expect(screen.queryByText(/^Höchstdienst/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Block anlegen' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Mehr zum/ }));
    await warteAufMenueFokus();
    expect(
      within(offenesMenue())
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Blöcke erzeugen', 'Schichtplan einlesen']);
  });

  it('„Druckansicht“ und „Excel“ stehen im Seitenkopf, nur beim Schichtplan (LLH-1836)', async () => {
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    const kopf = () => document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf()).getByRole('link', { name: 'Druckansicht' })).toBeInTheDocument();
    expect(within(kopf()).getByRole('button', { name: /^Excel/ })).toBeInTheDocument();
    await userEvent.click(segment(/^Laufend/));
    await waitFor(() =>
      expect(within(kopf()).queryByRole('link', { name: 'Druckansicht' })).toBeNull(),
    );
  });

  // LLH-2316: nicht nur der Sanitätsdienst, jeder Einsatz mit Schichtplan öffnet auf dem Plan.
  const uebung = () => {
    einsatz.wert = {
      id: 1,
      bezeichnung: 'ÜBUNG – Stadtfest',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      einsatzart: 'uebung',
      begonnen_at: inMinuten(-120),
    } as typeof einsatz.wert;
  };

  it('eine Übung mit Schichtplan öffnet auf dem Schichtplan, ohne Parameter (LLH-2316)', async () => {
    uebung();
    renderPage();
    expect(await screen.findByRole('region', { name: 'Schichtplan' })).toBeInTheDocument();
    expect(segment('Schichtplan')).toBeChecked();
    expect(adresse.suche).toBe('');
  });

  it('eine Übung ohne Blöcke öffnet laufend (LLH-2316)', async () => {
    uebung();
    fetchSchichtplan.mockResolvedValue({ ...PLAN, bloecke: [] });
    renderPage();
    await waitFor(() => expect(segment(/^Laufend/)).toBeChecked());
    expect(screen.queryByRole('region', { name: 'Schichtplan' })).toBeNull();
    expect(adresse.suche).toBe('');
  });

  it('der erste Block eines anderen springt nicht unter dem Cursor auf den Plan (LLH-2316)', async () => {
    // Review: der Plan kommt bei jedem Live-Ereignis neu; die Vorgabe steht ab dem ersten Stand.
    uebung();
    fetchSchichtplan.mockResolvedValue({ ...PLAN, bloecke: [] });
    const { client } = renderPage();
    await waitFor(() => expect(segment(/^Laufend/)).toBeChecked());
    fetchSchichtplan.mockResolvedValue(PLAN);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(fetchSchichtplan.mock.calls.length).toBeGreaterThan(1));
    expect(segment(/^Laufend/)).toBeChecked();
    expect(screen.queryByRole('region', { name: 'Schichtplan' })).toBeNull();
    expect(adresse.suche).toBe('');
  });

  it('wer den letzten Block löscht, bleibt auf dem Schichtplan (LLH-2316)', async () => {
    uebung();
    const { client } = renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    fetchSchichtplan.mockResolvedValue({ ...PLAN, bloecke: [] });
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(fetchSchichtplan.mock.calls.length).toBeGreaterThan(1));
    expect(segment('Schichtplan')).toBeChecked();
    expect(screen.getByRole('region', { name: 'Schichtplan' })).toBeInTheDocument();
  });

  it('?ansicht=laufend gewinnt gegen einen vorhandenen Plan (LLH-2316)', async () => {
    uebung();
    renderPage('/einsaetze/1/abloesung?ansicht=laufend');
    await waitFor(() => expect(segment(/^Laufend/)).toBeChecked());
    expect(screen.queryByRole('region', { name: 'Schichtplan' })).toBeNull();
  });

  it('scheitert der Plan, entscheidet die Einsatzart (LLH-2316)', async () => {
    uebung();
    fetchSchichtplan.mockRejectedValue(new Error('Server nicht erreichbar'));
    renderPage();
    await waitFor(() => expect(segment(/^Laufend/)).toBeChecked());
  });

  it('in einem anderen Einsatz steht der Plan unter ?ansicht=plan', async () => {
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    renderPage('/einsaetze/1/abloesung?ansicht=plan');
    expect(await screen.findByRole('region', { name: 'Schichtplan' })).toBeInTheDocument();
    expect(segment('Schichtplan')).toBeChecked();
  });

  it('ohne Freigabe Personal sperrt die Seitenleiste mit Grund', async () => {
    freigaben.wert = freigabenFixture({ personal: { zugriff: false } });
    renderPage();
    const leiste = await screen.findByRole('complementary', { name: 'Personen zum Einteilen' });
    expect(within(leiste).getByText('Modul Personal gesperrt')).toBeInTheDocument();
    expect(leiste.querySelector('[data-lfh="schichtplan-person"]')).toBeNull();
  });

  it('ein gebündelter Hinweis springt mit ?wechsel= in die Leiste, von dort in den Vollzug (LLH-1555)', async () => {
    const zeitpunkt = PLAN.bloecke[0].bis;
    const minute = 29_000_000;
    laufendLiefert([schicht({ id: 40, einheit_id: 11, einheit_name: 'Florian 1' })]);
    fetchSchichtplan.mockResolvedValue({
      ...PLAN,
      wechsel: [
        {
          zeitpunkt,
          minute,
          eintraege: [
            { art: 'einheit', stand: 'offen', block_id: 1, einheit: 'ende', abloesung_id: 40 },
          ],
        },
      ],
    });
    renderPage(`/einsaetze/1/abloesung?ansicht=plan&wechsel=${minute}`);
    const leiste = await screen.findByRole('region', { name: 'Wechsel' });
    const liste = await within(leiste).findByRole('list');
    expect(within(liste).getByRole('listitem')).toHaveTextContent('Florian 1 · Posten endet');
    await userEvent.click(within(liste).getByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Vollziehen' })).toBeInTheDocument();
  });

  it('„nicht am Posten“ an einer Einheit führt aus dem Block-Dialog in den Vollzug der Ablösung (LLH-2418, A5)', async () => {
    laufendLiefert([schicht({ id: 40, einheit_id: 11, einheit_name: 'Florian 1' })]);
    fetchSchichtplan.mockResolvedValue({
      ...PLAN,
      bloecke: [
        {
          ...PLAN.bloecke[0],
          personen: [{ personal_id: 21, name: 'Cora', befunde: [{ art: 'abweichung' }] }],
          personen_anzahl: 1,
        },
        ...PLAN.bloecke.slice(1),
      ],
      wechsel: [
        {
          zeitpunkt: PLAN.bloecke[0].von,
          minute: 29_000_000,
          eintraege: [{ art: 'einheit', stand: 'offen', block_id: 1, abloesung_id: 40 }],
        },
      ],
    });
    renderPage('/einsaetze/1/abloesung?ansicht=plan');
    const block = await waitFor(() => {
      const b = document.querySelector<HTMLElement>('[data-lfh="schichtplan-block"]');
      expect(b).not.toBeNull();
      return b!;
    });
    await userEvent.click(block);
    const befunde = await waitFor(() => {
      const b = document.querySelector<HTMLElement>('[data-lfh="schichtplan-block-befunde"]');
      expect(b).not.toBeNull();
      return b!;
    });
    expect(befunde).toHaveTextContent('Cora: nicht am Posten');
    await userEvent.click(within(befunde).getByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Vollziehen' })).toBeInTheDocument();
  });

  it('ist die Schicht der Leiste noch nicht unter den laufenden, sagt der Vollzug das, statt stumm zu bleiben (LLH-1555)', async () => {
    const minute = 29_000_000;
    laufendLiefert([]);
    fetchSchichtplan.mockResolvedValue({
      ...PLAN,
      wechsel: [
        {
          zeitpunkt: PLAN.bloecke[0].bis,
          minute,
          eintraege: [{ art: 'einheit', stand: 'offen', block_id: 1, abloesung_id: 40 }],
        },
      ],
    });
    renderPage(`/einsaetze/1/abloesung?ansicht=plan&wechsel=${minute}`);
    const leiste = await screen.findByRole('region', { name: 'Wechsel' });
    await userEvent.click(within(leiste).getByRole('button', { name: 'Ablösung vollziehen' }));
    expect(await screen.findByText('Schicht wird noch geladen')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('auf dem Handschirm steht je Posten „jetzt“ und „als Nächstes“', async () => {
    setzeViewportBreite(390);
    renderPage();
    const liste = await screen.findByRole('region', { name: 'Schichtplan je Posten' });
    expect(await within(liste).findByRole('button', { name: /^Florian 1 jetzt / })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Schichtplan' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '6 h' })).toBeNull();
    // Im Plan steht nur die Leiste „Schichten | Plan“; „Schichten“ führt zu den laufenden.
    expect(screen.getByRole('radio', { name: 'Plan' })).toBeChecked();
    expect(document.querySelector('[data-lfh="abloesung-werkzeugzeile"]')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Schichten' }));
    await waitFor(() => expect(adresse.suche).toBe('?ansicht=laufend'));
    expect(screen.getByRole('radio', { name: 'Laufend' })).toBeChecked();
  });
});

describe('AbloesungPage — Helfer im Schichtplan (Change y106s29r, Spec kraefte-schichtplan)', () => {
  const PLAN = {
    bloecke: [
      {
        id: 1,
        von: inMinuten(-30),
        bis: inMinuten(90),
        posten: { art: 'einheit', einheit_id: 11, bezeichnung: 'Florian 1', aufgeloest: false },
        befunde: [],
        offene_anforderungen: [],
        offene_plaetze: 1,
        personen: [],
        personen_anzahl: 0,
        soll_anzahl: 1,
        version: 1,
      },
    ],
    grenzwerte: {
      max_dienst_eigen: false,
      max_dienst_minuten: 720,
      min_ruhe_eigen: false,
      min_ruhe_minuten: 600,
    },
    helfer: [] as unknown[] | null,
    wechsel: [],
  };
  const helferListe = () =>
    document.querySelector<HTMLElement>('[data-lfh="schichtplan-helfer"]') as HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Stadtfest',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      einsatzart: 'sanitaetsdienst',
      begonnen_at: inMinuten(-120),
    } as typeof einsatz.wert;
    laufendLiefert([]);
    listeEinheitenPerioden.mockResolvedValue([]);
    listeEinsatzPersonal.mockResolvedValue([]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([
      { abschnitt_id: 7, abschnitt_name: 'Deichwache Nord', rhythmus_minuten: 360 },
    ]);
    fetchSchichtplan.mockResolvedValue(PLAN);
    vi.mocked(listeQualifikationen).mockResolvedValue([{ id: 5, label: 'Sanitäter' }] as Awaited<
      ReturnType<typeof listeQualifikationen>
    >);
  });

  it('ein angelegter Helfer steht in der Liste und sofort zum Einteilen bereit', async () => {
    const MIA = {
      id: 31,
      name: 'Mia Beispiel',
      organisation: 'DRK OV Nord',
      qualifikationen: [5],
    };
    createSchichtplanHelfer.mockImplementation(() => {
      fetchSchichtplan.mockResolvedValue({ ...PLAN, helfer: [MIA] });
      return Promise.resolve(MIA);
    });
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    await userEvent.click(within(helferListe()).getByRole('button', { name: 'Helfer anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer anlegen' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Mia Beispiel');
    await userEvent.type(within(dialog).getByLabelText('Organisation'), 'DRK OV Nord');
    await waehle('Qualifikationen', 'Sanitäter');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(createSchichtplanHelfer).toHaveBeenCalledWith(1, {
        name: 'Mia Beispiel',
        organisation: 'DRK OV Nord',
        qualifikationen: [5],
      }),
    );
    expect(await within(helferListe()).findByText('Mia Beispiel')).toBeInTheDocument();
    expect(within(helferListe()).getByText('Sanitäter')).toBeInTheDocument();
    // Zurück zum Plan: sie steht in der Seitenleiste zum Ziehen auf einen Block.
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    const leiste = await screen.findByRole('complementary', { name: 'Personen zum Einteilen' });
    expect(await within(leiste).findByText('Mia Beispiel')).toBeInTheDocument();
  });

  it('Kennung und Herkunft eines eingelesenen Helfers stehen nur lesend da', async () => {
    fetchSchichtplan.mockResolvedValue({
      ...PLAN,
      helfer: [
        {
          id: 32,
          name: 'Jan Import',
          kennung: 'H-0815',
          herkunft: 'Dienstplan KV',
          qualifikationen: [],
        },
      ],
    });
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    const liste = helferListe();
    expect(await within(liste).findByText('H-0815')).toBeInTheDocument();
    expect(within(liste).getByText('Dienstplan KV')).toBeInTheDocument();
    await userEvent.click(within(liste).getByRole('button', { name: 'Jan Import bearbeiten' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer Jan Import' });
    expect(within(dialog).getByText('H-0815')).toBeInTheDocument();
    expect(within(dialog).getByText('Dienstplan KV')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Kennung')).toBeNull();
    expect(within(dialog).queryByLabelText('Herkunft')).toBeNull();
    expect(within(dialog).queryByDisplayValue('H-0815')).toBeNull();
    expect(within(dialog).queryByDisplayValue('Dienstplan KV')).toBeNull();
  });

  it('ohne Freigabe Personal zeigt die Helferliste keine Namen und keinen Knopf zum Anlegen', async () => {
    freigaben.wert = freigabenFixture({ personal: { zugriff: false } });
    fetchSchichtplan.mockResolvedValue({ ...PLAN, helfer: null });
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    const liste = helferListe();
    expect(within(liste).getByText('Modul Personal gesperrt')).toBeInTheDocument();
    expect(within(liste).queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Helfer anlegen' })).toBeNull();
  });

  it('scheitert der Plan, bietet die Helferliste kein Anlegen wie bei einem leeren Plan an', async () => {
    // Review zu LLH-1684: ohne geladenen Plan ist unbekannt, ob es Helfer gibt; „Noch keine Helfer“
    // samt „Helfer anlegen“ wäre eine falsche Aussage.
    fetchSchichtplan.mockRejectedValue(new Error('Server nicht erreichbar'));
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    await userEvent.click(await screen.findByRole('button', { name: 'Helfer' }));
    expect(helferListe()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Helfer anlegen' })).toBeNull();
  });

  it('ohne Schreibrecht am Einsatz lässt die Helferliste nur lesen', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    fetchSchichtplan.mockResolvedValue({
      ...PLAN,
      helfer: [{ id: 33, name: 'Ole Lesend', qualifikationen: [] }],
    });
    renderPage();
    await screen.findByRole('region', { name: 'Schichtplan' });
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    expect(await within(helferListe()).findByText('Ole Lesend')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Helfer anlegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ole Lesend bearbeiten' })).toBeNull();
  });
});

/**
 * LLH-2525: Eine eigene Rolle mit Schreibrecht nur in der Ablösung sieht im Vollzug keine Option,
 * die der Server mit 403 ablehnt (`routes/abloesung.rs`, `vollziehen`): Besatzungswechsel und
 * Abschnittsübergabe schreiben in Einheiten, die Übernahme laut Plan in Personal, der Verbleib im
 * Raum in Bereitstellungsräume.
 */
describe('AbloesungPage — Vollzug ohne Schreibrecht im Zielmodul (LLH-2525)', () => {
  const MIT_ABSCHNITT = [
    {
      id: 11,
      name: 'Florian 1',
      abschnitt_id: 7,
      abschnitt_name: 'Deichwache Nord',
      personal_mitglieder: [{ ep_id: 20, name: 'Anna Alt', ist_fuehrer: false }],
    },
    { id: 12, name: 'Florian 2', abschnitt_id: null },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: null as unknown as string,
      meine_rechte: ['module:abloesung:write'],
    };
    einheiten.wert = MIT_ABSCHNITT;
    listeEinheitenPerioden.mockResolvedValue([]);
    listeEinsatzPersonal.mockResolvedValue([]);
    listeBr.mockResolvedValue([{ id: 4, bezeichnung: 'BR Sportplatz', abrufe: [] }]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([]);
    // Ohne Blöcke öffnet die Seite „Laufend“; die Attrappe eines früheren Satzes bliebe sonst.
    fetchSchichtplan.mockResolvedValue({ bloecke: [], helfer: [], wechsel: [] });
  });
  afterEach(() => {
    einheiten.wert = undefined;
  });

  it('nur Ablösung: Besatzungswechsel, Abschnitt übergeben und Raum gesperrt mit Grund', async () => {
    laufendLiefert([
      schicht({
        id: 1,
        faellig_at: inMinuten(-12),
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
      }),
    ]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    const wechsel = within(dialog).getByRole('radio', { name: 'Besatzungswechsel' });
    await waitFor(() => expect(wechsel).toHaveAttribute('aria-disabled', 'true'));
    expect(dialog.querySelector('[data-lfh="vollzug-besatzung-gesperrt"]')).toHaveTextContent(
      'ohne Schreibrecht in Einheiten',
    );
    const uebergabe = await within(dialog).findByRole('checkbox', { name: /Abschnitt übergeben/ });
    expect(uebergabe).toBeDisabled();
    expect(uebergabe).not.toBeChecked();
    expect(uebergabe).toHaveAccessibleDescription('ohne Schreibrecht in Einheiten');
    const danach = within(dialog).getByRole('combobox', { name: 'Danach' });
    await waitFor(() =>
      expect(danach).toHaveAccessibleDescription('ohne Schreibrecht in Bereitstellungsräume'),
    );
    await userEvent.click(danach);
    expect(document.querySelector('.ant-select-item-option[title*="BR Sportplatz"]')).toBeNull();
  });

  it('mit Einheiten und Bereitstellungsräumen: Übergabe und Raum wählbar wie bisher', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rechte: [
        'module:abloesung:write',
        'module:einheiten:write',
        'module:bereitstellungsraeume:write',
      ],
    };
    laufendLiefert([
      schicht({
        id: 1,
        faellig_at: inMinuten(-12),
        abloeser: [{ einheit_id: 12, einheit_name: 'Florian 2', untereinheiten: [] }],
      }),
    ]);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    const uebergabe = await within(dialog).findByRole('checkbox', { name: /Abschnitt übergeben/ });
    expect(uebergabe).toBeEnabled();
    expect(within(dialog).getByRole('radio', { name: 'Besatzungswechsel' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(dialog.querySelector('[data-lfh="vollzug-raum-gesperrt"]')).toBeNull();
  });

  it('laut Plan mit Übernahme ohne Schreibrecht in Personal: „Laut Plan“ gesperrt mit Grund', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rechte: ['module:abloesung:write', 'module:einheiten:write'],
    };
    laufendLiefert([
      schicht({
        id: 1,
        faellig_at: inMinuten(10),
        faellig_laut_plan: true,
        plan_folgeblock: { id: 40, von: inMinuten(10), bis: inMinuten(130), personen: 1 },
      }),
    ]);
    ladePlanVorlage.mockResolvedValue({
      folgeblock_id: 40,
      wechsel_at: inMinuten(10),
      kommen: [{ plan_helfer_id: 9, name: 'Cem', einheit_id: 11 }],
      bleiben: [],
      gehen: [{ personal_id: 20, name: 'Anna Alt' }],
      fehlen: [],
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung vollziehen' }));
    const dialog = await screen.findByRole('dialog');
    const lautPlan = await within(dialog).findByRole('radio', { name: 'Laut Plan' });
    await waitFor(() => expect(lautPlan).toHaveAttribute('aria-disabled', 'true'));
    expect(lautPlan).not.toBeChecked();
    expect(dialog.querySelector('[data-lfh="vollzug-besatzung-gesperrt"]')).toHaveTextContent(
      'ohne Schreibrecht in Personal',
    );
    // Der Besatzungswechsel ohne Übernahme bleibt: er schreibt nur in Einheiten.
    expect(within(dialog).getByRole('radio', { name: 'Besatzungswechsel' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

/**
 * LLH-2525: Der Schichtplan schreibt an einer Einheit oder UHS in deren Modul und mit Personen in
 * Personal (`routes/abloesung_schichtplan.rs`, `fordere_posten_modul`, Personal bei `personen`,
 * Helfer, Wechsel, Einlesen). Eine eigene Rolle ohne diese Rechte liest die Zeilen, bearbeitet sie
 * aber nicht; was ganz am Zielrecht hängt, fehlt.
 */
describe('AbloesungPage — Schichtplan ohne Schreibrecht im Zielmodul (LLH-2525)', () => {
  const block = (
    id: number,
    posten: Record<string, unknown>,
    personen: unknown[] = [],
  ): Record<string, unknown> => ({
    id,
    von: inMinuten(-30),
    bis: inMinuten(90),
    posten: { aufgeloest: false, ...posten },
    befunde: [],
    offene_anforderungen: [],
    offene_plaetze: 0,
    personen,
    personen_anzahl: personen.length,
    soll_anzahl: null,
    version: 1,
  });
  const ANNA = {
    art: 'stamm',
    personal_id: 50,
    name: 'Anna Alt',
    befunde: [],
    im_einsatz: true,
    qualifikationen: [],
  };
  const PLAN = {
    bloecke: [
      block(1, { art: 'einheit', einheit_id: 11, bezeichnung: 'Florian 1' }, [ANNA]),
      block(2, { art: 'einheit', einheit_id: 12, bezeichnung: 'Florian 2' }),
      block(3, { art: 'pause', bezeichnung: null }, [ANNA]),
    ],
    grenzwerte: {
      max_dienst_eigen: false,
      max_dienst_minuten: 720,
      min_ruhe_eigen: false,
      min_ruhe_minuten: 600,
    },
    helfer: [{ id: 33, name: 'Ole Lesend', qualifikationen: [] }],
    wechsel: [],
  };
  const rechte = (r: string[]) => {
    einsatz.wert = { ...einsatz.wert, meine_rolle: null as unknown as string, meine_rechte: r };
  };
  const raster = () => screen.findByRole('region', { name: 'Schichtplan' });
  const oeffneBlock = async (name: RegExp, titel: string) => {
    await userEvent.click(await within(await raster()).findByRole('button', { name }));
    return screen.findByRole('dialog', { name: titel });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Stadtfest',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      einsatzart: 'sanitaetsdienst',
      begonnen_at: inMinuten(-120),
    } as typeof einsatz.wert;
    einheiten.wert = undefined;
    laufendLiefert([]);
    listeEinheitenPerioden.mockResolvedValue([]);
    listeEinsatzPersonal.mockResolvedValue([]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([
      { abschnitt_id: 7, abschnitt_name: 'Deichwache Nord', rhythmus_minuten: 360 },
    ]);
    fetchSchichtplan.mockResolvedValue(PLAN);
  });

  it('nur Ablösung: Einheiten-Zeilen nur lesbar, Posten ohne sie, Personen gesperrt, kein Einlesen', async () => {
    rechte(['module:abloesung:write']);
    renderPage();
    await raster();
    // Einlesen teilt Personal ein: ohne Schreibrecht dort fehlt der Eintrag.
    await userEvent.click(screen.getByRole('button', { name: /^Mehr zum/ }));
    await warteAufMenueFokus();
    expect(
      within(offenesMenue())
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Blöcke erzeugen']);
    await userEvent.keyboard('{Escape}');

    // Ein Block an einer Einheit: lesbar, aber nicht zu ändern, zu kopieren oder zu löschen.
    const dialog = await oeffneBlock(/^Florian 1 /, 'Block Florian 1');
    expect(within(dialog).getByText('ohne Schreibrecht in Einheiten')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Speichern' })).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Block löschen' })).toBeNull();
    expect(
      within(dialog).queryByRole('button', { name: 'Als nächsten Block kopieren' }),
    ).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // „Block anlegen“: nur die Pause zur Wahl, der Grund unter dem Posten; Personen gesperrt.
    await userEvent.click(screen.getByRole('button', { name: 'Block anlegen' }));
    const anlegen = await screen.findByRole('dialog', { name: 'Block anlegen' });
    expect(within(anlegen).getByText('ohne Schreibrecht in Einheiten')).toBeInTheDocument();
    expect(within(anlegen).getByText('ohne Schreibrecht in Personal')).toBeInTheDocument();
    await userEvent.click(within(anlegen).getByRole('combobox', { name: 'Posten' }));
    const optionen = [...document.querySelectorAll('.ant-select-item-option')].map(
      (o) => o.textContent,
    );
    expect(optionen).toEqual(['Pause']);
  });

  it('nur Ablösung: die Helferliste lässt nur lesen', async () => {
    rechte(['module:abloesung:write']);
    renderPage();
    await raster();
    await userEvent.click(screen.getByRole('button', { name: 'Helfer' }));
    expect(await screen.findByText('Ole Lesend')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Helfer anlegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ole Lesend bearbeiten' })).toBeNull();
  });

  it('ohne Schreibrecht in Personal: einen belegten Block löscht nur, wer Personal darf', async () => {
    rechte(['module:abloesung:write', 'module:einheiten:write']);
    renderPage();
    const belegt = await oeffneBlock(/^Florian 1 /, 'Block Florian 1');
    expect(within(belegt).getByRole('button', { name: 'Speichern' })).toBeEnabled();
    expect(within(belegt).queryByRole('button', { name: 'Block löschen' })).toBeNull();
    expect(within(belegt).getByText('ohne Schreibrecht in Personal')).toBeInTheDocument();
    await userEvent.click(within(belegt).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const leer = await oeffneBlock(/^Florian 2 /, 'Block Florian 2');
    expect(within(leer).getByRole('button', { name: 'Block löschen' })).toBeInTheDocument();
  });

  it('der Wechsel in der Pause braucht das Schreibrecht in Personal', async () => {
    rechte(['module:abloesung:write', 'module:einheiten:write']);
    renderPage();
    const ohne = await oeffneBlock(/^Pause /, 'Block Pause');
    expect(within(ohne).queryByRole('button', { name: 'Wechsel vollziehen' })).toBeNull();
  });

  it('mit Schreibrecht in Personal steht der Wechsel in der Pause', async () => {
    renderPage();
    const mit = await oeffneBlock(/^Pause /, 'Block Pause');
    expect(within(mit).getByRole('button', { name: 'Wechsel vollziehen' })).toBeInTheDocument();
  });
});

describe('AbloesungPage — Startfläche ohne laufende Schicht (LLH-2640)', () => {
  // Alle drei Einheiten sind im Einsatz (offene Periode), keine trägt eine Schicht.
  const offen = (einheit_id: number) => ({
    einheit_id,
    perioden: [{ anker: 'alarmierung', beginn_at: inMinuten(-90), eintreffen_at: null }],
  });
  const anfang = () => document.querySelector<HTMLElement>('[data-lfh="seiten-anfang"]');
  const kachel = (name: RegExp) => within(anfang()!).getByRole('button', { name });

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(1440);
    freigaben.wert = freigabenFixture();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    einheiten.wert = undefined;
    laufendLiefert([]);
    listeEinheitenPerioden.mockResolvedValue([offen(11), offen(12), offen(13)]);
    listeEinsatzPersonal.mockResolvedValue([]);
    fetchEinsatzSchichtmodell.mockResolvedValue({ vorwarnung_minuten: 30, laufende_schichten: 0 });
    listeAbloesungVorgaben.mockResolvedValue([]);
    fetchSchichtplan.mockResolvedValue({ bloecke: [], helfer: [], wechsel: [] });
  });

  it('nennt die Einheiten ohne Schicht an „Schicht beginnen“, daneben das Einlesen', async () => {
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await waitFor(() =>
      expect(kachel(/^Schicht beginnen/)).toHaveAccessibleName(
        'Schicht beginnen 3 Einheiten ohne Schicht',
      ),
    );
    expect(kachel(/^Schichtplan einlesen/)).toBeEnabled();
    // Der Kopfknopf bleibt und heißt anders als die Kachel.
    expect(screen.getByRole('button', { name: 'Schicht beginnen' })).toBeEnabled();
    // Keine Nullen im Kopf neben der Startfläche.
    expect(screen.queryByText(/0 laufend/, { ignore: '[data-lfh="meta-platzhalter"]' })).toBeNull();
  });

  it('„Schicht beginnen“ öffnet den Dialog des Kopfknopfs', async () => {
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await userEvent.click(kachel(/^Schicht beginnen/));
    expect(await screen.findByRole('dialog', { name: 'Schicht beginnen' })).toBeInTheDocument();
  });

  it('„Schichtplan einlesen“ öffnet den Einlese-Dialog', async () => {
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await userEvent.click(kachel(/^Schichtplan einlesen/));
    expect(await screen.findByRole('dialog', { name: 'Schichtplan einlesen' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht: alle Wege gesperrt, der Grund einmal darunter', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    const beginnen = kachel(/^Schicht beginnen/);
    expect(beginnen).toBeDisabled();
    expect(beginnen).toHaveAccessibleDescription(/ohne Schreibrecht in Ablösung/);
    expect(kachel(/^Schichtplan einlesen/)).toBeDisabled();
    expect(within(anfang()!).getAllByText(/ohne Schreibrecht in Ablösung/)).toHaveLength(1);
  });

  it('nur Ablösung: „Schichtplan einlesen“ nennt die Sperre des Moduls Personal', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: null as unknown as string,
      meine_rechte: ['module:abloesung:write'],
    };
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    expect(kachel(/^Schicht beginnen/)).toBeEnabled();
    const einlesen = kachel(/^Schichtplan einlesen/);
    expect(einlesen).toBeDisabled();
    expect(einlesen).toHaveAccessibleDescription(/ohne Schreibrecht in Personal/);
  });

  it('ohne Modul Personal fehlt das Einlesen, ohne Modul Einheiten „Schicht beginnen“', async () => {
    freigaben.wert = freigabenFixture({ personal: { zugriff: false } });
    const { unmount } = renderPage();
    await screen.findByText('Keine laufenden Schichten');
    expect(kachel(/^Schicht beginnen/)).toBeInTheDocument();
    expect(within(anfang()!).queryByRole('button', { name: /^Schichtplan einlesen/ })).toBeNull();
    unmount();

    freigaben.wert = freigabenFixture({ einheiten: { zugriff: false } });
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await waitFor(() =>
      expect(within(anfang()!).queryByRole('button', { name: /^Schicht beginnen/ })).toBeNull(),
    );
    expect(kachel(/^Schichtplan einlesen/)).toBeInTheDocument();
  });

  it('ohne Einheit im Einsatz fehlt „Schicht beginnen“, das Einlesen bleibt', async () => {
    listeEinheitenPerioden.mockResolvedValue([]);
    renderPage();
    await screen.findByText('Keine laufenden Schichten');
    await waitFor(() =>
      expect(within(anfang()!).queryByRole('button', { name: /^Schicht beginnen/ })).toBeNull(),
    );
    expect(kachel(/^Schichtplan einlesen/)).toBeEnabled();
  });

  it('mit laufender Schicht keine Startfläche', async () => {
    laufendLiefert([schicht({ id: 1 })]);
    renderPage();
    await screen.findByRole('article', { name: /Florian 1/ });
    expect(anfang()).toBeNull();
  });
});

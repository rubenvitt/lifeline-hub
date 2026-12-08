import { modulName } from '../einsatz/modulRegistry';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { mitProzessZone } from '../test/prozessZone';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { setzeViewportBreite } from '../test/viewport';
import KraefteuebersichtPage, { meldebildMeta } from './KraefteuebersichtPage';
import { Routes, Route, useLocation } from 'react-router';
import { einsatzKeys } from '../api/queryKeys';
import { HERVORGEHOBEN } from '../components/Datensicht';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { freigabenFixture } from '../test/fixtures';
import { listeEinheiten, setzeEinheitStatus } from '../api/einheiten';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../api/einsatzPersonal';
import {
  listeEinsatzFahrzeuge,
  listEntlasseneFahrzeuge,
  updateDisposition,
} from '../api/einsatzFahrzeuge';
import {
  listEinsatzMaterial,
  listEntlassenesMaterial,
  nimmMaterialStatuswechselZurueck,
  setzeMaterialStatus,
} from '../api/einsatzMaterial';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeOffeneAuftraege } from '../api/auftraege';
import { ApiError } from '../api/client';
import { listeFahrzeugStatus } from '../api/fahrzeugStatus';
import { holeRueckmeldungen } from '../api/meldungen';
import {
  ladeZeitachseGrenzwerte,
  listeEinheitenPerioden,
  listePersonalPerioden,
} from '../api/kraefteZeitachse';
import { listeAbloesungen } from '../api/abloesungen';
import type { Abloesung } from '../api/types';
import { listeNachforderungen } from '../api/nachforderungen';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { legeLageberichtAn, aktualisiereLagebericht } from '../api/lageberichte';
import type {
  Auftrag,
  EinsatzAnzeige,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  FahrzeugStatus,
  LetzteRueckmeldung,
  Nachforderung,
  Rueckmeldungen,
} from '../api/types';
import { fahrzeugePfad } from '../routing/deeplinks';
import { rechteFuer } from '../test/rechte';

dayjs.extend(utc);

vi.mock('../api/einsaetze', () => ({ ladeEinsatz: vi.fn(), ladeModulFreigaben: vi.fn() }));
vi.mock('../api/einheiten', () => ({ listeEinheiten: vi.fn(), setzeEinheitStatus: vi.fn() }));
vi.mock('../api/einsatzPersonal', () => ({
  listeEinsatzPersonal: vi.fn(),
  listEntlassenesPersonal: vi.fn(),
}));
vi.mock('../api/einsatzFahrzeuge', () => ({
  listeEinsatzFahrzeuge: vi.fn(),
  listEntlasseneFahrzeuge: vi.fn(),
  updateDisposition: vi.fn(),
  nimmStatuswechselZurueck: vi.fn(),
}));
vi.mock('../api/einsatzMaterial', () => ({
  listEinsatzMaterial: vi.fn(),
  listEntlassenesMaterial: vi.fn(),
  setzeMaterialStatus: vi.fn(),
  nimmMaterialStatuswechselZurueck: vi.fn(),
}));
vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn() }));
vi.mock('../api/auftraege', () => ({ listeOffeneAuftraege: vi.fn() }));
vi.mock('../api/fahrzeugStatus', () => ({ listeFahrzeugStatus: vi.fn() }));
vi.mock('../api/meldungen', () => ({ holeRueckmeldungen: vi.fn() }));
vi.mock('../api/kraefteZeitachse', () => ({
  listeEinheitenPerioden: vi.fn(),
  listePersonalPerioden: vi.fn(),
  ladeZeitachseGrenzwerte: vi.fn(),
}));
vi.mock('../api/nachforderungen', () => ({ listeNachforderungen: vi.fn() }));
vi.mock('../api/abloesungen', () => ({ listeAbloesungen: vi.fn() }));
vi.mock('../api/lageberichte', () => ({
  legeLageberichtAn: vi.fn(() => Promise.resolve({ id: 99 })),
  aktualisiereLagebericht: vi.fn(() => Promise.resolve({})),
}));
const { navigiere } = vi.hoisted(() => ({ navigiere: vi.fn() }));
vi.mock('react-router', async (orig) => ({ ...(await orig()), useNavigate: () => navigiere }));

// Nur die in der Seite genutzten Felder; Rest via Cast.
const EINSATZ = {
  id: 1,
  bezeichnung: 'Testeinsatz',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

const PERSON_P1 = {
  id: 1,
  einsatz_id: 1,
  personal_id: null,
  einheit_id: null,
  fahrzeug_id: null,
  ist_adhoc: false,
  ist_demo: false,
  name: 'P1',
  funktion: null,
  traegerorganisation: null,
  staerke_position: 'mannschaft' as const,
  status_id: null,
  status_label: null,
  status_kategorie: 'gebunden' as const,
  status_farbe: null,
  bemerkung: null,
  disponiert_at: '2024-01-01T00:00:00',
  disponiert_von: null,
};

const ABSCHNITT_A1 = {
  id: 10,
  einsatz_id: 1,
  ueber_abschnitt_id: null,
  name: 'Abschnitt Nord',
  leiter_id: null,
  leiter_name: null,
  bemerkung: null,
  sortier: 1,
  flaeche_geojson: null,
  tz_fachaufgabe: null,
  tz_organisation: null,
  sprechgruppe_tmo: null,
  sprechgruppe_dmo: null,
  verbindungen: [],
  sprechgruppen: [],
};

const EINHEIT_E10 = {
  id: 20,
  einsatz_id: 1,
  quali_soll_eigen: false,
  abschnitt_id: 10,
  abschnitt_name: 'Abschnitt Nord',
  ueber_einheit_id: null,
  typ_id: null,
  typ_label: null,
  name: '1. Zug',
  fuehrer_id: null,
  fuehrer_name: null,
  bemerkung: null,
  sortier: 1,
  soll: null,
  ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
  ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
  personal_mitglieder: [],
  fahrzeug_mitglieder: [],
  material_mitglieder: [],
  lat: null,
  lon: null,
  tz_fachaufgabe: null,
  tz_organisation: null,
  aktueller_br_id: null,
  sprechgruppen: [],
  verbindungen: [],
  status: { quelle: 'ohne' as const, verteilung: [] },
  unangemeldet: false,
};

const FAHRZEUG_F1 = {
  id: 30,
  einsatz_id: 1,
  ortung_gekoppelt: false,
  fahrzeug_id: null,
  einheit_id: 20,
  ist_adhoc: false,
  ist_demo: false,
  funkrufname: 'FW 1/44-1',
  kennzeichen: null,
  fahrzeugtyp: 'HLF 20',
  opta: null,
  traegerorganisation: null,
  status_id: null,
  status_label: null,
  status_kategorie: 'verfuegbar' as const,
  status_farbe: null,
  bemerkung: null,
  disponiert_at: '2024-01-01T00:00:00',
  disponiert_von: null,
  lat: null,
  lon: null,
  tz_fachaufgabe: null,
  tz_organisation: null,
  aktueller_br_id: null,
  soll_besatzung: null,
};

/** Katalog wie im Seed (`migrations/0008`): das Label trägt die FMS-Ziffer selbst. */
const KATALOG = [
  { id: 102, label: '2 – Frei auf Wache', kategorie: 'verfuegbar', fms_anker: 2, sortier: 20 },
  { id: 104, label: '4 – Am Einsatzort', kategorie: 'gebunden', fms_anker: 4, sortier: 40 },
  {
    id: 106,
    label: '6 – Nicht einsatzbereit',
    kategorie: 'nicht_verfuegbar',
    fms_anker: 6,
    sortier: 60,
  },
] as FahrzeugStatus[];

const AUFTRAG_A3 = {
  id: 3,
  lfd_nr: 3,
  auftrag_text: 'Deichsicherung km 3,8 – 4,6',
  bearbeitungsstatus: 'offen',
  erteilt_at: '2026-09-21T08:00:00',
  ist_ueberfaellig: false,
  empfaenger: [{ id: 31, einheit_id: 20 }],
} as unknown as Auftrag;

const KEINE_RUECKMELDUNGEN: Rueckmeldungen = {
  frist_min: 60,
  seit_eintreffen: [],
  einheiten: [],
  abschnitte: [],
};

/** Wire-Format der Rückmeldungs-Zeitstempel: UTC ohne Zonenkennung. */
const wire = (d: dayjs.Dayjs) => d.utc().format('YYYY-MM-DD HH:mm:ss');

/** Rückmeldung einer Einheit, relativ zu JETZT — sonst hinge das Urteil am Testdatum. */
function rueckmeldungVon(bezugId: number, faelligInMin: number): LetzteRueckmeldung {
  const ereignis = dayjs().subtract(10, 'minute');
  return {
    bezug_id: bezugId,
    meldung_id: 500 + bezugId,
    lfd_nr: 7,
    ereigniszeit: wire(ereignis),
    inhalt: 'Lage unverändert',
    meldeweg: 'funk',
    faellig_at: wire(dayjs().add(faelligInMin, 'minute')),
  };
}

let drucke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  drucke = vi.fn();
  navigiere.mockReset();
  vi.stubGlobal('print', drucke);
  vi.mocked(ladeEinsatz).mockResolvedValue(EINSATZ);
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  vi.mocked(listeEinheiten).mockResolvedValue([]);
  vi.mocked(listeEinsatzPersonal).mockResolvedValue([]);
  vi.mocked(listEntlassenesPersonal).mockResolvedValue([]);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([]);
  vi.mocked(listEntlasseneFahrzeuge).mockResolvedValue([]);
  vi.mocked(listEinsatzMaterial).mockResolvedValue([]);
  vi.mocked(listEntlassenesMaterial).mockResolvedValue([]);
  vi.mocked(listeAbschnitte).mockResolvedValue([]);
  vi.mocked(listeOffeneAuftraege).mockResolvedValue([]);
  vi.mocked(listeFahrzeugStatus).mockResolvedValue(KATALOG);
  vi.mocked(holeRueckmeldungen).mockResolvedValue(KEINE_RUECKMELDUNGEN);
  vi.mocked(listeEinheitenPerioden).mockResolvedValue([]);
  vi.mocked(listePersonalPerioden).mockResolvedValue([]);
  vi.mocked(ladeZeitachseGrenzwerte).mockResolvedValue({
    max_dienst_minuten: 720,
    min_ruhe_minuten: 480,
    max_dienst_eigen: false,
    min_ruhe_eigen: false,
  });
  vi.mocked(listeNachforderungen).mockResolvedValue([]);
});

/**
 * Über `renderMitProviders`: ohne `ConfigProvider` fiele `theme.useToken()` auf antd-Vorgaben, und
 * Aussagen über Zweig oder Dichte von `Datensicht` wären unerreichbar.
 */
function setup() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
    </Routes>,
    { route: '/einsaetze/1/kraefteuebersicht' },
  );
}

/** Der Einheitenstatus, wie ihn der Server aus einem Fahrzeug in S4 ableitet. */
const STATUS_S4 = {
  quelle: 'fahrzeuge' as const,
  status: {
    status_id: 104,
    label: '4 – Am Einsatzort',
    kategorie: 'gebunden' as const,
    fms_anker: 4,
    sortier: 40,
  },
  kategorie: 'gebunden' as const,
  seit: '2026-09-21 07:12:00',
  verteilung: [],
};

/** Abschnitt → Einheit (20) → Fahrzeug (30, S4 „Am Einsatzort"). */
function mitEinheit() {
  vi.mocked(listeAbschnitte).mockResolvedValue([ABSCHNITT_A1]);
  vi.mocked(listeEinheiten).mockResolvedValue([
    {
      ...EINHEIT_E10,
      status: STATUS_S4,
      fahrzeug_mitglieder: [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
    },
  ]);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
    { ...FAHRZEUG_F1, status_id: 104, status_kategorie: 'gebunden' },
  ]);
}

/** Der Seitenkopf — das Meta steht zusätzlich im (am Schirm verborgenen) Druckkopf. */
async function seitenkopf() {
  return within(
    await waitFor(() => {
      // Das Gerippe des Erstaufrufs trägt denselben Kopf (LLH-1830); gemeint ist der der Seite.
      expect(document.querySelector('[data-testid="modul-gerippe"]')).toBeNull();
      const k = document.querySelector('[data-lfh="seitenkopf"]') as HTMLElement | null;
      expect(k).not.toBeNull();
      return k!;
    }),
  );
}

// ── Hilfen: Liste, Meldeblatt, Seitenblick, Kennzahlen ─────────────────────────

/** Die Einheitenliste am Schirm. */
const liste = () => document.querySelector<HTMLElement>('[data-lfh="kraefte-liste"]');
/** Das Meldeblatt — der Baum, nur auf Papier sichtbar, aber immer im DOM (D9). */
const blatt = () => document.querySelector<HTMLElement>('[data-lfh="meldeblatt-druck"]');
const listenZeile = (schluessel: string) =>
  liste()?.querySelector<HTMLElement>(`[data-row-key="${schluessel}"]`) ?? null;
/** Wartet, bis die Liste steht (Tabelle oder Karten). */
async function warteAufListe(): Promise<HTMLElement> {
  return waitFor(() => {
    const l = liste();
    expect(l, 'Liste fehlt').not.toBeNull();
    return l!;
  });
}
const blattZeile = (schluessel: string) =>
  blatt()?.querySelector<HTMLElement>(`[data-row-key="${schluessel}"]`) ?? null;

/** Wartet, bis die Liste die Zeile trägt, und gibt sie zurück. */
async function warteAufZeile(schluessel: string): Promise<HTMLElement> {
  return waitFor(() => {
    const z = listenZeile(schluessel);
    expect(z, `Listenzeile ${schluessel} fehlt`).not.toBeNull();
    return z!;
  });
}

/** Der Seitenblick (Drawer) einer Einheit; antd hängt ihn an `body`. */
const seitenblick = () => document.querySelector<HTMLElement>('[data-lfh="einheit-seitenblick"]');
async function warteAufSeitenblick(): Promise<HTMLElement> {
  return waitFor(() => {
    const s = seitenblick();
    expect(s, 'Seitenblick nicht offen').not.toBeNull();
    return s!;
  });
}
const seitenblickTitel = () =>
  document.querySelector('.ant-drawer-open .ant-drawer-title')?.textContent ?? null;
const blickMittel = (schluessel: string) =>
  seitenblick()?.querySelector<HTMLElement>(
    `[data-lfh="seitenblick-mittel"][data-key="${schluessel}"]`,
  ) ?? null;

/** Öffnet den Seitenblick über einen Klick in die Zeile (der Name ist dafür ein Knopf, LLH-2249). */
async function oeffneZeile(schluessel: string) {
  const z = await warteAufZeile(schluessel);
  fireEvent.click(z.querySelector('[data-lfh="einheit-fahrzeuge"], td:last-child')!);
  return warteAufSeitenblick();
}

/** Eine Kennzahl der Kennzahlenzeile nach ihrem Titel. */
async function kennzahl(titel: string): Promise<HTMLElement> {
  return waitFor(() => {
    const band = document.querySelector<HTMLElement>('[data-lfh="kraefte-kennzahlen"]');
    expect(band, 'Kennzahlenzeile fehlt').not.toBeNull();
    const k = within(band!)
      .queryAllByText(titel)
      .map((el) => el.closest<HTMLElement>('[data-lfh="kennzahl"]'))
      .find(Boolean);
    expect(k, `Kennzahl ${titel} fehlt`).toBeTruthy();
    return k!;
  });
}
const wert = (k: HTMLElement) => k.querySelector('[data-lfh="kennzahl-wert"]');

/** Die Kennzahl „Zulauf“ — `null`, solange sie fehlt. */
const zulaufKennzahl = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-lfh="kraefte-kennzahlen"] [data-lfh="kennzahl"]',
    ),
  ].find((k) => k.textContent?.startsWith('Zulauf')) ?? null;

const werkzeuge = () => document.querySelector<HTMLElement>('[data-lfh="meldebild-werkzeuge"]')!;

/** „In Lagebericht übernehmen“, sobald alle Listen geladen sind (LLH-1462). */
async function uebernahmeBereit() {
  const btn = await screen.findByRole('button', { name: /In Lagebericht übernehmen/i });
  await waitFor(() => expect(btn).toBeEnabled());
  return btn;
}

/** Der Abschnitt-Filter in der Werkzeugzeile. */
async function waehleAbschnitt(name: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Abschnitt filtern' }));
  fireEvent.click(await screen.findByTitle(name));
}

/** Der gemeinsame Druckkopf. */
async function druckkopf(): Promise<HTMLElement> {
  await warteAufZeile('eh-20');
  const kopf = document.querySelector<HTMLElement>('[data-lfh="druckkopf"]');
  expect(kopf, 'kein Druckkopf').not.toBeNull();
  return kopf!;
}

/**
 * Zug (20) mit Untergruppe (21, ohne eigenen Abschnitt); am Zug das HLF (30, Soll 1/1/7) mit dem
 * Zugführer darauf, in der Gruppe eine Person ohne Fahrzeug.
 */
function mitBaum() {
  vi.mocked(listeAbschnitte).mockResolvedValue([ABSCHNITT_A1]);
  vi.mocked(listeEinheiten).mockResolvedValue([
    {
      ...EINHEIT_E10,
      typ_label: 'Zug',
      fuehrer_id: 2,
      fahrzeug_mitglieder: [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
    },
    {
      ...EINHEIT_E10,
      id: 21,
      name: '1. Gruppe',
      typ_label: 'Gruppe',
      abschnitt_id: null,
      abschnitt_name: null,
      ueber_einheit_id: 20,
    },
  ]);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
    { ...FAHRZEUG_F1, soll_besatzung: { fuehrer: 1, unterfuehrer: 1, mannschaft: 7 } },
  ]);
  vi.mocked(listeEinsatzPersonal).mockResolvedValue([
    {
      ...PERSON_P1,
      id: 2,
      name: 'Meier',
      einheit_id: 20,
      fahrzeug_id: 30,
      staerke_position: 'fuehrer',
      status_kategorie: 'gebunden',
    },
    { ...PERSON_P1, id: 3, name: 'Schulz', einheit_id: 21 },
  ]);
}

describe('KraefteuebersichtPage — Seitenkopf', () => {
  it('trägt den Titel „Kräfteübersicht"; die Zahlen stehen in der Kennzahlenzeile, nicht im Kopf', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    expect(await screen.findByRole('heading', { name: 'Kräfteübersicht' })).toBeInTheDocument();
    await waitFor(async () => expect(wert(await kennzahl('Einheiten'))).toHaveTextContent(/^1$/));
    // Die Kopf-Meta entfällt (D2): die Kennzahlen ersetzen sie.
    expect((await seitenkopf()).queryByText(/Einheit · Stärke/)).toBeNull();
  });

  it('„Einheit" ist die eine Primäraktion und führt auf die Einheiten-Seite', async () => {
    setup();
    const kopf = await waitFor(() => {
      const k = document.querySelector('[data-lfh="seitenkopf-aktionen"]') as HTMLElement;
      expect(k).not.toBeNull();
      return k;
    });
    const knopf = within(kopf).getByRole('button', { name: /Einheit/ });
    expect(kopf.querySelectorAll('.ant-btn-primary')).toHaveLength(1);
    expect(knopf).toHaveClass('ant-btn-primary');
    // Kein erklärender Tooltip (LFH-1078); ein `title` nur als Sperrgrund.
    expect(knopf).not.toHaveAttribute('title');
    fireEvent.click(knopf);
    expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einheiten');
    // Der Abschnitt-Filter steht in der Werkzeugzeile, nicht im Kopf (D1).
    expect(within(kopf).queryByRole('combobox', { name: 'Abschnitt filtern' })).toBeNull();
    expect(
      within(werkzeuge()).getByRole('combobox', { name: 'Abschnitt filtern' }),
    ).toBeInTheDocument();
  });

  it('ohne Schreibrecht KEIN „Einheit"-Knopf und keine Lagebericht-Übernahme', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    await screen.findByRole('button', { name: /Drucken/i });
    expect(screen.queryByRole('button', { name: /^Einheit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/i })).toBeNull();
  });
});

describe('KraefteuebersichtPage — Erstaufruf (LLH-1830)', () => {
  it('zeigt, solange der Einsatz lädt, schon den Seitenkopf mit Modulnamen', async () => {
    vi.mocked(ladeEinsatz).mockReturnValue(new Promise(() => {}));
    setup();
    const gerippe = await screen.findByTestId('modul-gerippe');
    expect(
      within(gerippe).getByRole('heading', { level: 1, name: modulName('kraefteuebersicht') }),
    ).toBeInTheDocument();
  });
});

describe('meldebildMeta', () => {
  it('nennt ungefiltert Einheitenzahl und Gesamtstärke', () => {
    expect(
      meldebildMeta({
        einheiten: 7,
        einheitenGesamt: 7,
        staerke: '2/3/10//15',
        staerkeGesamt: '2/3/10//15',
        gefiltert: false,
      }),
    ).toBe('7 Einheiten · Stärke 2/3/10//15');
  });

  it('nennt gefiltert den Ausschnitt UND den Bezugswert (H3)', () => {
    expect(
      meldebildMeta({
        einheiten: 3,
        einheitenGesamt: 7,
        staerke: '1/0/5//6',
        staerkeGesamt: '2/3/10//15',
        gefiltert: true,
      }),
    ).toBe('3 von 7 Einheiten · Stärke 1/0/5//6 von 2/3/10//15');
  });

  it('nennt ohne Freigabe Einheiten keine Einheitenzahl (LLH-1462)', () => {
    expect(
      meldebildMeta({
        einheiten: 0,
        einheitenGesamt: 0,
        staerke: '0/0/1//1',
        staerkeGesamt: '0/0/1//1',
        gefiltert: false,
        einheitenUnbekannt: true,
      }),
    ).toBe('Stärke 0/0/1//1');
  });
});

describe('KraefteuebersichtPage — Kennzahlen (LLH-2241 D2)', () => {
  it('Einheiten, Kräfte und Fahrzeuge mit Zahl und Notiz', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    const e = await kennzahl('Einheiten');
    await waitFor(() => expect(wert(e)).toHaveTextContent(/^1$/));
    // Der Zug fährt gebunden und hat keinen Auftrag.
    expect(e).toHaveTextContent('0 frei · 1 ohne Auftrag');
    const k = await kennzahl('Kräfte');
    expect(wert(k)).toHaveTextContent(/^1$/);
    expect(k).toHaveTextContent('0/0/1//1');
    const f = await kennzahl('Fahrzeuge');
    expect(wert(f)).toHaveTextContent(/^1$/);
    expect(f).toHaveTextContent('1 gebunden');
    expect(f.querySelector('[data-lfh="kennzahl-punkt"]')).toBeNull();
  });

  it('ein nicht einsatzbereites Fahrzeug trägt den Alarmpunkt und steht in der Notiz', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      { ...FAHRZEUG_F1, status_id: 106, status_kategorie: 'nicht_verfuegbar' },
    ]);
    setup();
    const f = await kennzahl('Fahrzeuge');
    await waitFor(() => expect(f).toHaveTextContent('1 nicht einsatzbereit'));
    expect(f.querySelector('[data-lfh="kennzahl-punkt"]')).not.toBeNull();
  });

  describe('Ausweg der Teilzahlen (LLH-2431, „Ein Hinweis trägt seinen Ausweg“)', () => {
    const ausfall = () =>
      vi
        .mocked(listeEinsatzFahrzeuge)
        .mockResolvedValue([
          { ...FAHRZEUG_F1, status_id: 106, status_kategorie: 'nicht_verfuegbar' },
        ]);

    it('„ohne Auftrag“ stellt die Sicht „Ohne Auftrag“', async () => {
      mitEinheit();
      setupMitSprung('');
      const link = await screen.findByRole('link', {
        name: /1 ohne Auftrag: ohne Auftrag zeigen$/,
      });
      expect(link).toHaveAttribute('href', '/einsaetze/1/kraefteuebersicht?sicht=ohne-auftrag');
      fireEvent.click(link);
      await waitFor(() =>
        expect(screen.getByRole('radio', { name: 'Ohne Auftrag' })).toBeChecked(),
      );
    });

    it('„nicht einsatzbereit“ führt auf die Fahrzeugliste mit dem Statusfilter', async () => {
      mitEinheit();
      ausfall();
      setupMitSprung('');
      const link = await screen.findByRole('link', { name: /nicht einsatzbereite zeigen$/ });
      expect(link).toHaveAttribute(
        'href',
        fahrzeugePfad(1, { nur: { status: 'nicht_verfuegbar' } }),
      );
    });

    it('unter einem Abschnittsfilter nehmen beide Sprünge ihn mit: dieselbe Menge wie die Zahl', async () => {
      mitEinheit();
      ausfall();
      setupMitSprung(`?filter_abschnitt=${ABSCHNITT_A1.id}`);
      expect(await screen.findByRole('link', { name: /ohne Auftrag zeigen$/ })).toHaveAttribute(
        'href',
        `/einsaetze/1/kraefteuebersicht?filter_abschnitt=${ABSCHNITT_A1.id}&sicht=ohne-auftrag`,
      );
      expect(
        await screen.findByRole('link', { name: /nicht einsatzbereite zeigen$/ }),
      ).toHaveAttribute(
        'href',
        fahrzeugePfad(1, { nur: { status: 'nicht_verfuegbar', abschnitt: 'Abschnitt Nord' } }),
      );
    });

    it('der Abschnittsfilter zählt Unterabschnitte mit (LLH-2430), also nennt der Sprung auch sie', async () => {
      // Die Fahrzeugliste filtert nach dem Namen des wirksamen Abschnitts; nur mit dem Namen des
      // Oberabschnitts fehlte dort das Fahrzeug, das die Kennzahl hier mitzählt.
      mitEinheit();
      ausfall();
      const unter = {
        ...ABSCHNITT_A1,
        id: 77,
        name: 'UHS Nord',
        ueber_abschnitt_id: ABSCHNITT_A1.id,
      };
      vi.mocked(listeAbschnitte).mockResolvedValue([ABSCHNITT_A1, unter]);
      vi.mocked(listeEinheiten).mockResolvedValue([
        {
          ...EINHEIT_E10,
          status: STATUS_S4,
          abschnitt_id: unter.id,
          abschnitt_name: unter.name,
          fahrzeug_mitglieder: [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
        },
      ]);
      setupMitSprung(`?filter_abschnitt=${ABSCHNITT_A1.id}`);
      expect(
        await screen.findByRole('link', {
          name: /1 nicht einsatzbereit: nicht einsatzbereite zeigen$/,
        }),
      ).toHaveAttribute(
        'href',
        fahrzeugePfad(1, {
          nur: { status: 'nicht_verfuegbar', abschnitt: ['Abschnitt Nord', 'UHS Nord'] },
        }),
      );
    });
  });

  it('meldet einen gescheiterten Abruf als „Stand unbekannt", nicht als Null, mit Neuladen', async () => {
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new Error('kaputt'));
    setup();
    const f = await kennzahl('Fahrzeuge');
    await waitFor(() => expect(f).toHaveTextContent(/Stand unbekannt/));
    expect(wert(f)).not.toHaveTextContent(/\b0\b/);
    expect(
      within(document.querySelector<HTMLElement>('[data-lfh="kraefte-kennzahlen"]')!).getByRole(
        'button',
        { name: 'Erneut abrufen' },
      ),
    ).toBeInTheDocument();
  });

  it('folgt Abschnitt und Träger, nicht der Sicht: sie sagen, was es gibt', async () => {
    mitBaum();
    setup();
    const e = await kennzahl('Einheiten');
    await waitFor(() => expect(wert(e)).toHaveTextContent(/^2$/));
    fireEvent.click(await screen.findByRole('radio', { name: 'Frei' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Frei' })).toBeChecked());
    expect(wert(await kennzahl('Einheiten'))).toHaveTextContent(/^2$/);
  });
});

/** Eine Nachforderung, wie die Liste sie liefert; nur die Felder, die der Zulauf liest, zählen. */
function nachforderung(teil: Partial<Nachforderung>): Nachforderung {
  return {
    id: 1,
    einsatz_id: 1,
    art: 'RTW',
    anzahl: 2,
    adressat_kategorie: 'leitstelle',
    adressat_bezeichnung: null,
    begruendung: null,
    prioritaet: 'normal',
    status: 'zugesagt',
    zugesagt_at: null,
    unterwegs_at: null,
    eingetroffen_at: null,
    abgelehnt_at: null,
    abgelehnt_grund: null,
    angefordert_at: '2026-06-12 12:00:00',
    etb_nachforderung_id: null,
    erstellt_von_id: 1,
    erstellt_at: '2026-06-12 12:00:00',
    erstellt_von_name: null,
    ist_offen: true,
    material_ids: [],
    zusage_rufnamen: [],
    einheit_ids: [],
    ...teil,
  } as Nachforderung;
}

describe('KraefteuebersichtPage — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('Kaltstart ohne Netz: Liste „nicht abrufbar“ und Kennzahlen „Stand unbekannt“, keine Nullen', async () => {
    setzeOnline(false);
    // Einsatz und Freigaben kommen beim Kaltstart aus dem vorgehaltenen Lagebild, die Listen nicht.
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.einsatz(1), EINSATZ);
    client.setQueryData(einsatzKeys.modulFreigaben(1), freigabenFixture());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
      </Routes>,
      { route: '/einsaetze/1/kraefteuebersicht', client },
    );
    expect(
      await within(await warteAufListe()).findByText('Daten nicht abrufbar'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte im Einsatz/)).toBeNull();
    for (const titel of ['Einheiten', 'Kräfte', 'Fahrzeuge']) {
      const k = await kennzahl(titel);
      expect(k).toHaveTextContent(/Stand unbekannt/);
      expect(wert(k)).not.toHaveTextContent(/\b0\b/);
    }
    expect(listeEinheiten).not.toHaveBeenCalled();
  });
});

describe('KraefteuebersichtPage — Zulauf aus Nachforderungen (LLH-1384)', () => {
  /** Eintreffen in 90 Minuten: nicht überfällig, taktisch heute `hhmm`, sonst `ddhhmm` (LLH-1053). */
  const eintreffen = () => wire(dayjs().add(90, 'minute'));

  it('2× RTW zugesagt mit Eintreffen → „+2“ mit „2 RTW, Eintreffen …“, nicht in der Stärke', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({ eintreffen_erwartet_at: eintreffen() }),
      nachforderung({ id: 2, art: 'KTW', status: 'eingetroffen', ist_offen: false }),
    ]);
    setup();
    const k = await waitFor(() => {
      const z = zulaufKennzahl();
      expect(z).not.toBeNull();
      return z!;
    });
    expect(wert(k)).toHaveTextContent(/^\+2$/);
    expect(k).toHaveTextContent(/RTW, Eintreffen (\d{2})?\d{4}$/);
    // Eingetroffenes zählt nicht zum Zulauf.
    expect(k).not.toHaveTextContent('KTW');
    // Der Zulauf rollt zum Block „Erwartet“ auf derselben Seite (LLH-2295 D5).
    expect(k).toHaveAttribute('href', '/einsaetze/1/kraefteuebersicht?erwartet=1');
    // Die Stärke bleibt die der Kräfte im Einsatz (D3).
    expect(await kennzahl('Kräfte')).toHaveTextContent('0/0/1//1');
  });

  it('ohne Freigabe Nachforderungen: kein Abruf, keine Kennzahl (D7)', async () => {
    mitEinheit();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ nachforderungen: { zugriff: false } }),
    );
    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({ eintreffen_erwartet_at: eintreffen() }),
    ]);
    setup();
    await kennzahl('Einheiten');
    await waitFor(() => expect(ladeModulFreigaben).toHaveBeenCalled());
    expect(listeNachforderungen).not.toHaveBeenCalled();
    expect(zulaufKennzahl()).toBeNull();
  });

  it('bei gesetztem Filter entfällt der Zulauf (D8)', async () => {
    mitEinheit();
    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({ eintreffen_erwartet_at: eintreffen() }),
    ]);
    setup();
    await waitFor(() => expect(zulaufKennzahl()).not.toBeNull());
    fireEvent.change(screen.getByPlaceholderText('Suche...'), { target: { value: 'xyz' } });
    await waitFor(() => expect(zulaufKennzahl()).toBeNull());
  });

  it('ein gescheiterter Abruf (etwa 403) nimmt nur die Kennzahl, nicht die Zeile', async () => {
    mitEinheit();
    vi.mocked(listeNachforderungen).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await kennzahl('Einheiten');
    await waitFor(() => expect(listeNachforderungen).toHaveBeenCalled());
    expect(zulaufKennzahl()).toBeNull();
  });
});

describe('KraefteuebersichtPage — Block „Erwartet“ (LLH-2295)', () => {
  const block = () => document.querySelector<HTMLElement>('[data-lfh="kraefte-erwartet"]');

  /** Was die Seite zählt und listet, sobald die Zeile der Einheit steht. */
  async function stand() {
    await warteAufZeile('eh-20');
    const texte: Record<string, string> = {};
    for (const titel of ['Einheiten', 'Kräfte', 'Fahrzeuge']) {
      texte[titel] = wert(await kennzahl(titel))?.textContent ?? '';
    }
    return { texte, liste: liste()!.textContent };
  }

  it('zeigt Zugesagtes unter der Liste; Kennzahlen und Zeilen bleiben gleich (D1, D7)', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    vi.mocked(listeNachforderungen).mockResolvedValue([]);
    const ohne = setup();
    const vorher = await stand();
    expect(block()).toBeNull();
    ohne.unmount();

    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({ zusage_rufnamen: ['83-1', '83-2'], status: 'unterwegs' }),
    ]);
    setup();
    await waitFor(() => expect(block()).not.toBeNull());
    expect(within(block()!).getByRole('list', { name: 'Erwartet' })).toHaveTextContent('2× RTW');
    expect(await stand()).toEqual(vorher);
  });

  it('nur Angefordertes: kein Block, die Kachel führt weiter aufs Board (D5)', async () => {
    mitEinheit();
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({ status: 'angefordert' })]);
    setup();
    const k = await waitFor(() => {
      const z = zulaufKennzahl();
      expect(z).not.toBeNull();
      return z!;
    });
    expect(k).toHaveAttribute('href', '/einsaetze/1/nachforderungen');
    expect(block()).toBeNull();
  });

  it('bei gesetztem Filter entfällt der Block wie der Zulauf', async () => {
    mitEinheit();
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({})]);
    setup();
    await waitFor(() => expect(block()).not.toBeNull());
    fireEvent.change(screen.getByPlaceholderText('Suche...'), { target: { value: 'xyz' } });
    await waitFor(() => expect(block()).toBeNull());
  });
});

describe('KraefteuebersichtPage — Braucht Aufmerksamkeit (LLH-2241 D3)', () => {
  const paneel = () => document.querySelector<HTMLElement>('[data-lfh="kraefte-aufmerksamkeit"]');
  const eintraege = () =>
    [...(paneel()?.querySelectorAll<HTMLElement>('[data-lfh="aufmerksamkeit-eintrag"]') ?? [])].map(
      (e) => [e.textContent, e.getAttribute('data-ton')],
    );

  it('nennt je Einheit und Grund einen Eintrag; ein Klick öffnet den Seitenblick am Mittel', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      { ...FAHRZEUG_F1, status_id: 106, status_kategorie: 'nicht_verfuegbar' },
    ]);
    setup();
    await waitFor(() =>
      expect(eintraege()).toEqual([
        ['1. ZugHLF 20 1/44-1 nicht einsatzbereit', 'alarm'],
        ['1. ZugKeine Rückmeldung', 'alarm'],
      ]),
    );
    fireEvent.click(paneel()!.querySelector('[data-lfh="aufmerksamkeit-eintrag"]')!);
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
    await waitFor(() => expect(blickMittel('ef-30')).toHaveClass(HERVORGEHOBEN));
  });

  it('ohne Grund steht kein Paneel da — kein „alles in Ordnung“', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, 30)],
    });
    setup();
    await waitFor(async () =>
      expect(await kennzahl('Einheiten')).toHaveTextContent(/ohne Auftrag/),
    );
    await warteAufZeile('eh-20');
    expect(paneel()).toBeNull();
  });

  it('eine überfällige Rückmeldung steht mit Dauer da', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, -1)],
    });
    setup();
    await waitFor(() =>
      expect(eintraege()).toEqual([['1. ZugRückmeldung überfällig, 1 min', 'alarm']]),
    );
  });

  it('403 auf Meldungen: kein Rückmeldungseintrag, nirgends „Keine Rückmeldung"', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(holeRueckmeldungen).toHaveBeenCalled());
    await waitFor(() =>
      expect(listenZeile('eh-20')!.querySelector('[data-lfh="einheit-rueckmeldung"]')).toBeNull(),
    );
    expect(paneel()).toBeNull();
    expect(screen.queryByText(/Keine Rückmeldung/)).toBeNull();
  });

  it('hält die Liste, wartet ein neuer Ausfall im Paneel (LLH-2246)', async () => {
    mitEinheit();
    const client = neuerQueryClient();
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
      </Routes>,
      { route: '/einsaetze/1/kraefteuebersicht', client },
    );
    await waitFor(() => expect(eintraege()).toEqual([['1. ZugKeine Rückmeldung', 'alarm']]));
    await warteAufZeile('eh-20');
    const sicht = within(liste()!).getByRole('region');
    fireEvent.pointerMove(sicht, { pointerType: 'mouse' });

    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      { ...FAHRZEUG_F1, status_id: 106, status_kategorie: 'nicht_verfuegbar' },
    ]);
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(1) }));
    await waitFor(() => expect(paneel()).toHaveTextContent('2 · 1 neu'));
    expect(eintraege(), 'der Ausfall wartet').toEqual([['1. ZugKeine Rückmeldung', 'alarm']]);

    fireEvent.pointerLeave(sicht, { pointerType: 'mouse' });
    await waitFor(() =>
      expect(eintraege()).toEqual([
        ['1. ZugHLF 20 1/44-1 nicht einsatzbereit', 'alarm'],
        ['1. ZugKeine Rückmeldung', 'alarm'],
      ]),
    );
    expect(paneel()).not.toHaveTextContent('neu');
  });
});

describe('KraefteuebersichtPage — Einheitenliste (LLH-2241 D5)', () => {
  it('eine Zeile je Einheit, Untereinheiten eingerückt; Mittel sind keine Zeilen', async () => {
    mitBaum();
    setup();
    const zug = await warteAufZeile('eh-20');
    const gruppe = await warteAufZeile('eh-21');
    expect(zug.querySelector('[data-lfh="einheit-zelle"]')).toHaveAttribute('data-tiefe', '0');
    expect(gruppe.querySelector('[data-lfh="einheit-zelle"]')).toHaveAttribute('data-tiefe', '1');
    // Typ und Abschnitt unter dem Namen.
    expect(zug).toHaveTextContent('Zug · Abschnitt Nord');
    expect(listenZeile('ef-30')).toBeNull();
    expect(listenZeile('ep-2')).toBeNull();
    // Kein Baum: nichts klappt auf, nichts ist zu.
    expect(liste()!.querySelector('[aria-expanded]')).toBeNull();
  });

  it('Lage, Fahrzeuge, Kräfte und Rückmeldung in Worten', async () => {
    mitEinheit();
    const z = await (setup(), warteAufZeile('eh-20'));
    expect(z.querySelector('[data-lfh="lagewort"]')).toHaveTextContent('Am Einsatzort');
    const chip = z.querySelector('[data-lfh="einheit-fahrzeuge"] [data-lfh="status"]');
    expect(chip).toHaveTextContent('S4');
    expect(chip).toHaveAttribute('title', 'FW 1/44-1: Am Einsatzort');
    expect(z.querySelector('[data-lfh="einheit-kraefte"]')).toHaveTextContent('0');
    await waitFor(() =>
      expect(z.querySelector('[data-lfh="einheit-rueckmeldung"]')).toHaveTextContent(
        'Keine Rückmeldung',
      ),
    );
    // Der erste Hinweis steht unter der Lage, die Zeile trägt die Kante seiner Rolle.
    expect(z.querySelector('[data-lfh="einheit-hinweis"]')).toHaveTextContent('Keine Rückmeldung');
    expect(z).toHaveClass('kraefte-kante-alarm');
  });

  it('zeigt den jüngsten offenen Auftrag der Einheit als Deeplink', async () => {
    mitEinheit();
    vi.mocked(listeOffeneAuftraege).mockResolvedValue([AUFTRAG_A3]);
    setup();
    const link = await within(await warteAufZeile('eh-20')).findByRole('link', {
      name: /Deichsicherung/,
    });
    expect(link).toHaveTextContent('Nr. 3 Deichsicherung km 3,8 – 4,6');
    expect(link).toHaveAttribute('href', '/einsaetze/1/auftraege?auftrag=3');
  });

  it('ein gescheiterter Auftragsabruf nimmt nicht die Liste, die Zelle sagt es', async () => {
    mitEinheit();
    vi.mocked(listeOffeneAuftraege).mockRejectedValue(new Error('kaputt'));
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() => expect(z).toHaveTextContent('Aufträge nicht abrufbar'));
  });

  it('eine Rolle ohne Auftragsrecht (403) sieht die Sperre, nicht die Störung', async () => {
    mitEinheit();
    vi.mocked(listeOffeneAuftraege).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() => expect(z).toHaveTextContent('Modul Aufträge gesperrt'));
    expect(z).not.toHaveTextContent('Aufträge nicht abrufbar');
  });

  // ── Rückmeldung (LFH-610) ──
  const rueck = (schluessel: string) =>
    listenZeile(schluessel)?.querySelector<HTMLElement>('[data-lfh="einheit-rueckmeldung"]') ??
    null;

  it('in der Frist: „vor n min“ neutral, keine Kante', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, 30)],
    });
    setup();
    await waitFor(() => expect(rueck('eh-20')).toHaveAttribute('data-zustand', 'aktuell'));
    expect(rueck('eh-20')!.textContent).toMatch(/^vor \d+ min$/);
    expect(listenZeile('eh-20')).not.toHaveClass('kraefte-kante-alarm');
  });

  it('überfällig: „überfällig n min“ in alarm, Kante', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, -1)],
    });
    setup();
    await waitFor(() => expect(rueck('eh-20')).toHaveAttribute('data-zustand', 'ueberfaellig'));
    expect(rueck('eh-20')!.textContent).toMatch(/^überfällig \d+ min$/);
    expect(listenZeile('eh-20')).toHaveClass('kraefte-kante-alarm');
  });

  it('ein gescheiterter Abruf sagt „nicht abrufbar", nicht „Keine Rückmeldung"', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockRejectedValue(new Error('kaputt'));
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() => expect(z).toHaveTextContent('nicht abrufbar'));
    expect(screen.queryByText(/Keine Rückmeldung/)).toBeNull();
    expect(z).not.toHaveClass('kraefte-kante-alarm');
  });

  it('solange die Rückmeldungen laden, steht nirgends „Keine Rückmeldung"', async () => {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockReturnValue(new Promise(() => {}));
    setup();
    const z = await warteAufZeile('eh-20');
    expect(z.querySelector('[data-lfh="einheit-rueckmeldung"]')).toBeNull();
    expect(screen.queryByText(/Keine Rückmeldung/)).toBeNull();
    expect(z).not.toHaveClass('kraefte-kante-alarm');
  });

  it('„Ohne Einheit" trägt keine Rückmeldung und keine Kante — keine Kraft verschwindet', async () => {
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    const z = await warteAufZeile('eh-ohne');
    await waitFor(() => expect(holeRueckmeldungen).toHaveBeenCalled());
    expect(z).toHaveTextContent('Ohne Einheit');
    expect(z.querySelector('[data-lfh="einheit-rueckmeldung"]')).toBeNull();
    expect(z).not.toHaveClass('kraefte-kante-alarm');
    // Die Person steht im Seitenblick.
    await oeffneZeile('eh-ohne');
    await waitFor(() => expect(blickMittel('ep-1')).not.toBeNull());
  });

  it('Leerzustand mit Aktion', async () => {
    setup();
    expect(
      await within(await warteAufListe()).findByRole('link', { name: 'Einheit bilden' }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten');
  });

  it('bei 390 px Karten mit „Ansehen“, das den Seitenblick öffnet', async () => {
    setzeViewportBreite(390);
    mitEinheit();
    setup();
    const ansehen = await within(await warteAufListe()).findByRole('button', {
      name: '1. Zug ansehen',
    });
    fireEvent.click(ansehen);
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
  });

  it('die Kante liegt als Regel an der ersten Zelle und an der Karte und liest die Rolle', () => {
    const hier = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(join(hier, 'kraefteuebersichtPrint.css'), 'utf-8');
    const schirm = css.slice(0, css.indexOf('@media print'));
    expect(schirm).toMatch(
      /tr\.kraefte-kante-alarm\s*>\s*td:first-child,[^{]*\.kraefte-kante-alarm\s*\{[^}]*box-shadow:\s*inset 3px 0 0 var\(--lfh-alarm\)/,
    );
    expect(schirm).toMatch(
      /tr\.kraefte-kante-achtung\s*>\s*td:first-child,[^{]*\.kraefte-kante-achtung\s*\{[^}]*box-shadow:\s*inset 3px 0 0 var\(--lfh-achtung\)/,
    );
  });
});

/**
 * Tastaturweg zum Seitenblick (LLH-2249): der Zeilenklick der `Datensicht` ist nur Komfort für Maus
 * und Tippen. Das Tastaturziel der Zeile ist der Einheitenname, ein Knopf zum Seitenblick (wie in
 * der Abschnittssicht); nach Einheiten führt „In Einheiten öffnen“ im Seitenblick.
 */
describe('KraefteuebersichtPage — Seitenblick per Tastatur (LLH-2249)', () => {
  it('der Einheitenname ist fokussierbar und öffnet mit Enter den Seitenblick', async () => {
    const user = userEvent.setup();
    mitEinheit();
    setup();
    const zeile = await warteAufZeile('eh-20');
    const name = within(zeile).getByRole('button', { name: '1. Zug' });
    expect(within(zeile).queryByRole('link', { name: '1. Zug' })).toBeNull();
    act(() => name.focus());
    expect(name).toHaveFocus();
    await user.keyboard('{Enter}');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
  });

  it('auch mit der Leertaste', async () => {
    const user = userEvent.setup();
    mitEinheit();
    setup();
    const name = within(await warteAufZeile('eh-20')).getByRole('button', { name: '1. Zug' });
    act(() => name.focus());
    await user.keyboard(' ');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
  });

  it('„Ohne Einheit“ hat denselben Weg, obwohl es keine Einheit zum Springen gibt', async () => {
    const user = userEvent.setup();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    const name = within(await warteAufZeile('eh-ohne')).getByRole('button', {
      name: 'Ohne Einheit',
    });
    act(() => name.focus());
    await user.keyboard('{Enter}');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('Ohne Einheit');
  });

  it('der Seitenblick führt nach Einheiten', async () => {
    mitEinheit();
    setup();
    fireEvent.click(within(await warteAufZeile('eh-20')).getByRole('button', { name: '1. Zug' }));
    await warteAufSeitenblick();
    expect(
      within(document.querySelector<HTMLElement>('.ant-drawer-open')!).getByRole('button', {
        name: 'In Einheiten öffnen',
      }),
    ).toBeEnabled();
  });
});

describe('KraefteuebersichtPage — Seitenblick (LLH-2241 D6)', () => {
  it('ein Klick in die Zeile öffnet die Einheit mit Fahrzeugen, Besatzung und Untereinheiten', async () => {
    mitBaum();
    setup();
    const sb = await oeffneZeile('eh-20');
    expect(seitenblickTitel()).toBe('1. Zug');
    expect(listenZeile('eh-20')).toHaveClass(HERVORGEHOBEN);
    expect(blickMittel('ef-30')).toHaveTextContent('FW 1/44-1');
    expect(blickMittel('ep-2')).toHaveTextContent('Meier');
    // Die Person der Gruppe gehört der Gruppe, nicht dem Zug.
    expect(blickMittel('ep-3')).toBeNull();
    fireEvent.click(within(sb).getByRole('button', { name: '1. Gruppe' }));
    await waitFor(() => expect(seitenblickTitel()).toBe('1. Gruppe'));
    await waitFor(() => expect(blickMittel('ep-3')).toHaveTextContent('Schulz'));
    expect(listenZeile('eh-21')).toHaveClass(HERVORGEHOBEN);
  });

  it('die Suche hebt im Seitenblick das getroffene Mittel hervor', async () => {
    mitBaum();
    setup();
    await warteAufZeile('eh-21');
    fireEvent.change(screen.getByPlaceholderText('Suche...'), { target: { value: 'schulz' } });
    await within(werkzeuge()).findByText('Suche: „schulz"');
    await oeffneZeile('eh-21');
    await waitFor(() => expect(blickMittel('ep-3')).toHaveClass(HERVORGEHOBEN));
  });

  it('die Suche zeigt nur Einheiten mit Treffer, die Obereinheit als Rahmen (D4)', async () => {
    mitBaum();
    setup();
    await warteAufZeile('eh-21');
    const suche = screen.getByPlaceholderText('Suche...');
    fireEvent.change(suche, { target: { value: 'meier' } });
    await waitFor(() => expect(listenZeile('eh-21')).toBeNull());
    expect(listenZeile('eh-20')).not.toBeNull();
    fireEvent.change(suche, { target: { value: 'schulz' } });
    await warteAufZeile('eh-21');
    expect(listenZeile('eh-20')).not.toBeNull();
    // Die getroffene Einheit zeigt ihre ganzen Fahrzeuge, nicht nur den Treffer.
    expect(listenZeile('eh-20')!.querySelector('[data-lfh="einheit-fahrzeuge"]')).not.toBeNull();
  });

  it('der Seitenblick zeigt die ganze Einheit, auch wenn die Suche nur einen Teil trifft', async () => {
    mitBaum();
    setup();
    await warteAufZeile('eh-20');
    fireEvent.change(screen.getByPlaceholderText('Suche...'), { target: { value: 'FW 1/44' } });
    await within(werkzeuge()).findByText('Suche: „FW 1/44"');
    await oeffneZeile('eh-20');
    await waitFor(() => expect(blickMittel('ef-30')).toHaveClass(HERVORGEHOBEN));
    expect(blickMittel('ep-2')).toHaveTextContent('Meier');
  });

  describe('Handstatus einer Einheit ohne Fahrzeug (LFH-609, LFH-1077)', () => {
    async function waehleS2() {
      const sb = await oeffneZeile('eh-20');
      fireEvent.click(await within(sb).findByRole('button', { name: /Fachberater/ }));
      const menue = await waitFor(() => {
        const m = document.querySelector(
          '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
        ) as HTMLElement | null;
        expect(m).not.toBeNull();
        return m!;
      });
      fireEvent.click(within(menue).getByText(/S2 · Frei auf Wache/));
      return sb;
    }

    it('mit Schreibrecht steht der Auslöser im Seitenblick und setzt den Status', async () => {
      vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEIT_E10, name: 'Fachberater' }]);
      vi.mocked(setzeEinheitStatus).mockResolvedValue({ ...EINHEIT_E10 });
      setup();
      await waehleS2();
      await waitFor(() => expect(setzeEinheitStatus).toHaveBeenCalledWith(1, 20, 102));
    });

    it('mit Fahrzeug führen die Fahrzeuge — kein Auslöser', async () => {
      mitEinheit();
      setup();
      const sb = await oeffneZeile('eh-20');
      expect(within(sb).queryByRole('button', { name: /1\. Zug/ })).toBeNull();
    });

    it('ein abgelehnter Handstatus nennt den Grund im Seitenblick, kein Toast', async () => {
      vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEIT_E10, name: 'Fachberater' }]);
      vi.mocked(setzeEinheitStatus).mockRejectedValue(
        new ApiError(422, 'Einheit führt inzwischen ein Fahrzeug'),
      );
      setup();
      const sb = await waehleS2();
      expect(await within(sb).findByText('Einheit führt inzwischen ein Fahrzeug')).toHaveAttribute(
        'data-fehler',
      );
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });
  });

  describe('Fahrzeugstatus im Seitenblick (LLH-2245)', () => {
    const ausloeser = (sb: HTMLElement) =>
      within(sb).queryByRole('button', { name: 'Status von FW 1/44-1 ändern' });

    async function waehleS2() {
      const sb = await oeffneZeile('eh-20');
      const knopf = await waitFor(() => {
        const k = ausloeser(sb);
        expect(k, 'Auslöser an der Fahrzeugzeile fehlt').not.toBeNull();
        return k!;
      });
      fireEvent.click(knopf);
      const menue = await waitFor(() => {
        const m = document.querySelector(
          '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
        ) as HTMLElement | null;
        expect(m).not.toBeNull();
        return m!;
      });
      fireEvent.click(within(menue).getByText(/S2 · Frei auf Wache/));
      return sb;
    }

    it('mit Schreibrecht setzt der Auslöser an der Fahrzeugzeile den Status', async () => {
      mitEinheit();
      vi.mocked(updateDisposition).mockResolvedValue({
        ...FAHRZEUG_F1,
        status_id: 102,
        status_kategorie: 'verfuegbar',
      });
      setup();
      const sb = await waehleS2();
      await waitFor(() =>
        expect(updateDisposition).toHaveBeenCalledWith(1, 30, { status_id: 102 }),
      );
      expect(blickMittel('ef-30')).toContainElement(ausloeser(sb));
    });

    it('ein abgelehnter Wechsel nennt den Grund unter der Fahrzeugzeile, kein Toast', async () => {
      mitEinheit();
      vi.mocked(updateDisposition).mockRejectedValue(
        new ApiError(409, 'Fahrzeug wurde inzwischen entlassen'),
      );
      setup();
      const sb = await waehleS2();
      const grund = await within(sb).findByText('Fahrzeug wurde inzwischen entlassen');
      expect(grund).toHaveAttribute('data-fehler');
      expect(blickMittel('ef-30')?.parentElement).toContainElement(grund);
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('ohne Schreibrecht steht der Status nur zum Lesen', async () => {
      mitEinheit();
      vi.mocked(ladeEinsatz).mockResolvedValue({
        ...EINSATZ,
        meine_rolle: 'beobachter',
        meine_rechte: rechteFuer('beobachter'),
      } as EinsatzAnzeige);
      setup();
      const sb = await oeffneZeile('eh-20');
      expect(blickMittel('ef-30')).toHaveTextContent('Am Einsatzort');
      expect(ausloeser(sb)).toBeNull();
    });

    it('ohne Statuskatalog kein Auslöser', async () => {
      mitEinheit();
      vi.mocked(listeFahrzeugStatus).mockRejectedValue(new ApiError(500, 'kaputt'));
      setup();
      const sb = await oeffneZeile('eh-20');
      await waitFor(() => expect(blickMittel('ef-30')).not.toBeNull());
      expect(ausloeser(sb)).toBeNull();
    });
  });
});

describe('KraefteuebersichtPage — Material im Seitenblick (LLH-2431)', () => {
  const RUCKSACK = {
    id: 40,
    einsatz_id: 1,
    einheit_id: 20,
    fahrzeug_id: null,
    bezeichnung: 'Sanitätsrucksack',
    art: 'geraet',
    menge: 1,
    ausgegeben: 0,
    status: 'desinfektion_noetig',
  } as unknown as EinsatzMaterial;
  const HINWEIS = 'Material: Sanitätsrucksack, Desinfektion nötig';
  const desinfektion = (sb: HTMLElement) =>
    within(sb).findByRole('button', { name: 'Desinfektion erfassen für Sanitätsrucksack' });

  beforeEach(() => {
    mitEinheit();
    vi.mocked(listEinsatzMaterial).mockResolvedValue([RUCKSACK]);
    vi.mocked(setzeMaterialStatus).mockReset();
  });

  it('der Hinweis trägt „Desinfektion erfassen“: ein Klick setzt den Posten einsatzbereit', async () => {
    vi.mocked(setzeMaterialStatus).mockResolvedValue({ ...RUCKSACK, status: 'einsatzbereit' });
    setup();
    const sb = await oeffneZeile('eh-20');
    expect(await within(sb).findByText(HINWEIS)).toBeInTheDocument();
    fireEvent.click(await desinfektion(sb));
    await waitFor(() => expect(setzeMaterialStatus).toHaveBeenCalledWith(1, 40, 'einsatzbereit'));
  });

  it('der Status der Materialzeile ist ihr Auslöser, wie bei den Fahrzeugen', async () => {
    vi.mocked(setzeMaterialStatus).mockResolvedValue({ ...RUCKSACK, status: 'defekt' });
    setup();
    const sb = await oeffneZeile('eh-20');
    const knopf = await within(sb).findByRole('button', {
      name: 'Status von Sanitätsrucksack ändern',
    });
    expect(blickMittel('em-40')).toContainElement(knopf);
    fireEvent.click(knopf);
    const menue = await waitFor(() => {
      const m = document.querySelector(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      ) as HTMLElement | null;
      expect(m).not.toBeNull();
      return m!;
    });
    fireEvent.click(within(menue).getByText('defekt'));
    await waitFor(() => expect(setzeMaterialStatus).toHaveBeenCalledWith(1, 40, 'defekt'));
  });

  // Der Grund steht an beiden Orten des Postens: der Knopf sitzt oben bei den Hinweisen, die
  // Zeile mit der Statuswahl bei einer langen Einheit außerhalb des Blicks.
  it('eine Ablehnung nennt den Grund am Hinweis und unter der Materialzeile, kein Toast, und holt den Stand neu', async () => {
    vi.mocked(setzeMaterialStatus).mockRejectedValue(
      new ApiError(409, 'Posten wurde inzwischen herausgenommen'),
    );
    setup();
    const sb = await oeffneZeile('eh-20');
    const knopf = await desinfektion(sb);
    const abrufeVorher = vi.mocked(listEinsatzMaterial).mock.calls.length;
    fireEvent.click(knopf);
    const gruende = await waitFor(() => {
      const g = within(sb).getAllByText('Posten wurde inzwischen herausgenommen');
      expect(g).toHaveLength(2);
      return g;
    });
    for (const grund of gruende) expect(grund).toHaveAttribute('data-fehler');
    const hinweis = within(sb).getByText(HINWEIS).closest('[data-lfh="seitenblick-hinweis"]');
    expect(hinweis).toContainElement(gruende[0]);
    expect(blickMittel('em-40')?.parentElement).toContainElement(gruende[1]);
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    await waitFor(() =>
      expect(vi.mocked(listEinsatzMaterial).mock.calls.length).toBeGreaterThan(abrufeVorher),
    );
  });

  it('nach dem Erfassen steht die Quittung mit „Rückgängig“ (kraefte/AGENTS.md, Quittung und Rücknahme)', async () => {
    const beleg = { status: 'einsatzbereit', vorher_status: 'desinfektion_noetig' };
    vi.mocked(setzeMaterialStatus).mockResolvedValue({
      ...RUCKSACK,
      status: 'einsatzbereit',
      status_ruecknahme: beleg,
    } as Awaited<ReturnType<typeof setzeMaterialStatus>>);
    vi.mocked(nimmMaterialStatuswechselZurueck).mockResolvedValue(
      RUCKSACK as Awaited<ReturnType<typeof nimmMaterialStatuswechselZurueck>>,
    );
    setup();
    const sb = await oeffneZeile('eh-20');
    fireEvent.click(await desinfektion(sb));
    expect(
      await screen.findByText(/Sanitätsrucksack: Desinfektion nötig → einsatzbereit/),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() =>
      expect(nimmMaterialStatuswechselZurueck).toHaveBeenCalledWith(1, 40, beleg),
    );
  });

  // Ein zweiter Klick, den der Riegel still verschluckte, sähe aus wie erledigt.
  it('solange ein Wechsel läuft, ist der Knopf eines zweiten Postens gesperrt', async () => {
    const DECKE = { ...RUCKSACK, id: 41, bezeichnung: 'Trage' } as EinsatzMaterial;
    vi.mocked(listEinsatzMaterial).mockResolvedValue([RUCKSACK, DECKE]);
    let loese: (m: EinsatzMaterial) => void = () => undefined;
    vi.mocked(setzeMaterialStatus).mockReturnValue(
      new Promise<EinsatzMaterial>((r) => {
        loese = r;
      }) as ReturnType<typeof setzeMaterialStatus>,
    );
    setup();
    const sb = await oeffneZeile('eh-20');
    const zweiter = await within(sb).findByRole('button', {
      name: 'Desinfektion erfassen für Trage',
    });
    expect(zweiter).toBeEnabled();
    fireEvent.click(await desinfektion(sb));
    await waitFor(() => expect(zweiter).toBeDisabled());
    fireEvent.click(zweiter);
    expect(setzeMaterialStatus).toHaveBeenCalledTimes(1);
    loese({ ...RUCKSACK, status: 'einsatzbereit' });
    await waitFor(() => expect(zweiter).toBeEnabled());
  });

  it('ohne Schreibrecht: der Knopf steht gesperrt mit Kurzgrund, der Status nur zum Lesen (M16)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    const sb = await oeffneZeile('eh-20');
    expect(await desinfektion(sb)).toBeDisabled();
    expect(within(sb).getByText('ohne Schreibrecht in Material')).toBeInTheDocument();
    expect(blickMittel('em-40')).toHaveTextContent('Desinfektion nötig');
    expect(within(sb).queryByRole('button', { name: /Status von Sanitätsrucksack/ })).toBeNull();
  });

  it('ein defekter Posten trägt keinen Knopf „Desinfektion erfassen“, aber die Statuswahl', async () => {
    vi.mocked(listEinsatzMaterial).mockResolvedValue([
      { ...RUCKSACK, status: 'defekt' } as EinsatzMaterial,
    ]);
    setup();
    const sb = await oeffneZeile('eh-20');
    expect(await within(sb).findByText('Material: Sanitätsrucksack, defekt')).toBeInTheDocument();
    expect(within(sb).queryByRole('button', { name: /Desinfektion erfassen/ })).toBeNull();
    expect(
      within(sb).getByRole('button', { name: 'Status von Sanitätsrucksack ändern' }),
    ).toBeInTheDocument();
  });
});

describe('KraefteuebersichtPage — „Besatzung nicht erfasst“ im Seitenblick (LLH-2431)', () => {
  const link = (sb: HTMLElement) =>
    within(sb).queryByRole('link', { name: 'Besatzung erfassen für FW 1/44-1' });

  it('führt auf die Fahrzeugliste mit aufgeklappter Besatzung dieses Fahrzeugs', async () => {
    mitEinheit();
    setup();
    const sb = await oeffneZeile('eh-20');
    await waitFor(() => expect(blickMittel('ef-30')).toHaveTextContent('Besatzung nicht erfasst'));
    expect(link(sb)).toHaveAttribute('href', fahrzeugePfad(1, { fahrzeug: 30, besatzung: true }));
  });

  // Ein neutraler Stand an jedem Fahrzeug: ohne Recht kein gesperrter Knopf je Zeile.
  it('ohne Schreibrecht bleibt es beim Text', async () => {
    mitEinheit();
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    const sb = await oeffneZeile('eh-20');
    await waitFor(() => expect(blickMittel('ef-30')).toHaveTextContent('Besatzung nicht erfasst'));
    expect(link(sb)).toBeNull();
    expect(within(sb).queryByRole('button', { name: /Besatzung erfassen/ })).toBeNull();
  });
});

describe('KraefteuebersichtPage — Sichten (LLH-2241 D4)', () => {
  /** Zug 20 mit Auftrag und Rückmeldung in der Frist; Gruppe 21 ohne beides. */
  function mitSichten() {
    mitBaum();
    vi.mocked(listeOffeneAuftraege).mockResolvedValue([AUFTRAG_A3]);
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, 30)],
    });
  }
  const zahl = (name: string) =>
    screen.getByRole('radio', { name }).querySelector('[data-lfh="segment-zahl"]')?.textContent ??
    null;

  it('die Segmente zählen im gewählten Ausschnitt', async () => {
    mitSichten();
    setup();
    await waitFor(() => expect(zahl('Aufmerksamkeit')).toBe('1'));
    expect(zahl('Alle')).toBe('2');
    expect(zahl('Ohne Auftrag')).toBe('1');
    expect(screen.getByRole('radio', { name: 'Alle' })).toBeChecked();
  });

  it('„Aufmerksamkeit“ zeigt die Gruppe, steht in der Adresse und im Druckkopf', async () => {
    mitSichten();
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
        </Routes>
        <Ort />
      </>,
      { route: '/einsaetze/1/kraefteuebersicht' },
    );
    await waitFor(() => expect(zahl('Aufmerksamkeit')).toBe('1'));
    fireEvent.click(screen.getByRole('radio', { name: 'Aufmerksamkeit' }));
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent('?sicht=aufmerksamkeit'),
    );
    await warteAufZeile('eh-21');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="druckkopf"]')!;
    expect(await within(kopf).findByText('Auswahl')).toBeInTheDocument();
    expect(within(kopf).getByText('Aufmerksamkeit')).toBeInTheDocument();
    expect(within(kopf).getByText(/^1 von 2 Einheiten/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/kraefteuebersicht$/),
    );
  });

  it('ohne Freigabe der Aufträge ist „Ohne Auftrag“ gesperrt und nennt den Grund', async () => {
    mitBaum();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ auftraege: { zugriff: false } }),
    );
    setup();
    await warteAufZeile('eh-21');
    const seg = screen.getByRole('radio', { name: 'Ohne Auftrag' });
    await waitFor(() => expect(seg).toHaveAttribute('aria-disabled', 'true'));
    expect(seg).toHaveAccessibleDescription('Aufträge nicht freigegeben');
    // Ohne lesbare Quelle keine Zahl, keine erfundene 0.
    expect(zahl('Ohne Auftrag')).toBeNull();
    expect(await kennzahl('Einheiten')).not.toHaveTextContent('ohne Auftrag');
  });

  it('ohne lesbare Meldungen ist „Aufmerksamkeit“ gesperrt und nennt den Grund', async () => {
    mitBaum();
    vi.mocked(holeRueckmeldungen).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await warteAufZeile('eh-21');
    const seg = screen.getByRole('radio', { name: 'Aufmerksamkeit' });
    await waitFor(() => expect(seg).toHaveAttribute('aria-disabled', 'true'));
    expect(seg).toHaveAccessibleDescription('Meldungen nicht freigegeben');
    expect(zahl('Aufmerksamkeit')).toBeNull();
  });

  it('„alle n zeigen“ im Paneel stellt die Sicht auf „Aufmerksamkeit“', async () => {
    const einheiten = Array.from({ length: 7 }, (_, i) => ({
      ...EINHEIT_E10,
      id: 100 + i,
      name: `Trupp ${i + 1}`,
      sortier: i,
    }));
    vi.mocked(listeEinheiten).mockResolvedValue(einheiten);
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'alle 7 zeigen' }));
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Aufmerksamkeit' })).toBeChecked(),
    );
  });
});

describe('KraefteuebersichtPage — Sicht nach Abschnitten (LLH-2241 D8)', () => {
  afterEach(() => localStorage.removeItem('lfh:kraefte:darstellung'));
  const abschnitte = () => document.querySelector<HTMLElement>('[data-lfh="kraefte-abschnitte"]');

  it('„Abschnitte“ zeigt je Abschnitt ein Paneel mit Karten, die Wahl bleibt am Gerät', async () => {
    mitBaum();
    const { unmount } = setup();
    await warteAufZeile('eh-21');
    fireEvent.click(screen.getByRole('radio', { name: 'Abschnitte' }));
    const nord = await screen.findByRole('region', { name: 'Abschnitt Nord' });
    expect(liste()).toBeNull();
    expect(abschnitte()).toContainElement(nord);
    // Die Gruppe erbt den Abschnitt ihres Zugs und steht dort als eigene Karte „unter“ ihm.
    expect(within(nord).getByText('Gruppe · unter 1. Zug')).toBeInTheDocument();
    expect(nord).toHaveTextContent(/2 Einheiten · \d+ Kräfte · 1 Fahrzeug/);
    unmount();
    setup();
    expect(await screen.findByRole('region', { name: 'Abschnitt Nord' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Abschnitte' })).toBeChecked();
  });

  it('Suche und Sicht wirken gleich; ein Klick auf die Karte öffnet den Seitenblick', async () => {
    mitBaum();
    localStorage.setItem('lfh:kraefte:darstellung', 'abschnitte');
    setup();
    const nord = await screen.findByRole('region', { name: 'Abschnitt Nord' });
    fireEvent.change(screen.getByPlaceholderText('Suche...'), { target: { value: 'meier' } });
    await waitFor(() => expect(nord.querySelector('[data-key="eh-21"]')).toBeNull());
    expect(nord.querySelector('[data-key="eh-20"]')).not.toBeNull();
    fireEvent.click(within(nord).getByRole('button', { name: EINHEIT_E10.name }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Meier');
  });
});

describe('KraefteuebersichtPage — Werkzeugzeile', () => {
  it('Suche und Abschnitt tragen deutsche zugängliche Namen; ein Träger allein braucht keinen Filter', async () => {
    mitEinheit();
    setup();
    await warteAufZeile('eh-20');
    const w = within(werkzeuge());
    expect(
      w.getByRole('textbox', { name: 'Einheiten und Kräfte durchsuchen' }),
    ).toBeInTheDocument();
    expect(w.getByRole('combobox', { name: 'Abschnitt filtern' })).toBeInTheDocument();
    expect(w.getByRole('radiogroup', { name: 'Einheiten zeigen' })).toBeInTheDocument();
    expect(w.queryByRole('combobox', { name: 'Nach Trägerorganisation filtern' })).toBeNull();
  });

  it('mit zwei Trägern steht ihr Filter da', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([
      { ...PERSON_P1, traegerorganisation: 'DRK' },
      { ...PERSON_P1, id: 2, traegerorganisation: 'THW' },
    ]);
    setup();
    await warteAufZeile('eh-20');
    expect(
      await within(werkzeuge()).findByRole('combobox', { name: 'Nach Trägerorganisation filtern' }),
    ).toBeInTheDocument();
  });

  it('übernimmt das Meldebild in EINEM Aufruf mit Startinhalt, ohne nachgeschobenen PATCH', async () => {
    vi.mocked(legeLageberichtAn).mockClear();
    vi.mocked(aktualisiereLagebericht).mockClear();
    setup();
    fireEvent.click(await uebernahmeBereit());
    await waitFor(() =>
      expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          vorlage: 'freitext',
          abschnitte: [
            expect.objectContaining({
              schluessel: 'text',
              text: expect.stringContaining('# Kräfteübersicht'),
            }),
          ],
        }),
      ),
    );
    expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(aktualisiereLagebericht)).not.toHaveBeenCalled();
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/99'));
  });

  it('führt Entlassene als Block unter der Liste und im Lagebericht (LLH-1079)', async () => {
    vi.mocked(legeLageberichtAn).mockClear();
    vi.mocked(listEntlassenesPersonal).mockResolvedValue([
      {
        id: 7,
        einsatz_id: 1,
        einheit_id: null,
        name: 'Bert Weg',
        funktion: 'Sanitäter',
        staerke_position: 'mannschaft',
        status_kategorie: 'verfuegbar',
        beendet_at: '2026-10-13 10:00:00',
        beendet_als: 'entlassen',
      } as unknown as EinsatzPersonal,
    ]);
    setup();
    expect(await screen.findByText('Entlassen (1)')).toBeInTheDocument();
    fireEvent.click(await uebernahmeBereit());
    await waitFor(() =>
      expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          abschnitte: [
            expect.objectContaining({
              text: expect.stringMatching(
                /## Entlassen\n\n- Person Bert Weg \(Sanitäter\) — \d{6}okt26\n/,
              ),
            }),
          ],
        }),
      ),
    );
  });

  it('führt entlassene Fahrzeuge und herausgenommenes Material unter der Liste und im Lagebericht (LLH-1235)', async () => {
    vi.mocked(legeLageberichtAn).mockClear();
    vi.mocked(listEntlasseneFahrzeuge).mockResolvedValue([
      {
        id: 7,
        einsatz_id: 1,
        einheit_id: null,
        funkrufname: 'Florian 2',
        fahrzeugtyp: 'RTW',
        status_kategorie: 'verfuegbar',
        beendet_at: '2026-10-13 11:00:00',
        beendet_als: 'entlassen',
      } as unknown as EinsatzFahrzeug,
    ]);
    vi.mocked(listEntlassenesMaterial).mockResolvedValue([
      {
        id: 7,
        einsatz_id: 1,
        bezeichnung: 'Trage',
        menge: 2,
        beendet_at: '2026-10-13 12:00:00',
        beendet_als: 'entlassen',
      } as unknown as EinsatzMaterial,
    ]);
    setup();
    expect(await screen.findByText('Entlassen (1)')).toBeInTheDocument();
    expect(await screen.findByText('Aus dem Einsatz genommen (1)')).toBeInTheDocument();
    fireEvent.click(await uebernahmeBereit());
    await waitFor(() =>
      expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          abschnitte: [
            expect.objectContaining({
              text: expect.stringMatching(
                /## Entlassen\n\n- Fahrzeug Florian 2 \(RTW\) — \d{6}okt26\n\n## Aus dem Einsatz genommen\n\n- Material Trage ×2 — \d{6}okt26\n/,
              ),
            }),
          ],
        }),
      ),
    );
  });

  it('zeigt eine gescheiterte Übernahme an der Seite, nicht als Toast', async () => {
    vi.mocked(legeLageberichtAn).mockRejectedValueOnce(
      new ApiError(422, 'Einsatz ist abgeschlossen'),
    );
    const { container } = setup();
    fireEvent.click(await uebernahmeBereit());
    expect(await screen.findByText('Einsatz ist abgeschlossen')).toBeInTheDocument();
    expect(container.ownerDocument.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    expect(navigiere).not.toHaveBeenCalled();
  });
});

describe('KraefteuebersichtPage — Druck (LLH-2241 D9)', () => {
  it('das Meldeblatt steht immer ganz im DOM, am Schirm verborgen, mit allen Mitteln', async () => {
    mitBaum();
    setup();
    await warteAufZeile('eh-20');
    expect(blatt()).toHaveClass('kraefte-nur-druck');
    await waitFor(() => expect(blattZeile('ef-30')).not.toBeNull());
    expect(blattZeile('ep-2')).not.toBeNull();
    expect(blattZeile('ep-3')).not.toBeNull();
    // Die Spalten des Blatts wie bisher: Stärke und Status, ohne die Schirmspalten.
    expect(
      within(blatt()!).getByRole('columnheader', { name: /Stärke/, hidden: true }),
    ).toBeInTheDocument();
    expect(
      within(blatt()!).queryByRole('columnheader', { name: /Funkrufname/, hidden: true }),
    ).toBeNull();
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'kraefteuebersichtPrint.css'),
      'utf-8',
    );
    const schirm = css.slice(0, css.indexOf('@media print'));
    const druck = css.slice(css.indexOf('@media print'));
    expect(schirm).toMatch(/\.kraefte-nur-druck\s*\{\s*display:\s*none;?\s*\}/);
    expect(druck).toMatch(/\.kraefte-nur-druck\s*\{\s*display:\s*block\s*!important;?\s*\}/);
    expect(druck).toMatch(/\.kraefte-no-print\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });

  it('Drucken steht im Seitenkopf und druckt genau einmal', async () => {
    mitEinheit();
    setup();
    await warteAufZeile('eh-20');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    fireEvent.click(within(kopf).getByRole('button', { name: /Drucken/i }));
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(1));
    expect(within(werkzeuge()).queryByRole('button', { name: /Drucken/i })).toBeNull();
    expect(werkzeuge()).toHaveClass('kraefte-no-print');
    expect(liste()).toHaveClass('kraefte-no-print');
  });

  it('der Druck neutralisiert Bildlaufcontainer, Sticky-Kopf, fixierte Spalte und Werkzeugzeile', () => {
    // jsdom rechnet kein `@media print` — eine Text-Prüfung der Regeldatei (LFH-548).
    const hier = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(join(hier, '..', 'druck', 'druck.css'), 'utf-8');
    const druckblock = css.slice(css.indexOf('@media print'));
    for (const marke of [
      /\.ant-table-body\b/,
      /\.ant-table-sticky-holder\b/,
      /\.ant-table-cell-fix-start\b/,
      /\[data-lfh=['"]datensicht-werkzeuge['"]\]/,
    ]) {
      expect(druckblock, `Druckregel für ${marke} fehlt`).toMatch(marke);
    }
    expect(druckblock).toMatch(/overflow:\s*visible\s*!important/);
  });

  it('trägt den gemeinsamen Druckkopf: „Kräfteübersicht", Einsatz, Stand als DTG, Umfang und druckende Person', async () => {
    mitEinheit();
    setup();
    const kopf = await druckkopf();
    expect(within(kopf).getByRole('heading', { level: 1, hidden: true })).toHaveTextContent(
      'Kräfteübersicht',
    );
    expect(within(kopf).getByText('Testeinsatz')).toBeInTheDocument();
    const stand = within(kopf).getByText('Stand').nextElementSibling as HTMLElement;
    expect(stand.textContent).toMatch(/^\d{6}[a-z]{3}\d{2}$/);
    expect(within(kopf).getByText('Gedruckt von')).toBeInTheDocument();
    expect(await within(kopf).findByText(/Einheit · Stärke/)).toBeInTheDocument();
    expect(kopf).toHaveClass('druckkopf--nur-druck');
  });

  it('nennt die Auswahl im Druckkopf, sobald gefiltert wird — und sonst nicht', async () => {
    mitEinheit();
    setup();
    const kopf = await druckkopf();
    expect(within(kopf).queryByText('Auswahl')).toBeNull();
    await waehleAbschnitt('Abschnitt Nord');
    expect(await within(kopf).findByText('Auswahl')).toBeInTheDocument();
    expect(within(kopf).getByText('Abschnitt: Abschnitt Nord')).toBeInTheDocument();
  });

  it('trägt genau eine Druckwurzel, und Druckkopf und Meldeblatt liegen darin (LFH-71)', async () => {
    mitEinheit();
    const { container } = setup();
    await warteAufZeile('eh-20');
    const wurzeln = container.querySelectorAll<HTMLElement>('[data-lfh="druckwurzel"]');
    expect(wurzeln).toHaveLength(1);
    expect(wurzeln[0]).toContainElement(
      document.querySelector<HTMLElement>('[data-lfh="druckkopf"]'),
    );
    expect(wurzeln[0]).toContainElement(blatt()!.querySelector('table'));
  });
});

describe('KraefteuebersichtPage — Filterwahrheit', () => {
  it('der Druckkopf nennt mit Filter den Ausschnitt und die ungefilterte Stärke als Bezugswert', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]); // 0/0/1//1, ohne Einheit
    setup();
    const kopf = await druckkopf();
    expect(await within(kopf).findByText('1 Einheit · Stärke 0/0/1//1')).toBeInTheDocument();
    await waehleAbschnitt('Abschnitt Nord');
    expect(
      await within(kopf).findByText('1 von 1 Einheit · Stärke 0/0/0//0 von 0/0/1//1'),
    ).toBeInTheDocument();
    // Die Kennzahlen folgen dem Abschnitt: P1 steht in keinem.
    await waitFor(async () => expect(wert(await kennzahl('Kräfte'))).toHaveTextContent(/^0$/));
  });

  it('zeigt den gesetzten Filter als schließbare Marke, die genau ihn zurücknimmt', async () => {
    mitEinheit();
    setup();
    await warteAufZeile('eh-20');
    await waehleAbschnitt('Abschnitt Nord');
    const marke = await within(werkzeuge()).findByText('Abschnitt: Abschnitt Nord');
    fireEvent.click(marke.closest('[data-lfh="status"], [data-marke]')!.querySelector('button')!);
    await waitFor(() => expect(screen.queryByText('Abschnitt: Abschnitt Nord')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Filter zurücksetzen' })).toBeNull();
  });
});

describe('KraefteuebersichtPage — Rückmeldung am Hinweis erfassen (LLH-2274)', () => {
  it('„Keine Rückmeldung“ in der Liste öffnet die vorbelegte Erfassung', async () => {
    mitEinheit();
    setup();
    const z = await warteAufZeile('eh-20');
    const knopf = await waitFor(() =>
      within(z).getByRole('button', { name: 'Keine Rückmeldung, Rückmeldung 1. Zug erfassen' }),
    );
    fireEvent.click(knopf);
    const dialog = await screen.findByRole('dialog', { name: 'Rückmeldung 1. Zug' });
    expect(within(dialog).getByLabelText('Inhalt / Wortlaut')).toHaveValue('Lage unverändert');
    // Der Klick öffnet nur die Erfassung, nicht zugleich den Seitenblick.
    expect(seitenblick()).toBeNull();
  });

  it('der Seitenblick trägt den Knopf am Hinweis', async () => {
    mitEinheit();
    setup();
    const blick = await oeffneZeile('eh-20');
    const hinweise = within(blick).getByRole('region', { name: 'Hinweise' });
    fireEvent.click(within(hinweise).getByRole('button', { name: 'Rückmeldung erfassen' }));
    expect(await screen.findByRole('dialog', { name: 'Rückmeldung 1. Zug' })).toBeInTheDocument();
  });

  it('abgeschlossen: gesperrt mit Grund, die Liste bleibt Text', async () => {
    mitEinheit();
    vi.mocked(ladeEinsatz).mockResolvedValue({ ...EINSATZ, status: 'abgeschlossen' });
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() =>
      expect(z.querySelector('[data-lfh="einheit-rueckmeldung"]')).toHaveTextContent(
        'Keine Rückmeldung',
      ),
    );
    expect(within(z).queryByRole('button', { name: /Rückmeldung 1. Zug erfassen/ })).toBeNull();
    const blick = await oeffneZeile('eh-20');
    expect(within(blick).getByRole('button', { name: 'Rückmeldung erfassen' })).toBeDisabled();
    expect(within(blick).getByText('Einsatz abgeschlossen')).toBeInTheDocument();
  });
});

describe('KraefteuebersichtPage — Quelltext', () => {
  it('trägt weder flexWrap: nowrap noch einen internen Horizontalscroll (Befund H6)', () => {
    const hier = dirname(fileURLToPath(import.meta.url));
    const quelle = readFileSync(join(hier, 'KraefteuebersichtPage.tsx'), 'utf-8');
    expect(quelle).not.toMatch(/flexWrap:\s*'nowrap'/);
    expect(quelle).not.toMatch(/overflowX:\s*'auto'/);
  });
});

describe('KraefteuebersichtPage — Im Einsatz im Meldeblatt (LFH-552)', () => {
  const imEinsatz = () => blattZeile('eh-20')?.querySelector('[data-lfh="im-einsatz"]') ?? null;

  it('„Meldebild ohne Ereignisse": die Zelle zeigt „—" und keine Zahl', async () => {
    mitEinheit();
    setup();
    await warteAufZeile('eh-20');
    expect(screen.getByRole('columnheader', { name: 'Im Einsatz' })).toBeInTheDocument();
    await waitFor(() => expect(listeEinheitenPerioden).toHaveBeenCalled());
    expect(imEinsatz()).toBeNull();
    // Die Spaltenzelle der Einheit trägt den Strich, keine Dauer.
    const kopf = [...blatt()!.querySelectorAll('th')].map((t) => t.textContent);
    const spalte = kopf.indexOf('Im Einsatz');
    const zelle = blattZeile('eh-20')!.querySelectorAll('td')[spalte];
    await waitFor(() => expect(zelle).toHaveTextContent('—'));
    expect(zelle.textContent).not.toMatch(/\d/);
  });

  it('„Meldebild mit laufender Periode": Dauer seit dem Anker, Anker zugänglich', async () => {
    mitEinheit();
    const beginn = dayjs.utc().subtract(7, 'hour').subtract(40, 'minute');
    vi.mocked(listeEinheitenPerioden).mockResolvedValue([
      {
        einheit_id: 20,
        perioden: [{ beginn_at: beginn.format('YYYY-MM-DD HH:mm:ss'), anker: 'alarmierung' }],
      },
    ]);
    setup();
    await warteAufZeile('eh-20');
    const zelle = await waitFor(() => {
      const z = imEinsatz();
      expect(z).not.toBeNull();
      return z as HTMLElement;
    });
    expect(zelle).toHaveTextContent('7 h 40 min');
    expect(zelle).toHaveTextContent(/seit Alarmierung/);
    expect(zelle.getAttribute('title')).toMatch(/^seit Alarmierung /);
    expect(zelle.style.fontVariantNumeric).toBe('tabular-nums');
    // Unter dem Höchstwert keine Einstufung (LLH-730).
    expect(zelle.querySelector('[data-lfh="dauer-einstufung"]')).toBeNull();
  });

  // Spec `kraefte-zeitachse`, „Einstufung gegen die Grenzwerte des Einsatzes“ (LLH-730).
  const seit = (stunden: number, minuten: number) => [
    {
      einheit_id: 20,
      perioden: [
        {
          beginn_at: dayjs
            .utc()
            .subtract(stunden, 'hour')
            .subtract(minuten, 'minute')
            .format('YYYY-MM-DD HH:mm:ss'),
          anker: 'alarmierung' as const,
        },
      ],
    },
  ];

  it('„Zu lang in einer Periode": 12 h 20 min mit dem Wort „zu lang“ und Begründung', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(seit(12, 20));
    setup();
    await warteAufZeile('eh-20');
    const wort = await waitFor(() => {
      const w = imEinsatz()?.querySelector('[data-lfh="dauer-einstufung"]');
      expect(w).not.toBeNull();
      return w as HTMLElement;
    });
    expect(wort).toHaveTextContent('zu lang');
    const zelle = imEinsatz() as HTMLElement;
    expect(zelle).toHaveTextContent('12 h 20 min');
    expect(zelle.getAttribute('title')).toMatch(
      /^seit Alarmierung .* · Im Dienst seit .*: 12 h 20 min, Höchstwert 12 h$/,
    );
    expect(ladeZeitachseGrenzwerte).toHaveBeenCalledWith(1, 'einheiten');
  });

  it('„Eigener Wert des Einsatzes": 6 h aus dem Schichtplan stuft 6 h 20 min ein', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(seit(6, 20));
    vi.mocked(ladeZeitachseGrenzwerte).mockResolvedValue({
      max_dienst_minuten: 360,
      min_ruhe_minuten: 480,
      max_dienst_eigen: true,
      min_ruhe_eigen: false,
    });
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() =>
      expect(imEinsatz()?.querySelector('[data-lfh="dauer-einstufung"]')).not.toBeNull(),
    );
    expect(imEinsatz()!.getAttribute('title')).toMatch(/Höchstwert 6 h$/);
  });

  it('„Grenzwerte nicht geladen": die Dauer steht ohne Einstufung', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(seit(14, 0));
    vi.mocked(ladeZeitachseGrenzwerte).mockRejectedValue(new Error('kaputt'));
    setup();
    await warteAufZeile('eh-20');
    const zelle = await waitFor(() => {
      const z = imEinsatz();
      expect(z).not.toBeNull();
      return z as HTMLElement;
    });
    await waitFor(() => expect(ladeZeitachseGrenzwerte).toHaveBeenCalled());
    expect(zelle).toHaveTextContent('14 h');
    expect(zelle.querySelector('[data-lfh="dauer-einstufung"]')).toBeNull();
  });

  // Kein `abBreite`: die Spalte hängt nicht an der Fensterbreite und geht deshalb auch aufs
  // Meldeblatt (der Druck kennt die Fensterbreite nicht, nur `@media print`).
  it('bleibt auch am schmalen Schirm stehen — Voraussetzung für das Meldeblatt', async () => {
    setzeViewportBreite(390);
    mitEinheit();
    setup();
    await waitFor(() => expect(blattZeile('eh-20')).not.toBeNull());
    expect(screen.getByRole('columnheader', { name: 'Im Einsatz' })).toBeInTheDocument();
  });

  it('ohne Leserecht auf die Perioden (403) entfällt die Spalte', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockRejectedValue(new ApiError(403, 'gesperrt'));
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(listeEinheitenPerioden).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('columnheader', { name: 'Im Einsatz' })).not.toBeInTheDocument(),
    );
  });

  it('solange die Perioden scheitern, bleibt die Zelle leer — kein „—"', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockRejectedValue(new Error('kaputt'));
    setup();
    await warteAufZeile('eh-20');
    const kopf = [...blatt()!.querySelectorAll('th')].map((t) => t.textContent);
    const spalte = kopf.indexOf('Im Einsatz');
    const zelle = blattZeile('eh-20')!.querySelectorAll('td')[spalte];
    await waitFor(() => expect(listeEinheitenPerioden).toHaveBeenCalled());
    expect(zelle.textContent).toBe('');
  });
});

/** LFH-692 (Spec `zeiteingabe`, „Zeit in Texten“): die Stand-DTG im Lagebericht in der Anzeigezone. */
describe('KraefteuebersichtPage — Stand der Übernahme in der Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');
  afterEach(() => {
    vi.useRealTimers();
  });

  it('10:00 UTC steht als „Stand 141200jul26“ (Berlin) im Lagebericht', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-07-14T10:00:00Z'));
    vi.mocked(legeLageberichtAn).mockClear();
    renderMitProviders(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <Routes>
          <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
        </Routes>
      </AnzeigeKonventionenProvider>,
      { route: '/einsaetze/1/kraefteuebersicht' },
    );
    fireEvent.click(await uebernahmeBereit());
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalled());
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte?.[0]?.text;
    expect(text).toContain('**Stand:** 141200jul26');
  });
});

/**
 * Sprungziele in fremde Module (LFH-888, design.md D4): gesperrtes Ziel → Knopf gesperrt mit
 * Grund, Leeraktion entfällt; frei → wie bisher (die Gegenproben stehen oben).
 */
describe('KraefteuebersichtPage Sprungziele (LFH-888)', () => {
  it('gesperrte Einheiten: Kopfknopf „Einheit" gesperrt mit Grund, keine Leeraktion', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einheiten: { zugriff: false } }),
    );
    setup();
    const knopf = await screen.findByRole('button', { name: /^Einheit$/ });
    await waitFor(() => expect(knopf).toBeDisabled());
    expect(knopf).toHaveAttribute('title', 'Keine Berechtigung');
    expect(screen.queryByRole('link', { name: 'Einheit bilden' })).toBeNull();
    // Ohne Freigabe ist der Bestand unbekannt, kein leerer Einsatz (LLH-1462).
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte im Einsatz/)).toBeNull();
  });

  it('Drucken und „In Lagebericht übernehmen“ stehen als Nebenwege im Seitenkopf (LLH-1786)', async () => {
    mitEinheit();
    setup();
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
    expect(
      await within(kopf).findByRole('button', { name: /In Lagebericht übernehmen/ }),
    ).toBeInTheDocument();
    expect(within(kopf).getByRole('button', { name: /^Drucken/ })).toBeInTheDocument();
    const werkzeuge = document.querySelector<HTMLElement>('[data-lfh="meldebild-werkzeuge"]')!;
    expect(
      within(werkzeuge).queryByRole('button', { name: /In Lagebericht übernehmen/ }),
    ).toBeNull();
    expect(within(werkzeuge).queryByRole('button', { name: /^Drucken/ })).toBeNull();
  });

  it('gesperrte Lageberichte: „In Lagebericht übernehmen" gesperrt mit Grund', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ lageberichte: { zugriff: false } }),
    );
    setup();
    // Der Grund steht im sichtbaren Namen des Nebenwegs (LFH-1079), ein `title` erscheint auf
    // Touch nie.
    const knopf = await screen.findByRole('button', {
      name: 'In Lagebericht übernehmen (Keine Berechtigung)',
    });
    await waitFor(() => expect(knopf).toBeDisabled());
    // Gegenprobe im selben Bild: der Einheiten-Knopf bleibt frei.
    expect(screen.getByRole('button', { name: /^Einheit$/ })).toBeEnabled();
  });
});

// ── Sprung auf eine Einheit (LLH-1049; seit LLH-2241 öffnet er den Seitenblick) ─────────

function Ort() {
  const ort = useLocation();
  return <div data-testid="ort">{ort.pathname + ort.search}</div>;
}

function setupMitSprung(suche: string, client = neuerQueryClient()) {
  return renderMitProviders(
    <>
      <Routes>
        <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteuebersichtPage />} />
      </Routes>
      <Ort />
    </>,
    { route: `/einsaetze/1/kraefteuebersicht${suche}`, client },
  );
}

describe('KraefteuebersichtPage — Sprung auf eine Einheit (LLH-1049)', () => {
  it('öffnet den Seitenblick der Einheit, markiert die Zeile und räumt den Parameter', async () => {
    mitBaum();
    setupMitSprung('?einheit=20');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
    await waitFor(() => expect(listenZeile('eh-20')).toHaveClass(HERVORGEHOBEN));
    expect(listenZeile('eh-21')).not.toHaveClass(HERVORGEHOBEN);
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/kraefteuebersicht$/),
    );
  });

  it('eine Untereinheit öffnet ihren eigenen Seitenblick', async () => {
    mitBaum();
    setupMitSprung('?einheit=21');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Gruppe');
    await waitFor(() => expect(blickMittel('ep-3')).toHaveTextContent('Schulz'));
  });

  it('auch eine Einheit, die die Sicht gerade ausblendet', async () => {
    mitEinheit();
    vi.mocked(listeOffeneAuftraege).mockResolvedValue([AUFTRAG_A3]);
    setupMitSprung('?sicht=ohne-auftrag&einheit=20');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
    expect(screen.getByRole('radio', { name: 'Ohne Auftrag' })).toBeChecked();
  });

  it('eine unbekannte Einheit öffnet nichts und zeigt den Hinweis', async () => {
    mitBaum();
    setupMitSprung('?einheit=99');
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/kraefteuebersicht$/),
    );
    await warteAufZeile('eh-21');
    expect(seitenblick()).toBeNull();
    expect(liste()!.querySelector(`.${HERVORGEHOBEN}`)).toBeNull();
    // Spec `seiten-zustaende`, „Deeplink auf ein Objekt, das es nicht gibt“ (LLH-1827).
    expect(screen.getByText('Einheit #99 gibt es nicht (mehr)')).toBeInTheDocument();
  });

  it('eine gescheiterte Personalliste hält den Sprung nicht auf', async () => {
    mitBaum();
    vi.mocked(listeEinsatzPersonal).mockRejectedValue(new ApiError(403, 'Keine Berechtigung'));
    setupMitSprung('?einheit=21');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Gruppe');
  });

  it('wartet auf frische Listen: im alten Cache fehlt die gerade gebildete Einheit', async () => {
    mitBaum();
    const client = neuerQueryClient();
    // Stand vor dem Bilden: nur ein anderer Zug, als veraltet markiert wie nach `onSuccess`.
    client.setQueryData(einsatzKeys.einheiten(1), [{ ...EINHEIT_E10, id: 40, name: '2. Zug' }]);
    client.setQueryData(einsatzKeys.personal(1), []);
    client.setQueryData(einsatzKeys.fahrzeuge(1), []);
    void client.invalidateQueries({ queryKey: einsatzKeys.einheiten(1) });
    void client.invalidateQueries({ queryKey: einsatzKeys.personal(1) });
    void client.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(1) });
    setupMitSprung('?einheit=20', client);
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
    expect(screen.queryByText('Einheit #20 gibt es nicht (mehr)')).toBeNull();
  });
});

/**
 * Gesperrte Nachbarmodule (LLH-1462, Spec `modul-freigabe`): ohne Freigabe fragt die Seite die
 * Liste nicht ab und nennt das Modul, statt eines Abruffehlers oder einer erfundenen Null.
 */
describe('KraefteuebersichtPage — gesperrte Nachbarmodule (LLH-1462)', () => {
  const sperre = (key: string) =>
    vi
      .mocked(ladeModulFreigaben)
      .mockResolvedValue(freigabenFixture({ [key]: { zugriff: false } }));
  const sperrText = () => document.querySelector('[data-lfh="meldebild-sperre"]');

  it('Personal gesperrt: kein Abruf, die Kennzahl nennt das Modul, die Stärke ist unbekannt', async () => {
    mitEinheit();
    sperre('personal');
    vi.mocked(listeEinsatzPersonal).mockClear();
    vi.mocked(listEntlassenesPersonal).mockClear();
    setup();
    const k = await kennzahl('Kräfte');
    await waitFor(() => expect(k).toHaveTextContent('Modul Personal gesperrt'));
    expect(wert(k)).toHaveTextContent('—');
    // Die Einheiten zählen weiter, nichts heißt „nicht abrufbar“.
    await waitFor(async () => expect(wert(await kennzahl('Einheiten'))).toHaveTextContent(/^1$/));
    expect(screen.queryByText(/Stand unbekannt/)).toBeNull();
    expect(await within(await druckkopf()).findByText('1 Einheit · Stärke —')).toBeInTheDocument();
    expect(listenZeile('eh-20')!.querySelector('[data-lfh="einheit-kraefte"]')).toBeNull();
    expect(sperrText()).toHaveTextContent('Modul Personal gesperrt');
    // Ein Bericht ohne Personal meldete eine falsche Stärke.
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/i })).toBeDisabled();
    expect(listeEinsatzPersonal).not.toHaveBeenCalled();
    expect(listEntlassenesPersonal).not.toHaveBeenCalled();
  });

  it('Personal noch ohne Daten: Stärke unbekannt, nie 0', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockReturnValue(new Promise(() => {}));
    setup();
    const z = await warteAufZeile('eh-20');
    expect(z.querySelector('[data-lfh="einheit-kraefte"]')).toBeNull();
    expect(z).not.toHaveTextContent('0/0/0//0');
    const k = await kennzahl('Kräfte');
    expect(wert(k)).not.toHaveTextContent(/\d/);
  });

  it('Fahrzeuge gesperrt: kein Abruf, die Kennzahl und die Werkzeugzeile nennen das Modul', async () => {
    mitEinheit();
    sperre('fahrzeuge');
    vi.mocked(listeEinsatzFahrzeuge).mockClear();
    setup();
    const f = await kennzahl('Fahrzeuge');
    await waitFor(() => expect(f).toHaveTextContent('Modul Fahrzeuge gesperrt'));
    expect(wert(f)).toHaveTextContent('—');
    await waitFor(async () => expect(wert(await kennzahl('Einheiten'))).toHaveTextContent(/^1$/));
    expect(screen.queryByText(/Stand unbekannt/)).toBeNull();
    expect(sperrText()).toHaveTextContent('Modul Fahrzeuge gesperrt');
    expect(listeEinsatzFahrzeuge).not.toHaveBeenCalled();
  });

  it('Einheiten gesperrt: kein Abruf, die Kennzahl nennt das Modul, keine „0 Einheiten“', async () => {
    mitEinheit();
    sperre('einheiten');
    vi.mocked(listeEinheiten).mockClear();
    vi.mocked(listeEinheitenPerioden).mockClear();
    setup();
    const e = await kennzahl('Einheiten');
    await waitFor(() => expect(e).toHaveTextContent('Modul Einheiten gesperrt'));
    expect(wert(e)).toHaveTextContent('—');
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte/)).toBeNull();
    expect(screen.queryByText(/0 Einheiten/)).toBeNull();
    expect(listeEinheiten).not.toHaveBeenCalled();
    expect(listeEinheitenPerioden).not.toHaveBeenCalled();
  });

  it('Material gesperrt: der Bericht trüge „0 Positionen“, die Übernahme ist gesperrt', async () => {
    mitEinheit();
    sperre('material');
    vi.mocked(listEinsatzMaterial).mockClear();
    setup();
    const btn = await screen.findByRole('button', { name: /In Lagebericht übernehmen/i });
    await waitFor(() => expect(btn).toBeDisabled());
    expect(sperrText()).toHaveTextContent('Modul Material gesperrt');
    expect(listEinsatzMaterial).not.toHaveBeenCalled();
  });

  it('Einsatzabschnitte gesperrt: der Bericht verlöre Einheiten, die Übernahme ist gesperrt', async () => {
    mitEinheit();
    sperre('einsatzabschnitte');
    setup();
    const btn = await screen.findByRole('button', { name: /In Lagebericht übernehmen/i });
    await waitFor(() => expect(sperrText()).toHaveTextContent('Modul Einsatzabschnitte gesperrt'));
    expect(btn).toBeDisabled();
  });

  it('Freigaben gescheitert: Fehler mit Neuladen statt leerem Einsatz oder ewigem Laden', async () => {
    mitEinheit();
    // Nicht nur einmal: jeder Baustein, der die Freigaben liest (etwa „Erwartet“, LLH-2295), holt
    // einen gescheiterten Stand beim Einhängen neu, und der Fehler bliebe nicht stehen.
    vi.mocked(ladeModulFreigaben).mockRejectedValue(new ApiError(500, 'kaputt'));
    vi.mocked(listeEinheiten).mockClear();
    setup();
    const band = await waitFor(() => {
      const b = document.querySelector<HTMLElement>('[data-lfh="kraefte-kennzahlen"]');
      expect(b).not.toBeNull();
      return b!;
    });
    const knopf = await within(band).findByRole('button', { name: 'Erneut abrufen' });
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte/)).toBeNull();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/i })).toBeDisabled();
    expect(listeEinheiten).not.toHaveBeenCalled();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    fireEvent.click(knopf);
    await waitFor(async () => expect(wert(await kennzahl('Einheiten'))).toHaveTextContent(/^1$/));
  });

  it('Aufträge gesperrt: kein Abruf, die Zeile nennt das Modul sichtbar', async () => {
    mitEinheit();
    sperre('auftraege');
    vi.mocked(listeOffeneAuftraege).mockClear();
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() => expect(within(z).getByText('Modul Aufträge gesperrt')).toBeVisible());
    expect(listeOffeneAuftraege).not.toHaveBeenCalled();
  });
});

/** LLH-1826: der Filter steht in der Adresse und überlebt Weg und Zurück. */
describe('KraefteuebersichtPage — Filter in der Adresse (LLH-1826)', () => {
  function OrtSuche() {
    return <output data-testid="ort-suche">{useLocation().search}</output>;
  }
  function setupMit(route = '/einsaetze/1/kraefteuebersicht') {
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/kraefteuebersicht"
          element={
            <>
              <OrtSuche />
              <KraefteuebersichtPage />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }
  const ort = () => screen.getByTestId('ort-suche').textContent;

  it('der gewählte Abschnitt steht in der Adresse', async () => {
    mitEinheit();
    setupMit();
    await waehleAbschnitt('Abschnitt Nord');
    await waitFor(() => expect(ort()).toBe(`?filter_abschnitt=${ABSCHNITT_A1.id}`));
  });

  it('eine Adresse mit Abschnitt, Suche und Sicht zeigt den Filter gesetzt', async () => {
    mitEinheit();
    setupMit(
      `/einsaetze/1/kraefteuebersicht?filter_abschnitt=${ABSCHNITT_A1.id}&q=Florian&sicht=frei`,
    );
    await waitFor(() => expect(werkzeuge()).not.toBeNull());
    const w = within(werkzeuge());
    expect(await w.findByText('Abschnitt: Abschnitt Nord')).toBeInTheDocument();
    expect(w.getByText('Suche: „Florian"')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Einheiten und Kräfte durchsuchen' })).toHaveValue(
      'Florian',
    );
    expect(screen.getByRole('radio', { name: 'Frei' })).toBeChecked();
  });

  it('alte Adressen mit ohne_auftrag oder rueckmeldung_fehlt landen in der passenden Sicht', async () => {
    mitEinheit();
    setupMit('/einsaetze/1/kraefteuebersicht?rueckmeldung_fehlt=1');
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Aufmerksamkeit' })).toBeChecked(),
    );
  });

  it('„Filter zurücksetzen“ leert die Adresse', async () => {
    mitEinheit();
    setupMit(`/einsaetze/1/kraefteuebersicht?filter_abschnitt=${ABSCHNITT_A1.id}&sicht=frei`);
    fireEvent.click(await screen.findByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(ort()).toBe(''));
  });

  it('ein Abschnitt, den es im Einsatz nicht gibt, filtert nicht (Entwurf D3)', async () => {
    mitEinheit();
    setupMit('/einsaetze/1/kraefteuebersicht?filter_abschnitt=999');
    await warteAufZeile('eh-20');
    expect(screen.queryByText(/^Abschnitt:/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Filter zurücksetzen' })).toBeNull();
  });

  it('ein unbekannter Abschnitt wird verworfen', async () => {
    mitEinheit();
    setupMit('/einsaetze/1/kraefteuebersicht?filter_abschnitt=abc');
    await warteAufZeile('eh-20');
    expect(screen.queryByText(/^Abschnitt:/)).toBeNull();
  });
});

describe('KraefteuebersichtPage — Dienstzeiten in der Sicht „Aufmerksamkeit“ (LLH-2501)', () => {
  /** Einheit 20 mit frischer Rückmeldung: ohne Dienst-Befund steht sie in keiner Sicht. */
  function mitEinheitGemeldet() {
    mitEinheit();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, 30)],
    });
  }
  const seitStunden = (stunden: number, minuten: number) => [
    {
      einheit_id: 20,
      perioden: [
        {
          beginn_at: dayjs
            .utc()
            .subtract(stunden, 'hour')
            .subtract(minuten, 'minute')
            .format('YYYY-MM-DD HH:mm:ss'),
          anker: 'alarmierung' as const,
        },
      ],
    },
  ];
  const zahl = (name: string) =>
    screen.getByRole('radio', { name }).querySelector('[data-lfh="segment-zahl"]')?.textContent ??
    null;

  it('eine Einheit, deren einziger Befund „Dienst zu lang“ ist, steht in der Sicht', async () => {
    mitEinheitGemeldet();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(seitStunden(12, 20));
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(zahl('Aufmerksamkeit')).toBe('1'));
    fireEvent.click(screen.getByRole('radio', { name: 'Aufmerksamkeit' }));
    await warteAufZeile('eh-20');
    const hinweis = await waitFor(() => {
      const h = document.querySelector('[data-lfh="einheit-hinweis"]');
      expect(h).not.toBeNull();
      return h as HTMLElement;
    });
    expect(hinweis).toHaveTextContent(/^Dienst zu lang, 12 h 2\d min$/);
    expect(hinweis).toHaveAttribute('data-ton', 'achtung');
  });

  it('ohne Befund zählt die Sicht die Einheit nicht', async () => {
    mitEinheitGemeldet();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(seitStunden(1, 0));
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(zahl('Aufmerksamkeit')).toBe('0'));
  });

  it('scheitern die Dienstzeiten, ist „Aufmerksamkeit“ gesperrt und nennt den Grund', async () => {
    mitEinheitGemeldet();
    vi.mocked(listeEinheitenPerioden).mockRejectedValue(new Error('kaputt'));
    setup();
    await warteAufZeile('eh-20');
    const seg = screen.getByRole('radio', { name: 'Aufmerksamkeit' });
    await waitFor(() => expect(seg).toHaveAttribute('aria-disabled', 'true'));
    expect(seg).toHaveAccessibleDescription('Dienstzeiten nicht abrufbar');
    expect(zahl('Aufmerksamkeit')).toBeNull();
  });

  it('solange die Grenzwerte laden, blitzt das Segment nicht grau auf', async () => {
    mitEinheitGemeldet();
    vi.mocked(ladeZeitachseGrenzwerte).mockReturnValue(new Promise(() => {}));
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(ladeZeitachseGrenzwerte).toHaveBeenCalled());
    expect(screen.getByRole('radio', { name: 'Aufmerksamkeit' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(zahl('Aufmerksamkeit')).toBeNull();
  });
});

describe('KraefteuebersichtPage — „Ablösung planen“ am Dienst-Hinweis (LLH-2501)', () => {
  const zuLang = () => [
    {
      einheit_id: 20,
      perioden: [
        {
          beginn_at: dayjs.utc().subtract(13, 'hour').format('YYYY-MM-DD HH:mm:ss'),
          anker: 'alarmierung' as const,
        },
      ],
    },
  ];

  it('springt auf die laufende Schicht der Einheit', async () => {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(zuLang());
    vi.mocked(listeAbloesungen).mockResolvedValue([
      { id: 5, einheit_id: 20, erbende_einheiten: [] } as unknown as Abloesung,
    ]);
    setup();
    const sb = await oeffneZeile('eh-20');
    const knopf = await within(sb).findByRole('button', { name: 'Ablösung planen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    fireEvent.click(knopf);
    expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/abloesung?schicht=5');
    expect(listeAbloesungen).toHaveBeenCalledWith(1, 'laufend');
  });

  it('ohne Freigabe der Ablösung gesperrt mit Kurzgrund, ohne Abruf', async () => {
    mitEinheit();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ abloesung: { sichtbar: false, zugriff: false } }),
    );
    vi.mocked(listeEinheitenPerioden).mockResolvedValue(zuLang());
    setup();
    const sb = await oeffneZeile('eh-20');
    const knopf = await within(sb).findByRole('button', { name: 'Ablösung planen' });
    expect(knopf).toBeDisabled();
    expect(within(sb).getByText('Keine Berechtigung')).toBeInTheDocument();
    expect(listeAbloesungen).not.toHaveBeenCalled();
  });
});

/** LLH-2297: der Kräfteverlauf als eigene Ansicht der Adresse. */
describe('KraefteuebersichtPage — Verlauf (LLH-2297)', () => {
  afterEach(() => localStorage.removeItem('lfh:kraefte:darstellung'));
  function OrtSuche() {
    return <output data-testid="ort-suche">{useLocation().search}</output>;
  }
  function setupMit(route = '/einsaetze/1/kraefteuebersicht') {
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/kraefteuebersicht"
          element={
            <>
              <OrtSuche />
              <KraefteuebersichtPage />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }
  const verlauf = () => document.querySelector<HTMLElement>('[data-lfh="kraefteverlauf"]');
  const beginn = wire(dayjs().subtract(3, 'hour'));
  const eintreffen = wire(dayjs().subtract(150, 'minute'));
  function mitPerioden() {
    mitEinheit();
    vi.mocked(listeEinheitenPerioden).mockResolvedValue([
      {
        einheit_id: 20,
        perioden: [{ anker: 'alarmierung', beginn_at: beginn, eintreffen_at: eintreffen }],
      },
    ]);
    vi.mocked(listePersonalPerioden).mockResolvedValue(
      [1, 2, 3].map((id) => ({
        personal_id: id,
        perioden: [{ anker: 'alarmierung' as const, beginn_at: beginn, eintreffen_at: eintreffen }],
      })),
    );
  }

  it('„Verlauf“ steht in der Adresse, zeigt Stärke und Ereignisse statt Liste und Filter', async () => {
    mitPerioden();
    setupMit();
    await warteAufZeile('eh-20');
    fireEvent.click(screen.getByRole('radio', { name: 'Verlauf' }));
    await waitFor(() =>
      expect(screen.getByTestId('ort-suche').textContent).toBe('?ansicht=verlauf'),
    );
    await waitFor(() => expect(verlauf()).not.toBeNull());
    expect(liste()).toBeNull();
    expect(screen.queryByPlaceholderText('Suche...')).toBeNull();
    expect(blatt()).toBeNull();
    const v = within(verlauf()!);
    await waitFor(() => expect(v.getByRole('img', { name: /Stärke .*: 3/ })).toBeInTheDocument());
    const ereignisse = verlauf()!.querySelectorAll('[data-lfh="kraefteverlauf-ereignis"]');
    expect([...ereignisse].map((e) => e.textContent)).toEqual([
      expect.stringMatching(/Eintreffen.*±0 · Stärke 3/),
      expect.stringMatching(/Alarmierung.*\+3 · Stärke 3/),
    ]);
    // Der Name öffnet den Seitenblick der Einheit.
    fireEvent.click(v.getAllByRole('button', { name: EINHEIT_E10.name })[0]);
    expect(await warteAufSeitenblick()).toBeInTheDocument();
  });

  it('die Adresse öffnet den Verlauf direkt; „Liste“ nimmt ihn wieder heraus', async () => {
    mitPerioden();
    setupMit('/einsaetze/1/kraefteuebersicht?ansicht=verlauf');
    await waitFor(() => expect(verlauf()).not.toBeNull());
    expect(screen.getByRole('radio', { name: 'Verlauf' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Liste' }));
    await waitFor(() => expect(screen.getByTestId('ort-suche').textContent).toBe(''));
    await warteAufZeile('eh-20');
    expect(verlauf()).toBeNull();
  });

  it('ohne Personal-Freigabe stehen die Einheiten, die Stärke heißt „nicht freigegeben“', async () => {
    mitPerioden();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ personal: { zugriff: false } }),
    );
    setupMit('/einsaetze/1/kraefteuebersicht?ansicht=verlauf');
    await waitFor(() => expect(verlauf()).not.toBeNull());
    const v = within(verlauf()!);
    expect(await v.findAllByText('Personal nicht freigegeben')).not.toHaveLength(0);
    expect(listePersonalPerioden).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(verlauf()!.querySelectorAll('[data-lfh="kraefteverlauf-zeile"]')).toHaveLength(1),
    );
  });
});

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
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { freigabenFixture } from '../test/fixtures';
import {
  listAufgeloesteEinheiten,
  listeEinheiten,
  entlasseEinheit,
  ladeEinheitEntlassung,
  loeseEinheitAuf,
  nimmEinheitEntlassungZurueck,
  patcheEinheit,
  setzeEinheitStatus,
} from '../api/einheiten';
import {
  listeEinsatzPersonal,
  listEntlassenesPersonal,
  platzierePerson,
} from '../api/einsatzPersonal';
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
import { offenesMenue, waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';

dayjs.extend(utc);

vi.mock('../api/einsaetze', () => ({ ladeEinsatz: vi.fn(), ladeModulFreigaben: vi.fn() }));
vi.mock('../api/einheiten', () => ({
  listeEinheiten: vi.fn(),
  listAufgeloesteEinheiten: vi.fn(),
  setzeEinheitStatus: vi.fn(),
  patcheEinheit: vi.fn(() => Promise.resolve({})),
  loeseEinheitAuf: vi.fn(() => Promise.resolve()),
  ladeEinheitEntlassung: vi.fn(),
  entlasseEinheit: vi.fn(() => Promise.resolve({ ruecknahme_bis: '2026-12-09 10:10:00' })),
  nimmEinheitEntlassungZurueck: vi.fn(() => Promise.resolve({ ausgelassen: [] })),
}));
// Der Dialog „Einheit bilden“ hat eigene Tests (`kraefte/EinheitBildenDialog.test.tsx`); hier
// zählt nur, dass der Kopfknopf ihn öffnet statt wegzuführen (LLH-2542).
vi.mock('../kraefte/EinheitBildenDialog', () => ({
  default: ({ offen }: { offen: boolean }) =>
    offen ? <div role="dialog" aria-label="Einheit bilden" /> : null,
}));
vi.mock('../api/einsatzPersonal', () => ({
  listeEinsatzPersonal: vi.fn(),
  listEntlassenesPersonal: vi.fn(),
  platzierePerson: vi.fn(() => Promise.resolve()),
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
  vi.mocked(listAufgeloesteEinheiten).mockResolvedValue([]);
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

// ── Hilfen: Tafel, Meldeblatt, Seitenblick, Fragen ─────────────────────────────

/** Die Tafel am Schirm (LLH-2540). */
const liste = () =>
  document.querySelector<HTMLElement>('[data-lfh="kraefte-tafel"]:not([aria-busy])');
/** Das Meldeblatt — der Baum, nur auf Papier sichtbar, aber immer im DOM (D9). */
const blatt = () => document.querySelector<HTMLElement>('[data-lfh="meldeblatt-druck"]');
const listenZeile = (schluessel: string) =>
  liste()?.querySelector<HTMLElement>(`[data-lfh="tafel-karte"][data-key="${schluessel}"]`) ?? null;
const blattZeile = (schluessel: string) =>
  blatt()?.querySelector<HTMLElement>(`[data-row-key="${schluessel}"]`) ?? null;

/** Wartet, bis die Tafel die Karte trägt, und gibt sie zurück. */
async function warteAufZeile(schluessel: string): Promise<HTMLElement> {
  return waitFor(() => {
    const z = listenZeile(schluessel);
    expect(z, `Karte ${schluessel} fehlt`).not.toBeNull();
    return z!;
  });
}

/** Eine Frage der Fragezeile. */
async function frage(name: RegExp | string): Promise<HTMLElement> {
  return screen.findByRole('button', { name: typeof name === 'string' ? new RegExp(name) : name });
}
const fragenZahl = (f: HTMLElement) => f.querySelector('[data-lfh="frage-zahl"]');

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

/**
 * Öffnet den Seitenblick einer Einheit über „Ansehen“ im ⋮ der Karte; der Klick in die Karte führt
 * seit LLH-2542 in den Arbeitsplatz der Einheit. Eine Zeile ohne Einheit („Ohne Einheit“) hat kein
 * ⋮, dort öffnet weiter der Klick.
 */
async function oeffneZeile(schluessel: string) {
  const z = await warteAufZeile(schluessel);
  const name = z.getAttribute('aria-label');
  const menue = name ? within(z).queryByRole('button', { name: `Aktionen zu ${name}` }) : null;
  if (!menue) {
    fireEvent.click(z.querySelector('[data-lfh="tafel-lage"]')!);
    return warteAufSeitenblick();
  }
  await waehleMenueEintrag(menue, 'Ansehen');
  const blick = await warteAufSeitenblick();
  return blick;
}

/** „In Lagebericht übernehmen“, sobald alle Listen geladen sind (LLH-1462). */
async function uebernahmeBereit() {
  const btn = await screen.findByRole('button', { name: /In Lagebericht übernehmen/i });
  await waitFor(() => expect(btn).toBeEnabled());
  return btn;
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
  it('trägt den Titel „Kräfte“ mit Stärke, Einheiten und Fahrzeugen im Kopf (LLH-2540)', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    expect(await screen.findByRole('heading', { name: 'Kräfte' })).toBeInTheDocument();
    const kopf = await seitenkopf();
    await waitFor(() => expect(kopf.getByText('0/0/1//1')).toBeInTheDocument());
    expect(kopf.getByText('1 Einheit · 1 Fahrzeug')).toBeInTheDocument();
  });

  it('der Umschalter Tafel · Personen · Verlauf steht im Kopf; Personen führt zur Ansicht Personen', async () => {
    setup();
    const ansicht = await screen.findByRole('radiogroup', { name: 'Ansicht' });
    expect(
      within(ansicht)
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual(['Tafel', 'Personen', 'Verlauf']);
    fireEvent.click(within(ansicht).getByRole('radio', { name: 'Personen' }));
    expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/kraefteuebersicht?ansicht=personen');
  });

  it('die gewählte Frage geht mit in die Ansicht Personen und filtert dort (LLH-2547)', async () => {
    setupMitSprung('?frage=frei');
    const ansicht = await screen.findByRole('radiogroup', { name: 'Ansicht' });
    fireEvent.click(within(ansicht).getByRole('radio', { name: 'Personen' }));
    expect(navigiere).toHaveBeenCalledWith(
      '/einsaetze/1/kraefteuebersicht?ansicht=personen&frage=frei',
    );
  });

  it('„Einheit bilden“ ist die eine Primäraktion und öffnet den Dialog hier (LLH-2542)', async () => {
    setup();
    const kopf = await waitFor(() => {
      const k = document.querySelector('[data-lfh="seitenkopf-aktionen"]') as HTMLElement;
      expect(k).not.toBeNull();
      return k;
    });
    const knopf = within(kopf).getByRole('button', { name: 'Einheit bilden' });
    expect(kopf.querySelectorAll('.ant-btn-primary')).toHaveLength(1);
    expect(knopf).toHaveClass('ant-btn-primary');
    // Kein erklärender Tooltip (LFH-1078); ein `title` nur als Sperrgrund.
    expect(knopf).not.toHaveAttribute('title');
    navigiere.mockClear();
    fireEvent.click(knopf);
    expect(await screen.findByRole('dialog', { name: 'Einheit bilden' })).toBeInTheDocument();
    expect(navigiere).not.toHaveBeenCalled();
  });

  it('ohne Schreibrecht kein „Einheit bilden“, kein „Personal disponieren“ und keine Lagebericht-Übernahme', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    await screen.findByRole('button', { name: /Drucken/i });
    expect(screen.queryByRole('button', { name: /^Einheit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Personal disponieren/i })).toBeNull();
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

  it('Kaltstart ohne Netz: Tafel „nicht abrufbar“ und Fragen „Stand unbekannt“, keine Nullen', async () => {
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
    expect((await screen.findAllByText('Daten nicht abrufbar'))[0]).toBeInTheDocument();
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte im Einsatz/)).toBeNull();
    for (const titel of ['Wer ist da', 'Wer ist frei', 'Ausfall']) {
      const f = await frage(titel);
      expect(f).toHaveTextContent(/Stand unbekannt/);
      expect(fragenZahl(f)).not.toHaveTextContent(/\b0\b/);
    }
    expect(listeEinheiten).not.toHaveBeenCalled();
  });
});

/**
 * Tastaturweg in den Arbeitsplatz (LLH-2249, seit LLH-2542): der Klick in die Karte ist nur Komfort
 * für Maus und Tippen. Das Tastaturziel der Karte ist der Einheitenname, ein Knopf in den
 * Arbeitsplatz der Einheit; der Seitenblick bleibt über „Ansehen“ im ⋮ der Karte.
 */
describe('KraefteuebersichtPage — Einheit öffnen per Tastatur (LLH-2249, LLH-2542)', () => {
  it('der Einheitenname ist fokussierbar und öffnet mit Enter den Arbeitsplatz', async () => {
    const user = userEvent.setup();
    mitEinheit();
    setup();
    const zeile = await warteAufZeile('eh-20');
    const name = within(zeile).getByRole('button', { name: '1. Zug' });
    expect(within(zeile).queryByRole('link', { name: '1. Zug' })).toBeNull();
    act(() => name.focus());
    expect(name).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einheiten/20'));
    expect(seitenblick()).toBeNull();
  });

  it('auch mit der Leertaste', async () => {
    const user = userEvent.setup();
    mitEinheit();
    setup();
    const name = within(await warteAufZeile('eh-20')).getByRole('button', { name: '1. Zug' });
    act(() => name.focus());
    await user.keyboard(' ');
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einheiten/20'));
  });

  it('ein Klick in die Karte öffnet den Arbeitsplatz', async () => {
    mitEinheit();
    setup();
    const z = await warteAufZeile('eh-20');
    fireEvent.click(z.querySelector('[data-lfh="tafel-lage"]')!);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/einheiten/20'));
  });

  it('eine nicht eingeteilte Person öffnet „Ohne Einheit“ über „Ansehen“ an ihrem Namen (LLH-2541)', async () => {
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([PERSON_P1]);
    setup();
    const name = await screen.findByRole('button', { name: /^P1/ });
    expect(name.closest('[data-lfh="tafel-person-frei"]')).not.toBeNull();
    await waehleMenueEintrag(name, 'Ansehen');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('Ohne Einheit');
  });

  it('„Ansehen“ im ⋮ öffnet den Seitenblick, der nach Einheiten führt', async () => {
    mitEinheit();
    setup();
    await oeffneZeile('eh-20');
    expect(seitenblickTitel()).toBe('1. Zug');
    expect(
      within(document.querySelector<HTMLElement>('.ant-drawer-open')!).getByRole('button', {
        name: 'In Einheiten öffnen',
      }),
    ).toBeEnabled();
  });
});

describe('KraefteuebersichtPage — Seitenblick (LLH-2241 D6)', () => {
  it('„Ansehen“ öffnet die Einheit mit Fahrzeugen, Besatzung und Untereinheiten', async () => {
    mitBaum();
    setup();
    const sb = await oeffneZeile('eh-20');
    expect(seitenblickTitel()).toBe('1. Zug');
    expect(listenZeile('eh-20')).toHaveAttribute('data-gewaehlt', 'true');
    expect(blickMittel('ef-30')).toHaveTextContent('FW 1/44-1');
    expect(blickMittel('ep-2')).toHaveTextContent('Meier');
    // Die Person der Gruppe gehört der Gruppe, nicht dem Zug.
    expect(blickMittel('ep-3')).toBeNull();
    fireEvent.click(within(sb).getByRole('button', { name: '1. Gruppe' }));
    await waitFor(() => expect(seitenblickTitel()).toBe('1. Gruppe'));
    await waitFor(() => expect(blickMittel('ep-3')).toHaveTextContent('Schulz'));
    expect(listenZeile('eh-21')).toHaveAttribute('data-gewaehlt', 'true');
  });

  describe('Handstatus einer Einheit ohne Fahrzeug (LFH-609, LFH-1077)', () => {
    async function waehleS2() {
      const sb = await oeffneZeile('eh-20');
      fireEvent.click(await within(sb).findByRole('button', { name: /Fachberater/ }));
      const menue = await waitFor(() => {
        const m = offenesMenue().querySelector<HTMLElement>('[role="menu"]');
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
        const m = offenesMenue().querySelector<HTMLElement>('[role="menu"]');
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
      const m = offenesMenue().querySelector<HTMLElement>('[role="menu"]');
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

describe('KraefteuebersichtPage — Lagebericht und Entlassene', () => {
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

  it('führt aufgelöste Einheiten eingeklappt unter der Tafel, der Name öffnet ihre Ansicht (LLH-2542)', async () => {
    vi.mocked(listAufgeloesteEinheiten).mockResolvedValue([
      {
        ...EINHEIT_E10,
        id: 99,
        name: 'Alter Zug',
        typ_label: 'Zug',
        aufgeloest_at: '2026-05-26 15:00:00',
        aufgeloest_von: 1,
      },
    ]);
    setup();
    const kopf = await screen.findByRole('button', { name: /Aufgelöst \(1\)/ });
    expect(kopf).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(kopf);
    const liste = await screen.findByRole('list', { name: 'Aufgelöst' });
    // Die lesende Ansicht der aufgelösten Einheit (LLH-1266) liegt auf ihrem Arbeitsplatz.
    expect(within(liste).getByRole('link', { name: 'Alter Zug' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/99',
    );
    expect(within(liste).queryByRole('button')).toBeNull();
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
    expect(liste()!.closest('.kraefte-no-print')).not.toBeNull();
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

  it('trägt den gemeinsamen Druckkopf: „Kräfte“, Einsatz, Stand als DTG, Umfang und druckende Person', async () => {
    mitEinheit();
    setup();
    const kopf = await druckkopf();
    expect(within(kopf).getByRole('heading', { level: 1, hidden: true })).toHaveTextContent(
      'Kräfte',
    );
    expect(within(kopf).getByText('Testeinsatz')).toBeInTheDocument();
    const stand = within(kopf).getByText('Stand').nextElementSibling as HTMLElement;
    expect(stand.textContent).toMatch(/^\d{6}[a-z]{3}\d{2}$/);
    expect(within(kopf).getByText('Gedruckt von')).toBeInTheDocument();
    expect(await within(kopf).findByText(/Einheit · Stärke/)).toBeInTheDocument();
    expect(kopf).toHaveClass('druckkopf--nur-druck');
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

describe('KraefteuebersichtPage — Rückmeldung am Hinweis erfassen (LLH-2274)', () => {
  it('„Keine Rückmeldung“ auf der Karte öffnet die vorbelegte Erfassung', async () => {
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

  it('abgeschlossen: gesperrt mit Grund, die Karte bleibt Text', async () => {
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
  it('gesperrte Einheiten: Kopfknopf „Einheit bilden“ gesperrt mit Grund, keine Leeraktion', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einheiten: { zugriff: false } }),
    );
    setup();
    const knopf = await screen.findByRole('button', { name: 'Einheit bilden' });
    await waitFor(() => expect(knopf).toBeDisabled());
    expect(knopf).toHaveAttribute('title', 'Keine Berechtigung');
    expect(screen.queryByRole('link', { name: 'Einheit bilden' })).toBeNull();
    expect((await screen.findAllByText('Modul Einheiten gesperrt'))[0]).toBeInTheDocument();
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
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('button', { name: 'Einheit bilden' })).toBeEnabled();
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
  it('öffnet den Seitenblick der Einheit, markiert die Karte und räumt den Parameter', async () => {
    mitBaum();
    setupMitSprung('?einheit=20');
    await warteAufSeitenblick();
    expect(seitenblickTitel()).toBe('1. Zug');
    await waitFor(() => expect(listenZeile('eh-20')).toHaveAttribute('data-gewaehlt', 'true'));
    expect(listenZeile('eh-21')).not.toHaveAttribute('data-gewaehlt');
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

  it('eine unbekannte Einheit öffnet nichts und zeigt den Hinweis', async () => {
    mitBaum();
    setupMitSprung('?einheit=99');
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/kraefteuebersicht$/),
    );
    await warteAufZeile('eh-21');
    expect(seitenblick()).toBeNull();
    expect(liste()!.querySelector('[data-gewaehlt]')).toBeNull();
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

  it('Personal gesperrt: kein Abruf, Stärke und Namen unbekannt, die Fragen zählen Einheiten', async () => {
    mitEinheit();
    sperre('personal');
    vi.mocked(listeEinsatzPersonal).mockClear();
    vi.mocked(listEntlassenesPersonal).mockClear();
    setup();
    const z = await warteAufZeile('eh-20');
    expect(z.querySelector('[data-lfh="tafel-staerke"]')).toHaveTextContent('—');
    const da = await frage('Wer ist da');
    await waitFor(() => expect(da).toHaveTextContent('1 Einheit'));
    expect(screen.queryByText(/Stand unbekannt/)).toBeNull();
    expect(await within(await druckkopf()).findByText('1 Einheit · Stärke —')).toBeInTheDocument();
    expect(sperrText()).toHaveTextContent('Modul Personal gesperrt');
    // Ein Bericht ohne Personal meldete eine falsche Stärke.
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Personal disponieren/i })).toBeNull();
    expect(listeEinsatzPersonal).not.toHaveBeenCalled();
    expect(listEntlassenesPersonal).not.toHaveBeenCalled();
  });

  it('Personal noch ohne Daten: Stärke unbekannt, nie 0', async () => {
    mitEinheit();
    vi.mocked(listeEinsatzPersonal).mockReturnValue(new Promise(() => {}));
    setup();
    const z = await warteAufZeile('eh-20');
    expect(z.querySelector('[data-lfh="tafel-staerke"]')).toHaveTextContent('—');
    expect(z).not.toHaveTextContent('0/0/0//0');
    const kopf = await seitenkopf();
    expect(kopf.queryByText('0/0/0//0')).toBeNull();
  });

  it('Fahrzeuge gesperrt: kein Abruf, die Sperre nennt das Modul, keine Fahrzeugzahl im Kopf', async () => {
    mitEinheit();
    sperre('fahrzeuge');
    vi.mocked(listeEinsatzFahrzeuge).mockClear();
    setup();
    await warteAufZeile('eh-20');
    await waitFor(() => expect(sperrText()).toHaveTextContent('Modul Fahrzeuge gesperrt'));
    expect((await seitenkopf()).getByText('1 Einheit')).toBeInTheDocument();
    expect(screen.queryByText(/Stand unbekannt/)).toBeNull();
    expect(listeEinsatzFahrzeuge).not.toHaveBeenCalled();
  });

  it('Einheiten gesperrt: kein Abruf, Fläche und Fragen nennen das Modul, keine „0 Einheiten“', async () => {
    mitEinheit();
    sperre('einheiten');
    vi.mocked(listeEinheiten).mockClear();
    vi.mocked(listeEinheitenPerioden).mockClear();
    setup();
    expect((await screen.findAllByText('Modul Einheiten gesperrt'))[0]).toBeInTheDocument();
    const da = await frage('Wer ist da');
    await waitFor(() => expect(da).toHaveTextContent('Einheiten nicht freigegeben'));
    expect(fragenZahl(da)).toHaveTextContent('—');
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
    const knopf = await screen.findByRole('button', { name: 'Erneut abrufen' });
    expect(screen.queryByText(/Keine Einheiten und keine Kräfte/)).toBeNull();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/i })).toBeDisabled();
    expect(listeEinheiten).not.toHaveBeenCalled();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    fireEvent.click(knopf);
    await warteAufZeile('eh-20');
  });

  it('Aufträge gesperrt: kein Abruf, die Karte nennt das Modul sichtbar', async () => {
    mitEinheit();
    sperre('auftraege');
    vi.mocked(listeOffeneAuftraege).mockClear();
    setup();
    const z = await warteAufZeile('eh-20');
    await waitFor(() => expect(within(z).getByText('Modul Aufträge gesperrt')).toBeVisible());
    expect(listeOffeneAuftraege).not.toHaveBeenCalled();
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

  it('„Verlauf“ steht in der Adresse, zeigt Stärke und Ereignisse statt Tafel und Fragen', async () => {
    mitPerioden();
    setupMit();
    await warteAufZeile('eh-20');
    fireEvent.click(screen.getByRole('radio', { name: 'Verlauf' }));
    await waitFor(() =>
      expect(screen.getByTestId('ort-suche').textContent).toBe('?ansicht=verlauf'),
    );
    await waitFor(() => expect(verlauf()).not.toBeNull());
    expect(liste()).toBeNull();
    expect(document.querySelector('[data-lfh="fragezeile"]')).toBeNull();
    expect(blatt()).toBeNull();
    const v = within(verlauf()!);
    await waitFor(() => expect(v.getByRole('img', { name: /Stärke .*: 3/ })).toBeInTheDocument());
    const ereignisse = verlauf()!.querySelectorAll('[data-lfh="kraefteverlauf-ereignis"]');
    expect([...ereignisse].map((e) => e.textContent)).toEqual([
      expect.stringMatching(/Eintreffen.*±0 · Stärke 3/),
      expect.stringMatching(/Alarmierung.*\+3 · Stärke 3/),
    ]);
    // Der Name öffnet den Arbeitsplatz der Einheit (LLH-2542).
    fireEvent.click(v.getAllByRole('button', { name: EINHEIT_E10.name })[0]);
    await waitFor(() =>
      expect(navigiere).toHaveBeenCalledWith(`/einsaetze/1/einheiten/${EINHEIT_E10.id}`),
    );
  });

  it('die Adresse öffnet den Verlauf direkt; „Tafel“ nimmt ihn wieder heraus', async () => {
    mitPerioden();
    setupMit('/einsaetze/1/kraefteuebersicht?ansicht=verlauf');
    await waitFor(() => expect(verlauf()).not.toBeNull());
    expect(screen.getByRole('radio', { name: 'Verlauf' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Tafel' }));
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

describe('KraefteuebersichtPage — Tafel nach Abschnitten (LLH-2540)', () => {
  it('stellt die Einheit in die Spalte ihres Abschnitts; Untereinheiten stehen eingerückt in der Karte', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    expect(z.closest('[data-lfh="tafel-spalte"]')).toHaveAttribute('data-key', 'sp-10');
    const unter = await warteAufZeile('eh-21');
    expect(z.contains(unter)).toBe(true);
    expect(unter).toHaveAttribute('data-tiefe', '1');
    // Besatzung als Kurzname mit „EF“ für den Einheitsführer.
    expect(within(z).getAllByText('Meier')[0]).toBeInTheDocument();
    expect(z.querySelector('[data-lfh="tafel-mittel"]')).toHaveTextContent(/EF/);
    // Keine Einheit ohne Abschnitt, nichts Erwartetes: keine Spalte „Ohne Abschnitt“.
    expect(document.querySelector('[data-lfh="tafel-spalte"][data-key="sp-ohne"]')).toBeNull();
  });

  it('zeigt den jüngsten offenen Auftrag der Einheit als Deeplink', async () => {
    mitEinheit();
    vi.mocked(listeOffeneAuftraege).mockResolvedValue([AUFTRAG_A3]);
    setup();
    const z = await warteAufZeile('eh-20');
    const link = await waitFor(() => {
      const a = z.querySelector<HTMLAnchorElement>('[data-lfh="tafel-auftrag"] a');
      expect(a).not.toBeNull();
      return a!;
    });
    expect(link.getAttribute('href')).toMatch(/\/einsaetze\/1\/auftraege\?auftrag=/);
  });

  it('Leerzustand mit Aktion „Einheit bilden“', async () => {
    setup();
    // Einmal am Schirm, einmal im (am Schirm verborgenen) Meldeblatt.
    expect(await screen.findAllByText('Keine Einheiten und keine Kräfte im Einsatz')).toHaveLength(
      2,
    );
    expect(screen.queryByText('Daten nicht abrufbar')).toBeNull();
    // Die Leeraktion öffnet denselben Dialog wie der Kopfknopf (LLH-2542).
    const [, leeraktion] = screen.getAllByRole('button', { name: 'Einheit bilden' });
    navigiere.mockClear();
    fireEvent.click(leeraktion);
    expect(await screen.findByRole('dialog', { name: 'Einheit bilden' })).toBeInTheDocument();
    expect(navigiere).not.toHaveBeenCalled();
  });

  it('Zugesagtes steht als „Erwartet“ vorn unter „Ohne Abschnitt“ mit „Eintreffen buchen“', async () => {
    mitEinheit();
    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({
        id: 7,
        eintreffen_erwartet_at: dayjs.utc().add(20, 'minute').format('YYYY-MM-DD HH:mm:ss'),
      }),
    ]);
    setup();
    const erwartet = await waitFor(() => {
      const e = document.querySelector<HTMLElement>('[data-lfh="tafel-erwartet"]');
      expect(e).not.toBeNull();
      return e!;
    });
    expect(erwartet.closest('[data-lfh="tafel-spalte"]')).toHaveAttribute('data-key', 'sp-ohne');
    expect(
      within(erwartet).getByRole('button', { name: 'Eintreffen buchen: 2× RTW' }),
    ).toBeEnabled();
    const f = await frage('Erwartet');
    await waitFor(() => expect(fragenZahl(f)).toHaveTextContent('+2'));
  });
});

describe('KraefteuebersichtPage — Fragezeile (LLH-2540)', () => {
  function mitFreiUndGebunden() {
    vi.mocked(listeAbschnitte).mockResolvedValue([ABSCHNITT_A1]);
    vi.mocked(listeEinheiten).mockResolvedValue([
      {
        ...EINHEIT_E10,
        status: STATUS_S4,
        fahrzeug_mitglieder: [{ ef_id: 30, funkrufname: 'FW 1/44-1', fahrzeugtyp: 'HLF 20' }],
      },
      {
        ...EINHEIT_E10,
        id: 22,
        name: '2. Zug',
        status: {
          quelle: 'hand' as const,
          status: {
            status_id: 102,
            label: '2 – Frei auf Wache',
            kategorie: 'verfuegbar' as const,
            fms_anker: 2,
            sortier: 20,
          },
          kategorie: 'verfuegbar' as const,
          seit: '2026-09-21 07:12:00',
          verteilung: [],
        },
      },
    ]);
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      { ...FAHRZEUG_F1, status_id: 104, status_kategorie: 'gebunden' },
    ]);
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([
      { ...PERSON_P1, id: 4, name: 'Frei Person', status_kategorie: 'verfuegbar' },
    ]);
  }

  function setupMitOrt(suche = '') {
    return setupMitSprung(suche);
  }

  it('zeigt sechs Fragen; „Wer ist frei“ zählt freie Einheiten und nicht eingeteilte Personen', async () => {
    mitFreiUndGebunden();
    setup();
    const gruppe = await screen.findByRole('group', { name: 'Fragen zur Lage der Kräfte' });
    expect(within(gruppe).getAllByRole('button')).toHaveLength(6);
    const frei = await frage('Wer ist frei');
    await waitFor(() => expect(fragenZahl(frei)).toHaveTextContent('2'));
    expect(frei).toHaveTextContent('1 Einheit · 1 Person');
  });

  it('„Wer ist frei“ hebt Treffer hervor, dämpft den Rest und blendet nichts aus; ein zweiter Klick hebt auf', async () => {
    mitFreiUndGebunden();
    setupMitOrt();
    await warteAufZeile('eh-22');
    const vorher = listenZeile('eh-20')!.getBoundingClientRect();
    const frei = await frage('Wer ist frei');
    await waitFor(() => expect(frei).toBeEnabled());
    fireEvent.click(frei);
    await waitFor(() => expect(frei).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByTestId('ort')).toHaveTextContent('frage=frei');
    expect(listenZeile('eh-22')).toHaveAttribute('data-treffer', 'true');
    expect(listenZeile('eh-20')).toHaveAttribute('data-gedaempft', 'true');
    expect(listenZeile('eh-20')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="tafel-person-frei"]')).toHaveAttribute(
      'data-treffer',
      'true',
    );
    // Kein Sprung (Prüfliste 12): die Karte bleibt, wo sie war.
    expect(listenZeile('eh-20')!.getBoundingClientRect()).toEqual(vorher);
    fireEvent.click(frei);
    await waitFor(() => expect(frei).toHaveAttribute('aria-pressed', 'false'));
    expect(listenZeile('eh-20')).not.toHaveAttribute('data-gedaempft');
    expect(screen.getByTestId('ort')).not.toHaveTextContent('frage=');
  });

  it('alte Adressen mit sicht=aufmerksamkeit wählen die drei Fragen nach Hinweisen', async () => {
    mitFreiUndGebunden();
    setupMitOrt('?sicht=aufmerksamkeit');
    await warteAufZeile('eh-20');
    for (const name of ['Ohne Rückmeldung', 'Ablösung fällig', 'Ausfall']) {
      expect(await frage(name)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(await frage('Wer ist frei')).toHaveAttribute('aria-pressed', 'false');
  });

  it('eine Rückmeldung in der Frist steht im Fuß der Karte und zählt nicht unter „Ohne Rückmeldung“', async () => {
    mitFreiUndGebunden();
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      einheiten: [rueckmeldungVon(20, 50)],
    });
    setup();
    const fuss = (await warteAufZeile('eh-20')).querySelector('[data-lfh="tafel-fuss"]')!;
    await waitFor(() => expect(fuss).toHaveTextContent('vor 10 min'));
    const rm = await frage('Ohne Rückmeldung');
    await waitFor(() => expect(fragenZahl(rm)).toHaveTextContent('1'));
  });

  it('„Ohne Rückmeldung“ zählt Einheiten ohne Rückmeldung in Alarm', async () => {
    mitFreiUndGebunden();
    setup();
    const rm = await frage('Ohne Rückmeldung');
    await waitFor(() => expect(fragenZahl(rm)).toHaveTextContent('2'));
    expect(rm).toHaveAttribute('data-ton', 'alarm');
  });

  it('403 auf Meldungen: „Ohne Rückmeldung“ gesperrt mit Grund, nie 0', async () => {
    mitFreiUndGebunden();
    vi.mocked(holeRueckmeldungen).mockRejectedValue(new ApiError(403, 'Keine Berechtigung'));
    setup();
    const rm = await frage('Ohne Rückmeldung');
    await waitFor(() => expect(rm).toBeDisabled());
    expect(fragenZahl(rm)).not.toHaveTextContent('0');
  });
});

describe('KraefteuebersichtPage — Umgliedern auf der Tafel (LLH-2541)', () => {
  beforeEach(() => {
    vi.mocked(platzierePerson).mockClear();
    vi.mocked(patcheEinheit).mockClear();
    vi.mocked(loeseEinheitAuf).mockClear();
  });

  /** Öffnet das Menü am Auslöser und gibt das offene Menü zurück. */
  async function oeffneMenue(ausloeser: HTMLElement) {
    await userEvent.click(ausloeser);
    await warteAufMenueFokus();
    return offenesMenue();
  }
  const quittung = () =>
    waitFor(() => {
      const q = document.querySelector<HTMLElement>('[data-lfh="tafel-quittung"]');
      expect(q, 'keine Quittung').not.toBeNull();
      return q!;
    });

  it('der Name ist ein Knopf; sein Menü trägt „In Einheit …“, „Aus Einheit lösen“, „Ansehen“', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    const name = within(z).getAllByRole('button', { name: 'Meier' })[0];
    const menue = await oeffneMenue(name);
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['In Einheit …', 'Aus Einheit lösen', 'Ansehen']);
  });

  it('„In Einheit …“ setzt die Person in drei Schritten um und quittiert mit Rückgängig', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    // 1: Name, 2: „In Einheit …“, 3: Ziel.
    await waehleMenueEintrag(
      within(z).getAllByRole('button', { name: 'Meier' })[0],
      'In Einheit …',
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Meier in Einheit …');
    await userEvent.click(within(dialog).getByRole('button', { name: '1. Gruppe' }));
    await waitFor(() =>
      expect(platzierePerson).toHaveBeenCalledWith(
        1,
        2,
        { unit_id: 21, vehicle_id: null },
        { unit_id: 20, vehicle_id: 30 },
      ),
    );
    const q = await quittung();
    expect(q).toHaveTextContent('Meier → 1. Gruppe');
    // Der Ladekreis bleibt in jsdom in seiner Ausblendung stehen und zählt zum Namen.
    await waitFor(() =>
      expect(within(q).getByRole('button', { name: /Rückgängig$/ })).toBeEnabled(),
    );
  });

  it('„Aus Einheit lösen“ gibt die Person frei', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-21');
    await waehleMenueEintrag(
      within(z).getByRole('button', { name: 'Schulz' }),
      'Aus Einheit lösen',
    );
    await waitFor(() =>
      expect(platzierePerson).toHaveBeenCalledWith(
        1,
        3,
        { unit_id: null, vehicle_id: null },
        { unit_id: 21, vehicle_id: null },
      ),
    );
    expect(await quittung()).toHaveTextContent('Schulz → Nicht eingeteilt');
  });

  it('das ⋮ der Karte trägt „Abschnitt“ mit Haken am eigenen und „Ohne Abschnitt“ zuletzt', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    const menue = await oeffneMenue(
      within(z).getAllByRole('button', { name: 'Aktionen zu 1. Zug' })[0],
    );
    await userEvent.hover(within(menue).getByRole('menuitem', { name: 'Abschnitt' }));
    const ohne = await screen.findByRole('menuitem', { name: 'Ohne Abschnitt' });
    const nord = screen.getByRole('menuitem', { name: /Abschnitt Nord/ });
    const unter = nord.closest('[role="menu"]')!;
    const eintraege = within(unter as HTMLElement).getAllByRole('menuitem');
    expect(eintraege[eintraege.length - 1]).toBe(ohne);
    expect(within(nord).getByRole('img', { name: 'gewählt' })).toBeInTheDocument();
    expect(within(ohne).queryByRole('img', { name: 'gewählt' })).toBeNull();
    await userEvent.click(ohne);
    await waitFor(() =>
      expect(patcheEinheit).toHaveBeenCalledWith(
        1,
        20,
        { abschnitt_id: null },
        { abschnitt_id: 10 },
      ),
    );
    expect(await quittung()).toHaveTextContent('1. Zug → Ohne Abschnitt');
  });

  it('„Auflösen …“ fragt mit der Folge und löst erst auf „Auflösen“ auf', async () => {
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    await waehleMenueEintrag(
      within(z).getAllByRole('button', { name: 'Aktionen zu 1. Zug' })[0],
      'Auflösen …',
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('1. Zug auflösen?');
    expect(dialog).toHaveTextContent('1 Untereinheit rückt eine Ebene hoch.');
    expect(loeseEinheitAuf).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Auflösen' }));
    await waitFor(() => expect(loeseEinheitAuf).toHaveBeenCalledWith(1, 20));
  });

  it('„Entlassen …“ fragt mit der Folge des Servers, entlässt mit ihren Mengen und nimmt zurück', async () => {
    const vorschau = {
      einheiten: [
        { id: 20, name: '1. Zug' },
        { id: 21, name: '1. Gruppe' },
      ],
      personal: [2, 3],
      fahrzeuge: [{ id: 30, funkrufname: 'Musterstadt 19-1' }],
      material: [],
      gesperrt: null,
    };
    vi.mocked(ladeEinheitEntlassung).mockResolvedValue(vorschau);
    vi.mocked(entlasseEinheit).mockClear();
    vi.mocked(nimmEinheitEntlassungZurueck).mockClear();
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    await waehleMenueEintrag(
      within(z).getAllByRole('button', { name: 'Aktionen zu 1. Zug' })[0],
      'Entlassen …',
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('1. Zug entlassen?');
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        '2 Personen und 19-1 verlassen den Einsatz. «1. Gruppe» wird mit aufgelöst.',
      ),
    );
    expect(entlasseEinheit).not.toHaveBeenCalled();
    const knopf = within(dialog).getByRole('button', { name: 'Entlassen' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(entlasseEinheit).toHaveBeenCalledWith(1, 20, vorschau));
    const q = await quittung();
    expect(q).toHaveTextContent('1. Zug entlassen');
    const zurueck = within(q).getByRole('button', { name: /Rückgängig$/ });
    await userEvent.click(zurueck);
    await waitFor(() => expect(nimmEinheitEntlassungZurueck).toHaveBeenCalledWith(1, 20));
  });

  it('„Entlassen …“ sperrt den Knopf, wenn ein Recht fehlt, und nennt den Grund', async () => {
    vi.mocked(ladeEinheitEntlassung).mockResolvedValue({
      einheiten: [{ id: 20, name: '1. Zug' }],
      personal: [],
      fahrzeuge: [{ id: 30, funkrufname: 'Musterstadt 19-1' }],
      material: [],
      gesperrt: 'Für Fahrzeuge fehlt das Schreibrecht',
    });
    mitBaum();
    setup();
    const z = await warteAufZeile('eh-20');
    await waehleMenueEintrag(
      within(z).getAllByRole('button', { name: 'Aktionen zu 1. Zug' })[0],
      'Entlassen …',
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('Für Fahrzeuge fehlt das Schreibrecht'));
    expect(within(dialog).getByRole('button', { name: 'Entlassen' })).toBeDisabled();
  });

  it('ohne Schreibrecht für Einheiten sind die Wege gesperrt, „Ansehen“ bleibt', async () => {
    mitBaum();
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    const z = await warteAufZeile('eh-20');
    const menue = await oeffneMenue(within(z).getAllByRole('button', { name: 'Meier' })[0]);
    expect(within(menue).getByRole('menuitem', { name: 'In Einheit …' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(menue).getByRole('menuitem', { name: 'Ansehen' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});

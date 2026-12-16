import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { QueryClient } from '@tanstack/react-query';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { server } from '../test/server';
import FunkplanPage from './FunkplanPage';
import {
  ladeEinsatz,
  ladeFuehrungsstelle,
  ladeMitglieder,
  ladeModulFreigaben,
} from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinsatzSprechgruppen } from '../api/sprechgruppen';
import { legeBefehlAn } from '../api/befehle';
import { legeLageberichtAn } from '../api/lageberichte';
import { ladeKommunikationsplan } from '../api/kommunikationsplan';
import { ladeFernmeldeskizze } from '../api/fernmeldeskizze';
import { ApiError } from '../api/client';
import { freigabenFixture } from '../test/fixtures';
import { gewaehlteOptionen, waehle } from '../test/auswahlListe';
import { offenesMenue, waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import type {
  Einheit,
  EinsatzAnzeige,
  EinsatzFahrzeug,
  EinsatzPersonal,
  Einsatzabschnitt,
  Fernmeldeskizze,
  KommunikationsStelle,
  Sprechgruppe,
} from '../api/types';
import type { Fernmeldenetz } from '../fernmeldewesen/fernmeldeskizze';
import type { SkizzenAktionen } from '../fernmeldewesen/skizzenAktionen';
import type { SprechgruppenZeile } from '../fernmeldewesen/sprechgruppenplan';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildKuerzen } from '../offline/lagebildKuerzung';
import { rechteFuer } from '../test/rechte';
import type { FassungDaten } from '../fernmeldewesen/fassungQuellen';

vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeModulFreigaben: vi.fn(),
  ladeFuehrungsstelle: vi.fn(),
  ladeMitglieder: vi.fn(),
}));
vi.mock('../api/einheiten', () => ({ listeEinheiten: vi.fn() }));
vi.mock('../api/einsatzPersonal', () => ({ listeEinsatzPersonal: vi.fn() }));
vi.mock('../api/einsatzFahrzeuge', () => ({ listeEinsatzFahrzeuge: vi.fn() }));
vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn() }));
// Die Schreibwege bleiben echt: die Tests der Kanalbelegung belegen sie an msw.
vi.mock('../api/sprechgruppen', async (orig) => ({
  ...(await orig<typeof import('../api/sprechgruppen')>()),
  listeEinsatzSprechgruppen: vi.fn(),
}));
vi.mock('../api/lageberichte', () => ({
  legeLageberichtAn: vi.fn(() => Promise.resolve({ id: 77 })),
}));
vi.mock('../api/befehle', () => ({
  legeBefehlAn: vi.fn(() => Promise.resolve({ id: 88 })),
}));
vi.mock('../api/kommunikationsplan', () => ({ ladeKommunikationsplan: vi.fn() }));
vi.mock('../api/fernmeldeskizze', async (orig) => ({
  ...(await orig<typeof import('../api/fernmeldeskizze')>()),
  ladeFernmeldeskizze: vi.fn(),
}));

/**
 * Die Zeichenfläche (LFH-893, `fernmeldewesen/FernmeldeskizzeBild.tsx`) hat eigene Tests. Hier zählt, was
 * die Seite ihr gibt: das Netz, die Aktionen, die Wahl. Der Stub nennt die Stellen als Text.
 */
interface BildProps {
  netz: Fernmeldenetz;
  aktionen: SkizzenAktionen | null;
  einsatzbezeichnung: string;
  gewaehlt?: string | null;
  onWahl?: (key: string | null) => void;
  druckt?: boolean;
  sprechgruppenplan?: readonly SprechgruppenZeile[];
}
const { bild } = vi.hoisted(() => ({ bild: { props: null as BildProps | null } }));
vi.mock('../fernmeldewesen/FernmeldeskizzeBild', () => ({
  default: (p: BildProps) => {
    bild.props = p;
    return (
      <section aria-label="Fernmeldeskizze">
        {p.netz.stellen.map((st) => (
          <span key={st.key}>{st.bezeichnung}</span>
        ))}
        <span data-testid="gewaehlt">{p.gewaehlt ?? ''}</span>
      </section>
    );
  },
}));
const { navigiere } = vi.hoisted(() => ({ navigiere: vi.fn() }));
vi.mock('react-router', async (orig) => ({ ...(await orig()), useNavigate: () => navigiere }));

const EINSATZ = {
  id: 1,
  bezeichnung: 'Hochwasser Nord',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

function sg(
  id: number,
  betriebsart: 'TMO' | 'DMO',
  bezeichnung: string,
  lokal = false,
): Sprechgruppe {
  return { id, bezeichnung, betriebsart, aktiv: true, einsatz_lokal: lokal, sortier: id };
}

const ABSCHNITTE: Einsatzabschnitt[] = [
  {
    id: 1,
    einsatz_id: 1,
    name: 'Abschnitt Nord',
    kurzbezeichnung: 'EA-N',
    leiter_name: 'Anna Leiter',
    verbindungen: [{ id: 1, mittel: 'mobil', wert: '0171 111', hinweis: null }],
    sortier: 1,
    sprechgruppen: [sg(1, 'TMO', 'TMO 311'), sg(2, 'DMO', 'DMO 505')],
  },
  { id: 2, einsatz_id: 1, name: 'Abschnitt Süd', sortier: 2, sprechgruppen: [], verbindungen: [] },
];

const EINHEITEN = [
  {
    id: 10,
    einsatz_id: 1,
    quali_soll_eigen: false,
    name: '1. Zug',
    funkrufname: 'Florian 1/10',
    fuehrer_name: 'Bernd Führer',
    abschnitt_id: 1,
    verbindungen: [{ id: 2, mittel: 'mobil', wert: '0160 GEHEIM', hinweis: null }],
    sortier: 1,
    unangemeldet: false,
    sprechgruppen: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    personal_mitglieder: [],
    ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    status: { quelle: 'ohne', verteilung: [] },
  },
] as Einheit[];

const FAHRZEUGE: EinsatzFahrzeug[] = [
  {
    id: 100,
    einsatz_id: 1,
    ortung_gekoppelt: false,
    einheit_id: 10,
    funkrufname: 'Florian 1/42-1',
    opta: 'FW-1-42-1',
    fahrzeugtyp: 'HLF 20',
    disponiert_at: '2026-09-30T10:00:00',
    ist_adhoc: false,
    ist_demo: false,
  },
  {
    id: 101,
    einsatz_id: 1,
    ortung_gekoppelt: false,
    funkrufname: 'Florian ELW 1',
    disponiert_at: '2026-09-30T10:00:00',
    ist_adhoc: false,
    ist_demo: false,
  },
];

const PERSONAL: EinsatzPersonal[] = [
  {
    id: 1,
    einsatz_id: 1,
    name: 'Clara Führerin',
    fahrzeug_id: 100,
    staerke_position: 'fuehrer',
    disponiert_at: '2026-09-30T10:00:00',
    ist_adhoc: false,
    ist_demo: false,
  },
];

const SPRECHGRUPPEN = [
  sg(1, 'TMO', 'TMO 311'),
  sg(2, 'DMO', 'DMO 505'),
  sg(9, 'DMO', 'DMO 999', true),
];

beforeEach(() => {
  navigiere.mockReset();
  vi.mocked(legeLageberichtAn).mockClear();
  vi.mocked(legeBefehlAn).mockClear();
  vi.mocked(ladeEinsatz).mockResolvedValue(EINSATZ);
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  vi.mocked(listeAbschnitte).mockResolvedValue(ABSCHNITTE);
  vi.mocked(listeEinheiten).mockResolvedValue(EINHEITEN);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue(FAHRZEUGE);
  vi.mocked(listeEinsatzPersonal).mockResolvedValue(PERSONAL);
  vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue(SPRECHGRUPPEN);
  vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
    art: 'mobil',
    sprechgruppen: [],
    verbindungen: [],
    fahrzeug_ids: [],
  });
  vi.mocked(ladeKommunikationsplan).mockResolvedValue([]);
  vi.mocked(ladeFernmeldeskizze).mockResolvedValue(skizze());
  vi.mocked(ladeMitglieder).mockResolvedValue([]);
  bild.props = null;
});

function skizze(p: Partial<Fernmeldeskizze> = {}): Fernmeldeskizze {
  return {
    lage: [],
    komponenten: [],
    verbindungen: [],
    bereiche: [],
    schriftfeld: {
      herausgeber: null,
      vs_vermerk: 'keiner',
      gueltig_ab: null,
      gez_name: null,
      gez_at: null,
    },
    stand: null,
    ...p,
  };
}

/** Die Leitstelle des Kommunikationsplans, ohne Verbindung und ohne Kanal. */
function leitstelle(p: Partial<KommunikationsStelle> = {}): KommunikationsStelle {
  return {
    id: 5,
    stellenart: 'leitstelle',
    bezeichnung: 'ILS Musterhausen',
    verbindungen: [],
    sprechgruppen: [],
    ...p,
  };
}

function setup() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
    </Routes>,
    { route: '/einsaetze/1/fernmeldewesen/funkplan' },
  );
}

const luecken = () => screen.getByRole('region', { name: 'Lücken' });
const lueckenZeile = (titel: string) =>
  within(luecken()).getByText(titel).closest('[data-lfh="funkplan-luecke"]') as HTMLElement;

/** Die Funkplan-Tabelle (LLH-2602): eine `<table>` mit einem `tbody` je Sprechgruppe. */
const TABELLE = '[data-lfh="funkplan-tabelle"]';
const tabelle = () => screen.getByRole('table', { name: 'Funkplan' });
/** Ein Block der Tabelle: `sg-<id>` oder `ohne`. */
const block = (key: string) =>
  document.querySelector<HTMLElement>(`${TABELLE} tbody[data-block="${key}"]`);
/** Die Zeile einer Stelle (`fs`, `ab-1`, `eh-10`, `ks-5`, `ko-2`) in einem Block. */
const stelleIn = (key: string, stelle: string) =>
  block(key)?.querySelector<HTMLElement>(`tr[data-stelle="${stelle}"]`) ?? null;
/** Die Blöcke in ihrer Folge. */
const bloecke = () =>
  [...document.querySelectorAll<HTMLElement>(`${TABELLE} tbody[data-block]`)].map(
    (b) => b.dataset.block,
  );
/** Die Stellen eines Blocks in ihrer Folge. */
const stellenIn = (key: string) =>
  [...(block(key)?.querySelectorAll<HTMLElement>('tr[data-stelle]') ?? [])].map(
    (z) => z.dataset.stelle,
  );
/** Eine Lücke am Ort über ihre Kennung `<stelle>:<art>` (Sprung im Plankopf, LLH-2603). */
const lueckeAmOrt = (kennung: string) =>
  document.querySelector<HTMLElement>(`${TABELLE} [data-luecke="${kennung}"]`);
const plankopf = () => document.querySelector<HTMLElement>('[data-lfh="plankopf"]')!;

/** Datenanker (bis LLH-2602 ein Fahrzeug): wartet, bis die Stelle im Block steht. */
function zeileDa(key: string, stelle: string): Promise<HTMLElement> {
  return waitFor(() => {
    const z = stelleIn(key, stelle);
    expect(z).not.toBeNull();
    return z!;
  });
}
/** Der Plan steht: der 1. Zug trägt in den Fixtures keine Sprechgruppe, er steht im letzten Block. */
const planDa = () => zeileDa('ohne', 'eh-10');

describe('FunkplanPage — Tabelle', () => {
  it('zeigt je Sprechgruppe einen Block mit menschenlesbarer Stelle und den Spalten des Funkplans', async () => {
    setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fernmeldewesen' }),
    ).toBeInTheDocument();
    await planDa();
    const kopf = [...tabelle().querySelectorAll('thead th')].map((z) => z.textContent);
    // LLH-1134: „Telefon“ erst ab `xl` (hier 1024 px); „Aktionen“ nur für Vorleser.
    expect(kopf).toEqual(['Lfd', 'Stelle', 'Rufname', 'Rolle', 'Bemerkung', 'Aktionen']);
    expect(within(tabelle()).queryByText('0171 111')).toBeNull();
    // TMO vor DMO, die einsatzlokale dahinter, „ohne Sprechgruppe“ zuletzt.
    expect(bloecke()).toEqual(['sg-1', 'sg-2', 'sg-9', 'ohne']);
    const tmo = block('sg-1')!;
    expect(tmo.querySelector('th')).toHaveTextContent(/^1/);
    expect(tmo.querySelector('th svg')).not.toBeNull();
    const nord = stelleIn('sg-1', 'ab-1')!;
    expect(within(nord).getByText('a')).toBeInTheDocument();
    expect(within(nord).getByRole('link', { name: 'EA-N Abschnitt Nord' })).toBeInTheDocument();
    expect(within(nord).getByText('leitet')).toBeInTheDocument();
    // Abschnitt Nord steht auch im zweiten Block.
    expect(within(nord).getByText('auch in 2')).toBeInTheDocument();
    expect(within(block('ohne')!).getByText('ohne Sprechgruppe')).toBeInTheDocument();
    expect(stellenIn('ohne')).toEqual(['ab-2', 'eh-10']);
    // Fahrzeuge und ihr Personal sind keine Zeilen mehr.
    expect(document.querySelector(`${TABELLE} tr[data-stelle^="fz-"]`)).toBeNull();
    expect(screen.queryByText('Florian 1/42-1')).toBeNull();
    expect(screen.queryByText('Clara Führerin')).toBeNull();
  });

  it('führt jede Zeile per Link zu ihrem Pflegeort', async () => {
    setup();
    const nord = await zeileDa('sg-1', 'ab-1');
    expect(within(nord).getByRole('link', { name: 'EA-N Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    expect(
      within((await planDa()) as HTMLElement).getByRole('link', { name: '1. Zug' }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten/10');
    // Die Sprechgruppe selbst hat keine Seite: der Blockkopf ist kein Link.
    expect(within(block('sg-1')!.querySelector('th')!).queryByRole('link')).toBeNull();
  });

  it('trägt die Lücken am Ort, jede mit ihrer Kennung für den Sprung im Plankopf', async () => {
    setup();
    await planDa();
    // Abschnitt und Einheit ohne Sprechgruppe: das gestrichelte Feld steht in ihrer Zeile.
    const sued = lueckeAmOrt('ab-2:ohne-sprechgruppe')!;
    expect(sued).toHaveTextContent('+ Sprechgruppe');
    expect(stelleIn('ohne', 'ab-2')).toContainElement(sued);
    expect(stelleIn('ohne', 'eh-10')).toContainElement(lueckeAmOrt('eh-10:ohne-sprechgruppe'));
    // Lücken des Blocks stehen unter seinem Kopf.
    expect(lueckeAmOrt('sg-2:ein-teilnehmer')).toHaveTextContent('+ Teilnehmer: nur einer im Netz');
    expect(block('sg-2')).toContainElement(lueckeAmOrt('sg-2:ein-teilnehmer'));
    expect(lueckeAmOrt('sg-9:lokal-ohne-zuordnung')).toHaveTextContent(/^\+ Teilnehmer$/);
    // Bearbeitet wird am Ort: kein Eingabefeld, solange nichts geöffnet ist.
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('FunkplanPage — Lücken und Rechteweiche', () => {
  it('zählt die Lücken und nennt die Betroffenen', async () => {
    setup();
    await planDa();
    const abschnitte = lueckenZeile('Abschnitte ohne Sprechgruppe');
    expect(within(abschnitte).getByText('1')).toBeInTheDocument();
    // LLH-2600: mit Schreibrecht öffnet der Treffer die Eingabe am Ort (statt des Sprungs mit
    // Feldmarke aus LLH-2432, der ohne Recht bleibt).
    expect(within(abschnitte).getByRole('button', { name: 'Abschnitt Süd' })).toBeEnabled();
    const einheiten = lueckenZeile('Einheiten ohne Sprechgruppe');
    await userEvent.click(within(einheiten).getByRole('button', { name: '1. Zug' }));
    const eingabe = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    await waitFor(() => expect(within(eingabe).getByLabelText('Sprechgruppe')).toHaveFocus());
    // LLH-1134: Funk und Telefon getrennt — zwei Lücken statt „ohne Erreichbarkeit“.
    expect(within(lueckenZeile('Einheiten ohne Funkrufname')).getByText('0')).toBeInTheDocument();
    expect(within(lueckenZeile('Einheiten ohne Telefon')).getByText('0')).toBeInTheDocument();
    expect(within(luecken()).queryByText(/Erreichbarkeit/)).toBeNull();
    const lokal = lueckenZeile('Einsatzlokale Sprechgruppen ohne Zuordnung');
    expect(within(lokal).getByText('1')).toBeInTheDocument();
    // LLH-2432: die Sprechgruppe trägt ihre Handlung am Treffer (Dialog „zuordnen“), kein Verweis.
    expect(within(lokal).getByRole('button', { name: 'DMO 999 zuordnen' })).toBeEnabled();
    expect(within(lokal).queryByRole('link')).toBeNull();
    // LLH-2602: dieselben Lücken stehen am Ort in der Tabelle.
    expect(stelleIn('ohne', 'ab-2')).toContainElement(lueckeAmOrt('ab-2:ohne-sprechgruppe'));
    expect(block('sg-9')).toContainElement(lueckeAmOrt('sg-9:lokal-ohne-zuordnung'));
  });

  it('zeigt die Zahl der Lücken im Kopf des Paneels und im Plankopf (LLH-1124, LLH-2603)', async () => {
    setup();
    await planDa();
    // 1 Abschnitt + 1 Einheit + 1 einsatzlokale + 2 mit einem Teilnehmer + 1 Leitstelle; die
    // fehlende Gegenstelle zählt nicht (Spec `stab-funkplan`, „Zahl der Lücken“).
    await waitFor(() => expect(within(luecken()).getByText('6 Lücken')).toBeInTheDocument());
    const zaehler = plankopf().querySelector('[data-lfh="plankopf-luecken"]') as HTMLElement;
    expect(zaehler).toHaveAttribute('data-anzahl', '6');
    expect(zaehler).toHaveTextContent('6 Lücken');
  });

  it('benennt die fehlende eigene Gegenstelle, ohne eine Zeile zu erfinden', async () => {
    setup();
    await planDa();
    expect(
      within(luecken()).getByText(/Eigene Gegenstelle \(Führungsstelle\)/),
    ).toBeInTheDocument();
    expect(within(luecken()).getByText(/nicht erfasst/)).toBeInTheDocument();
    expect(document.querySelectorAll(`${TABELLE} tr[data-stelle="fs"]`)).toHaveLength(0);
    // Der Hinweis führt dorthin, wo die Führungsstelle gepflegt wird.
    expect(
      within(lueckenZeile('Eigene Gegenstelle (Führungsstelle)')).getByRole('link', {
        name: 'auf Einsatzdaten erfassen',
      }),
    ).toHaveAttribute('href', '/einsaetze/1/einsatzdaten?paneel=fuehrungsstelle');
  });

  it('Funkrufname und Telefon: der Treffer öffnet die Eingabe auf genau diesem Feld (LLH-2600)', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], funkrufname: null, verbindungen: [] },
    ] as Einheit[]);
    setup();
    const zug = await planDa();
    await userEvent.click(
      within(lueckenZeile('Einheiten ohne Funkrufname')).getByRole('button', { name: '1. Zug' }),
    );
    let eingabe = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    await waitFor(() => expect(within(eingabe).getByLabelText('Funkrufname')).toHaveFocus());
    await userEvent.click(within(eingabe).getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(
      within(lueckenZeile('Einheiten ohne Telefon')).getByRole('button', { name: '1. Zug' }),
    );
    eingabe = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    await waitFor(() => expect(within(eingabe).getByLabelText('Festnetz')).toHaveFocus());
    await userEvent.click(within(eingabe).getByRole('button', { name: 'Abbrechen' }));
    // Am Ort: der fehlende Funkrufname steht in der Zeile der Einheit.
    expect(zug).toContainElement(lueckeAmOrt('eh-10:ohne-funkrufname'));
    expect(lueckeAmOrt('eh-10:ohne-funkrufname')).toHaveTextContent('+ Funkrufname');
    // Unter `xl` fehlt die Spalte Telefon: die Lücke steht in der Bemerkung, ‹ › erreicht sie.
    expect(zug).toContainElement(lueckeAmOrt('eh-10:ohne-telefon'));
    expect(lueckeAmOrt('eh-10:ohne-telefon')).toHaveTextContent('+ Telefon');
  });

  it('ohne Schreibrecht führt der Treffer weiter auf genau dieses Feld (LLH-2432)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], funkrufname: null, verbindungen: [] },
    ] as Einheit[]);
    setup();
    const zug = await planDa();
    expect(
      within(lueckenZeile('Abschnitte ohne Sprechgruppe')).getByRole('link', {
        name: 'Abschnitt Süd',
      }),
    ).toHaveAttribute('href', '/einsaetze/1/einsatzabschnitte?abschnitt=2&feld=sprechgruppen');
    expect(
      within(lueckenZeile('Einheiten ohne Sprechgruppe')).getByRole('link', { name: '1. Zug' }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten/10?feld=sprechgruppen');
    expect(
      within(lueckenZeile('Einheiten ohne Funkrufname')).getByRole('link', { name: '1. Zug' }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten/10?feld=funkrufname');
    expect(
      within(lueckenZeile('Einheiten ohne Telefon')).getByRole('link', { name: '1. Zug' }),
    ).toHaveAttribute('href', '/einsaetze/1/einheiten/10?feld=telefon');
    // Die Lücke in der Tabelle bleibt sichtbar und fokussierbar, ohne Knopf.
    const luecke = lueckeAmOrt('eh-10:ohne-funkrufname')!;
    expect(zug).toContainElement(luecke);
    expect(luecke.tagName).toBe('SPAN');
  });

  it('Tabelle: Rufname und Lücken öffnen die Eingabe am Ort (LLH-2600)', async () => {
    setup();
    const zug = await planDa();
    const luecke = lueckeAmOrt('eh-10:ohne-sprechgruppe')!;
    expect(luecke.tagName).toBe('BUTTON');
    await userEvent.click(within(zug).getByRole('button', { name: 'Florian 1/10' }));
    const eingabe = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    expect(within(eingabe).getByLabelText('Funkrufname')).toHaveValue('Florian 1/10');
    await userEvent.click(within(eingabe).getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(luecke);
    const zweite = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    await waitFor(() => expect(within(zweite).getByLabelText('Sprechgruppe')).toHaveFocus());
  });

  it('zeigt bei gesperrten Einheiten „—“ mit Grund statt „0“ und nennt die fehlende Ebene', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await zeileDa('sg-1', 'ab-1');
    await waitFor(() =>
      expect(
        within(lueckenZeile('Einheiten ohne Sprechgruppe')).getByText('—'),
      ).toBeInTheDocument(),
    );
    for (const titel of [
      'Einheiten ohne Sprechgruppe',
      'Einheiten ohne Funkrufname',
      'Einheiten ohne Telefon',
      'Einsatzlokale Sprechgruppen ohne Zuordnung',
    ]) {
      const zeile = lueckenZeile(titel);
      expect(within(zeile).getByText('—')).toBeInTheDocument();
      expect(within(zeile).getByText(/nicht freigegeben/)).toBeInTheDocument();
      expect(within(zeile).queryByText('0')).toBeNull();
    }
    expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument();
    // Keine Teilsumme im Kopf, solange eine Zeile „—“ zeigt.
    expect(within(luecken()).queryByText(/^\d+ Lücken?$/)).toBeNull();
    // Der Block nennt, dass seine Teilnehmer nicht vollständig bekannt sind.
    expect(within(block('sg-1')!).getByText('unvollständig · Einheiten')).toBeInTheDocument();
  });

  it('fragt kein Personal an: Fahrzeugführer stehen nicht mehr im Funkplan (LLH-2602)', async () => {
    vi.mocked(listeEinsatzPersonal).mockClear();
    setup();
    await planDa();
    expect(vi.mocked(listeEinsatzPersonal)).not.toHaveBeenCalled();
    expect(screen.queryByText('Clara Führerin')).toBeNull();
  });
});

describe('FunkplanPage — Übernahme in den Lagebericht', () => {
  it('legt EINEN Freitext-Bericht mit dem Funkplan an, ohne Telefon, und öffnet ihn', async () => {
    setup();
    await planDa();
    fireEvent.click(screen.getByRole('button', { name: /In Lagebericht übernehmen/ }));
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1);
    const [einsatzId, daten] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(einsatzId).toBe(1);
    expect(daten.vorlage).toBe('freitext');
    expect(daten.titel).toMatch(/^Funkplan /);
    const text = daten.abschnitte![0].text;
    expect(daten.abschnitte![0].schluessel).toBe('text');
    // LLH-2602: je Sprechgruppe ein Block in der Folge der Tabelle, „ohne Sprechgruppe“ zuletzt.
    expect(text).toContain('## Sprechgruppen');
    expect(text).toContain('### 1 · TMO 311\n');
    expect(text).toContain('- a **EA-N Abschnitt Nord** · leitet · auch in 2');
    expect(text).toContain('### ohne Sprechgruppe');
    expect(text).toContain('- b **1. Zug** · Rufname Florian 1/10');
    expect(text.indexOf('### 1 · TMO 311')).toBeLessThan(text.indexOf('### ohne Sprechgruppe'));
    expect(text).not.toContain('GEHEIM');
    expect(text).not.toContain('0171 111');
  });

  it('zeigt einen Fehler an der Seite und navigiert nicht', async () => {
    vi.mocked(legeLageberichtAn).mockRejectedValueOnce(
      new ApiError(422, 'Einsatz ist abgeschlossen'),
    );
    setup();
    await planDa();
    fireEvent.click(screen.getByRole('button', { name: /In Lagebericht übernehmen/ }));
    expect(await screen.findByText('Einsatz ist abgeschlossen')).toBeInTheDocument();
    expect(navigiere).not.toHaveBeenCalled();
  });

  it('fehlt ohne Schreibrecht', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    await planDa();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
    // Drucken steht im Seitenkopf (LLH-1836).
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('button', { name: 'Drucken / als PDF' })).toBeInTheDocument();
  });
});

describe('FunkplanPage — Übernahme in den Befehl (LFH-1027)', () => {
  it('legt EINEN LADEF-Befehl mit dem Funkplan unter „Führung und Kommunikation“ an und öffnet ihn', async () => {
    setup();
    await planDa();
    const knopf = screen.getByRole('button', { name: /In Befehl übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    fireEvent.click(knopf);
    await waitFor(() =>
      expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/auftraege/befehle/88'),
    );
    expect(vi.mocked(legeBefehlAn)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(legeLageberichtAn)).not.toHaveBeenCalled();
    const [einsatzId, daten] = vi.mocked(legeBefehlAn).mock.calls[0];
    expect(einsatzId).toBe(1);
    expect(daten.vorlage).toBe('befehl_ladef');
    expect(daten.titel).toMatch(/^Funkplan /);
    expect(daten.abschnitte).toHaveLength(1);
    expect(daten.abschnitte![0].schluessel).toBe('fuehrung_kommunikation');
    const text = daten.abschnitte![0].text;
    // Blöcke je Sprechgruppe und Kommunikationsskizze, derselbe Wortlaut wie im Lagebericht.
    expect(text).toContain('## Sprechgruppen');
    expect(text).toContain('### 1 · TMO 311');
    expect(text).toContain('**EA-N Abschnitt Nord**');
    expect(text).toContain('## Kommunikationsskizze');
    expect(text).not.toContain('GEHEIM');
    expect(text).not.toContain('0171 111');
  });

  it('zeigt einen Fehler an der Seite und navigiert nicht', async () => {
    vi.mocked(legeBefehlAn).mockRejectedValueOnce(new ApiError(422, 'Einsatz ist abgeschlossen'));
    setup();
    await planDa();
    const knopf = screen.getByRole('button', { name: /In Befehl übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    fireEvent.click(knopf);
    expect(await screen.findByText('Einsatz ist abgeschlossen')).toBeInTheDocument();
    expect(screen.getByText('Nicht in den Befehl übernommen')).toBeInTheDocument();
    expect(vi.mocked(legeBefehlAn)).toHaveBeenCalledTimes(1);
    expect(navigiere).not.toHaveBeenCalled();
  });

  it('steht in jeder Darstellung', async () => {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    expect(screen.getByRole('button', { name: /In Befehl übernehmen/ })).toBeInTheDocument();
  });

  it('sperrt die Übernahme, solange eine Quelle noch lädt', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockReturnValue(new Promise(() => {}));
    setup();
    await planDa();
    expect(screen.getByRole('button', { name: /In Befehl übernehmen/ })).toBeDisabled();
  });

  it('fehlt ohne Schreibrecht', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    await planDa();
    expect(screen.queryByRole('button', { name: /In Befehl übernehmen/ })).toBeNull();
  });

  it('fehlt, wenn das Modul Aufträge nicht freigegeben ist; die Lagebericht-Übernahme bleibt', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ auftraege: { sichtbar: false } }),
    );
    setup();
    await planDa();
    expect(screen.queryByRole('button', { name: /In Befehl übernehmen/ })).toBeNull();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toBeInTheDocument();
  });
});

/**
 * Gemeinsamer Kopf der Pläne (LLH-2603) über der Tabelle: „Nur Lücken“ und Ausschnitt stehen in
 * der Adresse; laufende Nummern bleiben die des ganzen Plans.
 */
describe('FunkplanPage — Plankopf über der Tabelle (LLH-2603)', () => {
  function rendereMit(route: string) {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route },
    );
  }

  it('„Nur Lücken“ (?luecken=1) zeigt nur Zeilen und Blöcke mit Lücke', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?luecken=1');
    await planDa();
    // Abschnitt Nord trägt keine Lücke; seine Blöcke bleiben mit ihrer Lücke „nur einer im Netz“.
    expect(stelleIn('sg-1', 'ab-1')).toBeNull();
    expect(block('sg-1')).toContainElement(lueckeAmOrt('sg-1:ein-teilnehmer'));
    expect(block('sg-1')!.querySelector('th')).toHaveTextContent(/^1/);
    expect(stellenIn('ohne')).toEqual(['ab-2', 'eh-10']);
    expect(
      within(plankopf()).getByRole('button', { name: 'Nur Lücken', pressed: true }),
    ).toBeInTheDocument();
  });

  it('ein Ausschnitt (?ausschnitt=ab-2) zeigt nur seine Stellen und deren Sprechgruppen', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ausschnitt=ab-2');
    await zeileDa('ohne', 'ab-2');
    // Abschnitt Süd hat weder Sprechgruppe noch Einheit.
    expect(bloecke()).toEqual(['ohne']);
    expect(stellenIn('ohne')).toEqual(['ab-2']);
  });
});

/**
 * Eine angesehene Fassung (LLH-2604, `?fassung=<n>`): eingefrorene Quellen, die Seite lesend, der
 * Druckkopf mit dem Stand der Fassung.
 */
describe('FunkplanPage — Fassung ansehen (LLH-2604)', () => {
  const FASSUNG = {
    id: 1,
    einsatz_id: 1,
    nummer: 1,
    gueltig_ab: '2026-12-15 08:00:00',
    plaene: ['funkplan' as const],
    ausschnitt: null,
    ausschnitt_name: null,
    seit_nummer: null,
    aenderungen: [],
    luecken: 3,
    stand_at: '2026-12-15 07:55:00',
    schema_version: 1,
    erstellt_von: 4,
    erstellt_at: '2026-12-15 07:55:00',
  };
  const DATEN: FassungDaten = {
    version: 1,
    stand_at: '2026-12-15 07:55:00',
    ausgeblendet: [],
    abschnitte: ABSCHNITTE,
    einheiten: [{ ...EINHEITEN[0]!, name: '2. Zug' }],
    fahrzeuge: FAHRZEUGE,
    sprechgruppen: SPRECHGRUPPEN,
    fuehrungsstelle: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] },
    stellen: [],
    skizze: skizze(),
    mitglieder: [],
  };

  it('zeigt die eingefrorenen Daten ohne Bedienung und Übernahme', async () => {
    server.use(
      http.get('/api/incidents/1/staff/comms-editions', () => HttpResponse.json([FASSUNG])),
      http.get('/api/incidents/1/staff/comms-editions/1', () =>
        HttpResponse.json({ ...FASSUNG, daten: DATEN }),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan?fassung=1' },
    );
    const zeile = await zeileDa('ohne', 'eh-10');
    await waitFor(() => expect(zeile).toHaveTextContent('2. Zug'));
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /In Befehl übernehmen/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ausgeben …' })).toBeDisabled();
    // Lücken am Ort stehen als Marke, nicht als Knopf.
    expect(lueckeAmOrt('eh-10:ohne-sprechgruppe')?.tagName).toBe('SPAN');
    expect(document.querySelector('[data-lfh="fassung-kopf"]')).toHaveAttribute('data-nummer', '1');
  });
});

describe('FunkplanPage — Sperre des Fernmeldewesens', () => {
  // LLH-1180: der Stab sperrt den Funkplan nicht mehr.
  it('ist voll da, wenn der Stab ausgeblendet ist und das Fernmeldewesen frei', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false, zugriff: false } }),
    );
    setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fernmeldewesen' }),
    ).toBeInTheDocument();
    expect(await planDa()).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Funkplan' })).toHaveAttribute('aria-selected', 'true');
  });

  it('ist nicht erreichbar, wenn das Fernmeldewesen im Einsatz ausgeblendet ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    const { container } = setup();
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(container.querySelector(TABELLE)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Lücken' })).toBeNull();
  });

  it('ist gesperrt, wenn der Server den Zugriff auf das Fernmeldewesen verweigert', async () => {
    // Etwa weil der Stab eine Rolle verlangt, die die Person nicht hat: das rechnet der Server.
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: true, zugriff: false } }),
    );
    const { container } = setup();
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(container.querySelector(TABELLE)).toBeNull();
  });

  it('Gegenprobe: der Client rechnet keine Rolle nach — gibt der Server den Stab frei, ist der Funkplan da', async () => {
    // Person ohne Org- und Systemrolle; ob der Stab eine Rolle verlangt, entscheidet allein der
    // Server (LFH-669). Sagt die Freigabe „frei“, zeigt die Seite ihren Inhalt.
    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json({
          id: 1,
          anzeigename: 'Max Mitglied',
          benutzername: 'max',
          system_rolle: 'keiner',
          org_rolle: 'keine',
          aktiv: true,
          erstellt_at: '2026-05-23 10:00:00',
        }),
      ),
    );
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    setup();
    expect(await planDa()).toBeInTheDocument();
  });

  it('zeigt nichts, solange die Freigabe nicht ermittelt ist, und bei deren Fehler einen Fehler', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValue(new ApiError(500, 'kaputt'));
    const { container } = setup();
    expect(
      await screen.findByText(/Freigabe des Moduls Fernmeldewesen nicht ermittelbar/),
    ).toBeInTheDocument();
    expect(container.querySelector(TABELLE)).toBeNull();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });
});

describe('FunkplanPage — nichts wird als leerer Bestand behauptet', () => {
  it('nennt den Grund statt „Weder Abschnitte …“, wenn Quellen gesperrt sind', async () => {
    vi.mocked(listeAbschnitte).mockRejectedValue(new ApiError(403, 'verboten'));
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    // Ohne einsatzlokale Sprechgruppe bleibt kein Block, der Leertext steht.
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([]);
    setup();
    const leer = await waitFor(() => {
      const l = document.querySelector<HTMLElement>('[data-lfh="funkplan-leer"]');
      expect(l).not.toBeNull();
      return l!;
    });
    // Fahrzeuge sind keine Quelle des Funkplans mehr (LLH-2602).
    expect(leer).toHaveTextContent(
      /^Keine Zeilen darstellbar — Abschnitte, Einheiten: nicht freigegeben$/,
    );
    expect(screen.queryByText(/Weder Abschnitte/)).toBeNull();
  });

  it('nennt „Weder Abschnitte noch Einheiten im Einsatz“ nur bei geladenem, leerem Bestand', async () => {
    vi.mocked(listeAbschnitte).mockResolvedValue([]);
    vi.mocked(listeEinheiten).mockResolvedValue([]);
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([]);
    setup();
    expect(await screen.findByText('Weder Abschnitte noch Einheiten im Einsatz')).toHaveAttribute(
      'data-lfh',
      'funkplan-leer',
    );
  });

  it('nennt mit „Nur Lücken“ ohne jede Lücke „Keine Lücken“, keinen leeren Bestand', async () => {
    // Abschnitt Nord und der 1. Zug arbeiten auf TMO 311, beide erreichbar: keine Lücke am Ort.
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], sprechgruppen: [sg(1, 'TMO', 'TMO 311')] },
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], sprechgruppen: [sg(1, 'TMO', 'TMO 311')] },
    ]);
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([sg(1, 'TMO', 'TMO 311')]);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan?luecken=1' },
    );
    expect(await screen.findByText('Keine Lücken')).toHaveAttribute('data-lfh', 'funkplan-leer');
    expect(screen.queryByText(/Weder Abschnitte/)).toBeNull();
  });

  it('sperrt die Übernahme, solange eine Quelle noch lädt', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockReturnValue(new Promise(() => {}));
    setup();
    await planDa();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toBeDisabled();
    // Der Grund steht am Knopf: er dreht, solange eine Quelle lädt (kein Tooltip, LFH-1078).
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toHaveClass(
      'ant-btn-loading',
    );
  });

  it('bietet keine Übernahme an, wenn das Modul Lageberichte nicht freigegeben ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ lageberichte: { sichtbar: false } }),
    );
    setup();
    await planDa();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });

  it('schreibt fehlende Quellen in den Lagebericht, statt sie zu verschweigen', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    // Fahrzeuge zählen nicht: der Funkplan zeigt sie nicht (LLH-2602).
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await zeileDa('sg-1', 'ab-1');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    fireEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toContain('- Einheiten: nicht freigegeben — diese Angaben fehlen');
    expect(text).toContain('_(Teilnehmer unvollständig: Einheiten)_');
    expect(text).not.toContain('Fahrzeuge');
  });
});

/**
 * Modulgrenze der Quellen (LFH-669, Spec `modul-freigabe`): der Funkplan fragt die Liste eines
 * Moduls nur bei Freigabe des Servers an. Eine gesperrte Liste geht durch dieselbe Weiche wie ein
 * 403 („nicht freigegeben“, die Ebene fehlt mit Grund) — kein Ausfall, kein vollständiger Plan.
 */
describe('FunkplanPage — Modulgrenze der Quellen (LFH-669)', () => {
  const LISTEN = [listeAbschnitte, listeEinheiten, listeEinsatzFahrzeuge, listeEinsatzPersonal];
  beforeEach(() => {
    for (const f of LISTEN) vi.mocked(f).mockClear();
  });

  it('fragt ein gesperrtes Modul nicht an und nennt die Ebene „nicht freigegeben“, nicht als Ausfall', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einheiten: { zugriff: false } }),
    );
    setup();
    await zeileDa('sg-1', 'ab-1');
    // Vorbedingung: die freien Listen liefen (die Fahrzeuge für die Kästen der Skizze).
    expect(vi.mocked(listeAbschnitte)).toHaveBeenCalled();
    await waitFor(() => expect(vi.mocked(listeEinsatzFahrzeuge)).toHaveBeenCalled());
    expect(vi.mocked(listeEinheiten)).not.toHaveBeenCalled();
    // Der Plan wirkt nicht vollständig: die fehlende Ebene steht mit Grund da.
    expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument();
    const zeile = lueckenZeile('Einheiten ohne Sprechgruppe');
    expect(within(zeile).getByText('—')).toBeInTheDocument();
    expect(within(zeile).queryByText('0')).toBeNull();
    // Gesperrt ist kein Ausfall.
    expect(screen.queryByText(/nicht geladen/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('zeigt auch keinen Altstand eines gesperrten Moduls aus dem Cache', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einheiten: { zugriff: false } }),
    );
    const client = new QueryClient();
    client.setQueryData(['einsatz-einheiten', 1], EINHEITEN);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan', client },
    );
    await zeileDa('sg-1', 'ab-1');
    expect(screen.queryByText('1. Zug')).toBeNull();
    expect(document.querySelector(`${TABELLE} tr[data-stelle="eh-10"]`)).toBeNull();
    expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument();
  });

  it('fragt keine Liste an, solange die Freigaben laden', async () => {
    vi.mocked(ladeModulFreigaben).mockReturnValue(new Promise(() => {}));
    setup();
    await waitFor(() => expect(vi.mocked(ladeModulFreigaben)).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    for (const f of LISTEN) expect(vi.mocked(f)).not.toHaveBeenCalled();
  });

  it('fragt keine Liste an, wenn die Freigaben scheitern, und zeigt den Fehler', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValue(new ApiError(500, 'kaputt'));
    setup();
    expect(
      await screen.findByText(/Freigabe des Moduls Fernmeldewesen nicht ermittelbar/),
    ).toBeInTheDocument();
    for (const f of LISTEN) expect(vi.mocked(f)).not.toHaveBeenCalled();
  });

  it('fragt keine Liste an, wenn das Fernmeldewesen gesperrt ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { zugriff: false } }),
    );
    setup();
    await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/);
    for (const f of LISTEN) expect(vi.mocked(f)).not.toHaveBeenCalled();
  });

  it('ein freies Modul mit echtem Ausfall bleibt ein Ausfall („nicht geladen“)', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(500, 'kaputt'));
    setup();
    await zeileDa('sg-1', 'ab-1');
    await waitFor(() => expect(screen.getByText(/Einheiten: nicht geladen/)).toBeInTheDocument());
    expect(screen.queryByText(/Einheiten: nicht freigegeben/)).toBeNull();
  });
});

/**
 * Darstellung „Skizze“ (LFH-625, LFH-893): die Fernmeldeskizze als zweite Darstellung derselben
 * Seite. Umschalter im Kopf, Darstellung als Zustand der Adresse `?ansicht=` (LLH-1432), Druckkopf je Darstellung,
 * dieselbe Übernahme und dasselbe Lücken-Paneel.
 */
describe('FunkplanPage — Darstellung Skizze (LFH-625)', () => {
  function SuchAnzeige() {
    return <span data-testid="suche">{useLocation().search}</span>;
  }
  function rendereMit(route = '/einsaetze/1/fernmeldewesen/funkplan') {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
        </Routes>
        <SuchAnzeige />
      </>,
      { route },
    );
  }
  const skizze = () => screen.getByRole('region', { name: 'Fernmeldeskizze' });
  const druckkopf = (c: HTMLElement) =>
    c.querySelector('[data-lfh="druckwurzel"] [data-lfh="druckkopf"]') as HTMLElement;

  it('schaltet auch ohne Schreibrecht auf die Skizze um; die Lücken bleiben stehen', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    const { container } = rendereMit();
    await planDa();
    const umschalter = screen.getByRole('tablist');
    expect(within(umschalter).getByRole('tab', { name: 'Funkplan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await userEvent.click(within(umschalter).getByRole('tab', { name: 'Fernmeldeskizze' }));
    expect(within(skizze()).getByText('Abschnitt Nord')).toBeInTheDocument();
    expect(container.querySelector(TABELLE)).toBeNull();
    // Fahrzeuge sind keine Knoten der Skizze.
    expect(within(skizze()).queryByText('Florian 1/42-1')).toBeNull();
    expect(screen.getByRole('region', { name: 'Lücken' })).toBeInTheDocument();
    // Der Plankopf steht in beiden Darstellungen (LLH-2603).
    expect(plankopf()).toBeInTheDocument();
  });

  it('?ansicht=skizze öffnet die Skizze, der Parameter bleibt in der Adresse (LLH-1432)', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    expect(await screen.findByRole('region', { name: 'Fernmeldeskizze' })).toBeInTheDocument();
    expect(screen.getByTestId('suche')).toHaveTextContent(/^\?ansicht=skizze$/);
    expect(
      within(screen.getByRole('tablist')).getByRole('tab', {
        name: 'Fernmeldeskizze',
      }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('ein unbrauchbarer Wert wird nur geräumt, die Darstellung bleibt Funkplan', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=quatsch');
    await planDa();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    expect(container.querySelector(TABELLE)).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('zeigt bei gesperrtem Fernmeldewesen auch mit ?ansicht=skizze nur die Sperre', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('nennt im Druckkopf die Dokumentart der aktiven Darstellung', async () => {
    const { container } = rendereMit();
    await planDa();
    expect(druckkopf(container)).toHaveTextContent('Funkplan');
    expect(druckkopf(container)).not.toHaveTextContent('Fernmeldeskizze');
    await userEvent.click(screen.getByRole('tab', { name: 'Fernmeldeskizze' }));
    expect(druckkopf(container)).toHaveTextContent('Fernmeldeskizze');
    expect(container.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  // Spec „Druck als eigenes Druckstück“: die Funkplan-Tabelle folgt als Anlage ab neuer Seite.
  it('hängt im Druck der Skizze die ganze Funkplan-Tabelle als Anlage an', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => expect(within(skizze()).getByText('1. Zug')).toBeInTheDocument());
    // Am Bildschirm keine Anlage.
    expect(container.querySelector('[data-lfh="druck-anlage"]')).toBeNull();
    fireEvent(window, new Event('beforeprint'));
    const anlage = container.querySelector(
      '[data-lfh="druckwurzel"] [data-lfh="druck-anlage"]',
    ) as HTMLElement;
    expect(anlage).not.toBeNull();
    expect(within(anlage).getByText('Anlage: Funkplan')).toBeInTheDocument();
    // Die Tabelle je Sprechgruppe (LLH-2602), samt Spalte „Telefon“ (Druck, LLH-1134), ohne ⋮.
    const tab = anlage.querySelector(TABELLE) as HTMLElement;
    expect(
      [...tab.querySelectorAll('tbody[data-block]')].map((b) => b.getAttribute('data-block')),
    ).toEqual(['sg-1', 'sg-2', 'sg-9', 'ohne']);
    expect(tab.querySelector('tbody[data-block="ohne"] tr[data-stelle="eh-10"]')).not.toBeNull();
    expect([...tab.querySelectorAll('thead th')].map((z) => z.textContent)).toContain('Telefon');
    expect(within(anlage).getByText('0160 GEHEIM')).toBeInTheDocument();
    expect(within(anlage).queryByRole('button', { name: /Aktionen zu/ })).toBeNull();
    // Das Blatt trägt das Papierformat der Skizze (A3 quer als Vorgabe), die Anlage nicht.
    const blatt = container.querySelector('.lfh-skizze-druck-a3') as HTMLElement;
    expect(blatt).toContainElement(skizze());
    expect(blatt).toContainElement(luecken());
    expect(blatt).not.toContainElement(anlage);
    expect(bild.props?.druckt).toBe(true);
    // Die Skizze bleibt vorn, die Anlage folgt ihr.
    expect(
      skizze().compareDocumentPosition(anlage) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent(window, new Event('afterprint'));
    await waitFor(() => expect(container.querySelector('[data-lfh="druck-anlage"]')).toBeNull());
  });

  it('druckt aus der Tabelle keine Anlage', async () => {
    const { container } = rendereMit();
    await planDa();
    fireEvent(window, new Event('beforeprint'));
    expect(container.querySelector('[data-lfh="druck-anlage"]')).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('übernimmt auch aus der Skizze den Funkplan mit genau einem Aufruf', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    const [, eingabe] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(eingabe.titel).toMatch(/^Funkplan /);
    expect(eingabe.abschnitte?.[0].text).toContain('Verbindungen ohne gemeinsame Sprechgruppe');
    expect(eingabe.abschnitte?.[0].text).toContain('## Sprechgruppen');
    expect(eingabe.abschnitte?.[0].text).toContain('## Kommunikationsskizze');
  });

  it('zeigt mit ?ansicht=skizze die Tabelle nie, auch nicht im ersten Bild', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    const tabellen: number[] = [];
    const beobachter = new MutationObserver(() =>
      tabellen.push(container.querySelectorAll(TABELLE).length),
    );
    beobachter.observe(container, { childList: true, subtree: true });
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    beobachter.disconnect();
    expect(Math.max(0, ...tabellen)).toBe(0);
  });

  it('zählt im Umfang keine Fahrzeuge; der Funkplan zählt seine Sprechgruppen vorweg', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() =>
      expect(druckkopf(container)).toHaveTextContent('2 Abschnitte · 1 Einheiten'),
    );
    expect(druckkopf(container)).not.toHaveTextContent('Fahrzeuge');
    expect(druckkopf(container)).not.toHaveTextContent('Sprechgruppen');
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    await waitFor(() =>
      expect(druckkopf(container)).toHaveTextContent(
        '3 Sprechgruppen · 2 Abschnitte · 1 Einheiten',
      ),
    );
    expect(druckkopf(container)).not.toHaveTextContent('Fahrzeuge');
  });

  it('nennt bei gesperrten Abschnitten den Grund statt eines Sammelknotens', async () => {
    vi.mocked(listeAbschnitte).mockRejectedValue(new ApiError(403, 'verboten'));
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    expect(
      await screen.findByText('Keine Skizze darstellbar — Abschnitte: nicht freigegeben'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Ohne Abschnitt' })).toBeNull();
  });

  it('fragt bei vom Server gesperrten Abschnitten nicht an und nennt den Grund (LFH-669)', async () => {
    vi.mocked(listeAbschnitte).mockClear();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einsatzabschnitte: { zugriff: false } }),
    );
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    expect(
      await screen.findByText('Keine Skizze darstellbar — Abschnitte: nicht freigegeben'),
    ).toBeInTheDocument();
    expect(vi.mocked(listeAbschnitte)).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('nennt bei fehlenden Einheiten den Grund und zeigt die Abschnitte', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(500, 'kaputt'));
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    const region = await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    expect(within(region).getByText('Abschnitt Nord')).toBeInTheDocument();
    // Über der Fläche nennt den Grund nur das Bild aus `netz.fehlend` (`skizze-fehlend`); die
    // Seite setzt keine eigene Zeile davor (Review O5: sonst stand er zweimal untereinander). Der
    // Quellenhinweis unter dem Lücken-Paneel gilt der ganzen Seite und bleibt.
    await waitFor(() =>
      expect(bild.props?.netz.fehlend).toContainEqual(
        expect.objectContaining({ name: 'Einheiten', zustand: 'fehler' }),
      ),
    );
    // Genau eine Nennung: der Quellenhinweis der Seite, keine zweite Zeile über der Fläche.
    expect(
      screen.getAllByText('Einheiten: nicht geladen').map((e) => e.getAttribute('data-lfh')),
    ).toEqual(['funkplan-quellen']);
  });
});

/**
 * Der Funkplan je Sprechgruppe (LLH-2602, DV 810.3 Anl. 7): der frühere Reiter „Sprechgruppen“
 * (LFH-848 D8) ist darin aufgegangen. Zwei Darstellungen neben dem Kommunikationsplan, die alte
 * Adresse `?ansicht=sprechgruppen` führt auf den Funkplan.
 */
describe('FunkplanPage — Funkplan je Sprechgruppe (LLH-2602)', () => {
  function SuchAnzeige() {
    return <span data-testid="suche">{useLocation().search}</span>;
  }
  function rendereMit(route = '/einsaetze/1/fernmeldewesen/funkplan') {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
        </Routes>
        <SuchAnzeige />
      </>,
      { route },
    );
  }
  const druckkopf = (c: HTMLElement) =>
    c.querySelector('[data-lfh="druckwurzel"] [data-lfh="druckkopf"]') as HTMLElement;

  // Der Server liefert an Zuordnung und Liste dieselbe Sprechgruppe, samt Hinweis.
  const TMO311 = { ...sg(1, 'TMO', 'TMO 311'), hinweis: 'Führungskanal' };

  beforeEach(() => {
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], sprechgruppen: [TMO311, sg(2, 'DMO', 'DMO 505')] },
      ABSCHNITTE[1],
    ]);
    // Der 1. Zug arbeitet mit Abschnitt Nord auf TMO 311.
    vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEITEN[0], sprechgruppen: [TMO311] }]);
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([
      TMO311,
      sg(2, 'DMO', 'DMO 505'),
      sg(9, 'DMO', 'DMO 999', true),
      // Katalog, nirgends zugeordnet: keine Sprechgruppe dieses Einsatzes.
      sg(4, 'TMO', 'TMO 400'),
    ]);
  });

  it('zwei Darstellungen neben dem Kommunikationsplan, auch ohne Schreibrecht; „Aktionen“ bleibt', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    rendereMit();
    await zeileDa('sg-1', 'eh-10');
    const umschalter = screen.getByRole('tablist');
    expect(
      within(umschalter)
        .getAllByRole('tab')
        .map((r) => r.textContent),
    ).toEqual(['Kommunikationsplan', 'Funkplan', 'Fernmeldeskizze']);
    expect(within(umschalter).getByRole('tab', { name: 'Funkplan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // „Aktionen“ steht auch ohne Schreibrecht da, gesperrt statt ausgeblendet (LLH-2413).
    expect([...tabelle().querySelectorAll('thead th')].map((z) => z.textContent)).toContain(
      'Aktionen',
    );
    expect(screen.getByRole('region', { name: 'Lücken' })).toBeInTheDocument();
    // Katalog ohne Zuordnung fehlt; TMO vor DMO; „ohne Sprechgruppe“ zuletzt.
    expect(within(tabelle()).queryByText('TMO 400')).toBeNull();
    expect(bloecke()).toEqual(['sg-1', 'sg-2', 'sg-9', 'ohne']);
  });

  it('nennt je Sprechgruppe die Teilnehmer mit Rufnamen und Rolle, jede führt zu ihrem Datensatz', async () => {
    rendereMit();
    const zug = await zeileDa('sg-1', 'eh-10');
    const kopf = block('sg-1')!.querySelector('th') as HTMLElement;
    expect(kopf).toHaveTextContent(/^1/);
    expect(within(kopf).getByText('Führungskanal')).toBeInTheDocument();
    expect(within(kopf).getByText('TMO')).toBeInTheDocument();
    // Wer leitet, steht zuerst: der eine oberste Abschnitt.
    expect(stellenIn('sg-1')).toEqual(['ab-1', 'eh-10']);
    const nord = stelleIn('sg-1', 'ab-1')!;
    expect(within(nord).getByRole('link', { name: 'EA-N Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    expect(within(nord).getByText('leitet')).toBeInTheDocument();
    expect(within(nord).getByText('auch in 2')).toBeInTheDocument();
    expect(within(zug).getByRole('link', { name: '1. Zug' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10',
    );
    expect(within(zug).getByText('b')).toBeInTheDocument();
    expect(within(zug).getByText('Florian 1/10')).toBeInTheDocument();
    expect(within(zug).getByText('Teilnehmer')).toBeInTheDocument();
    // Die Sprechgruppe selbst hat keine Seite: der Blockkopf ist kein Link.
    expect(within(kopf).queryByRole('link')).toBeNull();
  });

  it('eine einsatzlokale Sprechgruppe ohne Zuordnung: Block ohne Zeile, die Lücke öffnet „zuordnen“', async () => {
    rendereMit();
    await zeileDa('sg-1', 'eh-10');
    const knopf = await waitFor(() => {
      const k = lueckeAmOrt('sg-9:lokal-ohne-zuordnung');
      expect(k).not.toBeNull();
      return k!;
    });
    expect(stellenIn('sg-9')).toEqual([]);
    expect(block('sg-9')).toContainElement(knopf);
    await userEvent.click(knopf);
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    expect(within(dialog).getByText('keine')).toBeInTheDocument();
  });

  it('die alte Adresse ?ansicht=sprechgruppen wird geräumt und zeigt den Funkplan', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=sprechgruppen');
    await zeileDa('sg-1', 'eh-10');
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    expect(screen.getByRole('tab', { name: 'Funkplan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: 'Sprechgruppen' })).toBeNull();
  });

  it('der Reiterwechsel schreibt die Darstellung per replace in die Adresse (LLH-1432)', async () => {
    const { useNavigationType } =
      await vi.importActual<typeof import('react-router')>('react-router');
    function ArtAnzeige() {
      return <span data-testid="art">{useNavigationType()}</span>;
    }
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
        </Routes>
        <SuchAnzeige />
        <ArtAnzeige />
      </>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan' },
    );
    await zeileDa('sg-1', 'eh-10');
    await userEvent.click(screen.getByRole('tab', { name: 'Fernmeldeskizze' }));
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent('?ansicht=skizze'));
    expect(screen.getByTestId('art')).toHaveTextContent('REPLACE');
    // Zurück auf „Funkplan“: der Parameter fällt weg, die Vorgabe steht ohne ihn.
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    await waitFor(() =>
      expect(
        new URLSearchParams(screen.getByTestId('suche').textContent ?? '').has('ansicht'),
      ).toBe(false),
    );
    expect(screen.getByTestId('art')).toHaveTextContent('REPLACE');
  });

  it('nennt im Druckkopf den Funkplan, keine Darstellung „Sprechgruppen“, und zählt keine Fahrzeuge', async () => {
    const { container } = rendereMit();
    await zeileDa('sg-1', 'eh-10');
    expect(druckkopf(container)).toHaveTextContent('Funkplan');
    expect(druckkopf(container)).not.toHaveTextContent('Funkplan – Sprechgruppen');
    await waitFor(() =>
      expect(druckkopf(container)).toHaveTextContent(
        '3 Sprechgruppen · 2 Abschnitte · 1 Einheiten',
      ),
    );
    expect(druckkopf(container)).not.toHaveTextContent('Fahrzeuge');
    expect(container.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  it('Einheiten gesperrt: der Block nennt „unvollständig“ mit Grund, keine Lücke „ohne Zuordnung“', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    rendereMit();
    await zeileDa('sg-1', 'ab-1');
    await waitFor(() =>
      expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument(),
    );
    expect(within(block('sg-1')!).getByText('unvollständig · Einheiten')).toBeInTheDocument();
    expect(stellenIn('sg-1')).toEqual(['ab-1']);
    // Die einsatzlokale steht da, ihre Teilnehmer sind unbekannt: kein „+ Teilnehmer“.
    expect(within(block('sg-9')!).getByText('unvollständig · Einheiten')).toBeInTheDocument();
    expect(block('sg-9')!.querySelector('[data-luecke]')).toBeNull();
  });

  it('nennt die fehlende Sprechgruppenliste, statt lokale ohne Zuordnung still wegzulassen', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockRejectedValue(new ApiError(500, 'kaputt'));
    rendereMit();
    await zeileDa('sg-1', 'eh-10');
    expect(block('sg-9')).toBeNull();
    expect(
      await screen.findByText(/Sprechgruppen des Einsatzes: nicht geladen/),
    ).toBeInTheDocument();
  });

  it('übernimmt je Sprechgruppe einen Block mit Zweck, ohne Telefon', async () => {
    rendereMit();
    await zeileDa('sg-1', 'eh-10');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toContain('## Sprechgruppen');
    expect(text).toContain(
      [
        '### 1 · TMO 311 — Führungskanal',
        '',
        '_TMO_',
        '',
        '- a **EA-N Abschnitt Nord** · leitet · auch in 2',
        '- b **1. Zug** · Rufname Florian 1/10',
      ].join('\n'),
    );
    expect(text).toContain('### 3 · DMO 999');
    expect(text).not.toContain('GEHEIM');
    expect(text).not.toContain('0171 111');
  });

  it('zeigt bei gesperrtem Fernmeldewesen auch mit ?ansicht=sprechgruppen nur die Sperre', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=sprechgruppen');
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(container.querySelector(TABELLE)).toBeNull();
  });
});

describe('FunkplanPage — Lücke „Verbindungen ohne gemeinsame Sprechgruppe“ (LFH-625)', () => {
  it('zählt die Verbindung und verweist auf die untere Stelle', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], sprechgruppen: [sg(5, 'DMO', 'DMO 506')] },
    ]);
    setup();
    const zug = await zeileDa('sg-5', 'eh-10');
    const zeile = lueckenZeile('Verbindungen ohne gemeinsame Sprechgruppe');
    expect(within(zeile).getByText('1')).toBeInTheDocument();
    // Beide Enden der Verbindung stehen da, der Verweis führt zur unteren Stelle.
    expect(within(zeile).getByRole('link', { name: '1. Zug → Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10?feld=sprechgruppen',
    );
    // Am Ort: die Bemerkung der Einheit nennt, mit wem sie keine Sprechgruppe teilt.
    const amOrt = lueckeAmOrt('eh-10:keine-gemeinsame')!;
    expect(zug).toContainElement(amOrt);
    expect(amOrt).toHaveTextContent('keine gemeinsame mit Abschnitt Nord');
  });

  it('zeigt bei gesperrten Einheiten „—“ mit Grund statt „0“', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await zeileDa('sg-1', 'ab-1');
    const zeile = lueckenZeile('Verbindungen ohne gemeinsame Sprechgruppe');
    await waitFor(() => expect(within(zeile).getByText('—')).toBeInTheDocument());
    expect(within(zeile).getByText(/nicht freigegeben/)).toBeInTheDocument();
  });
});

describe('FunkplanPage — eigene Führungsstelle (LFH-849)', () => {
  const FS = {
    art: 'mobil' as const,
    rufname: 'Florian Stadt 10/1',
    sprechgruppen: [sg(1, 'TMO', 'TMO 311')],
    verbindungen: [{ id: 5, mittel: 'festnetz' as const, wert: '0171 ELW', hinweis: null }],
    fahrzeug_ids: [],
  };

  it('steht erfasst als erste Zeile ihrer Sprechgruppe und leitet; der Hinweis entfällt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue(FS);
    setup();
    const fs = await zeileDa('sg-1', 'fs');
    expect(stellenIn('sg-1')).toEqual(['fs', 'ab-1']);
    expect(within(fs).getByRole('link', { name: 'Führungsstelle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzdaten',
    );
    expect(within(fs).getByText('Florian Stadt 10/1')).toBeInTheDocument();
    expect(within(fs).getByText('leitet')).toBeInTheDocument();
    // Abschnitt Nord ist hier nur Teilnehmer.
    expect(within(stelleIn('sg-1', 'ab-1')!).getByText('Teilnehmer')).toBeInTheDocument();
    expect(within(luecken()).queryByText(/Eigene Gegenstelle/)).toBeNull();
  });

  // LLH-2492: nach einem Start ohne Netz kommt die Führungsstelle gekürzt von der Platte; ihr
  // Telefon ist nicht leer, sondern nicht geladen. Die Spalte steht im Druck immer (LLH-1134).
  it('zeigt das Telefon der gekürzten Führungsstelle als „nicht geladen“ (LLH-2492)', async () => {
    const gekuerzt = lagebildKuerzen({
      queryKey: einsatzKeys.fuehrungsstelle(1),
      state: { data: { ...FS, standort_adresse: 'Hauptstr. 1' } },
    }).state.data as typeof FS;
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue(gekuerzt);
    const { container } = setup();
    await zeileDa('sg-1', 'fs');
    fireEvent(window, new Event('beforeprint'));
    const fs = await waitFor(() => {
      const z = container.querySelector(
        `[data-lfh="druckwurzel"] ${TABELLE} tr[data-stelle="fs"]`,
      ) as HTMLElement | null;
      expect(z).not.toBeNull();
      return z!;
    });
    const kopf = [...(fs.closest('table') as HTMLElement).querySelectorAll('thead th')].map(
      (z) => z.textContent,
    );
    const telefon = fs.querySelectorAll('td')[kopf.indexOf('Telefon')] as HTMLElement;
    expect(telefon).toHaveTextContent(/^nicht geladen$/);
    // Keine Lücke „ohne Telefon“ für die Führungsstelle, und die Gegenstelle gilt als erfasst.
    expect(within(lueckenZeile('Einheiten ohne Telefon')).getByText('0')).toBeInTheDocument();
    expect(within(luecken()).queryByText(/Eigene Gegenstelle/)).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('nennt bei 403 den Grund statt „nicht erfasst“', async () => {
    vi.mocked(ladeFuehrungsstelle).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await planDa();
    const zeile = await waitFor(() => lueckenZeile('Eigene Gegenstelle (Führungsstelle)'));
    await waitFor(() => expect(within(zeile).getByText(/nicht freigegeben/)).toBeInTheDocument());
    expect(within(zeile).queryByText(/nicht erfasst/)).toBeNull();
  });

  it('sperrt die Übernahme, solange die Führungsstelle noch lädt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockReturnValue(new Promise(() => {}));
    setup();
    await planDa();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toBeDisabled();
  });

  it('zählt die Verbindung Führungsstelle → oberster Abschnitt und verweist auf den Abschnitt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
      art: 'mobil',
      sprechgruppen: [sg(7, 'TMO', 'TMO 700')],
      verbindungen: [],
      fahrzeug_ids: [],
    });
    setup();
    await planDa();
    const zeile = lueckenZeile('Verbindungen ohne gemeinsame Sprechgruppe');
    await waitFor(() =>
      expect(
        within(zeile).getByRole('link', { name: 'Abschnitt Nord → Führungsstelle' }),
      ).toHaveAttribute('href', '/einsaetze/1/einsatzabschnitte?abschnitt=1&feld=sprechgruppen'),
    );
  });

  it('übernimmt die Führungsstelle ohne ihr Telefon in den Lagebericht', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue(FS);
    setup();
    await zeileDa('sg-1', 'fs');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(legeLageberichtAn).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text as string;
    expect(text).toContain('- a **Führungsstelle** · Rufname Florian Stadt 10/1 · leitet\n');
    expect(text).not.toContain('0171 ELW');
  });
});

/**
 * Taktische Fernmeldeskizze (LFH-893, Spec-Delta `stab-funkplan`): Kommunikationsplan und
 * Skizzendaten als eigene Quellen, das Netz EINMAL für Skizze, Lücken-Paneel und Übernahme.
 */
describe('FunkplanPage — Fernmeldenetz (LFH-893)', () => {
  function rendereMit(route = '/einsaetze/1/fernmeldewesen/funkplan') {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route },
    );
  }
  const SL_AS = sg(31, 'TMO', 'TMO SL AS');
  const LUECKEN_NEU = [
    'Sprechgruppen mit nur einem Teilnehmer',
    'Leitstelle: keine Verbindung erfasst',
  ];

  it('Sprechgruppe mit nur einem Teilnehmer: zählt „1“ und nennt „DMO 505“', async () => {
    // „TMO 311“ tragen Abschnitt Nord und der 1. Zug, „DMO 505“ nur der 1. Zug.
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], sprechgruppen: [sg(1, 'TMO', 'TMO 311')] },
      ABSCHNITTE[1],
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], sprechgruppen: [sg(1, 'TMO', 'TMO 311'), sg(2, 'DMO', 'DMO 505')] },
    ]);
    rendereMit();
    await zeileDa('sg-2', 'eh-10');
    const z = lueckenZeile('Sprechgruppen mit nur einem Teilnehmer');
    await waitFor(() => expect(within(z).getByText('1')).toBeInTheDocument());
    expect(within(z).getByText('DMO 505')).toBeInTheDocument();
    expect(within(z).queryByText('TMO 311')).toBeNull();
    // Eine einsatzlokale ohne Teilnehmer zählt nur bei „ohne Zuordnung“.
    expect(within(z).queryByText('DMO 999')).toBeNull();
    // Am Ort: nur der Block „DMO 505“ trägt die Lücke.
    expect(block('sg-2')).toContainElement(lueckeAmOrt('sg-2:ein-teilnehmer'));
    expect(lueckeAmOrt('sg-1:ein-teilnehmer')).toBeNull();
    expect(lueckeAmOrt('sg-9:ein-teilnehmer')).toBeNull();
  });

  it('Leitstelle ohne Verbindung: die Lücke verweist auf den Kommunikationsplan', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    rendereMit();
    await planDa();
    const z = await waitFor(() => lueckenZeile('Leitstelle: keine Verbindung erfasst'));
    expect(within(z).getByRole('link', { name: 'im Kommunikationsplan erfassen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/fernmeldewesen',
    );
  });

  it('eine Verbindung der Leitstelle in der Skizze schließt die Lücke', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    vi.mocked(ladeFernmeldeskizze).mockResolvedValue(
      skizze({
        verbindungen: [
          {
            id: 1,
            von: { art: 'stelle', id: 5 },
            nach: { art: 'fuehrungsstelle', id: null },
            art: 'telefon',
            medium: 'leitung',
            status: 'bestehend',
            verkehr: null,
            hinweis: null,
          },
        ],
      }),
    );
    rendereMit();
    await planDa();
    // Erst mit allen Quellen steht eine Zahl: TMO 311 und DMO 505 trägt nur Abschnitt Nord.
    await waitFor(() =>
      expect(
        within(lueckenZeile('Sprechgruppen mit nur einem Teilnehmer')).getByText('2'),
      ).toBeInTheDocument(),
    );
    expect(within(luecken()).queryByText('Leitstelle: keine Verbindung erfasst')).toBeNull();
    expect(within(luecken()).queryByText('Leitstelle')).toBeNull();
  });

  it('Kommunikationsplan nicht geladen: „—“ mit Grund, nicht „0“', async () => {
    vi.mocked(ladeKommunikationsplan).mockRejectedValue(new ApiError(500, 'kaputt'));
    rendereMit();
    await planDa();
    const z = await waitFor(() => lueckenZeile('Leitstelle'));
    await waitFor(() =>
      expect(within(z).getByText('Kommunikationsplan nicht geladen')).toBeInTheDocument(),
    );
    expect(within(z).getByText('—')).toBeInTheDocument();
    const eins = lueckenZeile('Sprechgruppen mit nur einem Teilnehmer');
    expect(within(eins).getByText('—')).toBeInTheDocument();
    expect(within(eins).queryByText('0')).toBeNull();
  });

  it('Skizzendaten nicht geladen: die Lücke „Leitstelle“ nennt die Fernmeldeskizze', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    vi.mocked(ladeFernmeldeskizze).mockRejectedValue(new ApiError(500, 'kaputt'));
    rendereMit();
    await planDa();
    await waitFor(() =>
      expect(
        within(lueckenZeile('Leitstelle')).getByText('Fernmeldeskizze nicht geladen'),
      ).toBeInTheDocument(),
    );
  });

  it('die neuen Lücken stehen in beiden Darstellungen', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    rendereMit();
    await planDa();
    for (const ansicht of ['Funkplan', 'Fernmeldeskizze']) {
      await userEvent.click(screen.getByRole('tab', { name: ansicht }));
      for (const titel of LUECKEN_NEU) {
        await waitFor(() => expect(lueckenZeile(titel)).not.toBeNull());
      }
    }
  });

  it('Klick im Paneel wählt in der Skizze das Element; in der Tabelle öffnet er die Eingabe', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    const einheiten = lueckenZeile('Einheiten ohne Sprechgruppe');
    await waitFor(() => expect(within(einheiten).getByText('1')).toBeInTheDocument());
    expect(within(einheiten).queryByRole('link', { name: '1. Zug' })).toBeNull();
    await userEvent.click(within(einheiten).getByRole('button', { name: '1. Zug' }));
    expect(screen.getByTestId('gewaehlt')).toHaveTextContent('eh-10');
    expect(bild.props?.gewaehlt).toBe('eh-10');
    // Schiene: Sprechgruppe mit nur einem Teilnehmer.
    await userEvent.click(
      within(lueckenZeile('Sprechgruppen mit nur einem Teilnehmer')).getByRole('button', {
        name: 'DMO 505',
      }),
    );
    expect(bild.props?.gewaehlt).toBe('sg-2');
    // Die Fläche meldet ihre Wahl zurück (Klick ins Leere).
    act(() => bild.props?.onWahl?.(null));
    expect(screen.getByTestId('gewaehlt')).toHaveTextContent(/^$/);
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    // In der Tabelle öffnet derselbe Treffer die Eingabe am Ort (LLH-2600).
    await userEvent.click(
      within(lueckenZeile('Einheiten ohne Sprechgruppe')).getByRole('button', { name: '1. Zug' }),
    );
    expect(await screen.findByRole('form', { name: 'Kommunikation 1. Zug' })).toBeInTheDocument();
  });

  it('gibt der Skizze Netz, Einsatzbezeichnung und Aktionen; ohne Schreibrecht keine Aktionen', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => expect(bild.props?.netz.darstellbar).toBe(true));
    expect(bild.props?.einsatzbezeichnung).toBe('Hochwasser Nord');
    expect(bild.props?.netz.einsatzId).toBe(1);
    expect(bild.props?.aktionen).not.toBeNull();
    expect(bild.props?.netz.rechte.fernmeldewesen).toBe(true);
  });

  it('Beobachter: die Skizze ist schreibgeschützt', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => expect(bild.props?.netz.darstellbar).toBe(true));
    expect(bild.props?.aktionen).toBeNull();
    expect(bild.props?.netz.rechte.fernmeldewesen).not.toBe(true);
  });

  it('Leitstelle als Teilnehmer: mit „geplant“ und Verweis auf den Kommunikationsplan', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([
      leitstelle({ sprechgruppen: [{ sprechgruppe: SL_AS, status: 'geplant' }] }),
    ]);
    rendereMit();
    const z = await zeileDa('sg-31', 'ks-5');
    expect(within(z).getByRole('link', { name: 'ILS Musterhausen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/fernmeldewesen',
    );
    expect(within(z).getByText('geplant')).toBeInTheDocument();
    // Eine externe Stelle leitet nie.
    expect(within(z).queryByText('leitet')).toBeNull();
  });

  it('Komponente als Teilnehmer: ohne Verweis', async () => {
    vi.mocked(ladeFernmeldeskizze).mockResolvedValue(
      skizze({
        komponenten: [
          {
            id: 2,
            art: 'repeater',
            bezeichnung: 'RP Nord',
            sprechgruppen: [sg(2, 'DMO', 'DMO 505')],
          },
        ],
      }),
    );
    rendereMit();
    const z = await zeileDa('sg-2', 'ko-2');
    expect(within(z).getByText('RP Nord')).toBeInTheDocument();
    expect(within(z).queryByRole('link', { name: 'RP Nord' })).toBeNull();
  });

  it('übernimmt den Abschnitt „Kommunikationsskizze“ mit „Gültig ab“, ohne Rufnummer', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([
      leitstelle({
        sprechgruppen: [{ sprechgruppe: sg(1, 'TMO', 'TMO 311'), status: 'geplant' }],
        verbindungen: [{ id: 1, mittel: 'festnetz', wert: '0221 112' }],
      }),
    ]);
    vi.mocked(ladeFernmeldeskizze).mockResolvedValue(
      skizze({
        schriftfeld: {
          herausgeber: null,
          vs_vermerk: 'keiner',
          gueltig_ab: '2026-07-16T12:30:00Z',
          gez_name: null,
          gez_at: null,
        },
      }),
    );
    rendereMit();
    await zeileDa('sg-1', 'ks-5');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(legeLageberichtAn).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toContain('## Kommunikationsskizze');
    expect(text).toMatch(/\*\*Gültig ab:\*\* \d{6}[a-z]{3}\d{2}/);
    // LLH-2602: die externe Stelle steht als Teilnehmer im Block ihrer Sprechgruppe.
    expect(text).toMatch(/### 1 · TMO 311\n[^#]*- b \*\*ILS Musterhausen\*\* · geplant\n/);
    expect(text).not.toContain('0221 112');
  });

  it('sperrt die Übernahme, solange der Kommunikationsplan noch lädt', async () => {
    vi.mocked(ladeKommunikationsplan).mockReturnValue(new Promise(() => {}));
    rendereMit();
    await planDa();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toBeDisabled();
  });

  it('fragt Kommunikationsplan und Skizze nicht an, wenn das Fernmeldewesen gesperrt ist', async () => {
    vi.mocked(ladeKommunikationsplan).mockClear();
    vi.mocked(ladeFernmeldeskizze).mockClear();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { zugriff: false } }),
    );
    rendereMit();
    await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/);
    expect(vi.mocked(ladeKommunikationsplan)).not.toHaveBeenCalled();
    expect(vi.mocked(ladeFernmeldeskizze)).not.toHaveBeenCalled();
  });
});

/** Führungsmittel und Funktionen im Kasten (LFH-1029): die Seite reicht Fahrzeuge und Besetzung. */
describe('FunkplanPage — Ausstattung der Kästen (LFH-1029)', () => {
  function rendereMit(route: string) {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route },
    );
  }
  const ausstattung = (key: string) => {
    const s = bild.props?.netz.stellen.find((x) => x.key === key);
    return s && (s.art === 'abschnitt' || s.art === 'fuehrungsstelle')
      ? s.ausstattung.map((a) => a.text)
      : null;
  };

  it('zeigt Führungsfahrzeug, Leitung und besetzte Sachgebiete, ohne Namen', async () => {
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], leiter_id: 1 },
      ABSCHNITTE[1],
    ]);
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      ...FAHRZEUGE,
      { ...FAHRZEUGE[0], id: 102, fahrzeugtyp: 'ELW 1', funkrufname: 'Florian 1/11-1' },
    ]);
    // Die Sachgebiete kommen aus den Mitgliedern (i6k6mzed, D7).
    vi.mocked(ladeMitglieder).mockResolvedValue([
      {
        benutzer_id: 1,
        anzeigename: 'Clara Führerin',
        benutzername: 'clara',
        einsatz_rolle: 'fuehrungspersonal',
        rechte: rechteFuer('fuehrungspersonal'),
        zugewiesen_at: '2026-09-30T10:00:00',
        aktiv: true,
        fuehrungsfunktion: 's2',
      },
    ]);
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => expect(ausstattung('fs')).toEqual(['S2']));
    await waitFor(() => expect(ausstattung('ab-1')).toEqual(['EAL', 'ELW 1']));
    expect(JSON.stringify(bild.props?.netz.stellen)).not.toMatch(/Clara|Anna Leiter/);
  });

  it('nennt gesperrte Fahrzeuge an der Skizze und zeigt die Kästen ohne Führungsmittel', async () => {
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], leiter_id: 1 },
      ABSCHNITTE[1],
    ]);
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    rendereMit('/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() =>
      expect(bild.props?.netz.fehlend).toContainEqual(
        expect.objectContaining({ name: 'Fahrzeuge' }),
      ),
    );
    // Der Kasten steht mit seiner Leitung, nur die Führungsmittel fehlen.
    await waitFor(() => expect(ausstattung('ab-1')).toEqual(['EAL']));
  });
});

/**
 * LLH-2432: die beiden Sprechgruppen-Lücken tragen ihre Handlung am Treffer. Was der Dialog zeigt
 * und sendet, belegt `fernmeldewesen/SprechgruppeZuordnenDialog.test.tsx`; hier zählt, wann die
 * Seite ihn anbietet und was ohne Schreibweg dasteht.
 */
describe('FunkplanPage — Sprechgruppen-Lücken mit Dialog „zuordnen“ (LLH-2432)', () => {
  const OHNE_ZUORDNUNG = 'Einsatzlokale Sprechgruppen ohne Zuordnung';
  const EIN_TEILNEHMER = 'Sprechgruppen mit nur einem Teilnehmer';

  it('eine einsatzlokale Sprechgruppe ohne Zuordnung öffnet am Treffer den Dialog', async () => {
    setup();
    await planDa();
    await userEvent.click(
      within(lueckenZeile(OHNE_ZUORDNUNG)).getByRole('button', { name: 'DMO 999 zuordnen' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    expect(within(dialog).getByText('keine')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('eine Sprechgruppe mit nur einem Teilnehmer ebenso, im Paneel wie an ihrem Block', async () => {
    setup();
    await planDa();
    // „DMO 505“ trägt nur Abschnitt Nord: er steht als Teilnehmer da, mit dem Weg zum Lösen.
    await userEvent.click(
      await waitFor(() =>
        within(lueckenZeile(EIN_TEILNEHMER)).getByRole('button', { name: 'DMO 505 zuordnen' }),
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 zuordnen' });
    expect(within(dialog).getByRole('link', { name: 'Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1&feld=sprechgruppen',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Dieselbe Lücke am Ort: „+ Teilnehmer: nur einer im Netz“ unter dem Blockkopf.
    await userEvent.click(lueckeAmOrt('sg-2:ein-teilnehmer')!);
    expect(await screen.findByRole('dialog', { name: 'DMO 505 zuordnen' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht stehen die Treffer gesperrt da und die Zeile nennt den Grund einmal', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    setup();
    await planDa();
    const zeile = await waitFor(() => {
      const z = lueckenZeile(EIN_TEILNEHMER);
      expect(within(z).getByText('2')).toBeInTheDocument();
      return z;
    });
    for (const name of ['TMO 311 zuordnen', 'DMO 505 zuordnen']) {
      expect(within(zeile).getByRole('button', { name })).toBeDisabled();
    }
    expect(within(zeile).getAllByText('Kein Schreibrecht im Einsatz')).toHaveLength(1);
    const lokal = lueckenZeile(OHNE_ZUORDNUNG);
    expect(within(lokal).getByRole('button', { name: 'DMO 999 zuordnen' })).toBeDisabled();
    expect(within(lokal).getAllByText('Kein Schreibrecht im Einsatz')).toHaveLength(1);
    // Eine Lücke ohne Zuordnen-Treffer nennt keinen Grund: ihr Verweis führt weiter weg.
    expect(
      within(lueckenZeile('Abschnitte ohne Sprechgruppe')).queryByText(
        'Kein Schreibrecht im Einsatz',
      ),
    ).toBeNull();
    // Am Ort bleiben die Lücken lesbar, aber ohne Knopf.
    expect(lueckeAmOrt('sg-2:ein-teilnehmer')?.tagName).toBe('SPAN');
    expect(lueckeAmOrt('sg-9:lokal-ohne-zuordnung')?.tagName).toBe('SPAN');
  });

  it('mit Schreibrecht steht kein Sperrgrund in der Zeile', async () => {
    setup();
    await planDa();
    expect(within(luecken()).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
    expect(within(plankopf()).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
  });

  it('ohne Verbindung sind die Treffer gesperrt, mit dem Wortlaut für „ohne Netz“', async () => {
    setup();
    await planDa();
    try {
      act(() => setzeOnline(false));
      const lokal = lueckenZeile(OHNE_ZUORDNUNG);
      await waitFor(() =>
        expect(within(lokal).getByRole('button', { name: 'DMO 999 zuordnen' })).toBeDisabled(),
      );
      expect(within(lokal).getAllByText('Ohne Verbindung nicht änderbar')).toHaveLength(1);
      expect(within(lokal).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
    } finally {
      act(() => setzeOnline(true));
    }
  });

  it('fällt die Verbindung weg, bleibt der offene Dialog mit seiner Auswahl stehen', async () => {
    setup();
    await planDa();
    await userEvent.click(
      within(lueckenZeile(OHNE_ZUORDNUNG)).getByRole('button', { name: 'DMO 999 zuordnen' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    await waehle('Stellen', 'Einsatzleitung');
    try {
      act(() => setzeOnline(false));
      expect(await within(dialog).findByText('Ohne Verbindung nicht änderbar')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Zuordnen' })).toBeDisabled();
      expect(await gewaehlteOptionen('Stellen')).toEqual(['Einsatzleitung']);
    } finally {
      act(() => setzeOnline(true));
    }
    // Mit der Verbindung ist der Weg wieder frei, die Auswahl steht noch.
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Zuordnen' })).toBeEnabled(),
    );
    expect(await gewaehlteOptionen('Stellen')).toEqual(['Einsatzleitung']);
  });

  it('in der Skizze wählt der Treffer weiter sein Element, auch eine einsatzlokale Sprechgruppe', async () => {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    const lokal = lueckenZeile(OHNE_ZUORDNUNG);
    await userEvent.click(await within(lokal).findByRole('button', { name: 'DMO 999' }));
    expect(bild.props?.gewaehlt).toBe('sg-9');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

/**
 * Kanalbelegung als Ende „Sprechgruppe“ der Verknüpfung (LLH-2413), seit LLH-2602 an den Blöcken
 * des Funkplans: ⋮ am Blockkopf, ⋮ an der Zeile, „Rückgängig“ an der Stelle der gelösten Zeile.
 */
describe('FunkplanPage — Kanalbelegung am Block der Sprechgruppe (LLH-2413, LLH-2602)', () => {
  const TMO311 = sg(1, 'TMO', 'TMO 311');
  const DMO999 = sg(9, 'DMO', 'DMO 999', true);
  /** Das ⋮ am Blockkopf bzw. an der Zeile einer Stelle. */
  const kopfMenue = (key: string, name: string) =>
    within(block(key)!).getByRole('button', { name: `Aktionen zu ${name}` });

  function rendereKanal() {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan' },
    );
  }
  /** Der Plan steht mit beiden Teilnehmern von TMO 311 und dem leeren Block DMO 999. */
  async function kanalDa() {
    await zeileDa('sg-1', 'eh-10');
    await waitFor(() => expect(block('sg-9')).not.toBeNull());
  }

  beforeEach(() => {
    // Abschnitt Nord und der 1. Zug arbeiten auf TMO 311; DMO 999 ist einsatzlokal ohne Zuordnung.
    vi.mocked(listeAbschnitte).mockResolvedValue([
      { ...ABSCHNITTE[0], sprechgruppen: [TMO311] },
      ABSCHNITTE[1],
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEITEN[0], sprechgruppen: [TMO311] }]);
    vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([TMO311, DMO999]);
  });

  it('einsatzlokaler Block: ⋮ am Kopf bietet „Teilnehmer hinzufügen …“, Bearbeiten und Entfernen', async () => {
    rendereKanal();
    await kanalDa();
    // Der Kopf trägt nur das ⋮, „Teilnehmer hinzufügen …“ ist sein erster Eintrag.
    expect(
      within(block('sg-9')!).queryByRole('button', { name: /^Teilnehmer hinzufügen/ }),
    ).toBeNull();
    await waehleMenueEintrag(kopfMenue('sg-9', 'DMO 999'), 'Teilnehmer hinzufügen …');
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(kopfMenue('sg-9', 'DMO 999'));
    await warteAufMenueFokus();
    expect(
      within(offenesMenue())
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Teilnehmer hinzufügen …', 'Bearbeiten …', 'Entfernen']);
    await userEvent.click(within(offenesMenue()).getByRole('menuitem', { name: 'Bearbeiten …' }));
    expect(
      await screen.findByRole('dialog', { name: 'Sprechgruppe bearbeiten' }),
    ).toBeInTheDocument();
  });

  it('„Entfernen“ im ⋮ öffnet die Rückfrage', async () => {
    rendereKanal();
    await kanalDa();
    await waehleMenueEintrag(kopfMenue('sg-9', 'DMO 999'), 'Entfernen');
    expect(await screen.findByRole('dialog', { name: 'DMO 999 entfernen?' })).toBeInTheDocument();
  });

  it('Katalogblock: Teilnehmer hinzufügen ja, aber kein Bearbeiten und kein Entfernen', async () => {
    rendereKanal();
    await kanalDa();
    await userEvent.click(kopfMenue('sg-1', 'TMO 311'));
    await warteAufMenueFokus();
    const eintraege = within(offenesMenue()).getAllByRole('menuitem');
    expect(eintraege.map((m) => m.textContent)).toEqual(['Teilnehmer hinzufügen …']);
    expect(eintraege[0]).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('einen Teilnehmer lösen: DELETE, die Zeile hält ihren Platz mit „Rückgängig“, das PUT desselben Pfads', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.delete('/api/incidents/1/units/10/talk-groups/1', () => {
        aufrufe.push('DELETE');
        vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEITEN[0], sprechgruppen: [] }]);
        return new HttpResponse(null, { status: 204 });
      }),
      http.put('/api/incidents/1/units/10/talk-groups/1', () => {
        aufrufe.push('PUT');
        vi.mocked(listeEinheiten).mockResolvedValue([{ ...EINHEITEN[0], sprechgruppen: [TMO311] }]);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    rendereKanal();
    await kanalDa();
    const zug = () => stelleIn('sg-1', 'eh-10')!;
    await waehleMenueEintrag(
      within(zug()).getByRole('button', { name: 'Aktionen zu 1. Zug (TMO 311)' }),
      'Aus TMO 311 lösen',
    );
    await waitFor(() => expect(aufrufe).toEqual(['DELETE']));
    // Der Datensatz fällt aus der Quelle, die Zeile hält ihre Stelle im Block.
    const rueck = await within(zug()).findByRole('button', {
      name: 'Rückgängig: 1. Zug zurück zu TMO 311',
    });
    expect(stellenIn('sg-1')).toEqual(['ab-1', 'eh-10']);
    // Gelöst führt die Stelle nicht mehr weg.
    expect(within(zug()).queryByRole('link', { name: '1. Zug' })).toBeNull();
    await userEvent.click(rueck);
    await waitFor(() => expect(aufrufe).toEqual(['DELETE', 'PUT']));
    await waitFor(() =>
      expect(within(zug()).queryByRole('button', { name: /^Rückgängig/ })).toBeNull(),
    );
    expect(within(zug()).getByRole('link', { name: '1. Zug' })).toBeVisible();
  });

  it('ohne Verbindung stehen die Einträge gesperrt da, mit dem Grund einmal im Plankopf', async () => {
    rendereKanal();
    await kanalDa();
    try {
      act(() => setzeOnline(false));
      await waitFor(() =>
        expect(within(plankopf()).getAllByText('Ohne Verbindung nicht änderbar')).toHaveLength(1),
      );
      // Nicht je Block oder Zeile wiederholt.
      expect(within(tabelle()).queryByText('Ohne Verbindung nicht änderbar')).toBeNull();
      // Alle Einträge gesperrt: das Menü nimmt keinen Fokus, also ohne Warten prüfen.
      await userEvent.click(kopfMenue('sg-9', 'DMO 999'));
      expect(
        within(offenesMenue()).getByRole('menuitem', { name: 'Teilnehmer hinzufügen …' }),
      ).toHaveAttribute('aria-disabled', 'true');
      expect(within(offenesMenue()).getByRole('menuitem', { name: /^Entfernen/ })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    } finally {
      act(() => setzeOnline(true));
    }
  });

  it('ohne Verbindung nennt das ⋮ am Teilnehmer kein Recht, nur „lösen“ gesperrt', async () => {
    rendereKanal();
    await kanalDa();
    try {
      act(() => setzeOnline(false));
      await waitFor(() =>
        expect(within(plankopf()).getAllByText('Ohne Verbindung nicht änderbar')).toHaveLength(1),
      );
      await userEvent.click(
        within(stelleIn('sg-1', 'eh-10')!).getByRole('button', {
          name: 'Aktionen zu 1. Zug (TMO 311)',
        }),
      );
      const eintrag = within(offenesMenue()).getByRole('menuitem', { name: 'Aus TMO 311 lösen' });
      expect(eintrag).toHaveAttribute('aria-disabled', 'true');
      expect(within(offenesMenue()).queryByText(/kein Schreibrecht/)).toBeNull();
    } finally {
      act(() => setzeOnline(true));
    }
  });

  it('ohne Schreibrecht: gesperrt mit dem Grund einmal, nichts ausgeblendet', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    rendereKanal();
    await kanalDa();
    await userEvent.click(kopfMenue('sg-9', 'DMO 999'));
    expect(
      within(offenesMenue()).getByRole('menuitem', { name: 'Teilnehmer hinzufügen …' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(within(plankopf()).getAllByText('Kein Schreibrecht im Einsatz')).toHaveLength(1);
    expect(within(tabelle()).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
    // Das ⋮ der Zeile steht ebenfalls da.
    expect(
      within(stelleIn('sg-1', 'eh-10')!).getByRole('button', {
        name: 'Aktionen zu 1. Zug (TMO 311)',
      }),
    ).toBeInTheDocument();
  });

  it('die Skizze bekommt die Kanalbelegung: daraus liest sie die Vollständigkeit der Teilnehmer', async () => {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen/funkplan?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => {
      const zeile = bild.props?.sprechgruppenplan?.find((z) => z.id === 1);
      expect(zeile?.teilnehmer.art).toBe('vollstaendig');
    });
  });

  it('der Druck trägt keine Aktionen', async () => {
    rendereKanal();
    await kanalDa();
    expect(screen.getAllByRole('button', { name: /Aktionen zu/ }).length).toBeGreaterThan(0);
    fireEvent(window, new Event('beforeprint'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Aktionen zu/ })).toBeNull());
    expect([...tabelle().querySelectorAll('thead th')].map((z) => z.textContent)).not.toContain(
      'Aktionen',
    );
    // Die Lücke „+ Teilnehmer“ bleibt als Text stehen, ohne Knopf.
    expect(lueckeAmOrt('sg-9:lokal-ohne-zuordnung')?.tagName).toBe('SPAN');
    // Der Grund des Plankopfs gehört nicht aufs Papier.
    expect(within(plankopf()).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('unvollständige Teilnehmerliste: „Entfernen“ gesperrt mit Grund, kein Aufruf', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    rendereKanal();
    await waitFor(() => expect(block('sg-9')).not.toBeNull());
    await waitFor(() =>
      expect(within(block('sg-9')!).getByText('unvollständig · Einheiten')).toBeInTheDocument(),
    );
    await userEvent.click(kopfMenue('sg-9', 'DMO 999'));
    await warteAufMenueFokus();
    const eintrag = await within(offenesMenue()).findByRole('menuitem', {
      name: /Teilnehmer nicht vollständig bekannt: /,
    });
    expect(eintrag).toHaveTextContent(/^Entfernen/);
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');
  });
});

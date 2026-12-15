import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route, useLocation } from 'react-router';
import { http, HttpResponse } from 'msw';
import { QueryClient } from '@tanstack/react-query';
import { renderMitProviders, setzeOnline, sortTarget } from '../test/utils';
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
import { kopfFilterWaehlen } from '../test/kopfFilter';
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
      <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
    </Routes>,
    { route: '/einsaetze/1/fernmeldewesen' },
  );
}

const luecken = () => screen.getByRole('region', { name: 'Lücken' });
const lueckenZeile = (titel: string) =>
  within(luecken()).getByText(titel).closest('[data-lfh="funkplan-luecke"]') as HTMLElement;

describe('FunkplanPage — Tabelle', () => {
  it('zeigt den Baum als Tabelle mit menschenlesbarer Stelle und allen Funkspalten', async () => {
    const { container } = setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fernmeldewesen' }),
    ).toBeInTheDocument();
    await screen.findByText('Florian 1/42-1');
    const kopf = [...container.querySelectorAll('th.ant-table-cell')].map((z) => z.textContent);
    // LLH-1134: keine Spalte „Kommunikationsmittel“ mehr; „Telefon“ erst ab `xl` (hier schmal).
    expect(kopf.slice(0, 5)).toEqual(['Stelle', 'Rufname/OPTA', 'Leiter/Führer', 'TMO', 'DMO']);
    expect(kopf).not.toContain('Kommunikationsmittel');
    expect(kopf).not.toContain('Telefon');
    const nord = container.querySelector('tr[data-row-key="ab-1"]') as HTMLElement;
    expect(within(nord).getByText('EA-N')).toBeInTheDocument();
    expect(within(nord).getByText('Anna Leiter')).toBeInTheDocument();
    expect(within(nord).getByText('TMO 311')).toBeInTheDocument();
    expect(within(nord).getByText('DMO 505')).toBeInTheDocument();
    const fz = container.querySelector('tr[data-row-key="fz-100"]') as HTMLElement;
    expect(within(fz).getByText('FW-1-42-1')).toBeInTheDocument();
    expect(within(fz).getByText('Clara Führerin')).toBeInTheDocument();
    expect(within(fz).getByText('HLF 20')).toBeInTheDocument();
  });

  it('stellt Fahrzeuge ohne Einheit in den Sammelknoten, ohne Link', async () => {
    const { container } = setup();
    await screen.findByText('Florian ELW 1');
    const sammel = container.querySelector('tr[data-row-key="sammel"]') as HTMLElement;
    expect(within(sammel).getByText('Ohne Abschnitt / Einheit')).toBeInTheDocument();
    expect(within(sammel).queryByRole('link')).toBeNull();
  });

  it('führt jede Zeile per Link zu ihrem Pflegeort', async () => {
    setup();
    expect(await screen.findByRole('link', { name: 'Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    const tabelle = screen.getByRole('region', { name: 'Funkplan' });
    expect(within(tabelle).getByRole('link', { name: '1. Zug' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10',
    );
    expect(within(tabelle).getByRole('link', { name: /Florian 1\/42-1/ })).toHaveAttribute(
      'href',
      '/einsaetze/1/fahrzeuge?fahrzeug=100',
    );
  });

  it('bietet in der Tabelle keine Bearbeitung an', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
    // LLH-2432: die einzige Handlung der Seite steht an den Sprechgruppen-Lücken (Dialog
    // „zuordnen“), nie in der Tabelle.
    const handlungen = screen.queryAllByRole('button', { name: /bearbeiten|ändern|zuordnen/i });
    expect(handlungen.filter((k) => !luecken().contains(k))).toEqual([]);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('FunkplanPage — Lücken und Rechteweiche', () => {
  it('zählt die Lücken und nennt die Betroffenen', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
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
  });

  it('zeigt die Zahl der Lücken im Kopf des Paneels (LLH-1124)', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
    // 1 Abschnitt + 1 Einheit + 1 einsatzlokale + 2 mit einem Teilnehmer + 1 Leitstelle; die
    // fehlende Gegenstelle zählt nicht (Spec `stab-funkplan`, „Zahl der Lücken“).
    expect(within(luecken()).getByText('6 Lücken')).toBeInTheDocument();
  });

  it('benennt die fehlende eigene Gegenstelle, ohne eine Zeile zu erfinden', async () => {
    const { container } = setup();
    await screen.findByText('Florian 1/42-1');
    expect(
      within(luecken()).getByText(/Eigene Gegenstelle \(Führungsstelle\)/),
    ).toBeInTheDocument();
    expect(within(luecken()).getByText(/nicht erfasst/)).toBeInTheDocument();
    expect(container.querySelectorAll('tr[data-row-key="fs"]')).toHaveLength(0);
    // Der Hinweis führt dorthin, wo die Führungsstelle gepflegt wird.
    expect(
      within(lueckenZeile('Eigene Gegenstelle (Führungsstelle)')).getByRole('link', {
        name: 'auf Einsatzdaten erfassen',
      }),
    ).toHaveAttribute('href', '/einsaetze/1/einsatzdaten?paneel=fuehrungsstelle');
  });

  it('Funkrufname und Telefon: der Treffer führt auf genau dieses Feld der Einheit (LLH-2432)', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], funkrufname: null, verbindungen: [] },
    ] as Einheit[]);
    setup();
    await screen.findByText('Florian 1/42-1');
    // Mit Schreibrecht öffnet der Treffer die Eingabe am Ort auf genau diesem Feld (LLH-2600).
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
    await screen.findByText('Florian 1/42-1');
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
    const zeile = document.querySelector('tr[data-row-key="eh-10"]') as HTMLElement;
    const luecke = within(zeile).getByText('+ Funkrufname');
    expect(luecke).toHaveAttribute('data-luecke', 'eh-10:ohne-funkrufname');
    expect(luecke.tagName).toBe('SPAN');
  });

  it('Tabelle: Rufname, Sprechgruppe und Telefon öffnen die Eingabe am Ort (LLH-2600)', async () => {
    const { container } = setup();
    await screen.findByText('Florian 1/42-1');
    const einheit = container.querySelector('tr[data-row-key="eh-10"]') as HTMLElement;
    // Die fehlende Sprechgruppe steht als Lücke am Ort, gezählt wie im Paneel.
    const luecke = within(einheit).getByRole('button', { name: 'Sprechgruppe fehlt' });
    expect(luecke).toHaveAttribute('data-luecke', 'eh-10:ohne-sprechgruppe');
    await userEvent.click(within(einheit).getByRole('button', { name: 'Florian 1/10' }));
    const eingabe = await screen.findByRole('form', { name: 'Kommunikation 1. Zug' });
    expect(within(eingabe).getByLabelText('Funkrufname')).toHaveValue('Florian 1/10');
    expect(within(eingabe).getByLabelText('Mobil')).toHaveValue('0160 GEHEIM');
    // Fahrzeugzeilen bleiben Text.
    const fz = container.querySelector('tr[data-row-key="fz-100"]') as HTMLElement;
    expect(within(fz).queryByRole('button', { name: /Florian 1\/42-1/ })).toBeNull();
  });

  it('zeigt bei gesperrten Einheiten „—“ mit Grund statt „0“ und nennt die fehlende Ebene', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await screen.findByText('Florian ELW 1');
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
  });

  it('zeigt bei gesperrtem Personal „—“ mit Grund in der Führerzelle der Fahrzeuge', async () => {
    vi.mocked(listeEinsatzPersonal).mockRejectedValue(new ApiError(403, 'verboten'));
    const { container } = setup();
    await screen.findByText('Florian 1/42-1');
    const fz = container.querySelector('tr[data-row-key="fz-100"]') as HTMLElement;
    await waitFor(() => expect(within(fz).getByText(/nicht freigegeben/)).toBeInTheDocument());
    expect(within(fz).queryByText('Clara Führerin')).toBeNull();
    // Der Rest der Tabelle bleibt: Abschnitt und Einheit tragen ihre Leitung weiter.
    expect(screen.getByText('Anna Leiter')).toBeInTheDocument();
  });
});

describe('FunkplanPage — Übernahme in den Lagebericht', () => {
  it('legt EINEN Freitext-Bericht mit dem Funkplan an, ohne Telefon, und öffnet ihn', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
    fireEvent.click(screen.getByRole('button', { name: /In Lagebericht übernehmen/ }));
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1);
    const [einsatzId, daten] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(einsatzId).toBe(1);
    expect(daten.vorlage).toBe('freitext');
    expect(daten.titel).toMatch(/^Funkplan /);
    const text = daten.abschnitte![0].text;
    expect(daten.abschnitte![0].schluessel).toBe('text');
    expect(text).toContain('**Abschnitt Nord**');
    expect(text).not.toContain('GEHEIM');
    expect(text).not.toContain('0171 111');
  });

  it('zeigt einen Fehler an der Seite und navigiert nicht', async () => {
    vi.mocked(legeLageberichtAn).mockRejectedValueOnce(
      new ApiError(422, 'Einsatz ist abgeschlossen'),
    );
    setup();
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
    // Drucken steht im Seitenkopf (LLH-1836).
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf).getByRole('button', { name: 'Drucken / als PDF' })).toBeInTheDocument();
  });
});

describe('FunkplanPage — Übernahme in den Befehl (LFH-1027)', () => {
  it('legt EINEN LADEF-Befehl mit dem Funkplan unter „Führung und Kommunikation“ an und öffnet ihn', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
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
    // Baum und Kommunikationsskizze, derselbe Wortlaut wie im Lagebericht.
    expect(text).toContain('## Gliederung');
    expect(text).toContain('**Abschnitt Nord**');
    expect(text).toContain('## Kommunikationsskizze');
    expect(text).not.toContain('GEHEIM');
    expect(text).not.toContain('0171 111');
  });

  it('zeigt einen Fehler an der Seite und navigiert nicht', async () => {
    vi.mocked(legeBefehlAn).mockRejectedValueOnce(new ApiError(422, 'Einsatz ist abgeschlossen'));
    setup();
    await screen.findByText('Florian 1/42-1');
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
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    expect(screen.getByRole('button', { name: /In Befehl übernehmen/ })).toBeInTheDocument();
  });

  it('sperrt die Übernahme, solange eine Quelle noch lädt', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockReturnValue(new Promise(() => {}));
    setup();
    await screen.findByText('Florian 1/42-1');
    expect(screen.getByRole('button', { name: /In Befehl übernehmen/ })).toBeDisabled();
  });

  it('fehlt ohne Schreibrecht', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    setup();
    await screen.findByText('Florian 1/42-1');
    expect(screen.queryByRole('button', { name: /In Befehl übernehmen/ })).toBeNull();
  });

  it('fehlt, wenn das Modul Aufträge nicht freigegeben ist; die Lagebericht-Übernahme bleibt', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ auftraege: { sichtbar: false } }),
    );
    setup();
    await screen.findByText('Florian 1/42-1');
    expect(screen.queryByRole('button', { name: /In Befehl übernehmen/ })).toBeNull();
    expect(screen.getByRole('button', { name: /In Lagebericht übernehmen/ })).toBeInTheDocument();
  });
});

describe('FunkplanPage — Baum', () => {
  it('startet aufgeklappt; ein Klick neben den Link klappt den Knoten zu', async () => {
    const { container } = setup();
    await screen.findByText('Florian 1/42-1');
    expect(container.querySelector('tr[data-row-key="fz-100"]')).not.toBeNull();
    const zelle = container.querySelector(
      'tr[data-row-key="eh-10"] td:nth-child(2)',
    ) as HTMLElement;
    await userEvent.click(zelle);
    await waitFor(() => expect(container.querySelector('tr[data-row-key="fz-100"]')).toBeNull());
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
    expect(await screen.findByText('Florian 1/42-1')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Funkplan' })).toHaveAttribute('aria-selected', 'true');
  });

  it('ist nicht erreichbar, wenn das Fernmeldewesen im Einsatz ausgeblendet ist', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    const { container } = setup();
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(container.querySelector('.ant-table')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Lücken' })).toBeNull();
  });

  it('ist gesperrt, wenn der Server den Zugriff auf das Fernmeldewesen verweigert', async () => {
    // Etwa weil der Stab eine Rolle verlangt, die die Person nicht hat: das rechnet der Server.
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: true, zugriff: false } }),
    );
    const { container } = setup();
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(container.querySelector('.ant-table')).toBeNull();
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
    expect(await screen.findByText('Florian 1/42-1')).toBeInTheDocument();
  });

  it('zeigt nichts, solange die Freigabe nicht ermittelt ist, und bei deren Fehler einen Fehler', async () => {
    vi.mocked(ladeModulFreigaben).mockRejectedValue(new ApiError(500, 'kaputt'));
    const { container } = setup();
    expect(
      await screen.findByText(/Freigabe des Moduls Fernmeldewesen nicht ermittelbar/),
    ).toBeInTheDocument();
    expect(container.querySelector('.ant-table')).toBeNull();
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });
});

describe('FunkplanPage — nichts wird als leerer Bestand behauptet', () => {
  it('nennt den Grund statt „Weder Abschnitte …“, wenn Quellen gesperrt sind', async () => {
    vi.mocked(listeAbschnitte).mockRejectedValue(new ApiError(403, 'verboten'));
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    const tabelle = await screen.findByRole('region', { name: 'Funkplan' });
    await waitFor(() =>
      expect(
        within(tabelle).getByText(/Abschnitte, Einheiten, Fahrzeuge: nicht freigegeben/),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/Weder Abschnitte/)).toBeNull();
  });

  it('sperrt die Übernahme, solange eine Quelle noch lädt', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockReturnValue(new Promise(() => {}));
    setup();
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
    expect(screen.queryByRole('button', { name: /In Lagebericht übernehmen/ })).toBeNull();
  });

  it('schreibt fehlende Quellen in den Lagebericht, statt sie zu verschweigen', async () => {
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await screen.findByText('Anna Leiter');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    fireEvent.click(knopf);
    await waitFor(() => expect(vi.mocked(legeLageberichtAn)).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toContain('Fahrzeuge: nicht freigegeben');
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
    await screen.findByText('Florian ELW 1');
    // Vorbedingung: die freien Listen liefen.
    expect(vi.mocked(listeAbschnitte)).toHaveBeenCalled();
    expect(vi.mocked(listeEinsatzFahrzeuge)).toHaveBeenCalled();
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
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen', client },
    );
    await screen.findByText('Florian ELW 1');
    expect(screen.queryByText('1. Zug')).toBeNull();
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
    await screen.findByText('Florian ELW 1');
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
  function rendereMit(route = '/einsaetze/1/fernmeldewesen') {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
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
    await screen.findByText('Florian 1/42-1');
    const umschalter = screen.getByRole('tablist');
    expect(within(umschalter).getByRole('tab', { name: 'Funkplan' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await userEvent.click(within(umschalter).getByRole('tab', { name: 'Fernmeldeskizze' }));
    expect(within(skizze()).getByText('Abschnitt Nord')).toBeInTheDocument();
    expect(container.querySelector('.ant-table')).toBeNull();
    // Fahrzeuge sind keine Knoten der Skizze.
    expect(within(skizze()).queryByText('Florian 1/42-1')).toBeNull();
    expect(screen.getByRole('region', { name: 'Lücken' })).toBeInTheDocument();
  });

  it('?ansicht=skizze öffnet die Skizze, der Parameter bleibt in der Adresse (LLH-1432)', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    expect(await screen.findByRole('region', { name: 'Fernmeldeskizze' })).toBeInTheDocument();
    expect(screen.getByTestId('suche')).toHaveTextContent(/^\?ansicht=skizze$/);
    expect(
      within(screen.getByRole('tablist')).getByRole('tab', {
        name: 'Fernmeldeskizze',
      }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('ein unbrauchbarer Wert wird nur geräumt, die Darstellung bleibt Tabelle', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=quatsch');
    await screen.findByText('Florian 1/42-1');
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    expect(container.querySelector('.ant-table')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('zeigt bei gesperrtem Fernmeldewesen auch mit ?ansicht=skizze nur die Sperre', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('nennt im Druckkopf die Dokumentart der aktiven Darstellung', async () => {
    const { container } = rendereMit();
    await screen.findByText('Florian 1/42-1');
    expect(druckkopf(container)).toHaveTextContent('Funkplan');
    expect(druckkopf(container)).not.toHaveTextContent('Fernmeldeskizze');
    await userEvent.click(screen.getByRole('tab', { name: 'Fernmeldeskizze' }));
    expect(druckkopf(container)).toHaveTextContent('Fernmeldeskizze');
    expect(container.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  // Spec „Druck als eigenes Druckstück“: die Funkplan-Tabelle folgt als Anlage ab neuer Seite.
  it('hängt im Druck der Skizze die ganze Funkplan-Tabelle als Anlage an', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    // Ganz offen: das Fahrzeug unter der Einheit steht da, samt Spalte „Telefon“ (Druck, LLH-1134).
    expect(anlage.querySelector('tr[data-row-key="fz-100"]')).not.toBeNull();
    expect([...anlage.querySelectorAll('th.ant-table-cell')].map((z) => z.textContent)).toContain(
      'Telefon',
    );
    expect(within(anlage).getByText('0160 GEHEIM')).toBeInTheDocument();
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
    await screen.findByText('Florian 1/42-1');
    fireEvent(window, new Event('beforeprint'));
    expect(container.querySelector('[data-lfh="druck-anlage"]')).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('übernimmt auch aus der Skizze den Funkplan mit genau einem Aufruf', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    const [, eingabe] = vi.mocked(legeLageberichtAn).mock.calls[0];
    expect(eingabe.titel).toMatch(/^Funkplan /);
    expect(eingabe.abschnitte?.[0].text).toContain('Verbindungen ohne gemeinsame Sprechgruppe');
    expect(eingabe.abschnitte?.[0].text).toContain('## Kommunikationsskizze');
  });

  it('zeigt mit ?ansicht=skizze die Tabelle nie, auch nicht im ersten Bild', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    const tabellen: number[] = [];
    const beobachter = new MutationObserver(() =>
      tabellen.push(container.querySelectorAll('.ant-table').length),
    );
    beobachter.observe(container, { childList: true, subtree: true });
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    beobachter.disconnect();
    expect(Math.max(0, ...tabellen)).toBe(0);
  });

  it('zählt im Umfang der Skizze keine Fahrzeuge, die sie nicht zeigt', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    expect(druckkopf(container)).toHaveTextContent('2 Abschnitte · 1 Einheiten');
    expect(druckkopf(container)).not.toHaveTextContent('Fahrzeuge');
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    expect(druckkopf(container)).toHaveTextContent('2 Fahrzeuge');
  });

  it('nennt bei gesperrten Abschnitten den Grund statt eines Sammelknotens', async () => {
    vi.mocked(listeAbschnitte).mockRejectedValue(new ApiError(403, 'verboten'));
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    expect(
      await screen.findByText('Keine Skizze darstellbar — Abschnitte: nicht freigegeben'),
    ).toBeInTheDocument();
    expect(vi.mocked(listeAbschnitte)).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Fernmeldeskizze' })).toBeNull();
  });

  it('nennt bei fehlenden Einheiten den Grund und zeigt die Abschnitte', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(500, 'kaputt'));
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
 * Darstellung „Sprechgruppen“ (LFH-848 D8): die Kanalbelegung als dritte Darstellung derselben
 * Seite. Umschalter dreistellig, Darstellung `?ansicht=sprechgruppen` in der Adresse (LLH-1432), Druckkopf
 * nennt die Darstellung, Lücken-Paneel und Übernahme bleiben die der Seite.
 */
describe('FunkplanPage — Darstellung Sprechgruppen (LFH-848)', () => {
  function SuchAnzeige() {
    return <span data-testid="suche">{useLocation().search}</span>;
  }
  function rendereMit(route = '/einsaetze/1/fernmeldewesen') {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
        </Routes>
        <SuchAnzeige />
      </>,
      { route },
    );
  }
  const plan = () => screen.getByRole('region', { name: 'Sprechgruppen' });
  const zeile = (c: HTMLElement, id: number) =>
    c.querySelector(`[aria-label="Sprechgruppen"] tr[data-row-key="sg-${id}"]`) as HTMLElement;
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

  it('schaltet dreistellig um, auch ohne Schreibrecht; Spalten fest, Lücken bleiben', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    rendereMit();
    await screen.findByText('Florian 1/42-1');
    const umschalter = screen.getByRole('tablist');
    expect(
      within(umschalter)
        .getAllByRole('tab')
        .map((r) => r.textContent),
    ).toEqual(['Funkplan', 'Fernmeldeskizze', 'Sprechgruppen', 'Kommunikationsplan']);
    await userEvent.click(within(umschalter).getByRole('tab', { name: 'Sprechgruppen' }));
    expect(within(umschalter).getByRole('tab', { name: 'Sprechgruppen' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const kopf = [...plan().querySelectorAll('th.ant-table-cell')].map((z) => z.textContent);
    // „Aktionen“ steht auch ohne Schreibrecht da, gesperrt statt ausgeblendet (LLH-2413).
    expect(kopf).toEqual([
      'Sprechgruppe',
      'Bedingung',
      'Hinweis',
      'Herkunft',
      'Teilnehmer',
      'Aktionen',
    ]);
    // Die Funkplan-Tabelle ist weg, Fahrzeuge sind keine Teilnehmer.
    expect(screen.queryByRole('region', { name: 'Funkplan' })).toBeNull();
    expect(within(plan()).queryByText('Florian 1/42-1')).toBeNull();
    expect(screen.getByRole('region', { name: 'Lücken' })).toBeInTheDocument();
    // Katalog ohne Zuordnung fehlt; TMO vor DMO.
    expect(within(plan()).queryByText('TMO 400')).toBeNull();
    expect(
      [...plan().querySelectorAll('tr[data-row-key^="sg-"]')].map((z) =>
        z.getAttribute('data-row-key'),
      ),
    ).toEqual(['sg-1', 'sg-2', 'sg-9']);
  });

  it('nennt je Sprechgruppe die Teilnehmer mit Rufnamen, jede führt zu ihrem Datensatz', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() => expect(zeile(container, 1)).not.toBeNull());
    const tmo = zeile(container, 1);
    await waitFor(() => expect(within(tmo).getByRole('link', { name: '1. Zug' })).toBeVisible());
    expect(within(tmo).getByText('TMO 311')).toBeInTheDocument();
    expect(within(tmo).getByText('TMO')).toBeInTheDocument();
    expect(within(tmo).getByText('Führungskanal')).toBeInTheDocument();
    expect(within(tmo).getByText('Katalog')).toBeInTheDocument();
    expect(within(tmo).getByRole('link', { name: 'Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    expect(within(tmo).getByRole('link', { name: '1. Zug' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10',
    );
    expect(within(tmo).getByText('EA-N')).toBeInTheDocument();
    expect(within(tmo).getByText('Florian 1/10')).toBeInTheDocument();
    // Die Sprechgruppe selbst hat keine Seite: die Kennung ist kein Link.
    expect(within(tmo).queryByRole('link', { name: 'TMO 311' })).toBeNull();
  });

  it('zeigt eine einsatzlokale Sprechgruppe ohne Zuordnung mit „keine“ Teilnehmer', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() => expect(zeile(container, 9)).not.toBeNull());
    // Erst mit geladenen Abschnitten und Einheiten ist „keine“ belegt (vorher „lädt“).
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    expect(within(zeile(container, 9)).getByText('einsatzlokal')).toBeInTheDocument();
  });

  it('?ansicht=sprechgruppen öffnet die Darstellung, behält den Parameter, nie zuerst die Tabelle', async () => {
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    const tabellen: number[] = [];
    const beobachter = new MutationObserver(() =>
      tabellen.push(container.querySelectorAll('[aria-label="Funkplan"]').length),
    );
    beobachter.observe(container, { childList: true, subtree: true });
    expect(await screen.findByRole('region', { name: 'Sprechgruppen' })).toBeInTheDocument();
    beobachter.disconnect();
    expect(Math.max(0, ...tabellen)).toBe(0);
    expect(screen.getByTestId('suche')).toHaveTextContent(/^\?ansicht=sprechgruppen$/);
    expect(screen.getByRole('tab', { name: 'Sprechgruppen' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('nennt im Druckkopf die Darstellung „Sprechgruppen“ und zählt keine Fahrzeuge', async () => {
    const { container } = rendereMit();
    await screen.findByText('Florian 1/42-1');
    expect(druckkopf(container)).not.toHaveTextContent('Sprechgruppen');
    await userEvent.click(screen.getByRole('tab', { name: 'Sprechgruppen' }));
    expect(druckkopf(container)).toHaveTextContent('Funkplan – Sprechgruppen');
    expect(druckkopf(container)).toHaveTextContent('3 Sprechgruppen · 2 Abschnitte · 1 Einheiten');
    expect(druckkopf(container)).not.toHaveTextContent('Fahrzeuge');
    expect(container.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  it('Einheiten gesperrt: „—“ mit Grund statt „keine“, bekannte Teilnehmer „unvollständig“', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() =>
      expect(
        within(zeile(container, 1)).getByRole('link', { name: 'Abschnitt Nord' }),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument(),
    );
    const lokal = zeile(container, 9);
    expect(within(lokal).queryByText('keine')).toBeNull();
    expect(within(lokal).getByText(/—.*Einheiten nicht freigegeben/)).toBeInTheDocument();
    const tmo = zeile(container, 1);
    expect(within(tmo).getByRole('link', { name: 'Abschnitt Nord' })).toBeInTheDocument();
    expect(within(tmo).getByText(/unvollständig/)).toBeInTheDocument();
    expect(within(tmo).getByText(/Einheiten nicht freigegeben/)).toBeInTheDocument();
    // Oberhalb steht, dass die Einheiten fehlen.
    expect(screen.getByText(/Einheiten: nicht freigegeben/)).toBeInTheDocument();
  });

  it('nennt die fehlende Sprechgruppenliste, statt lokale ohne Zuordnung still wegzulassen', async () => {
    vi.mocked(listeEinsatzSprechgruppen).mockRejectedValue(new ApiError(500, 'kaputt'));
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() => expect(zeile(container, 1)).not.toBeNull());
    expect(zeile(container, 9)).toBeNull();
    expect(
      await screen.findByText(/Sprechgruppen des Einsatzes: nicht geladen/),
    ).toBeInTheDocument();
  });

  it('übernimmt auch aus dieser Darstellung den Funkplan mit genau einem Aufruf', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await screen.findByRole('region', { name: 'Sprechgruppen' });
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(navigiere).toHaveBeenCalledWith('/einsaetze/1/lageberichte/77'));
    expect(legeLageberichtAn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(legeLageberichtAn).mock.calls[0][1].titel).toMatch(/^Funkplan /);
  });

  it('zeigt bei gesperrtem Fernmeldewesen auch mit ?ansicht=sprechgruppen nur die Sperre', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fernmeldewesen: { sichtbar: false } }),
    );
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    expect(await screen.findByText(/Modul Fernmeldewesen nicht freigegeben/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sprechgruppen' })).toBeNull();
  });

  /**
   * Sortieren und Filtern im Spaltenkopf (LLH-1096): die flache Kanalbelegung ist eine
   * Vergleichstabelle („wer funkt auf 311?“) und folgt dem Muster der Schadenliste. Die
   * Funkplan-Tabelle selbst ist ein Baum und bleibt ohne (Kommentar an der Sicht).
   */
  it('Sortieren und Filtern ändern die Menge und die Adresse (LLH-1096)', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    const folge = () =>
      [...plan().querySelectorAll('tr[data-row-key^="sg-"]')].map((z) =>
        z.getAttribute('data-row-key'),
      );
    await waitFor(() => expect(folge()).toEqual(['sg-1', 'sg-2', 'sg-9']));
    expect(screen.getByRole('button', { name: /^Herkunft filtern/ })).toBeInTheDocument();

    await kopfFilterWaehlen('Bedingung', ['DMO (2)']);
    await waitFor(() => expect(folge()).toEqual(['sg-2', 'sg-9']));
    await waitFor(() =>
      expect(screen.getByTestId('suche')).toHaveTextContent(
        '?ansicht=sprechgruppen&f.bedingung=DMO',
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(folge()).toHaveLength(3));

    await userEvent.click(
      sortTarget(within(plan()).getByRole('columnheader', { name: /^Sprechgruppe/ })),
    );
    await waitFor(() => expect(folge()).toEqual(['sg-2', 'sg-9', 'sg-1']));
    await waitFor(() =>
      expect(screen.getByTestId('suche')).toHaveTextContent(
        '?ansicht=sprechgruppen&sort=sprechgruppe%3Aauf',
      ),
    );
  });

  /**
   * Der Reiter ist Zustand der Adresse (LLH-1432): wer in „Sprechgruppen“ filtert, einem Teilnehmer
   * folgt und Zurück wählt, steht wieder in „Sprechgruppen“ mit demselben Filter. Der Reiterwechsel
   * ist kein Verlaufsschritt (`replace`), wie der Reiter der Aufträge.
   */
  it('Zurück aus einem Teilnehmer zeigt denselben Reiter mit demselben Filter (LLH-1432)', async () => {
    const { useNavigate: echtesNavigate, useNavigationType } =
      await vi.importActual<typeof import('react-router')>('react-router');
    function ZurueckKnopf() {
      const navigate = echtesNavigate();
      return (
        <button type="button" onClick={() => navigate(-1)}>
          Zurück
        </button>
      );
    }
    function ArtAnzeige() {
      return <span data-testid="art">{useNavigationType()}</span>;
    }
    const { container } = renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<ZurueckKnopf />} />
        </Routes>
        <SuchAnzeige />
        <ArtAnzeige />
      </>,
      { route: '/einsaetze/1/fernmeldewesen' },
    );
    const folge = () =>
      [...plan().querySelectorAll('tr[data-row-key^="sg-"]')].map((z) =>
        z.getAttribute('data-row-key'),
      );
    await screen.findByText('Florian 1/42-1');

    await userEvent.click(screen.getByRole('tab', { name: 'Sprechgruppen' }));
    await waitFor(() =>
      expect(screen.getByTestId('suche')).toHaveTextContent('?ansicht=sprechgruppen'),
    );
    expect(screen.getByTestId('art')).toHaveTextContent('REPLACE');
    await waitFor(() => expect(folge()).toEqual(['sg-1', 'sg-2', 'sg-9']));
    await kopfFilterWaehlen('Bedingung', ['DMO (2)']);
    await waitFor(() => expect(folge()).toEqual(['sg-2', 'sg-9']));
    // Das Gedächtnis meldet entprellt; erst danach steht der Filter in der Adresse.
    await waitFor(() =>
      expect(screen.getByTestId('suche')).toHaveTextContent(
        '?ansicht=sprechgruppen&f.bedingung=DMO',
      ),
    );

    await userEvent.click(
      within(zeile(container, 2)).getByRole('link', { name: 'Abschnitt Nord' }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Zurück' }));

    expect(await screen.findByRole('region', { name: 'Sprechgruppen' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sprechgruppen' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await waitFor(() => expect(folge()).toEqual(['sg-2', 'sg-9']));
    const suche = new URLSearchParams(screen.getByTestId('suche').textContent ?? '');
    expect(suche.get('ansicht')).toBe('sprechgruppen');
    expect(suche.get('f.bedingung')).toBe('DMO');

    // Zurück auf „Funkplan“: der Parameter fällt weg, die Vorgabe steht ohne ihn.
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    await waitFor(() =>
      expect(
        new URLSearchParams(screen.getByTestId('suche').textContent ?? '').has('ansicht'),
      ).toBe(false),
    );
    expect(screen.getByTestId('art')).toHaveTextContent('REPLACE');
  });
});

describe('FunkplanPage — Lücke „Verbindungen ohne gemeinsame Sprechgruppe“ (LFH-625)', () => {
  it('zählt die Verbindung und verweist auf die untere Stelle', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([
      { ...EINHEITEN[0], sprechgruppen: [sg(5, 'DMO', 'DMO 506')] },
    ]);
    setup();
    await screen.findByText('Florian 1/42-1');
    const zeile = lueckenZeile('Verbindungen ohne gemeinsame Sprechgruppe');
    expect(within(zeile).getByText('1')).toBeInTheDocument();
    // Beide Enden der Verbindung stehen da, der Verweis führt zur unteren Stelle.
    expect(within(zeile).getByRole('link', { name: '1. Zug → Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10?feld=sprechgruppen',
    );
  });

  it('zeigt bei gesperrten Einheiten „—“ mit Grund statt „0“', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await screen.findByText('Florian ELW 1');
    const zeile = lueckenZeile('Verbindungen ohne gemeinsame Sprechgruppe');
    expect(within(zeile).getByText('—')).toBeInTheDocument();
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

  it('steht erfasst als erste Zeile mit Verweis auf die Einsatzdaten; der Hinweis entfällt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue(FS);
    const { container } = setup();
    await screen.findByText('Florian Stadt 10/1');
    await screen.findByText('Florian 1/42-1');
    const zeilen = [...container.querySelectorAll('tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );
    expect(zeilen[0]).toBe('fs');
    expect(zeilen[1]).toBe('ab-1');
    const fs = container.querySelector('tr[data-row-key="fs"]') as HTMLElement;
    expect(within(fs).getByRole('link', { name: 'Führungsstelle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzdaten',
    );
    expect(within(fs).getByText('TMO 311')).toBeInTheDocument();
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
    await screen.findByText('Florian Stadt 10/1');
    fireEvent(window, new Event('beforeprint'));
    const fs = await waitFor(() => {
      const z = container.querySelector(
        '[data-lfh="druckwurzel"] tr[data-row-key="fs"]',
      ) as HTMLElement | null;
      expect(z).not.toBeNull();
      return z!;
    });
    const kopf = [
      ...(fs.closest('table') as HTMLElement).querySelectorAll('th.ant-table-cell'),
    ].map((z) => z.textContent);
    const telefon = fs.querySelectorAll('td')[kopf.indexOf('Telefon')] as HTMLElement;
    expect(telefon).toHaveTextContent(/^nicht geladen$/);
    // Keine Lücke „ohne Telefon“ für die Führungsstelle, und die Gegenstelle gilt als erfasst.
    expect(within(lueckenZeile('Einheiten ohne Telefon')).getByText('0')).toBeInTheDocument();
    expect(within(luecken()).queryByText(/Eigene Gegenstelle/)).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('zeigt den Einsatzleiter in der Spalte Leiter/Führer der Führungsstelle (LFH-1199)', async () => {
    vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
      ...FS,
      einsatzleiter: {
        art: 'extern',
        name: 'KBM Weber',
        personal_noch_disponiert: false,
        seit: '2026-10-11 12:30:00',
      },
    });
    const { container } = setup();
    await screen.findByText('Florian Stadt 10/1');
    const fs = container.querySelector('tr[data-row-key="fs"]') as HTMLElement;
    expect(within(fs).getByText('KBM Weber (extern)')).toBeInTheDocument();
  });

  it('nennt bei 403 den Grund statt „nicht erfasst“', async () => {
    vi.mocked(ladeFuehrungsstelle).mockRejectedValue(new ApiError(403, 'verboten'));
    setup();
    await screen.findByText('Florian 1/42-1');
    const zeile = await waitFor(() => lueckenZeile('Eigene Gegenstelle (Führungsstelle)'));
    await waitFor(() => expect(within(zeile).getByText(/nicht freigegeben/)).toBeInTheDocument());
    expect(within(zeile).queryByText(/nicht erfasst/)).toBeNull();
  });

  it('sperrt die Übernahme, solange die Führungsstelle noch lädt', async () => {
    vi.mocked(ladeFuehrungsstelle).mockReturnValue(new Promise(() => {}));
    setup();
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian Stadt 10/1');
    await userEvent.click(screen.getByRole('button', { name: /In Lagebericht übernehmen/ }));
    await waitFor(() => expect(legeLageberichtAn).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text as string;
    expect(text).toContain('- **Führungsstelle** · Rufname Florian Stadt 10/1 · TMO 311\n');
    expect(text).not.toContain('0171 ELW');
  });
});

/**
 * Taktische Fernmeldeskizze (LFH-893, Spec-Delta `stab-funkplan`): Kommunikationsplan und
 * Skizzendaten als eigene Quellen, das Netz EINMAL für Skizze, Lücken-Paneel und Übernahme.
 */
describe('FunkplanPage — Fernmeldenetz (LFH-893)', () => {
  function rendereMit(route = '/einsaetze/1/fernmeldewesen') {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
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
    await screen.findByText('Florian 1/42-1');
    const z = lueckenZeile('Sprechgruppen mit nur einem Teilnehmer');
    await waitFor(() => expect(within(z).getByText('1')).toBeInTheDocument());
    expect(within(z).getByText('DMO 505')).toBeInTheDocument();
    expect(within(z).queryByText('TMO 311')).toBeNull();
    // Eine einsatzlokale ohne Teilnehmer zählt nur bei „ohne Zuordnung“.
    expect(within(z).queryByText('DMO 999')).toBeNull();
  });

  it('Leitstelle ohne Verbindung: die Lücke verweist auf den Kommunikationsplan', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    rendereMit();
    await screen.findByText('Florian 1/42-1');
    const z = await waitFor(() => lueckenZeile('Leitstelle: keine Verbindung erfasst'));
    expect(within(z).getByRole('link', { name: 'im Kommunikationsplan erfassen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/fernmeldewesen/kommunikationsplan',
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
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
    await waitFor(() =>
      expect(
        within(lueckenZeile('Leitstelle')).getByText('Fernmeldeskizze nicht geladen'),
      ).toBeInTheDocument(),
    );
  });

  it('die neuen Lücken stehen in allen drei Darstellungen', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([leitstelle()]);
    rendereMit();
    await screen.findByText('Florian 1/42-1');
    for (const ansicht of ['Funkplan', 'Fernmeldeskizze', 'Sprechgruppen']) {
      await userEvent.click(screen.getByRole('tab', { name: ansicht }));
      for (const titel of LUECKEN_NEU) {
        await waitFor(() => expect(lueckenZeile(titel)).not.toBeNull());
      }
    }
  });

  it('Klick im Paneel wählt in der Skizze das Element; in der Tabelle öffnet er die Eingabe', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    // In der Tabelle öffnet derselbe Treffer die Eingabe am Ort (LLH-2600).
    await userEvent.click(screen.getByRole('tab', { name: 'Funkplan' }));
    await userEvent.click(
      within(lueckenZeile('Einheiten ohne Sprechgruppe')).getByRole('button', { name: '1. Zug' }),
    );
    expect(await screen.findByRole('form', { name: 'Kommunikation 1. Zug' })).toBeInTheDocument();
  });

  it('gibt der Skizze Netz, Einsatzbezeichnung und Aktionen; ohne Schreibrecht keine Aktionen', async () => {
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => expect(bild.props?.netz.darstellbar).toBe(true));
    expect(bild.props?.aktionen).toBeNull();
    expect(bild.props?.netz.rechte.fernmeldewesen).not.toBe(true);
  });

  it('Leitstelle als Teilnehmer: mit „geplant“ und Verweis auf den Kommunikationsplan', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([
      leitstelle({ sprechgruppen: [{ sprechgruppe: SL_AS, status: 'geplant' }] }),
    ]);
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() =>
      expect(
        container.querySelector('[aria-label="Sprechgruppen"] tr[data-row-key="sg-31"]'),
      ).not.toBeNull(),
    );
    const z = container.querySelector(
      '[aria-label="Sprechgruppen"] tr[data-row-key="sg-31"]',
    ) as HTMLElement;
    expect(within(z).getByRole('link', { name: 'ILS Musterhausen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/fernmeldewesen/kommunikationsplan',
    );
    expect(within(z).getByText('geplant')).toBeInTheDocument();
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
    const { container } = rendereMit('/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen');
    await waitFor(() =>
      expect(
        within(
          container.querySelector(
            '[aria-label="Sprechgruppen"] tr[data-row-key="sg-2"]',
          ) as HTMLElement,
        ).getByText('RP Nord'),
      ).toBeInTheDocument(),
    );
    const z = container.querySelector(
      '[aria-label="Sprechgruppen"] tr[data-row-key="sg-2"]',
    ) as HTMLElement;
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
    await screen.findByText('Florian 1/42-1');
    const knopf = screen.getByRole('button', { name: /In Lagebericht übernehmen/ });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(legeLageberichtAn).toHaveBeenCalledTimes(1));
    const text = vi.mocked(legeLageberichtAn).mock.calls[0][1].abschnitte![0].text;
    expect(text).toContain('## Kommunikationsskizze');
    expect(text).toMatch(/\*\*Gültig ab:\*\* \d{6}[a-z]{3}\d{2}/);
    expect(text).toMatch(/TMO 311: .*ILS Musterhausen \(geplant\)/);
    expect(text).not.toContain('0221 112');
  });

  it('sperrt die Übernahme, solange der Kommunikationsplan noch lädt', async () => {
    vi.mocked(ladeKommunikationsplan).mockReturnValue(new Promise(() => {}));
    rendereMit();
    await screen.findByText('Florian 1/42-1');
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
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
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
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    rendereMit('/einsaetze/1/fernmeldewesen?ansicht=skizze');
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
    await screen.findByText('Florian 1/42-1');
    await userEvent.click(
      within(lueckenZeile(OHNE_ZUORDNUNG)).getByRole('button', { name: 'DMO 999 zuordnen' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    expect(within(dialog).getByText('keine')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('eine Sprechgruppe mit nur einem Teilnehmer ebenso, auch in der Darstellung Sprechgruppen', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
    await userEvent.click(screen.getByRole('tab', { name: 'Sprechgruppen' }));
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
  });

  it('ohne Schreibrecht stehen die Treffer gesperrt da und die Zeile nennt den Grund einmal', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    setup();
    await screen.findByText('Florian 1/42-1');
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
  });

  it('mit Schreibrecht steht kein Sperrgrund in der Zeile', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
    expect(within(luecken()).queryByText('Kein Schreibrecht im Einsatz')).toBeNull();
  });

  it('ohne Verbindung sind die Treffer gesperrt, mit dem Wortlaut für „ohne Netz“', async () => {
    setup();
    await screen.findByText('Florian 1/42-1');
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
    await screen.findByText('Florian 1/42-1');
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
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    const lokal = lueckenZeile(OHNE_ZUORDNUNG);
    await userEvent.click(await within(lokal).findByRole('button', { name: 'DMO 999' }));
    expect(bild.props?.gewaehlt).toBe('sg-9');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('FunkplanPage — Kanalbelegung als Ende der Sprechgruppe (LLH-2413)', () => {
  const TMO311 = sg(1, 'TMO', 'TMO 311');
  const DMO999 = sg(9, 'DMO', 'DMO 999', true);
  const zeile = (c: HTMLElement, id: number) =>
    c.querySelector(`[aria-label="Sprechgruppen"] tr[data-row-key="sg-${id}"]`) as HTMLElement;
  const kanal = (c: HTMLElement) => c.querySelector('[data-lfh="kanalbelegung"]') as HTMLElement;
  const menue = () =>
    document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]') as HTMLElement;

  function rendereKanal() {
    return renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen?ansicht=sprechgruppen' },
    );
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

  it('einsatzlokale Zeile: „Teilnehmer hinzufügen …“ öffnet den Dialog, ⋮ bietet Bearbeiten und Entfernen', async () => {
    const { container } = rendereKanal();
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    const z = zeile(container, 9);
    // Die Spalte trägt nur das ⋮, „Teilnehmer hinzufügen …“ ist sein erster Eintrag.
    expect(within(z).queryByRole('button', { name: /Teilnehmer hinzufügen/ })).toBeNull();
    await userEvent.click(within(z).getByRole('button', { name: 'Aktionen zu DMO 999' }));
    await userEvent.click(
      within(menue()).getByRole('menuitem', { name: 'Teilnehmer hinzufügen …' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(within(z).getByRole('button', { name: 'Aktionen zu DMO 999' }));
    expect(
      within(menue())
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Teilnehmer hinzufügen …', 'Bearbeiten …', 'Entfernen']);
    await userEvent.click(within(menue()).getByRole('menuitem', { name: 'Bearbeiten …' }));
    expect(
      await screen.findByRole('dialog', { name: 'Sprechgruppe bearbeiten' }),
    ).toBeInTheDocument();
  });

  it('„Entfernen“ im ⋮ öffnet die Rückfrage', async () => {
    const { container } = rendereKanal();
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    await userEvent.click(
      within(zeile(container, 9)).getByRole('button', { name: 'Aktionen zu DMO 999' }),
    );
    await userEvent.click(within(menue()).getByRole('menuitem', { name: 'Entfernen' }));
    expect(await screen.findByRole('dialog', { name: 'DMO 999 entfernen?' })).toBeInTheDocument();
  });

  it('Katalogzeile: Teilnehmer hinzufügen ja, aber kein Bearbeiten und kein Entfernen', async () => {
    const { container } = rendereKanal();
    await waitFor(() =>
      expect(within(zeile(container, 1)).getByRole('link', { name: '1. Zug' })).toBeVisible(),
    );
    const z = zeile(container, 1);
    await userEvent.click(within(z).getByRole('button', { name: 'Aktionen zu TMO 311' }));
    const eintraege = within(menue()).getAllByRole('menuitem');
    expect(eintraege.map((m) => m.textContent)).toEqual(['Teilnehmer hinzufügen …']);
    expect(eintraege[0]).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('einen Teilnehmer lösen: DELETE, dann „Gelöst“ und „Rückgängig“, das PUT desselben Pfads', async () => {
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
    const { container } = rendereKanal();
    await waitFor(() =>
      expect(within(zeile(container, 1)).getByRole('link', { name: '1. Zug' })).toBeVisible(),
    );
    const z = () => zeile(container, 1);
    await userEvent.click(
      within(z()).getByRole('button', { name: 'Aktionen zu 1. Zug (TMO 311)' }),
    );
    await userEvent.click(within(menue()).getByRole('menuitem', { name: 'Aus TMO 311 lösen' }));
    await waitFor(() => expect(aufrufe).toEqual(['DELETE']));
    // Der Datensatz fällt aus der Quelle, die Zeile hält ihre Stelle.
    const rueck = await within(z()).findByRole('button', { name: /^Rückgängig: 1\. Zug/ });
    expect(within(z()).getByText('Gelöst')).toBeInTheDocument();
    await userEvent.click(rueck);
    await waitFor(() => expect(aufrufe).toEqual(['DELETE', 'PUT']));
    await waitFor(() => expect(within(z()).queryByText('Gelöst')).toBeNull());
    expect(within(z()).getByRole('link', { name: '1. Zug' })).toBeVisible();
  });

  it('ohne Verbindung stehen die Knöpfe gesperrt da, mit dem Grund einmal', async () => {
    const { container } = rendereKanal();
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    try {
      act(() => setzeOnline(false));
      const z = zeile(container, 9);
      await waitFor(() =>
        expect(
          within(kanal(container)).getAllByText('Ohne Verbindung nicht änderbar'),
        ).toHaveLength(1),
      );
      await userEvent.click(within(z).getByRole('button', { name: 'Aktionen zu DMO 999' }));
      expect(
        within(menue()).getByRole('menuitem', { name: 'Teilnehmer hinzufügen …' }),
      ).toHaveAttribute('aria-disabled', 'true');
      expect(within(menue()).getByRole('menuitem', { name: /^Entfernen/ })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    } finally {
      act(() => setzeOnline(true));
    }
  });

  it('ohne Verbindung nennt das ⋮ am Teilnehmer kein Recht, nur „lösen“ gesperrt', async () => {
    const { container } = rendereKanal();
    await waitFor(() =>
      expect(within(zeile(container, 1)).getByRole('link', { name: '1. Zug' })).toBeVisible(),
    );
    try {
      act(() => setzeOnline(false));
      await waitFor(() =>
        expect(
          within(kanal(container)).getAllByText('Ohne Verbindung nicht änderbar'),
        ).toHaveLength(1),
      );
      await userEvent.click(
        within(zeile(container, 1)).getByRole('button', { name: 'Aktionen zu 1. Zug (TMO 311)' }),
      );
      const eintrag = within(menue()).getByRole('menuitem', { name: 'Aus TMO 311 lösen' });
      expect(eintrag).toHaveAttribute('aria-disabled', 'true');
      expect(within(menue()).queryByText(/kein Schreibrecht/)).toBeNull();
    } finally {
      act(() => setzeOnline(true));
    }
  });

  it('ohne Schreibrecht: gesperrt mit dem Grund, nichts ausgeblendet', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    const { container } = rendereKanal();
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    await userEvent.click(
      within(zeile(container, 9)).getByRole('button', { name: 'Aktionen zu DMO 999' }),
    );
    expect(
      within(menue()).getByRole('menuitem', { name: 'Teilnehmer hinzufügen …' }),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(within(kanal(container)).getAllByText('Kein Schreibrecht im Einsatz')).toHaveLength(1);
  });

  it('die Skizze bekommt die Kanalbelegung: daraus liest sie die Vollständigkeit der Teilnehmer', async () => {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen" element={<FunkplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen?ansicht=skizze' },
    );
    await screen.findByRole('region', { name: 'Fernmeldeskizze' });
    await waitFor(() => {
      const zeile = bild.props?.sprechgruppenplan?.find((z) => z.id === 1);
      expect(zeile?.teilnehmer.art).toBe('vollstaendig');
    });
  });

  it('der Druck trägt keine Aktionen', async () => {
    const { container } = rendereKanal();
    await waitFor(() => expect(within(zeile(container, 9)).getByText('keine')).toBeInTheDocument());
    fireEvent(window, new Event('beforeprint'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Teilnehmer hinzufügen/ })).toBeNull(),
    );
    expect(screen.queryByRole('button', { name: /Aktionen zu/ })).toBeNull();
    fireEvent(window, new Event('afterprint'));
  });

  it('unvollständige Teilnehmerliste: „Entfernen“ gesperrt mit Grund, kein Aufruf', async () => {
    vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(403, 'verboten'));
    const { container } = rendereKanal();
    await waitFor(() => expect(zeile(container, 9)).not.toBeNull());
    await userEvent.click(
      await within(zeile(container, 9)).findByRole('button', { name: 'Aktionen zu DMO 999' }),
    );
    const eintrag = await within(menue()).findByRole('menuitem', {
      name: /Teilnehmer nicht vollständig bekannt: /,
    });
    expect(eintrag).toHaveTextContent(/^Entfernen/);
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');
  });
});

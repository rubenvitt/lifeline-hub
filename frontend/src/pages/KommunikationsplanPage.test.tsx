import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Routes, Route } from 'react-router';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { offenesMenue, waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import KommunikationsplanPage from './KommunikationsplanPage';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildKuerzen } from '../offline/lagebildKuerzung';
import {
  ladeEinsatz,
  ladeFuehrungsstelle,
  ladeMitglieder,
  ladeModulFreigaben,
} from '../api/einsaetze';
import { bildeEinheit, listeEinheiten, patcheEinheit } from '../api/einheiten';
import { listeEinsatzFahrzeuge } from '../api/einsatzFahrzeuge';
import { listeEinsatzSprechgruppen } from '../api/sprechgruppen';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { ladeFuehrungsfunktionen } from '../api/fuehrungsfunktionen';
import {
  aendereVerbindung,
  entferneKommunikationsStelle,
  entferneVerbindung,
  ladeKommunikationsplan,
  legeKommunikationsStelleAn,
  legeKommunikationsStelleEinzelnAn,
  legeVerbindungAn,
} from '../api/kommunikationsplan';
import { fetchExterneStellen } from '../api/externeStellen';
import { ApiError } from '../api/client';
import { ladeFernmeldeskizze } from '../api/fernmeldeskizze';
import { freigabenFixture } from '../test/fixtures';
import type {
  Einheit,
  EinsatzAnzeige,
  Einsatzabschnitt,
  ExterneStelle,
  Fernmeldeskizze,
  FuehrungsfunktionEintrag,
  KommunikationsStelle,
  SkizzenVerbindung,
  MitgliedAnzeige,
  Sprechgruppe,
} from '../api/types';
import { rechteFuer } from '../test/rechte';
import { server } from '../test/server';
import type { FassungDaten } from '../fernmeldewesen/fassungQuellen';

vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeFuehrungsstelle: vi.fn(),
  ladeMitglieder: vi.fn(),
  ladeModulFreigaben: vi.fn(),
}));
vi.mock('../api/einheiten', async (orig) => ({
  ...(await orig<typeof import('../api/einheiten')>()),
  listeEinheiten: vi.fn(),
  bildeEinheit: vi.fn(),
  patcheEinheit: vi.fn(),
}));
vi.mock('../api/einsatzFahrzeuge', () => ({ listeEinsatzFahrzeuge: vi.fn() }));
vi.mock('../api/sprechgruppen', async (orig) => ({
  ...(await orig<typeof import('../api/sprechgruppen')>()),
  listeEinsatzSprechgruppen: vi.fn(),
}));
vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn() }));
vi.mock('../api/fuehrungsfunktionen', () => ({ ladeFuehrungsfunktionen: vi.fn() }));
vi.mock('../api/fernmeldeskizze', () => ({ ladeFernmeldeskizze: vi.fn() }));
vi.mock('../api/externeStellen', () => ({ fetchExterneStellen: vi.fn() }));
vi.mock('../api/kommunikationsplan', () => ({
  ladeKommunikationsplan: vi.fn(),
  legeKommunikationsStelleAn: vi.fn(),
  legeKommunikationsStelleEinzelnAn: vi.fn(),
  benenneKommunikationsStelleUm: vi.fn(),
  entferneKommunikationsStelle: vi.fn(),
  legeVerbindungAn: vi.fn(),
  aendereVerbindung: vi.fn(),
  entferneVerbindung: vi.fn(),
}));

const EINSATZ = {
  id: 1,
  bezeichnung: 'Hochwasser Nord',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

const S2: KommunikationsStelle = {
  id: 1,
  stellenart: 'funktion',
  funktion: 's2',
  funktion_label: 'S2 Lage',
  verbindungen: [{ id: 11, mittel: 'mobil', wert: '0170 1234567', hinweis: 'nur tagsüber' }],
  sprechgruppen: [],
};
const POLIZEI: KommunikationsStelle = {
  id: 2,
  stellenart: 'behoerde',
  bezeichnung: 'Polizei PI Nord',
  verbindungen: [
    { id: 21, mittel: 'festnetz', wert: '0421 110' },
    { id: 22, mittel: 'fax', wert: '0421 111' },
  ],
  sprechgruppen: [],
};
const ILS: KommunikationsStelle = {
  id: 3,
  stellenart: 'leitstelle',
  bezeichnung: 'ILS Nord',
  verbindungen: [{ id: 31, mittel: 'festnetz', wert: '0421 112' }],
  sprechgruppen: [],
};

const TMO_SL_AS: Sprechgruppe = {
  id: 31,
  bezeichnung: 'SL AS',
  betriebsart: 'TMO',
  aktiv: true,
  einsatz_lokal: false,
  sortier: 1,
};

/** Die Daten der Fernmeldeskizze (LFH-893): hier zählen nur ihre Verbindungen. */
function skizze(verbindungen: SkizzenVerbindung[] = []): Fernmeldeskizze {
  return {
    lage: [],
    komponenten: [],
    verbindungen,
    bereiche: [],
    schriftfeld: {
      herausgeber: null,
      vs_vermerk: 'keiner',
      gueltig_ab: null,
      gez_name: null,
      gez_at: null,
    },
    stand: null,
  };
}

/** Eine Datenverbindung der Skizze von der Führungsstelle zur Stelle `stelleId`. */
function datenverbindung(stelleId: number): SkizzenVerbindung {
  return {
    id: 90 + stelleId,
    von: { art: 'fuehrungsstelle', id: null },
    nach: { art: 'stelle', id: stelleId },
    art: 'daten',
    medium: 'leitung',
    status: 'bestehend',
    verkehr: null,
    hinweis: null,
  };
}

const ABSCHNITTE: Einsatzabschnitt[] = [
  {
    id: 1,
    einsatz_id: 1,
    name: 'Abschnitt Nord',
    sortier: 1,
    sprechgruppen: [],
    verbindungen: [{ id: 41, mittel: 'festnetz', wert: '0421 500', hinweis: null }],
  },
];

const EINHEITEN = [
  {
    id: 10,
    einsatz_id: 1,
    quali_soll_eigen: false,
    name: '1. Zug',
    funkrufname: 'Florian 1/10',
    verbindungen: [{ id: 42, mittel: 'mobil', wert: '0160 222', hinweis: null }],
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

/** Die Besetzung kommt aus den Mitgliedern (i6k6mzed, D7). */
const MITGLIEDER: MitgliedAnzeige[] = [
  {
    benutzer_id: 4,
    anzeigename: 'Erika Muster',
    benutzername: 'erika',
    einsatz_rolle: 'fuehrungspersonal',
    rechte: rechteFuer('fuehrungspersonal'),
    zugewiesen_at: '2026-10-01T10:00:00',
    aktiv: true,
    fuehrungsfunktion: 's2',
  },
];

function funktion(
  f: FuehrungsfunktionEintrag['funktion'],
  label: string,
  kuerzel: string | null,
  bezeichnung_pflicht = false,
): FuehrungsfunktionEintrag {
  return {
    funktion: f,
    label,
    standard_label: label,
    kuerzel,
    bezeichnung_pflicht,
    art: 'sachgebiet',
  } as FuehrungsfunktionEintrag;
}

const KATALOG = [
  funktion('el', 'Einsatzleitung', 'EL'),
  funktion('s2', 'Lage', 'S2'),
  funktion('s4', 'Versorgung', 'S4'),
  funktion('fachberater', 'Fachberater', null, true),
];

beforeEach(() => {
  vi.mocked(ladeEinsatz).mockResolvedValue(EINSATZ);
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  vi.mocked(listeAbschnitte).mockResolvedValue(ABSCHNITTE);
  vi.mocked(listeEinheiten).mockResolvedValue(EINHEITEN);
  vi.mocked(ladeMitglieder).mockResolvedValue(MITGLIEDER);
  vi.mocked(ladeFuehrungsfunktionen).mockResolvedValue(KATALOG);
  vi.mocked(ladeKommunikationsplan).mockResolvedValue([S2, POLIZEI]);
  vi.mocked(ladeFernmeldeskizze).mockResolvedValue(skizze());
  vi.mocked(fetchExterneStellen).mockResolvedValue([]);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([]);
  vi.mocked(listeEinsatzSprechgruppen).mockResolvedValue([TMO_SL_AS]);
  vi.mocked(ladeFuehrungsstelle).mockResolvedValue({
    art: 'mobil',
    sprechgruppen: [],
    verbindungen: [],
    fahrzeug_ids: [],
  });
  for (const f of [
    legeKommunikationsStelleAn,
    legeKommunikationsStelleEinzelnAn,
    entferneKommunikationsStelle,
    legeVerbindungAn,
    aendereVerbindung,
    entferneVerbindung,
  ]) {
    vi.mocked(f).mockReset();
  }
});

afterEach(() => setzeOnline(true));

function setup(route = '/einsaetze/1/fernmeldewesen') {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/fernmeldewesen" element={<KommunikationsplanPage />} />
    </Routes>,
    { route },
  );
}

const organigramm = () => document.querySelector('[data-lfh="organigramm"]') as HTMLElement;
const externe = () => document.querySelector('[data-lfh="org-extern"]') as HTMLElement;
/** Wartet, bis der Teil des Organigramms steht (vorher liefert querySelector null). */
async function warteAuf(lfh: string): Promise<HTMLElement> {
  return waitFor(() => {
    const el = document.querySelector(`[data-lfh="${lfh}"]`) as HTMLElement | null;
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
}
const lueckenImPlan = () =>
  [...organigramm().querySelectorAll('[data-luecke]')].map((el) => el.getAttribute('data-luecke'));
const BEOBACHTER = {
  ...EINSATZ,
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
} as EinsatzAnzeige;

describe('KommunikationsplanPage — Organigramm (LLH-2601)', () => {
  it('Einsatzleitung, externe Stellen, Abschnitte und Einheiten ohne Abschnitt in eigenen Kästen', async () => {
    setup();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Fernmeldewesen' }),
    ).toBeInTheDocument();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    expect(within(externe()).getByText(/Behörde/)).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="org-einsatzleitung"]')).toHaveTextContent(
      'Einsatzleitung',
    );
    const abschnitt = organigramm().querySelector('[data-stelle="ab-1"]') as HTMLElement;
    expect(within(abschnitt).getByRole('link', { name: 'Abschnitt Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    const ohne = organigramm().querySelector('[data-lfh="org-ohne-abschnitt"]') as HTMLElement;
    expect(within(ohne).getByText('Ohne Abschnitt')).toBeInTheDocument();
    expect(within(ohne).getByRole('link', { name: '1. Zug' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/10',
    );
  });

  it('gepflegte Führungsfunktionen stehen im Kasten der Einsatzleitung unter „Stab“', async () => {
    setup();
    const el = await waitFor(() => {
      const k = document.querySelector('[data-lfh="org-einsatzleitung"]') as HTMLElement;
      expect(within(k).getByText('Stab')).toBeInTheDocument();
      return k;
    });
    expect(within(el).getByText('S2 Lage')).toBeInTheDocument();
    expect(within(el).getByText('0170 1234567')).toBeInTheDocument();
    expect(within(externe()).queryByText('S2 Lage')).toBeNull();
  });

  it('ohne Schreibrecht: Nummern wählbar, keine Bedienung, Lücken lesbar und fokussierbar', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(BEOBACHTER);
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    expect(within(externe()).getByRole('link', { name: '0421 110' })).toHaveAttribute(
      'href',
      'tel:0421110',
    );
    // Fax ist keine Wählverbindung: Text, kein Verweis.
    expect(within(externe()).getByText('0421 111').closest('a')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stelle hinzufügen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Weitere Aktionen zu/ })).toBeNull();
    expect(screen.queryByText('+ Mobil')).toBeNull();
    const leitstelle = organigramm().querySelector('[data-luecke="fs:leitstelle"]') as HTMLElement;
    expect(leitstelle).toHaveTextContent('+ Leitstelle');
    leitstelle.focus();
    expect(leitstelle).toHaveFocus();
  });
});

describe('KommunikationsplanPage — Lücken am Ort (LLH-2603)', () => {
  it('jede gezählte Lücke steht genau einmal mit Schlüssel; der Kopf zählt dieselbe Zahl', async () => {
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waitFor(() =>
      expect(lueckenImPlan()).toEqual(
        expect.arrayContaining([
          'fs:leitstelle',
          'ab-1:ohne-sprechgruppe',
          'eh-10:ohne-sprechgruppe',
        ]),
      ),
    );
    const schluessel = lueckenImPlan();
    expect(new Set(schluessel).size).toBe(schluessel.length);
    const kopf = document.querySelector('[data-lfh="plankopf-luecken"]') as HTMLElement;
    await waitFor(() => expect(kopf.getAttribute('data-anzahl')).toBe(String(schluessel.length)));
  });

  it('Leitstelle mit Verbindung: keine Marke „+ Leitstelle“', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([S2, POLIZEI, ILS]);
    setup();
    await within(await warteAuf('org-extern')).findByText('ILS Nord');
    expect(organigramm().querySelector('[data-luecke="fs:leitstelle"]')).toBeNull();
  });

  it('„Nur Lücken“ blendet Vollständiges aus', async () => {
    vi.mocked(ladeKommunikationsplan).mockResolvedValue([S2, POLIZEI, ILS]);
    vi.mocked(listeAbschnitte).mockResolvedValue([
      ...ABSCHNITTE,
      { ...ABSCHNITTE[0], id: 2, name: 'Abschnitt Süd', sprechgruppen: [TMO_SL_AS] },
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([
      ...EINHEITEN,
      { ...EINHEITEN[0], id: 11, name: '2. Zug', abschnitt_id: 2, sprechgruppen: [TMO_SL_AS] },
    ]);
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/fernmeldewesen" element={<KommunikationsplanPage />} />
      </Routes>,
      { route: '/einsaetze/1/fernmeldewesen?luecken=1' },
    );
    await within(await warteAuf('organigramm')).findByText('Abschnitt Nord');
    expect(within(organigramm()).queryByText('Abschnitt Süd')).toBeNull();
    expect(within(organigramm()).queryByText('Polizei PI Nord')).toBeNull();
  });
});

describe('KommunikationsplanPage — Bearbeiten', () => {
  it('„Stelle hinzufügen ▾ › Externe Stelle“ legt eine Leitstelle an', async () => {
    vi.mocked(legeKommunikationsStelleAn).mockResolvedValue([S2, POLIZEI, ILS]);
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Stelle hinzufügen' }),
      'Externe Stelle',
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Art'));
    await userEvent.click(await screen.findByTitle('Leitstelle'));
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'ILS Nord');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(legeKommunikationsStelleAn).toHaveBeenCalledWith(1, {
        stellenart: 'leitstelle',
        bezeichnung: 'ILS Nord',
      }),
    );
    expect(await within(await warteAuf('org-extern')).findByText('ILS Nord')).toBeInTheDocument();
  });

  it('„Stelle hinzufügen ▾ › Einheit“ bildet die Einheit mit Funkrufname', async () => {
    vi.mocked(bildeEinheit).mockResolvedValue({ ...EINHEITEN[0], id: 12, name: 'Trupp 3' });
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waehleMenueEintrag(screen.getByRole('button', { name: 'Stelle hinzufügen' }), 'Einheit');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Trupp 3');
    await userEvent.type(within(dialog).getByLabelText('Funkrufname'), 'Florian 1/13');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(bildeEinheit).toHaveBeenCalledWith(1, {
        name: 'Trupp 3',
        funkrufname: 'Florian 1/13',
        abschnitt_id: null,
      }),
    );
  });

  it('„+ Einheit“ unter einem Abschnitt belegt den Abschnitt vor', async () => {
    vi.mocked(bildeEinheit).mockResolvedValue({ ...EINHEITEN[0], id: 12, name: 'Trupp 3' });
    setup();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Einheit in Abschnitt Nord hinzufügen' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Trupp 3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(bildeEinheit).toHaveBeenCalledWith(1, {
        name: 'Trupp 3',
        funkrufname: null,
        abschnitt_id: 1,
      }),
    );
  });

  it('bearbeitet eine Verbindung einer externen Stelle über ihr ⋮', async () => {
    vi.mocked(aendereVerbindung).mockResolvedValue([S2, POLIZEI]);
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waehleMenueEintrag(
      within(externe()).getByRole('button', { name: 'Weitere Aktionen zu Polizei PI Nord' }),
      'Festnetz 0421 110 bearbeiten',
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Nummer/Adresse')).toHaveValue('0421 110');
    await userEvent.type(within(dialog).getByLabelText('Hinweis'), 'Lagedienst');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(aendereVerbindung).toHaveBeenCalledWith(1, 21, { hinweis: 'Lagedienst' }),
    );
  });

  it('fragt beim Entfernen einer Stelle mit zwei Verbindungen nach und nennt „2“', async () => {
    vi.mocked(entferneKommunikationsStelle).mockResolvedValue([S2]);
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waehleMenueEintrag(
      within(externe()).getByRole('button', { name: 'Weitere Aktionen zu Polizei PI Nord' }),
      'Stelle entfernen',
    );
    const rueckfrage = await screen.findByRole('dialog');
    expect(within(rueckfrage).getByText(/2 Verbindungen/)).toBeInTheDocument();
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(entferneKommunikationsStelle).toHaveBeenCalledWith(1, 2));
    await waitFor(() => expect(within(externe()).queryByText('Polizei PI Nord')).toBeNull());
  });

  it('gliedert eine Einheit über ihr ⋮ in einen Abschnitt um, mit Quittung', async () => {
    vi.mocked(patcheEinheit).mockImplementation(async (_e, id, patch) => ({
      ...EINHEITEN[0],
      id,
      ...(patch as object),
    }));
    setup();
    const ausloeser = await screen.findByRole('button', { name: 'Aktionen zu 1. Zug' });
    await userEvent.click(ausloeser);
    await warteAufMenueFokus();
    await userEvent.hover(within(offenesMenue()).getByRole('menuitem', { name: 'In Abschnitt …' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Abschnitt Nord' }));
    await waitFor(() => expect(patcheEinheit).toHaveBeenCalled());
    expect(await screen.findByText('1. Zug → Abschnitt Nord')).toBeInTheDocument();
  });
});

describe('KommunikationsplanPage — Katalog „Externe Stellen“ (LLH-1165)', () => {
  it('„+ Leitstelle“ öffnet „Externe Stelle“ mit der zuständigen Leitstelle vorbelegt', async () => {
    vi.mocked(fetchExterneStellen).mockResolvedValue([
      {
        id: 1,
        bezeichnung: 'ILS Nord',
        art: 'leitstelle',
        rufnummer: '0421 112',
        aktiv: true,
        zustaendig: true,
      } as ExterneStelle,
    ]);
    setup();
    const luecke = await waitFor(() => {
      const el = organigramm().querySelector('[data-luecke="fs:leitstelle"]') as HTMLElement;
      expect(el).not.toBeNull();
      return el;
    });
    await waitFor(() => expect(fetchExterneStellen).toHaveBeenCalled());
    await userEvent.click(luecke);
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('ILS Nord'),
    );
    expect(within(dialog).getByLabelText('Rufnummer')).toHaveValue('0421 112');
  });
});

describe('KommunikationsplanPage — Sperre und Netz', () => {
  it('zeigt nichts, solange die Freigabe offen ist, und fragt den Plan nicht an', async () => {
    vi.mocked(ladeModulFreigaben).mockReturnValue(new Promise(() => {}));
    setup();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(ladeKommunikationsplan).not.toHaveBeenCalled();
  });

  it('ohne Netz: Daten sichtbar, „Stelle hinzufügen“ gesperrt', async () => {
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    setzeOnline(false);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Stelle hinzufügen' })).toBeDisabled(),
    );
    expect(screen.getByText('0421 110')).toBeInTheDocument();
  });

  it('nennt im Druckkopf die Dokumentart', async () => {
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    expect(document.querySelector('[data-lfh="druckkopf"]')).toHaveTextContent(
      'Kommunikationsplan',
    );
  });
});

/** Fassung 1 (LLH-2604): wie der Arbeitsstand, nur hieß der Zug damals „2. Zug“. */
const FASSUNG_1 = {
  id: 1,
  einsatz_id: 1,
  nummer: 1,
  gueltig_ab: '2026-12-15 08:00:00',
  plaene: ['kommunikationsplan' as const],
  ausschnitt: null,
  ausschnitt_name: null,
  seit_nummer: null,
  aenderungen: [],
  luecken: 0,
  stand_at: '2026-12-15 07:55:00',
  schema_version: 1,
  erstellt_von: 4,
  erstellt_at: '2026-12-15 07:55:00',
};
const FASSUNG_1_DATEN: FassungDaten = {
  version: 1,
  stand_at: '2026-12-15 07:55:00',
  ausgeblendet: [],
  abschnitte: ABSCHNITTE,
  einheiten: [{ ...EINHEITEN[0]!, name: '2. Zug' }],
  fahrzeuge: [],
  sprechgruppen: [TMO_SL_AS],
  fuehrungsstelle: { art: 'mobil', sprechgruppen: [], verbindungen: [], fahrzeug_ids: [] },
  stellen: [S2, POLIZEI],
  skizze: skizze(),
  mitglieder: MITGLIEDER.map((m) => ({ ...m, benutzername: '', rechte: [] })),
};

describe('KommunikationsplanPage — Fassungen (LLH-2604)', () => {
  beforeEach(() => {
    server.use(
      http.get('/api/incidents/1/staff/comms-editions', () => HttpResponse.json([FASSUNG_1])),
      http.get('/api/incidents/1/staff/comms-editions/1', () =>
        HttpResponse.json({ ...FASSUNG_1, daten: FASSUNG_1_DATEN }),
      ),
    );
  });

  it('Arbeitsstand: der Kopf nennt die geltende Fassung und die Änderungen seitdem', async () => {
    setup();
    const kopf = await warteAuf('fassung-kopf');
    await waitFor(() => expect(kopf).toHaveTextContent(/Fassung\s*1/));
    await waitFor(() => expect(kopf).toHaveTextContent('seitdem 1 Änderung'));
    expect(screen.getByRole('button', { name: 'Ausgeben …' })).toBeEnabled();
  });

  it('?fassung=1 zeigt die eingefrorenen Daten lesend, „Arbeitsstand“ führt zurück', async () => {
    const user = userEvent.setup();
    setup('/einsaetze/1/fernmeldewesen?fassung=1');
    const ohne = await warteAuf('org-ohne-abschnitt');
    expect(await within(ohne).findByText('2. Zug')).toBeInTheDocument();
    expect(within(ohne).queryByText('1. Zug')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stelle hinzufügen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Weitere Aktionen zu/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ausgeben …' })).toBeDisabled();
    expect(document.querySelector('[data-lfh="fassung-kopf"]')).toHaveAttribute('data-nummer', '1');

    await user.click(screen.getByRole('button', { name: 'Arbeitsstand' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="org-ohne-abschnitt"]')).toHaveTextContent('1. Zug'),
    );
    expect(screen.getByRole('button', { name: 'Stelle hinzufügen' })).toBeInTheDocument();
  });

  it('„Fassungen“ listet die Fassung, „Ansehen“ öffnet sie', async () => {
    const user = userEvent.setup();
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Fassungen' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Fassungen' }));
    await user.click(await screen.findByRole('button', { name: 'Fassung 1 ansehen' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="org-ohne-abschnitt"]')).toHaveTextContent('2. Zug'),
    );
  });

  it('„Ausgeben …“ öffnet den Dialog mit der nächsten Nummer', async () => {
    const user = userEvent.setup();
    setup();
    await within(await warteAuf('org-extern')).findByText('Polizei PI Nord');
    const knopf = screen.getByRole('button', { name: 'Ausgeben …' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await user.click(knopf);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/wird Fassung\s*2/);
    await waitFor(() => expect(dialog).toHaveTextContent('Seit Fassung 1'));
    expect(within(dialog).getByText(/2\. Zug.*1\. Zug/)).toBeInTheDocument();
  });

  it('am Handy stehen „Fassungen …“ und „Ausgeben …“ unter „Weitere“, die Liste im Drawer', async () => {
    setzeViewportBreite(390);
    const user = userEvent.setup();
    setup();
    const kopf = await warteAuf('fassung-kopf');
    await waitFor(() => expect(kopf).toHaveTextContent('seitdem 1 Änderung'));
    // Kein Knopf je Weg im Kopf: drei Knöpfe nebeneinander liefen auf 390 px über den Rand.
    expect(screen.queryByRole('button', { name: 'Fassungen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ausgeben …' })).toBeNull();
    const weitere = screen.getByRole('button', { name: 'Weitere Aktionen zum Kommunikationsplan' });
    await waitFor(() => expect(weitere).toBeEnabled());
    await user.click(weitere);
    await warteAufMenueFokus();
    const menue = offenesMenue();
    expect(within(menue).getByRole('menuitem', { name: 'Ausgeben …' })).toBeInTheDocument();
    await user.click(within(menue).getByRole('menuitem', { name: 'Fassungen …' }));
    const titel = await screen.findByText('Fassungen', { selector: '.ant-drawer-title' });
    const blatt = titel.closest('.ant-drawer') as HTMLElement;
    await user.click(within(blatt).getByRole('button', { name: 'Fassung 1 ansehen' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="fassung-kopf"]')).toHaveAttribute(
        'data-nummer',
        '1',
      ),
    );
  });
});

void einsatzKeys;
void lagebildKuerzen;
void ApiError;
void ladeFernmeldeskizze;
void legeKommunikationsStelleEinzelnAn;
void legeVerbindungAn;
void entferneVerbindung;
void datenverbindung;
void MITGLIEDER;

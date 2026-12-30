import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router';
import { AdresseSteht } from '../test/adresseSteht';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import {
  ANRUFE_PAGE_SIZE,
  bearbeiteAnruf,
  erfasseAnruf,
  loadAnruf,
  loadAnrufe,
  loadAnrufFassungen,
  loadAnrufZaehler,
  setzeAnrufStatus,
} from '../api/infotelefon';
import { ApiError } from '../api/client';
import { queueLeerenFuerTests } from '../offline/queue';
import { meldeOfflineSchreibaktionGesendet } from '../offline/ereignisse';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, InfotelefonAnruf, InfotelefonZaehler } from '../api/types';
import InfotelefonPage from './InfotelefonPage';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { modulName } from '../einsatz/modulRegistry';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeViewportBreite } from '../test/viewport';
import { rechteFuer } from '../test/rechte';

vi.mock('../api/einsaetze', () => ({ ladeEinsatz: vi.fn(), ladeModulFreigaben: vi.fn() }));
vi.mock('../api/infotelefon', async (original) => ({
  ...(await original<typeof import('../api/infotelefon')>()),
  loadAnrufe: vi.fn(),
  loadAnrufZaehler: vi.fn(),
  loadAnruf: vi.fn(),
  erfasseAnruf: vi.fn(),
  setzeAnrufStatus: vi.fn(),
  bearbeiteAnruf: vi.fn(),
  loadAnrufFassungen: vi.fn(),
}));

const EINSATZ = {
  id: 1,
  bezeichnung: 'Hochwasser Nord',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

function anruf(teil: Partial<InfotelefonAnruf>): InfotelefonAnruf {
  return {
    id: 1,
    einsatz_id: 1,
    anliegen: 'auskunft_lage',
    status: 'erledigt',
    eingang_at: '2026-09-30 10:00:00',
    angelegt_von_id: 1,
    angelegt_at: '2026-09-30 10:00:00',
    fassung: 1,
    ...teil,
  };
}

const ANRUFE = [
  anruf({
    id: 2,
    anliegen: 'vermisstensuche',
    status: 'offen',
    rueckruf: '0171 000',
    anrufer_name: 'K. Meyer',
    notiz: 'sucht Vater',
  }),
  anruf({ id: 1, notiz: 'Sperrung B 3' }),
];

function zaehler(teil: Partial<InfotelefonZaehler> = {}): InfotelefonZaehler {
  return {
    gesamt: 2,
    offen: 1,
    je_anliegen: {
      vermisstensuche: 1,
      auskunft_lage: 1,
      hinweis: 0,
      hilfeangebot: 0,
      beschwerde: 0,
      presse: 0,
      sonstiges: 0,
    },
    ...teil,
  };
}

/** Der Server filtert und blättert; der Mock filtert nur nach Status. */
function serve(anrufe: InfotelefonAnruf[]) {
  vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) =>
    seite.status ? anrufe.filter((a) => a.status === seite.status) : anrufe,
  );
}

function setup(route = '/einsaetze/1/infotelefon') {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
    </Routes>,
    { route },
  );
}

const kennzahl = (titel: string) =>
  screen.getAllByText(titel)[0].closest('[data-lfh="kennzahl"], div') as HTMLElement;

/** „Nach Anliegen“ je Listenpunkt als [Anliegen, Zahl]: getrennte Elemente, kein „Vermisstensuche1“ (LLH-1608). */
const anliegenZeilen = () =>
  within(screen.getByRole('list', { name: 'Nach Anliegen' }))
    .getAllByRole('listitem')
    .map((zeile) => {
      const teile = zeile.querySelectorAll('span');
      expect(teile).toHaveLength(2);
      expect(teile[0].parentElement).toHaveStyle({ display: 'flex' });
      return [...teile].map((t) => t.textContent);
    });

beforeEach(() => {
  vi.mocked(ladeEinsatz).mockResolvedValue(EINSATZ);
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  vi.mocked(loadAnrufe).mockReset();
  serve(ANRUFE);
  vi.mocked(loadAnrufZaehler).mockReset().mockResolvedValue(zaehler());
  vi.mocked(loadAnruf).mockReset();
  vi.mocked(erfasseAnruf)
    .mockReset()
    .mockResolvedValue(anruf({ id: 3 }));
  vi.mocked(setzeAnrufStatus)
    .mockReset()
    .mockResolvedValue(anruf({ id: 2 }));
  vi.mocked(bearbeiteAnruf)
    .mockReset()
    .mockResolvedValue(anruf({ id: 1, fassung: 2 }));
  vi.mocked(loadAnrufFassungen).mockReset();
});

describe('InfotelefonPage (LFH-554)', () => {
  it('zählt Anrufe und offene Rückrufe aus der Zählung, nicht aus dem Fenster (LLH-732)', async () => {
    // Geladen sind zwei Anrufe, der Bestand hat 2 000: jede Zahl muss vom Server kommen.
    vi.mocked(loadAnrufZaehler).mockResolvedValue(
      zaehler({
        gesamt: 2000,
        offen: 200,
        je_anliegen: { ...zaehler().je_anliegen, vermisstensuche: 1500, auskunft_lage: 500 },
      }),
    );
    setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await waitFor(() => expect(within(liste).getAllByRole('listitem')).toHaveLength(2));
    expect(await within(kennzahl('Anrufe').parentElement!).findByText('2000')).toBeInTheDocument();
    expect(within(kennzahl('Offene Rückrufe').parentElement!).getByText('200')).toBeInTheDocument();
    expect(anliegenZeilen()).toEqual([
      ['Vermisstensuche', '1500'],
      ['Auskunft zur Lage', '500'],
    ]);
  });

  it('zeigt ohne Zählung keine Zahl, auch nicht die des geladenen Fensters', async () => {
    vi.mocked(loadAnrufZaehler).mockRejectedValue(new ApiError(500, 'kaputt'));
    setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await waitFor(() => expect(within(liste).getAllByRole('listitem')).toHaveLength(2));
    await waitFor(() => expect(loadAnrufZaehler).toHaveBeenCalled());
    // Beide Kennzahlen im Fehlerzustand (Zeichen mit Titel), keine trägt eine Ziffer.
    await waitFor(() =>
      expect(document.querySelectorAll('[data-lfh="kennzahl-wert"] b[title]')).toHaveLength(2),
    );
    for (const wert of document.querySelectorAll('[data-lfh="kennzahl-wert"]')) {
      expect(wert.textContent).not.toMatch(/\d/);
    }
    expect(screen.queryByRole('region', { name: 'Nach Anliegen' })).toBeNull();
    expect(screen.queryByText('2')).toBeNull();
  });

  it('zeigt ohne geladene Liste den Fehler', async () => {
    vi.mocked(loadAnrufe).mockRejectedValue(new ApiError(500, 'kaputt'));
    setup();
    expect(await screen.findByText('Anrufe konnten nicht geladen werden')).toBeInTheDocument();
  });

  it('lädt ein Fenster und hängt mit „Ältere laden“ die nächste Seite an', async () => {
    const seite1 = Array.from({ length: ANRUFE_PAGE_SIZE }, (_, i) =>
      anruf({ id: 1000 - i, notiz: `neu ${1000 - i}` }),
    );
    const seite2 = [anruf({ id: 5, notiz: 'ganz alt' })];
    vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) =>
      seite.vor ? seite2 : seite1,
    );
    setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await waitFor(() =>
      expect(within(liste).getAllByRole('listitem')).toHaveLength(ANRUFE_PAGE_SIZE),
    );
    expect(screen.queryByText('ganz alt')).toBeNull();
    // Funkprotokoll (LLH-1149): der jüngste Anruf steht unten, „Ältere laden“ über der Liste.
    const zeilen = within(liste).getAllByRole('listitem');
    expect(zeilen[zeilen.length - 1]).toHaveTextContent('neu 1000');
    const knopf = screen.getByRole('button', { name: 'Ältere laden' });
    expect(knopf.compareDocumentPosition(liste) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(knopf);
    expect(await screen.findByText('ganz alt')).toBeInTheDocument();
    expect(within(liste).getAllByRole('listitem')[0]).toHaveTextContent('ganz alt');
    expect(loadAnrufe).toHaveBeenLastCalledWith(1, {
      status: undefined,
      vor: { zeit: '2026-09-30 10:00:00', id: 901 },
      limit: ANRUFE_PAGE_SIZE,
    });
    // Die zweite Seite ist kürzer als eine volle: es gibt nichts Älteres mehr.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ältere laden' })).toBeNull());
  });

  it('holt einen per ?anruf= angesteuerten Anruf außerhalb des Fensters einzeln', async () => {
    vi.mocked(loadAnruf).mockResolvedValue(
      anruf({ id: 77, eingang_at: '2026-09-30 08:00:00', notiz: 'alter Anruf' }),
    );
    setup('/einsaetze/1/infotelefon?anruf=77');
    await waitFor(() => expect(loadAnruf).toHaveBeenCalledWith(1, 77));
    const ziel = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-anruf="77"]');
      expect(el).toHaveClass('zeile-hervorgehoben');
      return el!;
    });
    expect(ziel).toHaveTextContent('alter Anruf');
    // Ganz oben: er ist älter als alles Geladene (Funkprotokoll, LLH-1149).
    const zeilen = document.querySelectorAll('[data-anruf]');
    expect(zeilen[0]).toBe(ziel);
  });

  // Spec `seiten-zustaende`, „Deeplink auf ein Objekt, das es nicht gibt“ (LLH-1827).
  it('?anruf= auf einen Anruf, den es nicht gibt (404 des Einzelabrufs), zeigt den Hinweis', async () => {
    vi.mocked(loadAnruf).mockRejectedValue(new ApiError(404, 'Nicht gefunden'));
    setup('/einsaetze/1/infotelefon?anruf=99999');
    expect(await screen.findByText('Anruf #99999 gibt es nicht (mehr)')).toBeInTheDocument();
    expect(document.querySelector('.zeile-hervorgehoben')).toBeNull();
  });

  it('hebt den per ?anruf= angesprungenen Anruf mit Fläche hervor, nicht nur mit der Klasse (LFH-698)', async () => {
    // `Zeitachseneintrag` setzt seinen Grund inline; die Klassenregel in `index.css` liefert nur
    // die Linie. Ohne eigenen Inline-Grund bliebe der Anruf ohne `bedienFlaeche` (Spec
    // `deeplink-hervorhebung`, zwei Kanäle) — so wie im ETB gelöst.
    setup('/einsaetze/1/infotelefon?anruf=1');
    const ziel = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-anruf="1"]');
      expect(el).toHaveClass('zeile-hervorgehoben');
      return el!;
    });
    const nachbar = document.querySelector<HTMLElement>('[data-anruf="2"]')!;
    expect(nachbar).not.toHaveClass('zeile-hervorgehoben');
    expect(nachbar.style.backgroundColor).toBe('transparent');
    expect(ziel.style.backgroundColor).not.toBe('transparent');
    expect(ziel.style.background).not.toBe('');
  });

  it('holt einen Deeplink aus der Sicht „offene Rückrufe“ für die Liste „alle“ nach', async () => {
    // Der offene Rückruf 900 steht auf der ersten Seite von „offen“, aber nicht unter den
    // geladenen Anrufen von „alle“: der Sprung darf nicht an der Liste der falschen Sicht hängen.
    const alt = anruf({ id: 900, status: 'offen', rueckruf: '0171', notiz: 'alter Rückruf' });
    vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) =>
      seite.status === 'offen' ? [alt] : ANRUFE,
    );
    vi.mocked(loadAnruf).mockResolvedValue(alt);
    function NavigateButton() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/einsaetze/1/infotelefon?anruf=900')}>
          springen
        </button>
      );
    }
    renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/infotelefon"
          element={
            <>
              <InfotelefonPage />
              <NavigateButton />
            </>
          }
        />
      </Routes>,
      { route: '/einsaetze/1/infotelefon' },
    );
    await screen.findByText('Sperrung B 3');
    await userEvent.click(screen.getByRole('radio', { name: 'offene Rückrufe' }));
    await screen.findByText('alter Rückruf');
    await userEvent.click(screen.getByRole('button', { name: 'springen' }));
    await waitFor(() => expect(loadAnruf).toHaveBeenCalledWith(1, 900));
    await waitFor(() =>
      expect(document.querySelector('[data-anruf="900"]')).toHaveClass('zeile-hervorgehoben'),
    );
    expect(screen.getByText('Sperrung B 3')).toBeInTheDocument();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1530): Wechselt die Person nach einem Sprung die Sicht, lädt die
   * Liste neu (`bereit` fällt und steigt); der Sprung holt sie nicht auf „alle“ zurück. Die Sicht
   * steht seit LLH-1826 in der Adresse und kommt mit demselben Commit wie die Räumung von
   * `?anruf=`; eine festgehaltene Adresse (`AdresseSteht`) stellt das nicht mehr nach.
   */
  it('ein Sprung holt nach dem Sichtwechsel nicht auf „alle“ zurück (LLH-1530)', async () => {
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
      </Routes>,
      { route: '/einsaetze/1/infotelefon?anruf=1' },
    );
    await waitFor(() =>
      expect(document.querySelector('[data-anruf="1"]')).toHaveClass('zeile-hervorgehoben'),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'offene Rückrufe' }));
    await waitFor(() =>
      expect(loadAnrufe).toHaveBeenCalledWith(1, { status: 'offen', limit: ANRUFE_PAGE_SIZE }),
    );
    await waitFor(() => expect(screen.queryByText('Sperrung B 3')).toBeNull());
    expect(screen.getByRole('radio', { name: 'offene Rückrufe' })).toBeChecked();
    expect(screen.getByText('sucht Vater')).toBeInTheDocument();
  });

  it('filtert auf offene Rückrufe am Server', async () => {
    setup();
    await screen.findByText('Sperrung B 3');
    await userEvent.click(screen.getByRole('radio', { name: 'offene Rückrufe' }));
    await waitFor(() => expect(screen.queryByText('Sperrung B 3')).toBeNull());
    expect(screen.getByText('sucht Vater')).toBeInTheDocument();
    expect(loadAnrufe).toHaveBeenCalledWith(1, { status: 'offen', limit: ANRUFE_PAGE_SIZE });
  });

  it('führt bei Vermisstensuche zu den Vermissten — nur mit Freigabe der Personen', async () => {
    const { unmount } = setup();
    expect(await screen.findByRole('link', { name: /Vermisste/ })).toHaveAttribute(
      'href',
      expect.stringContaining('filter=vermisst'),
    );
    unmount();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ personen: { sichtbar: false } }),
    );
    setup();
    await screen.findByText('sucht Vater');
    expect(screen.queryByRole('link', { name: /Vermisste/ })).toBeNull();
  });

  it('erledigt einen offenen Rückruf über die Statusanzeige', async () => {
    setup();
    const eintrag = (await screen.findByText('sucht Vater')).closest('li') as HTMLElement;
    await userEvent.click(
      within(eintrag).getByRole('button', {
        name: /^Status von Anruf Vermisstensuche \d{6}[a-z]{3}\d{2} ändern$/,
      }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: /erledigt/ }));
    await waitFor(() => expect(setzeAnrufStatus).toHaveBeenCalledWith(1, 2, 'erledigt'));
  });

  it('senkt nach dem Erledigen die Zahl offener Rückrufe aus der neuen Zählung', async () => {
    setup();
    const eintrag = (await screen.findByText('sucht Vater')).closest('li') as HTMLElement;
    await within(kennzahl('Offene Rückrufe').parentElement!).findByText('1');
    vi.mocked(loadAnrufZaehler).mockResolvedValue(zaehler({ offen: 0 }));
    await userEvent.click(
      within(eintrag).getByRole('button', { name: /^Status von Anruf Vermisstensuche / }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: /erledigt/ }));
    expect(
      await within(kennzahl('Offene Rückrufe').parentElement!).findByText('0'),
    ).toBeInTheDocument();
  });

  it('kein Zweck-Absatz unter dem Titel, kein Rechte-Hinweis mit Schreibrecht (LFH-1078)', async () => {
    setup();
    await screen.findByText('Sperrung B 3');
    expect(screen.queryByText(/Sachgebiet S5/)).toBeNull();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
  });

  it('zählt zurückgehaltene Anrufe ohne Erklärsatz, solange der Fokus in der Liste steht', async () => {
    const { client } = setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    (await within(liste).findAllByRole('button', { name: /^Status von Anruf / }))[0].focus();
    serve([anruf({ id: 3, angelegt_von_id: 9, notiz: 'Keller voll' }), ...ANRUFE]);
    await client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) });
    const banner = await screen.findByText('1 neuer Anruf');
    expect(banner.textContent).toBe('1 neuer Anruf');
    expect(screen.queryByText(/oben einsortiert/)).toBeNull();
    expect(screen.queryByText('Keller voll')).toBeNull();
  });

  it('meldet einen Anruf desselben Kontos von einem anderen Gerät im Banner (LLH-1977)', async () => {
    // Angemeldet ist Konto 1, das auch die geladenen Anrufe erfasst hat. Anruf 3 kommt vom
    // Zweitgerät desselben Kontos: aus Sicht dieser Liste fremd, er wartet hinter dem Banner.
    server.use(meHandler(benutzerFixture({ id: 1 })));
    const { client } = setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    (await within(liste).findAllByRole('button', { name: /^Status von Anruf / }))[0].focus();
    serve([anruf({ id: 3, angelegt_von_id: 1, notiz: 'vom Zweitgerät' }), ...ANRUFE]);
    await client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) });
    expect(await screen.findByText('1 neuer Anruf')).toBeInTheDocument();
    expect(screen.queryByText('vom Zweitgerät')).toBeNull();
  });

  it('ein nachgesendeter eigener Anruf steht sofort, nicht hinter dem Banner (LLH-2494)', async () => {
    server.use(meHandler(benutzerFixture({ id: 1 })));
    const { client } = setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    (await within(liste).findAllByRole('button', { name: /^Status von Anruf / }))[0].focus();
    // Der Abgleich hat den vorgemerkten Anruf gesendet; seine Kennung kam erst jetzt zurück.
    act(() =>
      meldeOfflineSchreibaktionGesendet({ art: 'anruf', benutzerId: 1, einsatzId: 1, anrufId: 3 }),
    );
    serve([anruf({ id: 3, angelegt_von_id: 1, notiz: 'ohne Netz erfasst' }), ...ANRUFE]);
    await client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) });
    expect(await screen.findByText('ohne Netz erfasst')).toBeInTheDocument();
    expect(screen.queryByText('1 neuer Anruf')).toBeNull();
  });

  it('hält einen Nachtrag aus „Ältere laden“ nicht als neuen Anruf zurück', async () => {
    // Fokus auf „Ältere laden“ (in der Liste) friert ein; die ältere Seite bringt einen Nachtrag
    // eines anderen Platzes (alter Eingang, hohe Kennung). Er gehört zum Gelesenen, nicht zum
    // Zufluss. Beide Seiten sind voll, damit der Knopf und mit ihm der Fokus stehen bleibt.
    const seite1 = Array.from({ length: ANRUFE_PAGE_SIZE }, (_, i) => anruf({ id: 1000 - i }));
    const seite2 = [
      anruf({ id: 5000, angelegt_von_id: 9, notiz: 'Nachtrag Keller' }),
      ...Array.from({ length: ANRUFE_PAGE_SIZE - 1 }, (_, i) => anruf({ id: 800 - i })),
    ];
    vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) =>
      seite.vor ? seite2 : seite1,
    );
    setup();
    const knopf = await screen.findByRole('button', { name: 'Ältere laden' });
    act(() => knopf.focus());
    await userEvent.click(knopf);
    expect(await screen.findByText('Nachtrag Keller')).toBeInTheDocument();
    expect(knopf).toHaveFocus();
    expect(screen.queryByText(/neuer Anruf/)).toBeNull();
  });

  it('hält einen fremden Nachtrag zurück, der beim Live-Nachladen in eine angehängte Seite fällt', async () => {
    const seite1 = Array.from({ length: ANRUFE_PAGE_SIZE }, (_, i) => anruf({ id: 1000 - i }));
    const alt = Array.from({ length: ANRUFE_PAGE_SIZE }, (_, i) =>
      anruf({ id: 800 - i, notiz: i === 0 ? 'ganz alt' : undefined }),
    );
    let seite2 = alt;
    vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) =>
      seite.vor ? seite2 : seite1,
    );
    const { client } = setup();
    const knopf = await screen.findByRole('button', { name: 'Ältere laden' });
    act(() => knopf.focus());
    await userEvent.click(knopf);
    await screen.findByText('ganz alt');
    expect(knopf).toHaveFocus();
    // Ein anderer Platz trägt einen alten Anruf nach; er sortiert in die angehängte Seite.
    seite2 = [anruf({ id: 6000, angelegt_von_id: 9, notiz: 'fremder Nachtrag' }), ...alt];
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) }));
    expect(await screen.findByText('1 neuer Anruf')).toBeInTheDocument();
    expect(screen.queryByText('fremder Nachtrag')).toBeNull();
  });

  /*
   * Seitenfenster in beide Richtungen (LLH-1886). Der Mock blättert wie der Server: Ordnung
   * (Eingang, Kennung) absteigend, `vor` darunter, `nach` direkt darüber (absteigend geliefert).
   * Der Eingang wächst mit der Kennung, damit ein Nachtrag mitten im Fenster einsortiert.
   */
  describe('Seitenfenster', () => {
    const eingang = (id: number) =>
      `2026-09-30 10:${String(Math.floor(id / 60)).padStart(2, '0')}:${String(id % 60).padStart(2, '0')}`;
    const vergleich = (a: InfotelefonAnruf, b: InfotelefonAnruf) =>
      a.eingang_at === b.eingang_at ? b.id - a.id : a.eingang_at < b.eingang_at ? 1 : -1;
    function blaettere(bestand: () => InfotelefonAnruf[]) {
      vi.mocked(loadAnrufe).mockImplementation(async (_e, seite = {}) => {
        const alle = bestand()
          .filter((a) => seite.status == null || a.status === seite.status)
          .sort(vergleich);
        const limit = seite.limit ?? ANRUFE_PAGE_SIZE;
        const c = seite.vor ?? seite.nach;
        if (c == null) return alle.slice(0, limit);
        const cursor = anruf({ id: c.id, eingang_at: c.zeit });
        if (seite.nach) {
          const ueber = alle.filter((a) => vergleich(a, cursor) < 0);
          return ueber.slice(Math.max(0, ueber.length - limit));
        }
        return alle.filter((a) => vergleich(a, cursor) > 0).slice(0, limit);
      });
    }
    const reihe = (von: number, bis: number) =>
      Array.from({ length: von - bis + 1 }, (_, i) =>
        anruf({ id: von - i, eingang_at: eingang(von - i), notiz: `Anruf ${von - i}` }),
      );

    it('hält einen fremden Nachtrag zurück, auch wenn vorn die neueste Seite herausfällt', async () => {
      let bestand = reihe(1000, 401);
      blaettere(() => bestand);
      const { client } = setup();
      const knopf = await screen.findByRole('button', { name: 'Ältere laden' });
      act(() => knopf.focus());
      for (let i = 0; i < 5; i += 1) {
        await userEvent.click(knopf);
        await screen.findByText(`Anruf ${801 - i * 100}`);
      }
      // Fünf Seiten im Fenster: die neueste ist gefallen, unten steht der Rückweg.
      await waitFor(() => expect(screen.queryByText('Anruf 1000')).toBeNull());
      expect(screen.getByRole('button', { name: 'Neuere laden' })).toBeInTheDocument();
      expect(knopf).toHaveFocus();

      // Ein anderer Platz trägt einen Anruf nach, der mitten ins Fenster sortiert.
      bestand = [
        ...bestand,
        anruf({
          id: 6000,
          eingang_at: eingang(650),
          angelegt_von_id: 9,
          notiz: 'fremder Nachtrag',
        }),
      ];
      await act(() => client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) }));
      expect(await screen.findByText('1 neuer Anruf')).toBeInTheDocument();
      expect(screen.queryByText('fremder Nachtrag')).toBeNull();
    }, 60_000);

    it('ein Deeplink auf einen jüngeren Anruf ohne Kopf im Fenster sortiert unten ein', async () => {
      blaettere(() => reihe(950, 801));
      vi.mocked(loadAnruf).mockResolvedValue(
        anruf({ id: 940, eingang_at: eingang(940), notiz: 'Anruf 940' }),
      );
      const client = neuerQueryClient();
      // `gcTime: 0` im Test-Client: bis die Freigabe steht, beobachtet niemand das Fenster.
      client.setQueryDefaults(einsatzKeys.infotelefonListe(1, 'alle'), { gcTime: Infinity });
      client.setQueryData(einsatzKeys.infotelefonListe(1, 'alle'), {
        pages: [reihe(900, 801)],
        pageParams: [{ aelter: { zeit: eingang(901), id: 901 } }],
      });
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>,
        { route: '/einsaetze/1/infotelefon?anruf=940', client },
      );
      const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
      await within(liste).findByText('Anruf 940');
      const zeilen = within(liste).getAllByRole('listitem');
      // Funkprotokoll: jüngster unten. Er ist jünger als das Fenster, also ganz unten.
      expect(zeilen[zeilen.length - 1]).toHaveTextContent('Anruf 940');
    });

    it('zählt in „offene Rückrufe“ einen nachgerückten alten Nachtrag nicht als neu (LLH-2066)', async () => {
      // Tiefes Fenster (Kopf nicht geladen), alles offen. Unter dem Fenster liegt ein Nachtrag:
      // alter Eingang, hohe Kennung. Wird im Fenster ein Rückruf erledigt, rückt er beim Neuladen
      // in die älteste Seite nach. Er ist verschoben, nicht neu.
      const offen = (von: number, bis: number) =>
        reihe(von, bis).map((a) => ({ ...a, status: 'offen' as const }));
      let bestand = [
        ...offen(950, 801),
        anruf({
          id: 5000,
          status: 'offen',
          eingang_at: eingang(790),
          angelegt_von_id: 9,
          notiz: 'alter Nachtrag',
        }),
      ];
      blaettere(() => bestand);
      const client = neuerQueryClient();
      // `gcTime: 0` im Test-Client: bis die Freigabe steht, beobachtet niemand das Fenster.
      client.setQueryDefaults(einsatzKeys.infotelefonListe(1, 'offen'), { gcTime: Infinity });
      client.setQueryData(einsatzKeys.infotelefonListe(1, 'offen'), {
        pages: [offen(900, 801)],
        pageParams: [{ aelter: { zeit: eingang(901), id: 901 } }],
      });
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>,
        { route: '/einsaetze/1/infotelefon?sicht=offen', client },
      );
      const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
      await within(liste).findByText('Anruf 801');
      act(() =>
        within(liste)
          .getAllByRole('button', { name: /^Status von Anruf / })[0]
          .focus(),
      );

      // Ein anderer Platz erledigt Anruf 850: er fällt aus „offene Rückrufe“.
      bestand = bestand.map((a) => (a.id === 850 ? { ...a, status: 'erledigt' as const } : a));
      await act(() => client.invalidateQueries({ queryKey: einsatzKeys.infotelefon(1) }));
      expect(await within(liste).findByText('alter Nachtrag')).toBeInTheDocument();
      expect(within(liste).queryByText('Anruf 850')).toBeNull();
      expect(screen.queryByText(/neuer Anruf/)).toBeNull();
    });

    it('„Neuere laden“ bei eingefrorener Schleuse zeigt die geholte Seite ganz', async () => {
      const bestand = [
        ...reihe(950, 801),
        anruf({ id: 7000, eingang_at: eingang(951), angelegt_von_id: 9, notiz: 'fremd und neu' }),
      ];
      blaettere(() => bestand);
      const client = neuerQueryClient();
      // `gcTime: 0` im Test-Client: bis die Freigabe steht, beobachtet niemand das Fenster.
      client.setQueryDefaults(einsatzKeys.infotelefonListe(1, 'alle'), { gcTime: Infinity });
      client.setQueryData(einsatzKeys.infotelefonListe(1, 'alle'), {
        pages: [reihe(900, 801)],
        pageParams: [{ aelter: { zeit: eingang(901), id: 901 } }],
      });
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>,
        { route: '/einsaetze/1/infotelefon', client },
      );
      const knopf = await screen.findByRole('button', { name: 'Neuere laden' });
      act(() => knopf.focus());
      await userEvent.click(knopf);
      expect(await screen.findByText('fremd und neu')).toBeInTheDocument();
      expect(screen.queryByText(/neuer Anruf/)).toBeNull();
      expect(loadAnrufe).toHaveBeenCalledWith(1, {
        status: undefined,
        nach: { zeit: eingang(900), id: 900 },
        limit: ANRUFE_PAGE_SIZE + 1,
      });
      // Nicht voll (eine mehr angefragt): die neueste Seite ist da, der Rückweg verschwindet.
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Neuere laden' })).toBeNull(),
      );
    });
  });

  it('Beobachtung liest, die Erfassung fehlt, und der Grund steht da', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    setup();
    expect(await screen.findByText('ohne Schreibrecht in Informationstelefon')).toBeInTheDocument();
    expect(screen.getByText('Nur Ansicht')).toBeInTheDocument();
    await screen.findByText('Sperrung B 3');
    expect(screen.queryByRole('button', { name: 'Erfassen' })).toBeNull();
  });

  it('hält den Fokus der Zeitachse frei von der angepinnten Erfassung', async () => {
    // Ohne den Abstand rollte ein Tab die Ziele der Zeitachse hinter die Leiste (WCAG 2.4.11).
    const { unmount } = setup();
    await screen.findByRole('button', { name: 'Erfassen' });
    expect(document.documentElement.style.getPropertyValue('--lfh-etb-fokusabstand')).toMatch(
      /^\d+(\.\d+)?px$/,
    );
    unmount();
    expect(document.documentElement.style.getPropertyValue('--lfh-etb-fokusabstand')).toBe('');
  });
});

describe('InfotelefonPage · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('Kaltstart ohne Netz: Ladefehler der Liste und Kennzahlen „Stand unbekannt“, keine Zahl', async () => {
    setzeOnline(false);
    // Einsatz und Freigaben kommen beim Kaltstart aus dem vorgehaltenen Lagebild, die Anrufe nicht.
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.einsatz(1), EINSATZ);
    client.setQueryData(einsatzKeys.modulFreigaben(1), freigabenFixture());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
      </Routes>,
      { route: '/einsaetze/1/infotelefon', client },
    );
    expect(await screen.findByText('Anrufe konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Anrufe')).toBeNull();
    // Beide Kennzahlen im Fehlerzustand (Zeichen mit Titel) statt „····“, keine trägt eine Ziffer.
    await waitFor(() =>
      expect(document.querySelectorAll('[data-lfh="kennzahl-wert"] b[title]')).toHaveLength(2),
    );
    for (const wert of document.querySelectorAll('[data-lfh="kennzahl-wert"]')) {
      expect(wert.textContent).not.toMatch(/\d|····/);
    }
    expect(loadAnrufe).not.toHaveBeenCalled();
    expect(loadAnrufZaehler).not.toHaveBeenCalled();
  });
});

describe('InfotelefonPage auf dem Handschirm (LFH-1067)', () => {
  it('zeigt zuerst die Anrufe: Zahlen in der Meta, Aufgliederung hinter einem Knopf, Leiste eingeklappt', async () => {
    setzeViewportBreite(390);
    setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await waitFor(() => expect(within(liste).getAllByRole('listitem')).toHaveLength(2));
    expect(screen.getByText('2 Anrufe · 1 offener Rückruf')).toBeInTheDocument();
    expect(screen.queryByText('Anrufe', { exact: true })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Nach Anliegen' })).toBeNull();
    expect(screen.queryByLabelText('Notiz')).toBeNull();

    const knopf = screen.getByRole('button', { name: 'Nach Anliegen' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(anliegenZeilen()).toEqual([
      ['Vermisstensuche', '1'],
      ['Auskunft zur Lage', '1'],
    ]);
  });

  it('im neuen Rahmen steht der Umschalter auch quer im Kopf', async () => {
    setzeViewportBreite(844);
    renderMitProviders(
      <HandyRahmen>
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>
      </HandyRahmen>,
      { route: '/einsaetze/1/infotelefon' },
    );
    const wahl = await screen.findByRole('radiogroup', { name: 'Anrufe filtern' });
    expect(wahl.closest('[data-lfh="seitenkopf-aktionen"]')).not.toBeNull();
  });

  it('im neuen Rahmen steht „Nach Anliegen“ hinter „Weitere“ und schließt dort wieder', async () => {
    setzeViewportBreite(390);
    renderMitProviders(
      <HandyRahmen>
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>
      </HandyRahmen>,
      { route: '/einsaetze/1/infotelefon' },
    );
    await screen.findByRole('list', { name: 'Anrufprotokoll' });
    const weitere = await screen.findByRole('button', { name: /^Weitere Ansichten der Anrufe/ });
    expect(screen.queryByRole('button', { name: 'Nach Anliegen' })).toBeNull();
    await userEvent.click(weitere);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Nach Anliegen' }));
    expect(anliegenZeilen()).toHaveLength(2);
    await userEvent.click(weitere);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Nach Anliegen schließen' }));
    expect(screen.queryByRole('list', { name: 'Nach Anliegen' })).toBeNull();
  });

  it('klappt die Erfassung mit dem Fokus auf und ohne Inhalt wieder zu', async () => {
    setzeViewportBreite(390);
    setup();
    await screen.findByRole('list', { name: 'Anrufprotokoll' });
    expect(screen.queryByLabelText('Notiz')).toBeNull();
    await userEvent.click(screen.getByLabelText('Anliegen'));
    expect(await screen.findByLabelText('Notiz')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Nach Anliegen' }));
    await waitFor(() => expect(screen.queryByLabelText('Notiz')).toBeNull());
  });
});

/** Schnellaktion „Anruf erfassen“ (LLH-1127): `?neu=1` setzt den Fokus in die Erfassung. */
describe('InfotelefonPage · ?neu=1', () => {
  function LocationProbe() {
    const ort = useLocation();
    return <output data-testid="ort">{ort.search}</output>;
  }
  function setupWithLocation(route: string) {
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/infotelefon"
          element={
            <>
              <InfotelefonPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }

  it('fokussiert das Anliegen und räumt den Auftrag aus der Adresse', async () => {
    setupWithLocation('/einsaetze/1/infotelefon?neu=1');
    const anliegen = await screen.findByRole('combobox', { name: 'Anliegen' });
    await waitFor(() => expect(anliegen).toHaveFocus());
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));
  });

  it('lässt ohne Auftrag den Fokus, wo er ist', async () => {
    setupWithLocation('/einsaetze/1/infotelefon');
    const anliegen = await screen.findByRole('combobox', { name: 'Anliegen' });
    await screen.findByText('Sperrung B 3');
    expect(anliegen).not.toHaveFocus();
  });

  it('räumt den Auftrag auch ohne Schreibrecht, ohne eine Erfassung zu zeigen', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    setupWithLocation('/einsaetze/1/infotelefon?neu=1');
    await screen.findByText('Sperrung B 3');
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));
    expect(screen.queryByRole('combobox', { name: 'Anliegen' })).toBeNull();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1530): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Ein neu geladener Einsatz holt den Fokus nicht aus
   * der Arbeit der Person zurück in die Erfassung.
   */
  it('ein hängender Router-Commit holt den Fokus nach neuem Einsatzstand nicht zurück (LLH-1530)', async () => {
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/1/infotelefon?neu=1' },
    );
    const anliegen = await screen.findByRole('combobox', { name: 'Anliegen' });
    await waitFor(() => expect(anliegen).toHaveFocus());
    const sicht = screen.getByRole('radio', { name: 'offene Rückrufe' });
    act(() => sicht.focus());

    const abrufe = vi.mocked(ladeEinsatz).mock.calls.length;
    vi.mocked(ladeEinsatz).mockResolvedValue({ ...EINSATZ, bezeichnung: 'Hochwasser Süd' });
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(() => expect(vi.mocked(ladeEinsatz).mock.calls.length).toBeGreaterThan(abrufe));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(anliegen).not.toHaveFocus();
    expect(sicht).toHaveFocus();
  });

  it('ein neuer Link ?neu=1 setzt den Fokus wieder in die Erfassung (LLH-1530)', async () => {
    renderMitProviders(
      <>
        <Routes>
          <Route
            path="/einsaetze/:id/infotelefon"
            element={
              <>
                <InfotelefonPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
        <Link to="/einsaetze/1/infotelefon?neu=1">neuer-link</Link>
      </>,
      { route: '/einsaetze/1/infotelefon?neu=1' },
    );
    const anliegen = await screen.findByRole('combobox', { name: 'Anliegen' });
    await waitFor(() => expect(anliegen).toHaveFocus());
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    await waitFor(() => expect(anliegen).toHaveFocus());
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));
  });

  it('räumt den Auftrag bei gesperrtem Informationstelefon und zeigt keine Daten', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ infotelefon: { zugriff: false } }),
    );
    setupWithLocation('/einsaetze/1/infotelefon?neu=1');
    await waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));
    expect(screen.queryByRole('combobox', { name: 'Anliegen' })).toBeNull();
    expect(loadAnrufe).not.toHaveBeenCalled();
  });
});

describe('InfotelefonPage als eigenes Modul (i6k6mzed, design.md D3)', () => {
  it('folgt allein der Freigabe des Informationstelefons, nicht der des Stabs', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ stab: { sichtbar: false, zugriff: false } }),
    );
    setup();
    const liste = await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await waitFor(() => expect(within(liste).getAllByRole('listitem')).toHaveLength(2));
  });

  it('gesperrt nennt sie das Modul Informationstelefon und lädt nichts', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ infotelefon: { zugriff: false } }),
    );
    setup();
    expect(await screen.findByText('Modul Informationstelefon nicht freigegeben')).toBeVisible();
    expect(loadAnrufe).not.toHaveBeenCalled();
  });

  it('Titel aus der Registry, Ortspfad ohne Stab', async () => {
    setup();
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    expect(
      await screen.findByRole('heading', { level: 1, name: modulName('infotelefon') }),
    ).toBeInTheDocument();
    const ortspfad = document.querySelector<HTMLElement>('.ant-breadcrumb')!;
    expect(within(ortspfad).queryByText('Stab')).toBeNull();
    expect(within(ortspfad).getByText('Informationstelefon')).toBeInTheDocument();
  });
});

/** LLH-1826: der Filter der Anrufe steht in der Adresse und überlebt Weg und Zurück. */
describe('InfotelefonPage · Filter in der Adresse (LLH-1826)', () => {
  function LocationProbe() {
    return <output data-testid="ort">{useLocation().search}</output>;
  }
  function setupWithLocation(route: string) {
    return renderMitProviders(
      <Routes>
        <Route
          path="/einsaetze/:id/infotelefon"
          element={
            <>
              <InfotelefonPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>,
      { route },
    );
  }

  it('„offene Rückrufe“ steht in der Adresse, „alle“ nicht', async () => {
    setupWithLocation('/einsaetze/1/infotelefon');
    await userEvent.click(await screen.findByRole('radio', { name: 'offene Rückrufe' }));
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe('?sicht=offen'));
    await userEvent.click(screen.getByRole('radio', { name: 'alle' }));
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe(''));
  });

  it('die Kennzahl „offene Rückrufe“ führt auf die offenen Rückrufe (LLH-2433)', async () => {
    setupWithLocation('/einsaetze/1/infotelefon');
    await userEvent.click(await screen.findByRole('link', { name: /offene Rückrufe/i }));
    await waitFor(() => expect(screen.getByTestId('ort').textContent).toBe('?sicht=offen'));
    expect(screen.getByRole('radio', { name: 'offene Rückrufe' })).toBeChecked();
  });

  it('ohne offenen Rückruf ist die Kennzahl kein Link (LLH-2433)', async () => {
    vi.mocked(loadAnrufZaehler).mockResolvedValue(zaehler({ offen: 0 }));
    setupWithLocation('/einsaetze/1/infotelefon');
    await screen.findByRole('list', { name: 'Anrufprotokoll' });
    await within(kennzahl('Offene Rückrufe').parentElement!).findByText('0');
    expect(screen.queryByRole('link', { name: /offene Rückrufe/i })).toBeNull();
  });

  it('?sicht=offen zeigt die offenen Rückrufe', async () => {
    setupWithLocation('/einsaetze/1/infotelefon?sicht=offen');
    expect(await screen.findByRole('radio', { name: 'offene Rückrufe' })).toBeChecked();
  });
});

describe('InfotelefonPage · Anruf ohne Netz vormerken (LLH-2494)', () => {
  beforeEach(async () => {
    await queueLeerenFuerTests();
  });
  afterEach(() => setzeOnline(true));

  async function waehleAnliegen(label: string) {
    await userEvent.click(screen.getByLabelText('Anliegen'));
    await userEvent.click(await screen.findByTitle(label));
  }

  it('merkt den Anruf vor, leert die Felder und zeigt ihn unter „Nicht gesendet“', async () => {
    server.use(meHandler(benutzerFixture({ id: 1 })));
    setup();
    await screen.findByRole('list', { name: 'Anrufprotokoll' });
    act(() => setzeOnline(false));
    await waehleAnliegen('Hinweis zur Lage');
    await userEvent.type(screen.getByLabelText('Notiz'), 'Baum auf Straße{Enter}');
    expect(
      await screen.findByText(/Offline vorgemerkt: Anruf \(Hinweis zur Lage\)/),
    ).toBeInTheDocument();
    const abschnitt = await screen.findByRole('region', { name: 'Nicht gesendet' });
    expect(within(abschnitt).getByText(/Hinweis zur Lage · Baum auf Straße/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Notiz')).toHaveValue(''));
    expect(screen.getByText('1 nicht gesendet')).toBeInTheDocument();
    expect(erfasseAnruf).not.toHaveBeenCalled();
    // Die Zahlen sind die des Servers: der vorgemerkte Anruf zählt dort noch nicht.
    expect(within(kennzahl('Anrufe')).getByText('2')).toBeInTheDocument();
  });

  it('Neuladen ohne Netz: Zahlen aus dem vorgehaltenen Stand, Erfassung da, Liste als Fehler', async () => {
    setzeOnline(false);
    const client = neuerQueryClient();
    client.setQueryData(einsatzKeys.einsatz(1), EINSATZ);
    client.setQueryData(einsatzKeys.modulFreigaben(1), freigabenFixture());
    client.setQueryData(einsatzKeys.infotelefonZaehler(1), zaehler({ gesamt: 7, offen: 3 }));
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/infotelefon" element={<InfotelefonPage />} />
      </Routes>,
      { route: '/einsaetze/1/infotelefon', client },
    );
    expect(await screen.findByText('Anrufe konnten nicht geladen werden')).toBeInTheDocument();
    expect(within(kennzahl('Anrufe')).getByText('7')).toBeInTheDocument();
    expect(within(kennzahl('Offene Rückrufe')).getByText('3')).toBeInTheDocument();
    expect(screen.getByLabelText('Anliegen')).toBeInTheDocument();
  });
});

describe('InfotelefonPage · Anruf bearbeiten (LLH-2311)', () => {
  const eintragZu = async (text: string) =>
    (await screen.findByText(text)).closest('li') as HTMLElement;

  it('berichtigt einen Tippfehler über ⋮ „Bearbeiten“ und schickt die Fassung mit', async () => {
    setup();
    const eintrag = await eintragZu('Sperrung B 3');
    await userEvent.click(
      within(eintrag).getByRole('button', { name: /^Aktionen zu Anruf Auskunft zur Lage / }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Bearbeiten' }));
    expect(await screen.findByText('Anruf bearbeiten')).toBeInTheDocument();
    const notiz = await screen.findByLabelText('Notiz zum Anruf');
    expect(notiz).toHaveValue('Sperrung B 3');
    await userEvent.clear(notiz);
    await userEvent.type(notiz, 'Sperrung B 4');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(bearbeiteAnruf).toHaveBeenCalledWith(1, 1, {
        anliegen: 'auskunft_lage',
        notiz: 'Sperrung B 4',
        anrufer_name: '',
        rueckruf: '',
        // Unberührt geht die Uhrzeit so zurück, wie sie gespeichert ist.
        eingang_at: '2026-09-30 10:00:00',
        fassung: 1,
      }),
    );
  });

  it('ohne Schreibrecht gibt es kein ⋮ an der Zeile', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    });
    setup();
    const eintrag = await eintragZu('Sperrung B 3');
    expect(within(eintrag).queryByRole('button', { name: /^Aktionen zu Anruf/ })).toBeNull();
  });

  it('die Marke „bearbeitet“ öffnet die früheren Fassungen mit dem Wert davor', async () => {
    serve([
      anruf({
        id: 1,
        notiz: 'Sperrung B 3',
        fassung: 2,
        bearbeitet_at: '2026-09-30 10:05:00',
        bearbeitet_von_name: 'Disponent 2',
      }),
    ]);
    vi.mocked(loadAnrufFassungen).mockResolvedValue([
      {
        fassung: 1,
        anliegen: 'auskunft_lage',
        notiz: 'Sperung B 3',
        eingang_at: '2026-09-30 10:00:00',
        ersetzt_at: '2026-09-30 10:05:00',
        ersetzt_von_id: 2,
        ersetzt_von_name: 'Disponent 2',
      },
    ]);
    setup();
    const eintrag = await eintragZu('Sperrung B 3');
    // Unbearbeitete Anrufe tragen keine Marke; diese lädt erst beim Öffnen.
    expect(loadAnrufFassungen).not.toHaveBeenCalled();
    await userEvent.click(
      within(eintrag).getByRole('button', { name: 'bearbeitet, frühere Fassungen' }),
    );
    const liste = await screen.findByRole('list', { name: 'Frühere Fassungen' });
    await within(liste).findByText('Sperung B 3');
    expect(within(liste).getByText('Notiz vorher:')).toBeInTheDocument();
    expect(within(liste).queryByText('Anliegen vorher:')).toBeNull();
    expect(loadAnrufFassungen).toHaveBeenCalledWith(1, 1);
  });

  it('ein unbearbeiteter Anruf trägt keine Marke', async () => {
    setup();
    const eintrag = await eintragZu('Sperrung B 3');
    expect(within(eintrag).queryByRole('button', { name: /frühere Fassungen/ })).toBeNull();
  });
});

/** Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg in die Erfassungsleiste. */
describe('InfotelefonPage · Startfläche (LLH-2640)', () => {
  beforeEach(() => {
    serve([]);
    vi.mocked(loadAnrufZaehler).mockResolvedValue(zaehler({ gesamt: 0, offen: 0 }));
  });

  it('zeigt den Weg statt Leertext und Nullen; er fokussiert das Anliegen', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Noch keine Anrufe' })).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="kennzahl-wert"]')).toBeNull();
    expect(screen.queryByText('0 Anrufe')).toBeNull();
    const anliegen = screen.getByRole('combobox', { name: 'Anliegen' });
    expect(anliegen).not.toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Ersten Anruf erfassen' }));
    await waitFor(() => expect(anliegen).toHaveFocus());
  });

  it('ohne Schreibrecht steht der Weg gesperrt mit Grund', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({ ...EINSATZ, status: 'abgeschlossen' });
    setup();
    const kachel = await screen.findByRole('button', { name: 'Ersten Anruf erfassen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit Anrufen keine Startfläche', async () => {
    serve(ANRUFE);
    setup();
    await screen.findByText('Sperrung B 3');
    expect(screen.queryByRole('button', { name: 'Ersten Anruf erfassen' })).toBeNull();
  });
});

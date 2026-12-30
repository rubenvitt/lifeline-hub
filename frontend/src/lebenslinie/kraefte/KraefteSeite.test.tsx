import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { http, HttpResponse } from 'msw';
import { useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { listeOffeneAuftraege } from '../../api/auftraege';
import { listeEinsatzFahrzeuge, listEntlasseneFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { ApiError } from '../../api/client';
import { ladeEinsatz, ladeEinstellungen, ladeModulFreigaben } from '../../api/einsaetze';
import { listEinsatzMaterial, listEntlassenesMaterial } from '../../api/einsatzMaterial';
import { listeEinsatzPersonal, listEntlassenesPersonal } from '../../api/einsatzPersonal';
import {
  listAufgeloesteEinheiten,
  listeEinheiten,
  nimmEinheitEntlassungZurueck,
} from '../../api/einheiten';
import {
  ladeZeitachseGrenzwerte,
  listeEinheitenPerioden,
  listePersonalPerioden,
} from '../../api/kraefteZeitachse';
import { legeLageberichtAn } from '../../api/lageberichte';
import { holeRueckmeldungen } from '../../api/meldungen';
import { listeNachforderungen, meldeEintreffen } from '../../api/nachforderungen';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  EinsatzAnzeige,
  EinsatzFahrzeug,
  Einheit,
  EinheitPerioden,
  EinsatzEinstellungen,
  Nachforderung,
  PersonPerioden,
  Rueckmeldungen,
} from '../../api/types';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { rechteFuer } from '../../test/rechte';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { useOpenAkte } from '../rahmen/PlatzContext';
import { RahmenPlatz } from '../rahmen/RahmenPlatz';
import { SeiteProvider, useAngemeldeteSeite } from '../rahmen/SeiteContext';
import KraefteSeite from './KraefteSeite';
import { SchritteProvider } from './SchritteContext';
import { abschnitt, einheit, EINSATZ, KEINE_RUECKMELDUNGEN, person } from './kraefteFixture';

dayjs.extend(utc);

vi.mock('../../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(),
  ladeModulFreigaben: vi.fn(),
  ladeEinstellungen: vi.fn(),
}));
vi.mock('../../api/einheitTypen', () => ({ listeEinheitTypen: vi.fn(async () => []) }));
vi.mock('../../api/einsatzBereitstellungsraum', () => ({ listeBr: vi.fn(async () => []) }));
vi.mock('../../api/einsatzUhs', () => ({ listeUhs: vi.fn(async () => []) }));
vi.mock('../../offline/schreiben', () => ({ erfasseMeldungOfflineFaehig: vi.fn() }));
vi.mock('../../api/einheiten', () => ({
  listeEinheiten: vi.fn(),
  listAufgeloesteEinheiten: vi.fn(),
  nimmEinheitEntlassungZurueck: vi.fn(),
}));
vi.mock('../../api/einsatzPersonal', () => ({
  listeEinsatzPersonal: vi.fn(),
  listEntlassenesPersonal: vi.fn(),
}));
vi.mock('../../api/einsatzFahrzeuge', () => ({
  listeEinsatzFahrzeuge: vi.fn(),
  listEntlasseneFahrzeuge: vi.fn(),
}));
vi.mock('../../api/einsatzMaterial', () => ({
  listEinsatzMaterial: vi.fn(),
  listEntlassenesMaterial: vi.fn(),
}));
vi.mock('../../api/einsatzabschnitte', () => ({ listeAbschnitte: vi.fn() }));
vi.mock('../../api/auftraege', () => ({ listeOffeneAuftraege: vi.fn(async () => []) }));
vi.mock('../../api/fahrzeugStatus', () => ({ listeFahrzeugStatus: vi.fn(async () => []) }));
vi.mock('../../api/meldungen', () => ({ holeRueckmeldungen: vi.fn() }));
vi.mock('../../api/kraefteZeitachse', () => ({
  listeEinheitenPerioden: vi.fn(),
  listePersonalPerioden: vi.fn(),
  ladeZeitachseGrenzwerte: vi.fn(),
}));
vi.mock('../../api/nachforderungen', () => ({
  listeNachforderungen: vi.fn(),
  meldeEintreffen: vi.fn(),
}));
vi.mock('../../api/personal', () => ({
  listePersonal: vi.fn(async () =>
    [1, 2, 3].map((id) => ({ id, name: `Stamm ${id}`, qualifikationen: [] })),
  ),
}));
vi.mock('../../api/fahrzeuge', () => ({ listeFahrzeuge: vi.fn(async () => []) }));
vi.mock('../../api/einheitVorlagen', () => ({
  loadEinheitVorlagen: vi.fn(async () => [
    { id: 1, name: 'Zug' },
    { id: 2, name: 'Trupp' },
  ]),
}));
vi.mock('../../api/abloesungen', () => ({ listeAbloesungen: vi.fn(async () => []) }));
vi.mock('../../api/lageberichte', () => ({ legeLageberichtAn: vi.fn(async () => ({ id: 99 })) }));
// Hier stünde sonst jeder Name zweimal. Das Blatt prüft `KraefteDruck.test.tsx`, den Druck der Seite
// `e2e/lebenslinie-kraefte.spec.ts`.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const eingetroffen = (personal_id: number) =>
  ({
    personal_id,
    perioden: [
      {
        beginn_at: '2026-01-01 10:00:00',
        anker: 'eintreffen',
        eintreffen_at: '2026-01-01 10:00:00',
        ende_at: null,
      },
    ],
  }) as unknown as PersonPerioden;
const nachforderung = (teil: Partial<Nachforderung> = {}) =>
  ({
    id: 4,
    art: 'Betreuungsgruppe',
    anzahl: 1,
    status: 'zugesagt',
    eintreffen_erwartet_at: dayjs.utc().add(1, 'hour').format('YYYY-MM-DD HH:mm:ss'),
    einheit_ids: [],
    material_ids: [],
    zusage_rufnamen: [],
    ...teil,
  }) as unknown as Nachforderung;

let client: QueryClient;
let geh: (pfad: string) => void;

afterEach(() => setzeOnline(true));

beforeEach(() => {
  localStorage.clear();
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/user-settings', () => HttpResponse.json({ eintraege: {} })),
  );
  vi.mocked(ladeEinstellungen).mockResolvedValue({
    auto_etb_eintraege: 1,
  } as EinsatzEinstellungen);
  vi.mocked(erfasseMeldungOfflineFaehig).mockReset();
  vi.mocked(meldeEintreffen).mockReset();
  vi.mocked(listeOffeneAuftraege).mockResolvedValue([]);
  vi.mocked(ladeEinsatz).mockResolvedValue(EINSATZ);
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  vi.mocked(listeEinheiten).mockResolvedValue([
    einheit(1, 'San-Zug', 10),
    einheit(2, 'Betreuungsgruppe', 11),
    einheit(3, 'Logistiktrupp', null),
  ]);
  vi.mocked(listAufgeloesteEinheiten).mockResolvedValue([]);
  vi.mocked(listeEinsatzPersonal).mockResolvedValue([person(1, 1), person(2, 1), person(3, 2)]);
  vi.mocked(listEntlassenesPersonal).mockResolvedValue([]);
  vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([]);
  vi.mocked(listEntlasseneFahrzeuge).mockResolvedValue([]);
  vi.mocked(listEinsatzMaterial).mockResolvedValue([]);
  vi.mocked(listEntlassenesMaterial).mockResolvedValue([]);
  vi.mocked(listeAbschnitte).mockResolvedValue([
    abschnitt(10, 'Sanitätsdienst', { lagezustand: 'angespannt' }),
    abschnitt(11, 'Betreuung'),
  ]);
  vi.mocked(holeRueckmeldungen).mockResolvedValue(KEINE_RUECKMELDUNGEN);
  vi.mocked(listeEinheitenPerioden).mockResolvedValue([]);
  vi.mocked(listePersonalPerioden).mockResolvedValue([eingetroffen(1), eingetroffen(2)]);
  vi.mocked(ladeZeitachseGrenzwerte).mockResolvedValue({
    max_dienst_minuten: 720,
    min_ruhe_minuten: 480,
    max_dienst_eigen: false,
    min_ruhe_eigen: false,
  });
  vi.mocked(listeNachforderungen).mockResolvedValue([]);
});

/** Die Alarme des Rahmens im Platz der Seite, mit einem Weg zu einer anderen Akte. */
function Alarme() {
  const [isOffen, setIsOffen] = useState(false);
  const knopf = useRef<HTMLButtonElement>(null);
  const openAkte = useOpenAkte();
  return (
    <>
      <button ref={knopf} onClick={() => setIsOffen(!isOffen)}>
        Alarme
      </button>
      {isOffen && (
        <RahmenPlatz
          art="alarme"
          knopf={knopf}
          titel="Alarme und Eingänge"
          licht="tag"
          hand="maus"
          onSchliessen={() => setIsOffen(false)}
        >
          <button onClick={() => openAkte('/einsaetze/7/einheiten/2')}>Alarm öffnen</button>
        </RahmenPlatz>
      )}
    </>
  );
}

/** Was der Rahmen von der Seite zeigt, ohne ihn. */
function Umgebung() {
  client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  geh = navigate;
  const seite = useAngemeldeteSeite();
  return (
    <>
      <p data-testid="adresse">{pathname + search}</p>
      <h1>{seite?.titel}</h1>
      <button onClick={seite?.haupt?.onClick}>{seite?.haupt?.text}</button>
      <p data-testid="haupt-grund">{seite?.haupt?.gesperrt}</p>
      <p data-testid="haupt-ruhig">{String(seite?.haupt?.ruhig ?? false)}</p>
      {seite?.mehr?.map((m) => (
        <button key={m.text} onClick={m.onWahl} title={m.gesperrt}>
          {m.text}
        </button>
      ))}
      <button
        onClick={() =>
          navigate('/einsaetze/7/kraefteuebersicht', {
            state: { einheitEntlassen: { eid: 6, name: 'Rettungsstaffel' } },
          })
        }
      >
        Zurück nach dem Entlassen
      </button>
      <button onClick={() => navigate('/einsaetze/7/etb')}>Andere Seite</button>
      <Alarme />
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => navigate(ziel)} />
    </>
  );
}

function renderSeite(route = 'kraefteuebersicht') {
  return renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <Umgebung />
            <Routes>
              <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteSeite />} />
              <Route path="/einsaetze/:id/einheiten/:einheitId" element={<KraefteSeite />} />
              <Route path="*" element={null} />
            </Routes>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${route}` },
  );
}
const spalte = (name: string) => screen.getByRole('region', { name });
const spalten = () => [...document.querySelectorAll('.ll-tafel h3')].map((h) => h.textContent);
const adresse = () => screen.getByTestId('adresse').textContent;
const name = (text: string) => screen.findByRole('button', { name: text });
const akte = (titel: string) => screen.findByRole('complementary', { name: titel });
const kopf = () => document.querySelector('.ll-kraefte-kopf')!;
/** Der Fuß des Formulars, in dem `form` sucht. */
const fussVon = (form: ReturnType<typeof within>) =>
  form.getAllByRole('button').at(-1)!.closest('.ll-akte-fuss')!;
const ENDGUELTIG = 'Lässt sich nicht zurücknehmen.';
const offenes = () => screen.queryByRole('region', { name: /^Offen/ })!;
const offeneZeilen = () =>
  within(offenes())
    .getAllByRole('listitem')
    .map((z) => z.textContent);
const zeilenVon = async (text: string) => (await name(text)).closest('.ll-einheit-zeilen')!;
/** San-Zug ist seit dem 1. Januar überfällig. */
const UEBERFAELLIG: Rueckmeldungen = {
  ...KEINE_RUECKMELDUNGEN,
  seit_eintreffen: [
    { einheit_id: 1, eintreffen_at: '2026-01-01 08:00:00', faellig_at: '2026-01-01 09:00:00' },
  ],
};
/** Über der Tafel, nicht je Einheit. */
const zustandszeilen = () =>
  [...document.querySelectorAll('.ll-zustandszeile')].map((z) => z.textContent);

describe('Kopf', () => {
  it('nennt im Einsatz, vor Ort und die Stärke', async () => {
    renderSeite();
    await name('San-Zug');
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz, 2 vor Ort'));
    expect(kopf()).toHaveTextContent('0/0/3//3');
  });

  it('sagt, bei wie vielen die Zeitachse fehlt', async () => {
    renderSeite();
    await name('San-Zug');
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz, 2 vor Ort, 1 ohne Angabe'));
  });

  it('kennt ohne Zeitachse niemanden vor Ort und sagt warum', async () => {
    vi.mocked(listePersonalPerioden).mockResolvedValue([]);
    renderSeite();
    await name('San-Zug');
    await waitFor(() =>
      expect(kopf()).toHaveTextContent('3 im Einsatz, — vor Ort, 3 ohne Zeitachse'),
    );
    expect(kopf()).not.toHaveTextContent('ohne Angabe');
  });

  it('sagt, dass „vor Ort“ noch lädt', async () => {
    vi.mocked(listePersonalPerioden).mockImplementation(() => new Promise<never>(() => undefined));
    renderSeite();
    await name('San-Zug');
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz, vor Ort lädt'));
  });

  it('kam die Zeitachse nicht, sagt es das und lädt sie noch einmal', async () => {
    vi.mocked(listePersonalPerioden).mockRejectedValue(new ApiError(500, 'weg'));
    renderSeite();
    await name('San-Zug');
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz, vor Ort nicht geladen'));
    expect(zustandszeilen()).toEqual(['Zeitachse: nicht geladen']);
    vi.mocked(listePersonalPerioden).mockReset().mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: 'Noch einmal laden' }));
    await waitFor(() =>
      expect(kopf()).toHaveTextContent('3 im Einsatz, — vor Ort, 3 ohne Zeitachse'),
    );
    expect(listePersonalPerioden).toHaveBeenCalled();
  });

  it('zeigt beim Laden nirgends eine 0, die Spalten stehen schon', async () => {
    const nie = () => new Promise<never>(() => undefined);
    vi.mocked(listeEinheiten).mockImplementation(nie);
    vi.mocked(listeEinsatzPersonal).mockImplementation(nie);
    renderSeite();
    await screen.findByRole('region', { name: 'Sanitätsdienst' });
    expect(kopf()).toHaveTextContent('— im Einsatz, — vor Ort');
    const seite = document.querySelector('.ll-seite')!;
    expect(seite.textContent).not.toMatch(/0/);
    expect(spalte('Sanitätsdienst')).toHaveTextContent('Sanitätsdienst—angespannt');
  });

  // Untereinander, am Handy, schöben die Erwarteten sonst jeden Abschnitt unter dem Finger weg.
  it('zeigt die Einheiten kurz erst, wenn auch die Erwarteten über ihnen feststehen', async () => {
    let antworte = () => {};
    vi.mocked(listeNachforderungen).mockReturnValue(new Promise((r) => (antworte = () => r([]))));
    renderSeite();
    await screen.findByRole('region', { name: 'Sanitätsdienst' });
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz'));
    expect(screen.queryByRole('button', { name: 'San-Zug' })).toBeNull();
    act(() => antworte());
    await name('San-Zug');
  });
});

describe('Eine Abfrage hängt', () => {
  const nie = () => new Promise<never>(() => undefined);
  const frage = (text: string) => screen.getByRole('button', { name: text });

  it.each([
    [
      'die Nachforderungen',
      () => vi.mocked(listeNachforderungen).mockImplementation(nie),
      'erwartet',
    ],
    [
      'die Rückmeldungen',
      () => vi.mocked(holeRueckmeldungen).mockImplementation(nie),
      'ohne Rückmeldung',
    ],
    [
      'die Grenzwerte',
      () => vi.mocked(ladeZeitachseGrenzwerte).mockImplementation(nie),
      'Ablösung fällig',
    ],
    ['die Aufträge', () => vi.mocked(listeOffeneAuftraege).mockImplementation(nie), 'ohne Auftrag'],
    ['das Personal', () => vi.mocked(listeEinsatzPersonal).mockImplementation(nie), 'frei'],
  ])(
    '%s: die Tafel steht trotzdem, und nur die Frage daran sagt „lädt“',
    async (_, stelle, text) => {
      stelle();
      renderSeite();
      expect(await name('San-Zug')).toBeInTheDocument();
      expect(frage(`${text} lädt`)).toHaveAttribute('aria-disabled', 'true');
    },
  );

  it('die Abschnitte: Die Einheiten stehen da, ohne zu behaupten, sie hätten keinen', async () => {
    vi.mocked(listeAbschnitte).mockImplementation(nie);
    renderSeite();
    expect(await name('San-Zug')).toBeInTheDocument();
    expect(spalten()).toEqual(['Einheiten']);
  });

  it('Personal: Eine geöffnete Akte wartet mit der Tafel zusammen, dann steht sie trotzdem', async () => {
    vi.mocked(listeEinsatzPersonal).mockImplementation(nie);
    renderSeite('kraefteuebersicht?einheit=1');
    await waitFor(() =>
      expect(screen.getByRole('complementary')).toHaveTextContent('Einheiten: lädt'),
    );
    await waitFor(() => expect(client.getQueryData(einsatzKeys.einheiten(7))).toBeDefined());
    // Die Einheiten sind da: Gewartet wird nur noch auf das Personal, und das steht da.
    await waitFor(() =>
      expect(within(screen.getByRole('complementary')).getByRole('status')).toHaveTextContent(
        /^Personal: lädt$/,
      ),
    );
    expect(screen.queryByRole('complementary', { name: 'San-Zug' })).toBeNull();
    expect(await screen.findByRole('complementary', { name: 'San-Zug' }, { timeout: 4000 })).toBe(
      screen.getByRole('complementary'),
    );
    expect(document.querySelector('.ll-kraefte-tafel')).not.toHaveAttribute('aria-busy', 'true');
  });

  it.each([
    ['hängen', nie],
    ['scheitern', () => Promise.reject(new ApiError(500, 'weg'))],
  ])(
    'Rückmeldungen %s: „Rückmeldung eintragen“ steht mit der Akte da, statt nachzuspringen',
    async (_, antwort) => {
      vi.mocked(holeRueckmeldungen).mockImplementation(antwort);
      renderSeite('kraefteuebersicht?einheit=1');
      const san = await screen.findByRole('complementary', { name: 'San-Zug' }, { timeout: 4000 });
      await userEvent.click(within(san).getByRole('button', { name: 'Rückmeldung eintragen' }));
      expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?rueckmeldung=1');
    },
  );

  it('Rückmeldungen hängen: Ohne Recht zeigt die Akte keine Taste „Rückmeldung eintragen“', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    vi.mocked(holeRueckmeldungen).mockImplementation(nie);
    renderSeite('kraefteuebersicht?einheit=1');
    const san = await screen.findByRole('complementary', { name: 'San-Zug' }, { timeout: 4000 });
    expect(within(san).getByRole('button', { name: 'Schließen' })).toBeInTheDocument();
    expect(within(san).queryByRole('button', { name: 'Rückmeldung eintragen' })).toBeNull();
  });

  it('hält den Platz für Offenes frei und schließt ihn, wenn am Ende nichts offen ist', async () => {
    let antworte = () => {};
    vi.mocked(listeNachforderungen).mockReturnValue(new Promise((r) => (antworte = () => r([]))));
    renderSeite();
    await name('San-Zug');
    expect(offenes()).toHaveTextContent('Offen —');
    expect(offenes()).toHaveAttribute('data-platz');
    act(() => antworte());
    await waitFor(() => expect(offenes()).toBeNull());
  });

  it('behält den Platz, wenn etwas offen ist', async () => {
    let antworte = () => {};
    vi.mocked(listeNachforderungen).mockReturnValue(
      new Promise((r) => (antworte = () => r([nachforderung()]))),
    );
    renderSeite();
    await name('San-Zug');
    act(() => antworte());
    await waitFor(() => expect(offenes()).toHaveTextContent('Offen 1'));
    expect(offenes()).toHaveAttribute('data-platz');
  });

  it('Nachforderungen: Der Sprung zum Abschnitt wartet nicht auf sie, der zum Erwarteten schon', async () => {
    vi.mocked(listeNachforderungen).mockImplementation(nie);
    const { unmount } = renderSeite('kraefteuebersicht?filter_abschnitt=11');
    await name('San-Zug');
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    unmount();
    renderSeite('kraefteuebersicht?erwartet=1');
    await name('San-Zug');
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?erwartet=1');
  });

  it('beim Neuladen einer Nebenliste: „Offen“ geht nicht auf, und die Zeile bleibt stehen', async () => {
    vi.mocked(holeRueckmeldungen).mockRejectedValue(new ApiError(500, 'weg'));
    renderSeite();
    await name('San-Zug');
    const taste = await screen.findByRole('button', { name: 'Noch einmal laden' });
    expect(zustandszeilen()).toEqual(['Rückmeldungen: nicht geladen']);
    let antworte = () => {};
    vi.mocked(holeRueckmeldungen).mockReturnValue(
      new Promise((r) => (antworte = () => r(KEINE_RUECKMELDUNGEN))),
    );
    await userEvent.click(taste);
    await waitFor(() => expect(zustandszeilen()).toEqual(['Rückmeldungen: lädt']));
    expect(offenes()).toBeNull();
    expect(taste).toHaveAttribute('aria-busy', 'true');
    act(() => antworte());
    expect(await screen.findByText('Rückmeldungen: geladen')).toBeInTheDocument();
    expect(taste).not.toBeInTheDocument();
    expect(offenes()).toBeNull();
  });

  // Ohne Einheiten sähe es aus, als stünde nirgends jemand.
  describe('und die Einheiten laden nach einem Fehler neu', () => {
    const nochEinmal = async () =>
      userEvent.click(await screen.findByRole('button', { name: 'Noch einmal laden' }));
    const expectGerippe = async () => {
      await waitFor(() =>
        expect(document.querySelector('.ll-kraefte-tafel')).toHaveAttribute('aria-busy', 'true'),
      );
      const tafel = document.querySelector('.ll-tafel')!;
      expect(tafel).not.toHaveTextContent(/keine|Nicht eingeteilt|\d\/\d/);
    };

    it('steht das Gerippe da, danach die Tafel mit allen Abschnitten zugleich', async () => {
      const einheiten = await listeEinheiten(7);
      const abschnitte = await listeAbschnitte(7);
      vi.mocked(listeEinheiten).mockRejectedValue(new ApiError(500, 'weg'));
      vi.mocked(listeAbschnitte).mockRejectedValue(new ApiError(500, 'weg'));
      renderSeite();
      const antworte = { einheiten: () => {}, abschnitte: () => {} };
      await screen.findByRole('button', { name: 'Noch einmal laden' });
      vi.mocked(listeEinheiten).mockReturnValue(
        new Promise((r) => (antworte.einheiten = () => r(einheiten))),
      );
      vi.mocked(listeAbschnitte).mockReturnValue(
        new Promise((r) => (antworte.abschnitte = () => r(abschnitte))),
      );
      await nochEinmal();
      await expectGerippe();
      await act(async () => antworte.einheiten());
      await expectGerippe();
      await act(async () => antworte.abschnitte());
      const block = await name('San-Zug');
      expect(spalte('Sanitätsdienst')).toContainElement(block);
    });

    it('auch nach gescheiterten Freigaben', async () => {
      vi.mocked(ladeModulFreigaben).mockRejectedValue(new ApiError(500, 'weg'));
      renderSeite();
      await screen.findByRole('button', { name: 'Noch einmal laden' });
      vi.mocked(ladeModulFreigaben).mockImplementation(nie);
      await nochEinmal();
      await expectGerippe();
      vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
      vi.mocked(listeEinheiten).mockImplementation(nie);
      await act(async () => {
        await client.cancelQueries();
        void client.refetchQueries({ type: 'active' });
      });
      await waitFor(() => expect(listeEinheiten).toHaveBeenCalled());
      await expectGerippe();
    });

    it('bleibt die Tafel stehen, wenn sie nur im Hintergrund neu laden', async () => {
      renderSeite();
      await name('San-Zug');
      vi.mocked(listeEinheiten).mockImplementation(nie);
      act(() => void client.refetchQueries({ queryKey: einsatzKeys.einheiten(7) }));
      await waitFor(() => expect(client.isFetching()).toBeGreaterThan(0));
      expect(document.querySelector('.ll-kraefte-tafel')).not.toHaveAttribute('aria-busy');
      expect(await name('San-Zug')).toBeInTheDocument();
    });
  });
});

describe('Tafel', () => {
  it('beginnt mit „Neu / ohne Abschnitt“ und zeigt Stärke und Lage je Abschnitt', async () => {
    renderSeite();
    await name('San-Zug');
    expect(spalten()).toEqual(['Neu / ohne Abschnitt', 'Sanitätsdienst', 'Betreuung']);
    expect(within(spalte('Neu / ohne Abschnitt')).getByText('Logistiktrupp')).toBeInTheDocument();
    await waitFor(() => expect(spalte('Sanitätsdienst')).toHaveTextContent('0/0/2//2'));
    expect(spalte('Sanitätsdienst')).toHaveTextContent('angespannt');
  });

  it('lässt von „Neu / ohne Abschnitt“ nur den Kopf, wenn alles eingeteilt ist', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([einheit(1, 'San-Zug', 10)]);
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([person(1, 1)]);
    renderSeite();
    await name('San-Zug');
    await waitFor(() => expect(spalte('Neu / ohne Abschnitt')).toHaveAttribute('data-leer'));
    expect(within(spalte('Neu / ohne Abschnitt')).queryByRole('listitem')).toBeNull();
  });

  it('stellt Unterabschnitte unter ihren Abschnitt', async () => {
    vi.mocked(listeAbschnitte).mockResolvedValue([
      abschnitt(10, 'Sanitätsdienst'),
      abschnitt(12, 'UHS West', { ueber_abschnitt_id: 10 }),
    ]);
    vi.mocked(listeEinheiten).mockResolvedValue([einheit(1, 'San-Zug', 12)]);
    renderSeite();
    await name('San-Zug');
    const san = spalte('Sanitätsdienst');
    expect(within(san).getByRole('heading', { level: 4, name: /UHS West/ })).toBeInTheDocument();
    expect(within(san).getByRole('button', { name: 'San-Zug' })).toBeInTheDocument();
  });

  it('führt Personen ohne Einheit unter „Nicht eingeteilt“', async () => {
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([person(1, 1), person(2, null)]);
    renderSeite();
    const ohne = await screen.findByText('Nicht eingeteilt');
    expect(ohne.closest('li')).toHaveTextContent('1 Person');
    expect(screen.getByRole('link', { name: 'Einteilen' })).toHaveAttribute(
      'href',
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&frage=frei',
    );
    expect(document.body).not.toHaveTextContent('Person 2');
  });

  it('nennt ohne Freigabe der Fahrzeuge den Grund', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fahrzeuge: { zugriff: false } }),
    );
    renderSeite();
    const block = (await name('San-Zug')).closest('li');
    expect(block).toHaveTextContent('Fahrzeuge: keine Freigabe');
    expect(document.body).not.toHaveTextContent('ohne Fahrzeug');
    expect(listeEinsatzFahrzeuge).not.toHaveBeenCalled();
  });

  it('zeigt eine erwartete Nachforderung und trägt ihr Eintreffen ein', async () => {
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung()]);
    renderSeite();
    const block = (await screen.findByText('1× Betreuungsgruppe')).closest('li')!;
    expect(spalte('Neu / ohne Abschnitt')).toContainElement(block);
    expect(block).toHaveClass('ll-erwartet');
    expect(block).toHaveTextContent(/kommt \d{4}|kommt \d\d:\d\d/);
    await userEvent.click(within(block).getByRole('button', { name: 'Eintreffen eintragen' }));
    expect(await akte('Eintreffen: 1× Betreuungsgruppe')).toBeInTheDocument();
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?eintreffen=4');
  });

  it('kürzt ab 8 Einheiten im Abschnitt, was nichts braucht', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue(
      Array.from({ length: 60 }, (_, i) => einheit(i + 1, `Trupp ${i + 1}`, 10)),
    );
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      seit_eintreffen: [
        { einheit_id: 5, eintreffen_at: '2026-01-01 08:00:00', faellig_at: '2026-01-01 09:00:00' },
      ],
    });
    renderSeite();
    const zeilen = async (text: string) =>
      (await name(text)).closest('.ll-einheit-zeilen')!.children.length;
    await waitFor(async () => expect(await zeilen('Trupp 5')).toBe(4));
    expect(await zeilen('Trupp 4')).toBe(2);
    expect(await zeilen('Trupp 60')).toBe(2);
  });

  it('sagt, wenn noch keine Einheit im Einsatz ist, und nennt die Wege', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([]);
    vi.mocked(listeEinsatzPersonal).mockResolvedValue([]);
    vi.mocked(listeAbschnitte).mockResolvedValue([]);
    renderSeite();
    expect(await screen.findByText('Noch keine Einheit im Einsatz.')).toBeInTheDocument();
    for (const weg of [
      'Aus Vorlage (2)',
      'Eigene Einheit bilden',
      'Personal holen (3 verfügbar)',
      'Fahrzeuge holen (0 verfügbar)',
    ])
      expect(await screen.findByRole('button', { name: weg })).toBeInTheDocument();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('bleibt ohne Freigabe der Einheiten nicht leer', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ einheiten: { zugriff: false } }),
    );
    renderSeite();
    expect(await screen.findByText('Einheiten: keine Freigabe')).toBeInTheDocument();
    expect(screen.getByTestId('haupt-grund')).not.toBeEmptyDOMElement();
  });

  it('lässt nach einem Fehler neu laden', async () => {
    vi.mocked(listeEinheiten).mockRejectedValueOnce(new Error('weg'));
    renderSeite();
    await userEvent.click(await screen.findByRole('button', { name: 'Noch einmal laden' }));
    expect(await name('San-Zug')).toBeInTheDocument();
  });

  // Am Handy sind die Zeilen für Auftrag und Fahrzeuge verborgen, ihr Ausfall stünde sonst nirgends.
  it('nennt auch fehlende Fahrzeuge, Aufträge und Rückmeldungen und lädt sie neu', async () => {
    const weg = new Error('weg');
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValueOnce(weg);
    vi.mocked(listeOffeneAuftraege).mockRejectedValueOnce(weg);
    vi.mocked(holeRueckmeldungen).mockRejectedValueOnce(weg);
    renderSeite();
    await name('San-Zug');
    await waitFor(() =>
      expect(zustandszeilen()).toEqual([
        'Fahrzeuge: nicht geladen',
        'Aufträge: nicht geladen',
        'Rückmeldungen: nicht geladen',
      ]),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Noch einmal laden' }));
    await waitFor(() =>
      expect(zustandszeilen()).toEqual([
        'Fahrzeuge: geladen',
        'Aufträge: geladen',
        'Rückmeldungen: geladen',
      ]),
    );
    expect((await name('San-Zug')).closest('li')).toHaveTextContent('ohne Auftrag');
  });

  it('fragt beim Neuladen nichts ab, wofür die Freigabe fehlt', async () => {
    vi.mocked(listeOffeneAuftraege).mockClear();
    vi.mocked(holeRueckmeldungen).mockClear();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ auftraege: { zugriff: false }, meldungen: { zugriff: false } }),
    );
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValueOnce(new Error('weg'));
    renderSeite();
    await waitFor(() =>
      expect(zustandszeilen()).toEqual([
        'Fahrzeuge: nicht geladen',
        'Aufträge: keine Freigabe',
        'Rückmeldungen: keine Freigabe',
      ]),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Noch einmal laden' }));
    await waitFor(() => expect(listeEinsatzFahrzeuge).toHaveBeenCalledTimes(2));
    expect(listeOffeneAuftraege).not.toHaveBeenCalled();
    expect(holeRueckmeldungen).not.toHaveBeenCalled();
  });
});

describe('Am Handy: Die Abschnitte sind Klappen', () => {
  // Untereinander stellt sie sonst eine Container Query, die jsdom nicht kennt.
  const schmal = document.createElement('style');
  schmal.textContent =
    '.ll-tafel-flaeche { flex-direction: column } [hidden] { display: none !important }';
  beforeEach(() => document.head.append(schmal));
  afterEach(() => schmal.remove());

  const kopfVon = (titel: string) => within(spalte(titel)).getByRole('button', { name: titel });
  const isOffen = (titel: string) => kopfVon(titel).getAttribute('aria-expanded') === 'true';
  const alle = ['Neu / ohne Abschnitt', 'Sanitätsdienst', 'Betreuung'];
  const offeneKlappen = () => alle.filter(isOffen);
  const steht = () => waitFor(() => expect(kopfVon('Betreuung')).toBeVisible());

  it('offen steht, wo etwas fällig ist; jeder Kopf nennt Zahl, Lage und Offenes', async () => {
    vi.mocked(holeRueckmeldungen).mockResolvedValue(UEBERFAELLIG);
    renderSeite();
    await steht();
    expect(offeneKlappen()).toEqual(['Sanitätsdienst']);
    expect(spalte('Sanitätsdienst')).toHaveTextContent('1 Einheit, angespannt1 offen');
    expect(spalte('Betreuung')).toHaveTextContent('1 Einheit');
    expect(spalte('Betreuung')).not.toHaveTextContent('offen');
  });

  it('ist nichts fällig, steht der erste offen', async () => {
    renderSeite();
    await steht();
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt']);
  });

  it('was später fällig wird, steht am Kopf und klappt nichts auf', async () => {
    renderSeite();
    await steht();
    act(() => client.setQueryData(einsatzKeys.meldungenRueckmeldungen(7), UEBERFAELLIG));
    await waitFor(() => expect(spalte('Sanitätsdienst')).toHaveTextContent('1 offen'));
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt']);
  });

  const ueberfaelligerAuftrag = (einheit_id: number) =>
    [
      {
        id: 9,
        lfd_nr: 5,
        auftrag_text: 'Deich sichern',
        bearbeitungsstatus: 'offen',
        ist_ueberfaellig: true,
        erteilt_at: '2026-01-01 08:00:00',
        empfaenger: [{ einheit_id }],
      },
    ] as Awaited<ReturnType<typeof listeOffeneAuftraege>>;
  /** Der Stand am Kopf und der am Block. */
  const staende = (titel: string, wort: string) =>
    [
      spalte(titel).querySelector('.ll-tafel-lage .ll-stand'),
      within(spalte(titel)).getByText(wort).closest('.ll-stand'),
    ].map((e) => e?.getAttribute('data-art'));

  it('ein überfälliger Auftrag öffnet seinen Abschnitt; der Kopf trägt den Stand des Blocks', async () => {
    vi.mocked(listeOffeneAuftraege).mockResolvedValue(ueberfaelligerAuftrag(2));
    renderSeite();
    await steht();
    expect(offeneKlappen()).toEqual(['Betreuung']);
    expect(spalte('Betreuung')).toHaveTextContent('1 Einheit1 offen');
    expect(staende('Betreuung', 'überfällig')).toEqual(['handeln', 'handeln']);
  });

  it('auch „noch nicht übernommen“ steht am Kopf', async () => {
    vi.mocked(listeEinheiten).mockResolvedValue([
      einheit(1, 'San-Zug', 10),
      einheit(2, 'Betreuungsgruppe', 11),
      einheit(4, 'Hundestaffel', null, { nicht_uebernommen_seit: '2026-01-01 08:00:00' }),
    ]);
    renderSeite();
    await steht();
    expect(spalte('Neu / ohne Abschnitt')).toHaveTextContent('1 Einheit1 offen');
    expect(staende('Neu / ohne Abschnitt', 'noch nicht übernommen')).toEqual([
      'beachten',
      'beachten',
    ]);
  });

  it('wird ein Auftrag später überfällig, sagt es der Kopf, und nichts klappt auf', async () => {
    renderSeite();
    await steht();
    vi.mocked(listeOffeneAuftraege).mockResolvedValue(ueberfaelligerAuftrag(2));
    act(() => void client.invalidateQueries({ queryKey: einsatzKeys.auftraege(7) }));
    await waitFor(() => expect(spalte('Betreuung')).toHaveTextContent('1 offen'));
    expect(staende('Betreuung', 'überfällig')).toEqual(['handeln', 'handeln']);
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt']);
  });

  it('kommen die Rückmeldungen erst nach der Tafel, gilt die Vorgabe noch einmal', async () => {
    let antworte = () => {};
    vi.mocked(holeRueckmeldungen).mockReturnValue(
      new Promise((r) => (antworte = () => r(UEBERFAELLIG))),
    );
    renderSeite();
    await waitFor(() => expect(kopfVon('Betreuung')).toBeVisible(), { timeout: 5000 });
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt']);
    act(() => antworte());
    await waitFor(() => expect(offeneKlappen()).toEqual(['Sanitätsdienst']));
  });

  it('nach der Akte ist offen, was offen war, dazu der Abschnitt ihrer Einheit', async () => {
    const zeiger = userEvent.setup();
    renderSeite();
    await steht();
    await zeiger.click(kopfVon('Betreuung'));
    await zeiger.click(await name('Betreuungsgruppe'));
    // Inzwischen verschiebt sie jemand; auf der Tafel zielt niemand mehr.
    await zeiger.hover(await akte('Betreuungsgruppe'));
    act(() =>
      client.setQueryData(einsatzKeys.einheiten(7), [
        einheit(1, 'San-Zug', 10),
        einheit(2, 'Betreuungsgruppe', 10),
        einheit(3, 'Logistiktrupp', 11),
      ]),
    );
    await waitFor(() => expect(spalte('Sanitätsdienst')).toHaveTextContent('Betreuungsgruppe'));
    await zeiger.click(screen.getByRole('button', { name: 'Schließen' }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(isOffen('Betreuung')).toBe(true);
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    expect(await name('Betreuungsgruppe')).toHaveFocus();
  });

  it('eine Akte aus einem Link öffnet den Abschnitt ihrer Einheit', async () => {
    renderSeite('einheiten/2');
    await akte('Betreuungsgruppe');
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt', 'Betreuung']);
  });

  it('ein Link auf einen Abschnitt öffnet ihn', async () => {
    renderSeite('kraefteuebersicht?filter_abschnitt=11');
    await steht();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(isOffen('Betreuung')).toBe(true);
  });

  it('die Suche öffnet, wo ihr Treffer steht, und zieht weiter', async () => {
    renderSeite();
    await steht();
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'person');
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(isOffen('Betreuung')).toBe(true));
    expect(isOffen('Sanitätsdienst')).toBe(false);
  });

  it('eine Frage klappt auf, was passt, und zu, was nicht; „Alle zeigen“ stellt es wie vorher', async () => {
    vi.mocked(listeOffeneAuftraege).mockResolvedValue(ueberfaelligerAuftrag(2));
    renderSeite();
    await steht();
    // Dort ist etwas fällig.
    const vorher = offeneKlappen();
    expect(vorher).toContain('Betreuung');
    await userEvent.click(await screen.findByRole('button', { name: 'ohne Auftrag 2' }));
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    expect(spalte('Sanitätsdienst')).toHaveTextContent('1 passt');
    expect(spalte('Betreuung')).toHaveTextContent('0 passen');
    expect(isOffen('Betreuung')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Alle zeigen' }));
    await waitFor(() => expect(offeneKlappen()).toEqual(vorher));
  });

  it('nach einer Frage öffnet sie, was passt, auch wenn vorher alles zu war', async () => {
    renderSeite();
    await steht();
    await userEvent.click(kopfVon('Neu / ohne Abschnitt'));
    expect(offeneKlappen()).toEqual([]);
    await userEvent.click(await screen.findByRole('button', { name: 'ohne Auftrag 3' }));
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: 'Alle zeigen' }));
    await waitFor(() => expect(offeneKlappen()).toEqual([]));
  });

  it('das Offene bleibt neben der Frage stehen, auch wo nichts passt', async () => {
    vi.mocked(listeOffeneAuftraege).mockResolvedValue(ueberfaelligerAuftrag(2));
    renderSeite();
    await steht();
    await userEvent.click(await screen.findByRole('button', { name: 'ohne Auftrag 2' }));
    expect(spalte('Betreuung')).toHaveTextContent('1 Einheit0 passen1 offen');
  });

  it('zugeklappt nennt ein Kopf die Treffer der Suche', async () => {
    renderSeite();
    await steht();
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'person');
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    expect(spalte('Betreuung')).toHaveTextContent('1 gefunden');
    expect(spalte('Sanitätsdienst')).not.toHaveTextContent('gefunden');
    expect(spalte('Neu / ohne Abschnitt')).not.toHaveTextContent('gefunden');
  });

  it('zieht der Treffer um, geht sein neuer Abschnitt auf', async () => {
    renderSeite();
    await steht();
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'San-Zug');
    await waitFor(() => expect(isOffen('Sanitätsdienst')).toBe(true));
    act(() =>
      client.setQueryData(einsatzKeys.einheiten(7), [
        einheit(1, 'San-Zug', 11),
        einheit(2, 'Betreuungsgruppe', 11),
        einheit(4, 'Hundestaffel', 10),
      ]),
    );
    await waitFor(() => expect(isOffen('Betreuung')).toBe(true));
    expect(isOffen('Sanitätsdienst')).toBe(false);
  });

  it('„Ansehen“ zu „Nicht eingeteilt“ öffnet, worin es steht', async () => {
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      { id: 3, funkrufname: 'RK 85-3', einheit_id: null, status_kategorie: 'nicht_verfuegbar' },
    ] as EinsatzFahrzeug[]);
    renderSeite();
    await steht();
    await userEvent.click(kopfVon('Neu / ohne Abschnitt'));
    expect(offeneKlappen()).toEqual([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Ansehen' }));
    expect(offeneKlappen()).toEqual(['Neu / ohne Abschnitt']);
  });
});

describe('Fremde Änderungen', () => {
  it('warten, solange jemand auf der Tafel wählt, und gelten mit einem Druck', async () => {
    renderSeite();
    const san = await name('San-Zug');
    act(() => san.focus());
    act(() =>
      client.setQueryData(einsatzKeys.einheiten(7), [
        einheit(1, 'San-Zug', 11),
        einheit(2, 'Betreuungsgruppe', 11),
        einheit(3, 'Logistiktrupp', 10),
        einheit(4, 'Hundestaffel', 11),
      ]),
    );
    const taste = await screen.findByRole('button', { name: '3 Änderungen übernehmen' });
    expect(spalte('Sanitätsdienst')).toContainElement(await name('San-Zug'));
    expect(screen.queryByRole('button', { name: 'Hundestaffel' })).toBeNull();
    await userEvent.click(taste);
    expect(spalte('Betreuung')).toContainElement(await name('San-Zug'));
    expect(spalte('Betreuung')).toContainElement(await name('Hundestaffel'));
    expect(screen.queryByRole('button', { name: /Änderungen? übernehmen/ })).toBeNull();
  });

  // Sonst rückte „Eintreffen eintragen“ unter dem Zeiger weg, und der Druck träfe die falsche.
  it('warten auch bei den Erwarteten: Keine rückt über die andere, wer wegfällt, geht sofort', async () => {
    const in2h = dayjs.utc().add(2, 'hour').format('YYYY-MM-DD HH:mm:ss');
    const alt = [
      nachforderung({ eintreffen_erwartet_at: in2h }),
      nachforderung({ id: 5, art: 'KTW', eintreffen_erwartet_at: in2h }),
    ];
    vi.mocked(listeNachforderungen).mockResolvedValue(alt);
    const erwartete = () =>
      [...document.querySelectorAll('.ll-erwartet-titel')].map((e) => e.textContent);
    renderSeite();
    await waitFor(() => expect(erwartete()).toEqual(['1× Betreuungsgruppe', '1× KTW']));
    const block = document.querySelector<HTMLElement>('.ll-erwartet')!;
    act(() => within(block).getByRole('button', { name: 'Eintreffen eintragen' }).focus());
    act(() =>
      client.setQueryData(einsatzKeys.nachforderungen(7), [
        alt[0],
        nachforderung({ id: 6, art: 'RTW' }),
      ]),
    );
    const taste = await screen.findByRole('button', { name: '1 Änderung übernehmen' });
    expect(erwartete()).toEqual(['1× Betreuungsgruppe']);
    await userEvent.click(taste);
    expect(erwartete()).toEqual(['1× RTW', '1× Betreuungsgruppe']);
  });

  it('gelten sofort nach einem Tipp auf Text: Dort ist kein Ziel', async () => {
    renderSeite();
    await name('San-Zug');
    const finger = userEvent.setup();
    await finger.pointer({
      keys: '[TouchA]',
      target: screen.getByRole('heading', { name: 'Betreuung' }),
    });
    act(() => client.setQueryData(einsatzKeys.einheiten(7), [einheit(1, 'San-Zug', 11)]));
    await waitFor(() =>
      expect(within(spalte('Betreuung')).getByText('San-Zug')).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: /Änderung(en)? übernehmen/ })).toBeNull();
  });

  describe('und was über der Tafel steht', () => {
    const suche = () => screen.getByRole('textbox', { name: 'Suche' });
    const uebernehmen = () => screen.queryByRole('button', { name: /Änderung(en)? übernehmen/ });
    const addHundestaffel = () =>
      act(() =>
        client.setQueryData<Einheit[]>(einsatzKeys.einheiten(7), (alt) => [
          ...alt!,
          einheit(4, 'Hundestaffel', 11),
        ]),
      );

    it.each([
      [
        'der Fokus in der Suche',
        async () => {
          await name('San-Zug');
          act(() => suche().focus());
        },
      ],
      ['eine gestellte Frage', async () => userEvent.click(await name('ohne Auftrag 3'))],
      ['der Zeiger über den Fragen', async () => userEvent.hover(await name('ohne Auftrag 3'))],
    ])('%s hält sie nicht an', async (_, stelle) => {
      renderSeite();
      await stelle();
      addHundestaffel();
      expect(await name('Hundestaffel')).toBeInTheDocument();
      expect(uebernehmen()).toBeNull();
    });

    it('zählen erst mit, wenn sie dastehen: Suche und „Zeigt“ rechnen auf der gezeigten Tafel', async () => {
      renderSeite('kraefteuebersicht?frage=ohne_auftrag');
      const san = await name('San-Zug');
      await userEvent.type(suche(), 'staffel');
      await userEvent.hover(san);
      addHundestaffel();
      await waitFor(() => expect(uebernehmen()).toHaveTextContent('1 Änderung übernehmen'));
      expect(screen.getByText('kein Treffer')).toBeInTheDocument();
      expect(kopf()).toHaveTextContent('Zeigt 3 von 3');
      fireEvent.click(uebernehmen()!);
      expect(await zeilenVon('Hundestaffel')).toHaveAttribute('data-gefunden', 'aktuell');
      expect(screen.getByText('1 von 1')).toBeInTheDocument();
      expect(kopf()).toHaveTextContent('Zeigt 4 von 4');
    });

    it('kommen beim Tippen in der Suche dazu: Wer sucht, sucht im Stand von jetzt', async () => {
      renderSeite();
      await userEvent.hover(await name('San-Zug'));
      addHundestaffel();
      await waitFor(() => expect(uebernehmen()).toBeInTheDocument());
      // Der Zeiger ruht weiter auf der Tafel.
      fireEvent.change(suche(), { target: { value: 'hunde' } });
      expect(await name('Hundestaffel')).toBeInTheDocument();
      expect(screen.getByText('1 von 1')).toBeInTheDocument();
    });
  });

  it('gelten sofort, wenn niemand auf der Tafel ist', async () => {
    renderSeite();
    await name('San-Zug');
    act(() => client.setQueryData(einsatzKeys.einheiten(7), [einheit(1, 'San-Zug', 11)]));
    await waitFor(() =>
      expect(within(spalte('Betreuung')).getByText('San-Zug')).toBeInTheDocument(),
    );
  });
});

describe('Akte und Adresse', () => {
  it('öffnet mit dem Namen die Einheit im Seitenplatz, behält die Frage und schließt zurück', async () => {
    renderSeite('kraefteuebersicht?frage=frei');
    await userEvent.click(await name('San-Zug'));
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?frage=frei&einheit=1');
    const offen = await akte('San-Zug');
    expect(offen).toHaveTextContent('Sanitätsdienst, Stärke 0/0/2//2');
    expect(await name('San-Zug')).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(offen, { key: 'Escape' });
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?frage=frei'));
  });

  it('zeigt an der eigenen Adresse der Einheit dieselbe Tafel mit offener Akte', async () => {
    renderSeite('einheiten/2');
    expect(await akte('Betreuungsgruppe')).toBeInTheDocument();
    expect(await name('San-Zug')).toBeInTheDocument();
    fireEvent.keyDown(await akte('Betreuungsgruppe'), { key: 'Escape' });
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
  });

  it('trägt von der Akte aus eine Rückmeldung ein', async () => {
    renderSeite('kraefteuebersicht?einheit=1');
    await userEvent.click(
      within(await akte('San-Zug')).getByRole('button', { name: 'Rückmeldung eintragen' }),
    );
    expect(await akte('Rückmeldung San-Zug')).toBeInTheDocument();
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?rueckmeldung=1');
  });

  it('nennt eine aufgelöste und eine unbekannte Einheit beim Namen', async () => {
    vi.mocked(listAufgeloesteEinheiten).mockResolvedValue([einheit(8, 'Vorauskommando', null)]);
    const { unmount } = renderSeite('einheiten/8');
    expect(await akte('Vorauskommando')).toHaveTextContent('Aufgelöst');
    unmount();
    renderSeite('einheiten/99');
    expect(await screen.findByText('Diese Einheit gibt es nicht mehr.')).toBeInTheDocument();
  });

  it.each([
    ['filter_abschnitt=11', 'abschnitt-11'],
    ['erwartet=1', 'kraefte-erwartet'],
  ])('rollt mit ?%s einmal zum Ziel und räumt den Auftrag', async (auftrag, id) => {
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung()]);
    const ziele: string[] = [];
    // jsdom kennt es nicht.
    Element.prototype.scrollIntoView = function (this: Element) {
      ziele.push(this.id);
    };
    renderSeite(`kraefteuebersicht?${auftrag}&frage=da`);
    await waitFor(() => expect(ziele).toEqual([id]));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?frage=da'));
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('sagt bei einer Frage, wie viele passen, und hebt sie mit einem Druck auf', async () => {
    vi.mocked(holeRueckmeldungen).mockResolvedValue({
      ...KEINE_RUECKMELDUNGEN,
      seit_eintreffen: [
        { einheit_id: 1, eintreffen_at: '2026-01-01 08:00:00', faellig_at: '2026-01-01 09:00:00' },
      ],
    });
    renderSeite('kraefteuebersicht?frage=rueckmeldung');
    expect(await screen.findByText('Zeigt 1 von 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ohne Rückmeldung 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const zeilen = async (text: string) => (await name(text)).closest('.ll-einheit-zeilen');
    expect(await zeilen('San-Zug')).not.toHaveAttribute('data-gedaempft');
    expect(await zeilen('Logistiktrupp')).toHaveAttribute('data-gedaempft');
    await userEvent.click(screen.getByRole('button', { name: 'Alle zeigen' }));
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht');
    expect(await zeilen('Logistiktrupp')).not.toHaveAttribute('data-gedaempft');
  });

  it('behauptet bei einer Frage ohne Freigabe keine Treffer', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ meldungen: { zugriff: false } }),
    );
    renderSeite('kraefteuebersicht?frage=rueckmeldung');
    expect(await screen.findByText('ohne Rückmeldung: keine Freigabe')).toBeInTheDocument();
    expect((await name('San-Zug')).closest('.ll-einheit-zeilen')).not.toHaveAttribute(
      'data-gedaempft',
    );
  });
});

describe('Offenes', () => {
  it('steht über der Tafel: überfällig vor Ausfall vor Erwartetem, je mit seinem Ausweg', async () => {
    vi.mocked(holeRueckmeldungen).mockResolvedValue(UEBERFAELLIG);
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      {
        id: 30,
        funkrufname: 'RK 85-2',
        einheit_id: 2,
        status_kategorie: 'nicht_verfuegbar',
      } as EinsatzFahrzeug,
    ]);
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung()]);
    renderSeite();
    await waitFor(() => expect(offenes()).toHaveTextContent('Offen 3'));
    expect(offeneZeilen()).toEqual([
      expect.stringMatching(
        /^überfälligSan-Zug hat sich noch nicht gemeldet, fällig seit .*Rückmeldung eintragen2 weitere$/,
      ),
      expect.stringMatching(/^AusfallBetreuungsgruppe: .*85-2 nicht einsatzbereitAnsehen$/),
      expect.stringMatching(/^erwartet1× Betreuungsgruppe, um .*Eintreffen eintragen$/),
    ]);
    await userEvent.click(within(offenes()).getByRole('button', { name: 'Ansehen' }));
    expect(await akte('Betreuungsgruppe')).toBeInTheDocument();
  });

  it('führt bei fälliger Ablösung auf die Schicht der Einheit', async () => {
    vi.mocked(listeEinheitenPerioden).mockResolvedValue([
      {
        einheit_id: 2,
        perioden: [
          {
            beginn_at: '2026-01-01 10:00:00',
            anker: 'eintreffen',
            eintreffen_at: '2026-01-01 10:00:00',
            ende_at: null,
          },
        ],
      } as unknown as EinheitPerioden,
    ]);
    renderSeite();
    await userEvent.click(await screen.findByRole('button', { name: 'Ablösung planen' }));
    expect(adresse()).toBe('/einsaetze/7/abloesung?ansicht=ohne-schicht');
  });

  it('fehlt, wenn nichts offen ist, und sagt bis dahin nur, dass es lädt', async () => {
    let antworte = () => {};
    vi.mocked(holeRueckmeldungen).mockReturnValue(
      new Promise((r) => (antworte = () => r(KEINE_RUECKMELDUNGEN))),
    );
    renderSeite();
    await waitFor(() => expect(kopf()).toHaveTextContent('3 im Einsatz'));
    expect(offenes()).toHaveAccessibleName('Offen —');
    expect(within(offenes()).getByText('lädt')).toBeInTheDocument();
    act(() => antworte());
    await name('San-Zug');
    expect(offenes()).toBeNull();
  });

  it('nennt den Grund, wo niemand etwas eintragen darf', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...EINSATZ,
      meine_rechte: rechteFuer('beobachter'),
    } as EinsatzAnzeige);
    vi.mocked(holeRueckmeldungen).mockResolvedValue(UEBERFAELLIG);
    renderSeite();
    const taste = await screen.findByRole('button', { name: 'Rückmeldung eintragen' });
    expect(taste).toHaveAttribute('aria-disabled', 'true');
    expect(taste).toHaveAccessibleDescription(/.+/);
  });
});

/** Zwei Drücke, bevor das nächste Bild die Felder sperrt. */
const sendeZweimal = (feld: HTMLElement) =>
  act(() => {
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(feld, { key: 'Enter', ctrlKey: true });
  });

/** Die Uhr der Sperre steht, bis jemand sie weiterstellt. */
const stopSperrUhr = () => {
  setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
  let jetzt = 10_000;
  const uhr = vi.spyOn(performance, 'now').mockImplementation(() => jetzt);
  onTestFinished(() => uhr.mockRestore());
  return (ms: number) => (jetzt += ms);
};

describe('Rückmeldung im Seitenplatz', () => {
  const route = 'kraefteuebersicht?rueckmeldung=1';
  const oeffne = async () => within(await akte('Rückmeldung San-Zug'));
  const eintragen = (form: ReturnType<typeof within>) =>
    form.getByRole('button', { name: 'Rückmeldung eintragen' });
  const wortlaut = (form: ReturnType<typeof within>) =>
    form.getByRole('textbox', { name: 'Wortlaut' });
  /** Ersetzt, was vorbelegt ist oder schon dasteht. */
  const schreibe = async (feld: HTMLElement, text: string) => {
    await userEvent.clear(feld);
    await userEvent.type(feld, text);
  };
  const gespeichert = {
    zustand: 'gesendet',
    daten: { lfd_nr: 12 },
  } as unknown as Awaited<ReturnType<typeof erfasseMeldungOfflineFaehig>>;

  it('sagt vor dem Senden, was daraus wird, und quittiert ohne „Zurücknehmen“', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite(route);
    const form = await oeffne();
    expect(screen.getByTestId('haupt-ruhig')).toHaveTextContent('true');
    expect(
      await form.findByText(
        /^wird Meldung und ETB-Eintrag, über Funk, \d\d:?\d\d\. Lässt sich nicht zurücknehmen\.$/,
      ),
    ).toBeInTheDocument();
    // Der häufigste Fall steht schon da, ausgewählt: Wer tippt, ersetzt ihn.
    expect(wortlaut(form)).toHaveValue('Lage unverändert');
    expect(wortlaut(form)).toHaveFocus();
    await userEvent.keyboard('Brauchen Wasser');
    expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
    await schreibe(wortlaut(form), 'Lage unverändert');
    await userEvent.click(eintragen(form));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledExactlyOnceWith(
      1,
      7,
      expect.objectContaining({
        einheit_id: 1,
        absender: 'San-Zug',
        inhalt: 'Lage unverändert',
        meldeweg: 'funk',
        meldungsart: 'rueckmeldung',
        bestaetigung_pflicht: false,
      }),
    );
    expect(await screen.findByText('Rückmeldung San-Zug eingetragen, Meldung 12')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(screen.getByTestId('haupt-ruhig')).toHaveTextContent('false');
  });

  it('trägt den vorbelegten Satz mit einem Druck ein', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite(route);
    await userEvent.click(eintragen(await oeffne()));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(vi.mocked(erfasseMeldungOfflineFaehig).mock.calls[0][2].inhalt).toBe('Lage unverändert');
  });

  // Die Taste der Akte und die des Formulars stehen am Handy an derselben Stelle.
  it('trägt beim Doppeltipp auf „Rückmeldung eintragen“ nichts ein', async () => {
    const stelleUhr = stopSperrUhr();
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite('kraefteuebersicht?einheit=1');
    await userEvent.click(eintragen(within(await akte('San-Zug'))));
    const form = await oeffne();
    stelleUhr(UNGEWOEHNLICH_SPERRE_MS - 1);
    fireEvent.click(eintragen(form));
    expect(eintragen(form)).not.toHaveAttribute('aria-busy');
    stelleUhr(UNGEWOEHNLICH_SPERRE_MS);
    fireEvent.click(eintragen(form));
    await waitFor(() => expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledOnce());
  });

  it('sperrt beim Speichern, sendet nicht doppelt und leert erst nach dem Erfolg', async () => {
    let lehneAb = () => {};
    vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
      new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'Einsatz ist beendet')))),
    );
    renderSeite(route);
    let form = await oeffne();
    await schreibe(wortlaut(form), 'Brauchen Wasser');
    sendeZweimal(wortlaut(form));
    await userEvent.click(eintragen(form));
    expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1);
    expect(eintragen(form)).toHaveAttribute('aria-busy', 'true');
    expect(wortlaut(form)).toHaveAttribute('readonly');
    expect(form.getByRole('textbox', { name: 'Zeit' })).toHaveAttribute('readonly');
    expect(form.getByRole('radio', { name: 'Telefon' })).toHaveAttribute('aria-disabled', 'true');

    act(() => lehneAb());
    expect(await form.findByText('Nicht eingetragen: Einsatz ist beendet')).toBeInTheDocument();
    expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
    expect(wortlaut(form)).not.toHaveAttribute('readonly');

    // Geschlossen ist nichts verworfen, erst gespeichert.
    fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    const wieder = async () => {
      await userEvent.click(await name('San-Zug'));
      await userEvent.click(
        within(await akte('San-Zug')).getByRole('button', { name: 'Rückmeldung eintragen' }),
      );
      return oeffne();
    };
    form = await wieder();
    expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    fireEvent.click(eintragen(form));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    const [erster, zweiter] = vi.mocked(erfasseMeldungOfflineFaehig).mock.calls;
    expect(zweiter[2].client_id).toBe(erster[2].client_id);
    form = await wieder();
    expect(wortlaut(form)).toHaveValue('Lage unverändert');
  });

  it('sagt eine Ablehnung auch dem, der die Akte schon geschlossen hat', async () => {
    let lehneAb = () => {};
    vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
      new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'Einsatz ist beendet')))),
    );
    renderSeite(route);
    const form = await oeffne();
    await schreibe(wortlaut(form), 'ok');
    await userEvent.click(eintragen(form));
    fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    act(() => lehneAb());
    expect(
      await screen.findByText('Rückmeldung San-Zug nicht eingetragen: Einsatz ist beendet'),
    ).toBeInTheDocument();
  });

  it('wer die Seite verlässt und zurückkommt, trägt erst weiter ein, wenn die erste durch ist', async () => {
    let weiter = () => {};
    vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
      new Promise((ok) => (weiter = () => ok(gespeichert))),
    );
    renderSeite(route);
    let form = await oeffne();
    await schreibe(wortlaut(form), 'ok');
    await userEvent.click(eintragen(form));
    await userEvent.click(screen.getByRole('button', { name: 'Andere Seite' }));
    act(() => geh(`/einsaetze/7/${route}`));
    form = await oeffne();
    // Es ist derselbe Entwurf, noch unterwegs; mit der Antwort endet er.
    expect(wortlaut(form)).toHaveValue('ok');
    expect(eintragen(form)).toHaveAccessibleDescription('Wird gespeichert');
    fireEvent.click(eintragen(form));
    sendeZweimal(wortlaut(form));
    expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1);
    act(() => weiter());
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    act(() => geh(`/einsaetze/7/${route}`));
    form = await oeffne();
    await schreibe(wortlaut(form), 'Brauchen Wasser');
    // Was jetzt scheitert, nimmt die erste nicht mehr mit.
    vi.mocked(erfasseMeldungOfflineFaehig).mockRejectedValue(new ApiError(422, 'beendet'));
    await userEvent.click(eintragen(form));
    expect(await form.findByRole('alert')).toHaveTextContent('Nicht eingetragen: beendet');
  });

  describe('Eine Ablehnung nach dem Schließen', () => {
    const ablehnung = () => screen.queryByRole('alert');
    const ablehnungen = () => screen.queryAllByRole('alert');
    /** Sendet aus dem Formular und schließt es; abgelehnt wird erst dann. */
    const stelle = async () => {
      let lehneAb = () => {};
      vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
        new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'Einsatz ist beendet')))),
      );
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      await userEvent.click(eintragen(form));
      fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
      await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
      act(() => lehneAb());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Rückmeldung San-Zug nicht eingetragen: Einsatz ist beendet',
      );
    };

    it('steht noch, wenn die nächste Akte aufgeht und dort etwas gelingt', async () => {
      await stelle();
      vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
      await userEvent.click(await name('Betreuungsgruppe'));
      await userEvent.click(
        within(await akte('Betreuungsgruppe')).getByRole('button', {
          name: 'Rückmeldung eintragen',
        }),
      );
      expect(ablehnung()).toHaveTextContent('Rückmeldung San-Zug nicht eingetragen');
      const form = within(await akte('Rückmeldung Betreuungsgruppe'));
      await schreibe(wortlaut(form), 'ok');
      await userEvent.click(eintragen(form));
      expect(
        await screen.findByText(/^Rückmeldung Betreuungsgruppe eingetragen/),
      ).toBeInTheDocument();
      expect(ablehnung()).toHaveTextContent('Rückmeldung San-Zug nicht eingetragen');
    });

    it('führt mit „Öffnen“ in das Formular mit seinem Wortlaut und ist dann weg', async () => {
      await stelle();
      await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
      const form = await oeffne();
      expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Öffnen' })).toBeNull());
      // Dort steht sie an ihrem eigenen Platz.
      expect(ablehnung()).toHaveTextContent('Nicht eingetragen: Einsatz ist beendet');
    });

    it('steht auch da, wenn sie im selben Augenblick kommt, in dem jemand schließt', async () => {
      vi.mocked(erfasseMeldungOfflineFaehig).mockRejectedValueOnce(
        new ApiError(422, 'Einsatz ist beendet'),
      );
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      fireEvent.click(eintragen(form));
      expect(await form.findByRole('alert')).toHaveTextContent('Nicht eingetragen');
      expect(screen.queryByRole('button', { name: 'Öffnen' })).toBeNull();
      fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
      expect(await screen.findByRole('button', { name: 'Öffnen' })).toBeInTheDocument();
      expect(ablehnung()).toHaveTextContent('Rückmeldung San-Zug nicht eingetragen');
    });

    it('kommt nicht noch einmal, wenn sie im Formular zu lesen war', async () => {
      vi.mocked(erfasseMeldungOfflineFaehig).mockRejectedValueOnce(
        new ApiError(422, 'Einsatz ist beendet'),
      );
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      fireEvent.click(eintragen(form));
      await form.findByRole('alert');
      const jetzt = performance.now();
      const uhr = vi.spyOn(performance, 'now').mockImplementation(() => jetzt + 5_000);
      fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
      await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
      uhr.mockRestore();
      expect(ablehnung()).toBeNull();
    });

    /** Der nächste Aufruf antwortet erst, wenn der Test es sagt. */
    const halteAntwort = () => {
      let resolve!: (wert: typeof gespeichert) => void;
      let reject!: (grund: Error) => void;
      vi.mocked(erfasseMeldungOfflineFaehig).mockReturnValueOnce(
        new Promise((ja, nein) => {
          resolve = ja;
          reject = nein;
        }),
      );
      return {
        gelingt: () => act(async () => resolve(gespeichert)),
        scheitert: () => act(async () => reject(new ApiError(503, 'Dienst nicht erreichbar'))),
      };
    };
    const sende = (form: ReturnType<typeof within>) =>
      fireEvent.keyDown(wortlaut(form), { key: 'Enter', ctrlKey: true });
    /** Verstellt die Uhr der Lesezeit, ohne zu warten. */
    const stelleUhr = () => {
      const start = performance.now();
      let vergangen = 0;
      const uhr = vi.spyOn(performance, 'now').mockImplementation(() => start + vergangen);
      onTestFinished(() => uhr.mockRestore());
      return (ms: number) => (vergangen += ms);
    };

    it('kommt nicht zurück, wenn der sofortige zweite Versuch gelingt', async () => {
      const erster = halteAntwort();
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      sende(form);
      await erster.scheitert();
      expect(await form.findByRole('alert')).toHaveTextContent('Dienst nicht erreichbar');
      const zweiter = halteAntwort();
      sende(form);
      await waitFor(() => expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(2));
      await zweiter.gelingt();
      expect(await screen.findByText(/^Rückmeldung San-Zug eingetragen/)).toBeInTheDocument();
      await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
      expect(ablehnung()).toBeNull();
    });

    it('kommt nicht zurück, wenn jemand während des zweiten Versuchs schließt', async () => {
      const erster = halteAntwort();
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      sende(form);
      await erster.scheitert();
      await form.findByRole('alert');
      const zweiter = halteAntwort();
      sende(form);
      await waitFor(() => expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(2));
      fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
      await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
      expect(ablehnung()).toBeNull();
      await zweiter.gelingt();
      expect(await screen.findByText(/^Rückmeldung San-Zug eingetragen/)).toBeInTheDocument();
      expect(ablehnung()).toBeNull();
    });

    it('geht aus dem Rahmen, sobald dieselbe Rückmeldung doch gelingt', async () => {
      const erster = halteAntwort();
      renderSeite(route);
      await schreibe(wortlaut(await oeffne()), 'Brauchen Wasser');
      sende(await oeffne());
      // Auf einer anderen Seite ist das Formular weg; seine Antwort kommt, wenn das neue schon offen ist.
      await userEvent.click(screen.getByRole('button', { name: 'Andere Seite' }));
      await userEvent.click(screen.getByRole('button', { name: 'Zurück nach dem Entlassen' }));
      await userEvent.click(await name('San-Zug'));
      await userEvent.click(
        within(await akte('San-Zug')).getByRole('button', { name: 'Rückmeldung eintragen' }),
      );
      const form = await oeffne();
      expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
      await erster.scheitert();
      expect(ablehnungen().map((a) => a.textContent)).toContainEqual(
        expect.stringContaining('Rückmeldung San-Zug nicht eingetragen'),
      );
      const zweiter = halteAntwort();
      sende(form);
      await zweiter.gelingt();
      expect(await screen.findByText(/^Rückmeldung San-Zug eingetragen/)).toBeInTheDocument();
      expect(ablehnung()).toBeNull();
    });

    it('steht auch da, wenn sie hinter den Alarmen kam und ein Alarm weiterführt', async () => {
      const antwort = halteAntwort();
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      sende(form);
      await userEvent.click(screen.getByRole('button', { name: 'Alarme' }));
      const vergehe = stelleUhr();
      await antwort.scheitert();
      vergehe(5_000);
      await userEvent.click(screen.getByRole('button', { name: 'Alarm öffnen' }));
      await akte('Betreuungsgruppe');
      expect(await screen.findByRole('button', { name: 'Öffnen' })).toBeInTheDocument();
      expect(ablehnung()).toHaveTextContent('Rückmeldung San-Zug nicht eingetragen');
    });

    it('gilt als gelesen, wenn das Formular nach den Alarmen lange genug vorn stand', async () => {
      const antwort = halteAntwort();
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      sende(form);
      await userEvent.click(screen.getByRole('button', { name: 'Alarme' }));
      const vergehe = stelleUhr();
      await antwort.scheitert();
      vergehe(5_000);
      await userEvent.click(screen.getByRole('button', { name: 'Alarme' }));
      vergehe(1_500);
      // Was dahinter vergeht, nimmt das Gelesene nicht zurück.
      await userEvent.click(screen.getByRole('button', { name: 'Alarme' }));
      await userEvent.click(screen.getByRole('button', { name: 'Alarm öffnen' }));
      await akte('Betreuungsgruppe');
      expect(ablehnung()).toBeNull();
    });

    it('steht auch da, wenn das Fenster verdeckt war, als sie kam', async () => {
      const verdecke = (isVerdeckt: boolean) => {
        verborgen.mockReturnValue(isVerdeckt);
        act(() => void document.dispatchEvent(new Event('visibilitychange')));
      };
      const verborgen = vi.spyOn(document, 'hidden', 'get');
      onTestFinished(() => verborgen.mockRestore());
      const antwort = halteAntwort();
      renderSeite(route);
      const form = await oeffne();
      await schreibe(wortlaut(form), 'Brauchen Wasser');
      sende(form);
      verdecke(true);
      const vergehe = stelleUhr();
      await antwort.scheitert();
      vergehe(5_000);
      verdecke(false);
      fireEvent.keyDown(wortlaut(form), { key: 'Escape' });
      expect(await screen.findByRole('button', { name: 'Öffnen' })).toBeInTheDocument();
    });

    it('geht auch, wenn jemand das Formular selbst wieder öffnet', async () => {
      await stelle();
      await userEvent.click(await name('San-Zug'));
      expect(screen.getByRole('button', { name: 'Öffnen' })).toBeInTheDocument();
      await userEvent.click(
        within(await akte('San-Zug')).getByRole('button', { name: 'Rückmeldung eintragen' }),
      );
      await oeffne();
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Öffnen' })).toBeNull());
    });
  });

  it('behält den Wortlaut, wenn die Einheit beim Tippen aufgelöst wird, und nennt den Grund', async () => {
    renderSeite(route);
    const form = await oeffne();
    await schreibe(wortlaut(form), 'Brauchen Wasser');
    act(() => client.setQueryData(einsatzKeys.einheiten(7), [einheit(2, 'Betreuungsgruppe', 11)]));
    await waitFor(() =>
      expect(eintragen(form)).toHaveAccessibleDescription('Einheit wurde aufgelöst'),
    );
    expect(wortlaut(form)).toHaveValue('Brauchen Wasser');
    fireEvent.keyDown(wortlaut(form), { key: 'Enter', ctrlKey: true });
    expect(erfasseMeldungOfflineFaehig).not.toHaveBeenCalled();
  });

  it('fragt bei einer Zeit in der Zukunft einmal nach', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite(route);
    const form = await oeffne();
    await schreibe(wortlaut(form), 'ok');
    const zeit = form.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, dayjs.utc().add(3, 'day').format('DD.MM.YYYY HH:mm'));
    fireEvent.click(eintragen(form));
    expect(erfasseMeldungOfflineFaehig).not.toHaveBeenCalled();
    expect(zeit).toHaveAccessibleDescription(/Zeit liegt .* in der Zukunft/);
    // Das Feld kann außer Sicht sein: Der Grund steht auch bei der Taste, und „Ansehen“ führt hin.
    expect(fussVon(form)).toHaveTextContent('Zeit liegt in der Zukunft');
    expect(fussVon(form)).toHaveTextContent(ENDGUELTIG);
    await userEvent.click(form.getByRole('button', { name: 'Ansehen' }));
    expect(zeit).toHaveFocus();
    await waitFor(() => {
      fireEvent.click(form.getByRole('button', { name: 'Trotzdem eintragen' }));
      expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1);
    });
  });

  it('sagt an der Taste, dass die Zeit gestern liegt, und fragt bei einem anderen Jahr einmal nach', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite(route);
    const form = await oeffne();
    await schreibe(wortlaut(form), 'ok');
    const zeit = form.getByRole('textbox', { name: 'Zeit' });
    const setzeZeit = async (z: dayjs.Dayjs) => {
      await userEvent.clear(zeit);
      await userEvent.type(zeit, z.format('DD.MM.YYYY HH:mm'));
    };
    await setzeZeit(dayjs().subtract(1, 'day'));
    expect(fussVon(form)).toHaveTextContent(/über Funk, gestern \d\d:?\d\d\./);
    const vorjahr = dayjs().subtract(1, 'year').subtract(2, 'day');
    await setzeZeit(vorjahr);
    expect(fussVon(form)).toHaveTextContent(
      new RegExp(`über Funk, \\d{6}[a-z]{3}${vorjahr.format('YY')}\\.`),
    );
    fireEvent.click(eintragen(form));
    expect(erfasseMeldungOfflineFaehig).not.toHaveBeenCalled();
    const grund = `Zeit liegt im Jahr ${vorjahr.year()}`;
    expect(zeit).toHaveAccessibleDescription(new RegExp(grund));
    expect(fussVon(form)).toHaveTextContent(grund);
    await waitFor(() => {
      fireEvent.click(form.getByRole('button', { name: 'Trotzdem eintragen' }));
      expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1);
    });
  });

  it('sagt „nur Meldung“, wenn das ETB nicht von selbst mitschreibt', async () => {
    vi.mocked(ladeEinstellungen).mockResolvedValue({
      auto_etb_eintraege: null,
      org_defaults: { auto_etb_eintraege: 0 },
    } as EinsatzEinstellungen);
    renderSeite(route);
    expect(await (await oeffne()).findByText(/^wird nur Meldung, über Funk/)).toBeInTheDocument();
  });

  it('merkt ohne Netz vor und sagt es vorher und nachher', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue({
      zustand: 'vorgemerkt',
      client_id: 'x',
      grund: 'offline',
    });
    renderSeite(route);
    const form = await oeffne();
    act(() => setzeOnline(false));
    expect(form.getByText(/^wird vorgemerkt und später gesendet/)).toBeInTheDocument();
    await userEvent.click(eintragen(form));
    expect(
      await screen.findByText('Offline vorgemerkt: Rückmeldung von San-Zug'),
    ).toBeInTheDocument();
  });

  it('hält an, was fehlt oder sich nicht lesen lässt', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockResolvedValue(gespeichert);
    renderSeite(route);
    const form = await oeffne();
    await userEvent.clear(wortlaut(form));
    await userEvent.click(eintragen(form));
    // Am Feld und, in einer Zeile, bei der Taste.
    expect(wortlaut(form)).toHaveAccessibleDescription(/Text fehlt/);
    expect(form.getAllByText('Text fehlt')).toHaveLength(2);
    expect(fussVon(form)).toHaveTextContent(/^Text fehltwird .*Lässt sich nicht zurücknehmen\./);
    await schreibe(wortlaut(form), 'ok');
    const zeit = form.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, 'gleich');
    fireEvent.click(eintragen(form));
    expect(zeit).toHaveAccessibleDescription(/Zeit nicht lesbar\. Beispiel: 1405/);
    expect(erfasseMeldungOfflineFaehig).not.toHaveBeenCalled();
  });

  it('merkt am Feld nur den Grund, den der Fuß gerade nennt', async () => {
    vi.mocked(erfasseMeldungOfflineFaehig).mockRejectedValue(new ApiError(503, 'gestört'));
    renderSeite(route);
    const form = await oeffne();
    await userEvent.clear(wortlaut(form));
    const zeit = form.getByRole('textbox', { name: 'Zeit' });
    await userEvent.clear(zeit);
    await userEvent.type(zeit, dayjs.utc().add(3, 'day').format('DD.MM.YYYY HH:mm'));
    fireEvent.click(eintragen(form));
    // Der Fuß sagt „Text fehlt“. Dass auch die Zeit nicht stimmt, steht nur an ihr.
    expect(wortlaut(form)).toHaveAttribute('data-grund-im-fuss');
    expect(zeit).toBeInvalid();
    expect(zeit).not.toHaveAttribute('data-grund-im-fuss');

    await schreibe(wortlaut(form), 'ok');
    fireEvent.click(eintragen(form));
    expect(fussVon(form)).toHaveTextContent(/^Zeit liegt in der Zukunft/);
    expect(zeit).toHaveAttribute('data-grund-im-fuss');
    await waitFor(() => {
      fireEvent.click(form.getByRole('button', { name: 'Trotzdem eintragen' }));
      expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => expect(fussVon(form)).toHaveTextContent(/^Nicht eingetragen/));
    expect(zeit).toBeInvalid();
    expect(zeit).not.toHaveAttribute('data-grund-im-fuss');
  });

  // Im Fuß nähme sie am Tablet zwei Zeilen, die dem Formular fehlen (LLH-2708).
  it('mit Handschuh steht die Folge immer im Formular, der Fuß nennt nur ihr Ende', async () => {
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    renderSeite(route);
    const form = await oeffne();
    const folge = /^wird Meldung und ETB-Eintrag, über Funk, \d\d:?\d\d\./;
    expect((await form.findAllByText(folge)).map((e) => !!e.closest('[data-folgen]'))).toEqual([
      true,
    ]);
    expect(fussVon(form)).toHaveTextContent(/^Lässt sich nicht zurücknehmen\./);
    await userEvent.clear(wortlaut(form));
    await userEvent.click(eintragen(form));
    expect(fussVon(form)).toHaveTextContent(/^Text fehltLässt sich nicht zurücknehmen\./);
    const ganz = form.getByText(folge).closest('[data-folgen]');
    expect(form.getByRole('region', { name: 'Was daraus wird' })).toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Ansehen' }));
    await userEvent.click(form.getByRole('button', { name: 'Ansehen' }));
    expect(ganz).toHaveFocus();
    await schreibe(wortlaut(form), 'ok');
    expect(form.getAllByText(folge)).toHaveLength(1);
    expect(fussVon(form)).not.toHaveTextContent(folge);
  });
});

describe('Eintreffen im Seitenplatz', () => {
  const route = 'kraefteuebersicht?eintreffen=4';
  const oeffne = async () => within(await akte('Eintreffen: 1× Betreuungsgruppe'));
  const eintragen = (form: ReturnType<typeof within>) =>
    form.getByRole('button', { name: 'Eintreffen eintragen' });
  const einheiten = (form: ReturnType<typeof within>) =>
    form.getByRole('textbox', { name: 'Einheiten, je Zeile eine' });

  beforeEach(() => {
    vi.mocked(listeNachforderungen).mockResolvedValue([
      nachforderung({ zusage_rufnamen: ['Rotkreuz 2/20-1'] }),
    ]);
  });

  it('ist mit der Zusage ausgefüllt und sagt, was daraus wird', async () => {
    vi.mocked(meldeEintreffen).mockResolvedValue({ einheit_ids: [] as number[] } as Nachforderung);
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    expect(
      form.getByText(
        /^wird 1 Einheit im Einsatz und ETB-Eintrag, \d\d:?\d\d\. Lässt sich nicht zurücknehmen\.$/,
      ),
    ).toBeInTheDocument();
    await userEvent.click(form.getByText('Verbleib'));
    await userEvent.click(form.getByRole('radio', { name: 'Betreuung' }));
    await userEvent.click(eintragen(form));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(meldeEintreffen).toHaveBeenCalledExactlyOnceWith(7, 4, {
      als: 'einheiten',
      einheiten: [{ name: 'Rotkreuz 2/20-1' }],
      abschnitt_id: 11,
    });
    expect(
      await screen.findByText('Eintreffen eingetragen: 1× Betreuungsgruppe'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('wählt bei einer Art ohne Einheitstyp nichts vor, erst die Wahl gibt frei (LLH-2707)', async () => {
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({ art: 'Bootstrupp' })]);
    vi.mocked(meldeEintreffen).mockResolvedValue({ einheit_ids: [] as number[] } as Nachforderung);
    renderSeite(route);
    const form = within(await akte('Eintreffen: 1× Bootstrupp'));
    const als = await form.findByRole('radiogroup', { name: 'Als' });
    for (const r of within(als).getAllByRole('radio'))
      expect(r).toHaveAttribute('aria-checked', 'false');
    expect(eintragen(form)).toHaveAttribute('aria-disabled', 'true');
    expect(eintragen(form)).toHaveAccessibleDescription('Als noch nicht gewählt');
    expect(form.queryByText(/^wird /)).toBeNull();
    await userEvent.click(eintragen(form));
    expect(meldeEintreffen).not.toHaveBeenCalled();
    await userEvent.click(within(als).getByRole('radio', { name: 'Einheiten' }));
    await userEvent.type(einheiten(form), 'Boot 1');
    expect(eintragen(form)).not.toHaveAttribute('aria-disabled');
    await userEvent.click(eintragen(form));
    await waitFor(() =>
      expect(meldeEintreffen).toHaveBeenCalledExactlyOnceWith(7, 4, {
        als: 'einheiten',
        einheiten: [{ name: 'Boot 1' }],
      }),
    );
  });

  it('trägt beim Doppeltipp auf „Eintreffen eintragen“ nichts ein', async () => {
    const stelleUhr = stopSperrUhr();
    vi.mocked(meldeEintreffen).mockResolvedValue({ einheit_ids: [] as number[] } as Nachforderung);
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    fireEvent.click(eintragen(form));
    expect(eintragen(form)).not.toHaveAttribute('aria-busy');
    stelleUhr(UNGEWOEHNLICH_SPERRE_MS);
    fireEvent.click(eintragen(form));
    await waitFor(() => expect(meldeEintreffen).toHaveBeenCalledOnce());
  });

  it('sperrt beim Speichern, sendet nicht doppelt und leert erst nach dem Erfolg', async () => {
    let lehneAb = () => {};
    vi.mocked(meldeEintreffen).mockReturnValueOnce(
      new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'Raum ist geschlossen')))),
    );
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.clear(einheiten(form));
    await userEvent.type(einheiten(form), 'Rotkreuz 9');
    sendeZweimal(einheiten(form));
    await userEvent.click(eintragen(form));
    expect(meldeEintreffen).toHaveBeenCalledTimes(1);
    expect(eintragen(form)).toHaveAttribute('aria-busy', 'true');
    expect(einheiten(form)).toHaveAttribute('readonly');
    expect(form.getByRole('radio', { name: 'Material' })).toHaveAttribute('aria-disabled', 'true');
    act(() => lehneAb());
    expect(await form.findByText('Nicht eingetragen: Raum ist geschlossen')).toBeInTheDocument();
    expect(einheiten(form)).toHaveValue('Rotkreuz 9');
    vi.mocked(meldeEintreffen).mockResolvedValue({ einheit_ids: [] as number[] } as Nachforderung);
    fireEvent.click(eintragen(form));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    await userEvent.click(within(offenes()).getByRole('button', { name: 'Eintreffen eintragen' }));
    expect(einheiten(await oeffne())).toHaveValue('Rotkreuz 2/20-1');
  });

  it('meldet eine Ablehnung nicht mehr, wenn der sofortige zweite Versuch gelingt', async () => {
    vi.mocked(meldeEintreffen).mockRejectedValueOnce(new ApiError(503, 'Dienst nicht erreichbar'));
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    fireEvent.click(eintragen(form));
    expect(await form.findByRole('alert')).toHaveTextContent('Dienst nicht erreichbar');
    expect(fussVon(form)).toHaveTextContent(/^Nicht eingetragenwird 1 Einheit im Einsatz/);
    expect(fussVon(form)).toHaveTextContent(ENDGUELTIG);
    vi.mocked(meldeEintreffen).mockResolvedValue({ einheit_ids: [] as number[] } as Nachforderung);
    fireEvent.click(eintragen(form));
    expect(
      await screen.findByText('Eintreffen eingetragen: 1× Betreuungsgruppe'),
    ).toBeInTheDocument();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('mit Handschuh steht die Folge im Formular, sobald der Fuß sie neben einer Meldung kürzt', async () => {
    localStorage.setItem('lifeline-hub.dichte', 'handschuh');
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    expect(screen.queryByRole('region', { name: 'Was daraus wird' })).toBeNull();
    await userEvent.clear(einheiten(form));
    await userEvent.click(eintragen(form));
    expect(einheiten(form)).toBeInvalid();
    expect(einheiten(form)).toHaveAttribute('data-grund-im-fuss');
    expect(fussVon(form)).toHaveTextContent(ENDGUELTIG);
    expect(fussVon(form)).not.toHaveTextContent('ETB-Eintrag');
    expect(form.getByRole('region', { name: 'Was daraus wird' })).toHaveTextContent(
      /wird 0 Einheiten im Einsatz und ETB-Eintrag, \d\d:?\d\d\./,
    );
  });

  // Vorbelegt und unverändert hat noch kein Feld eine Eingabe gemeldet.
  it('sendet auch unverändert nur einmal, wenn jemand schließt und wieder öffnet', async () => {
    vi.mocked(meldeEintreffen).mockReturnValue(new Promise(() => undefined));
    renderSeite(route);
    let form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.click(eintragen(form));
    fireEvent.keyDown(einheiten(form), { key: 'Escape' });
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht'));
    await userEvent.click(within(offenes()).getByRole('button', { name: 'Eintreffen eintragen' }));
    form = await oeffne();
    expect(eintragen(form)).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(eintragen(form));
    fireEvent.keyDown(einheiten(form), { key: 'Enter', ctrlKey: true });
    expect(meldeEintreffen).toHaveBeenCalledTimes(1);
  });

  it('behält das Getippte über eine andere Seite, und nach einer Ablehnung dort auch den Grund', async () => {
    let lehneAb = () => {};
    vi.mocked(meldeEintreffen).mockReturnValueOnce(
      new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'beendet')))),
    );
    renderSeite(route);
    let form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.clear(einheiten(form));
    await userEvent.type(einheiten(form), 'Rotkreuz 9');
    await userEvent.click(screen.getByRole('button', { name: 'Andere Seite' }));
    act(() => geh(`/einsaetze/7/${route}`));
    form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 9'));
    await userEvent.click(eintragen(form));
    await userEvent.click(screen.getByRole('button', { name: 'Andere Seite' }));
    act(() => lehneAb());
    await userEvent.click(await screen.findByRole('button', { name: /^Öffnen/ }));
    form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 9'));
    expect(form.getByRole('alert')).toHaveTextContent('Nicht eingetragen: beendet');
  });

  it('auch nicht, wenn jemand die Seite verlässt und zurückkommt; danach geht es wieder', async () => {
    let lehneAb = () => {};
    vi.mocked(meldeEintreffen).mockReturnValueOnce(
      new Promise((_, ab) => (lehneAb = () => ab(new ApiError(422, 'beendet')))),
    );
    renderSeite(route);
    let form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.click(eintragen(form));
    await userEvent.click(screen.getByRole('button', { name: 'Andere Seite' }));
    act(() => geh(`/einsaetze/7/${route}`));
    form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    expect(eintragen(form)).toHaveAccessibleDescription('Wird gespeichert');
    fireEvent.click(eintragen(form));
    fireEvent.keyDown(einheiten(form), { key: 'Enter', ctrlKey: true });
    expect(meldeEintreffen).toHaveBeenCalledTimes(1);
    act(() => lehneAb());
    await waitFor(() => expect(eintragen(form)).not.toHaveAttribute('aria-disabled'));
  });

  it('behält das Getippte, wenn die Nachforderungen nicht mehr laden, und geht danach weiter', async () => {
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.clear(einheiten(form));
    await userEvent.type(einheiten(form), 'Rotkreuz 9');
    vi.mocked(meldeEintreffen).mockRejectedValueOnce(new ApiError(500, 'Datenbank gesperrt'));
    const liste = vi.mocked(listeNachforderungen).getMockImplementation()!;
    // Eine Ablehnung: Nach einem Serverfehler (500) bliebe die alte Liste stehen (LLH-2673).
    vi.mocked(listeNachforderungen).mockRejectedValue(new ApiError(404, 'weg'));
    await userEvent.click(eintragen(form));
    await waitFor(() =>
      expect(eintragen(form)).toHaveAccessibleDescription('Nachforderungen: nicht geladen'),
    );
    expect(einheiten(form)).toHaveValue('Rotkreuz 9');
    expect(form.getByText('Nicht eingetragen: Datenbank gesperrt')).toBeInTheDocument();
    fireEvent.keyDown(einheiten(form), { key: 'Enter', ctrlKey: true });
    expect(meldeEintreffen).toHaveBeenCalledTimes(1);

    vi.mocked(listeNachforderungen).mockImplementation(liste);
    await userEvent.click(screen.getByRole('button', { name: 'Noch einmal laden' }));
    await waitFor(() => expect(eintragen(form)).not.toHaveAttribute('aria-disabled'));
    expect(einheiten(form)).toHaveValue('Rotkreuz 9');
  });

  it('behält das Getippte, wenn jemand anders das Eintreffen einträgt, und nennt den Grund', async () => {
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.type(einheiten(form), ' neu');
    act(() =>
      client.setQueryData(einsatzKeys.nachforderungen(7), [
        nachforderung({ status: 'eingetroffen' }),
      ]),
    );
    await waitFor(() => expect(eintragen(form)).toHaveAccessibleDescription('schon eingetragen'));
    expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1 neu');
    fireEvent.keyDown(einheiten(form), { key: 'Enter', ctrlKey: true });
    expect(meldeEintreffen).not.toHaveBeenCalled();
  });

  it('hält zu viele Einheiten an', async () => {
    renderSeite(route);
    const form = await oeffne();
    await waitFor(() => expect(einheiten(form)).toHaveValue('Rotkreuz 2/20-1'));
    await userEvent.type(einheiten(form), '{Enter}Rotkreuz 9');
    await userEvent.click(eintragen(form));
    expect(einheiten(form)).toHaveAccessibleDescription(/Höchstens eine weitere Einheit/);
    expect(meldeEintreffen).not.toHaveBeenCalled();
  });

  it('ist ohne Netz gesperrt, mit Grund an jeder Taste', async () => {
    renderSeite(route);
    const form = await oeffne();
    act(() => setzeOnline(false));
    const tasten = screen.getAllByRole('button', { name: 'Eintreffen eintragen' });
    expect(tasten).toHaveLength(3);
    for (const taste of tasten) {
      expect(taste).toHaveAttribute('aria-disabled', 'true');
      expect(taste).toHaveAccessibleDescription('Ohne Verbindung nicht änderbar');
    }
    await userEvent.type(einheiten(form), '{Control>}{Enter}{/Control}');
    expect(meldeEintreffen).not.toHaveBeenCalled();
  });

  it('sagt, wenn das Eintreffen schon eingetragen ist', async () => {
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({ status: 'eingetroffen' })]);
    renderSeite(route);
    expect(
      await (await oeffne()).findByText('Das Eintreffen ist schon eingetragen.'),
    ).toBeInTheDocument();
  });
});

describe('Fragen und Suche', () => {
  const frage = (text: string | RegExp) => screen.findByRole('button', { name: text });
  const suche = () => screen.getByRole('textbox', { name: 'Suche' });

  it('ein Druck dämpft die anderen, ein zweiter nicht mehr; beides steht in der Adresse', async () => {
    renderSeite();
    await userEvent.click(await frage('ohne Auftrag 3'));
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?frage=ohne_auftrag');
    expect(kopf()).toHaveTextContent('Zeigt 3 von 3');
    await userEvent.click(await frage('ohne Auftrag 3'));
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht');
    expect(kopf()).not.toHaveTextContent('Zeigt');
  });

  it('sperrt „ohne Auftrag“ ohne Leserecht an Aufträgen', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ auftraege: { zugriff: false } }),
    );
    renderSeite();
    await waitFor(async () =>
      expect(await frage('ohne Auftrag')).toHaveAccessibleDescription('keine Freigabe'),
    );
  });

  it('sagt ohne Leserecht an Fahrzeugen und Personal weder „frei 0“ noch „Ausfall 0“ und dämpft nichts', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ fahrzeuge: { zugriff: false }, personal: { zugriff: false } }),
    );
    renderSeite('kraefteuebersicht?frage=frei');
    for (const text of ['frei', 'Ausfall'])
      await waitFor(async () =>
        expect(await frage(text)).toHaveAccessibleDescription('Fahrzeuge: keine Freigabe'),
      );
    expect(document.querySelector('[data-gedaempft]')).toBeNull();
    expect(kopf()).not.toHaveTextContent('Zeigt');
  });

  // Zwei Fahrzeuge einer Einheit und drei erwartete Gruppen sind je eine Zeile und ein Block.
  it('zählt in der Frage, unter „Offen“ und in „Zeigt“ dasselbe', async () => {
    const aus = (id: number, einheit_id: number | null) =>
      ({
        id,
        funkrufname: `RK 85-${id}`,
        einheit_id,
        status_kategorie: 'nicht_verfuegbar',
      }) as EinsatzFahrzeug;
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([aus(1, 2), aus(2, 2), aus(3, null)]);
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({ anzahl: 3 })]);
    renderSeite();
    await userEvent.click(await frage('Ausfall 2'));
    expect(kopf()).toHaveTextContent('Zeigt 2 von 4');
    expect(offeneZeilen().filter((z) => z!.startsWith('Ausfall'))).toEqual([
      expect.stringContaining('Betreuungsgruppe: 2 Fahrzeuge ausgefallen (85-1, 85-2)'),
      expect.stringContaining('Nicht eingeteilt: 85-3 nicht einsatzbereit'),
    ]);
    await userEvent.click(await frage('erwartet 1'));
    expect(kopf()).toHaveTextContent('Zeigt 1 von 1');
    expect(offeneZeilen().filter((z) => z!.startsWith('erwartet'))).toEqual([
      expect.stringContaining('3× Betreuungsgruppe'),
    ]);
  });

  it('gilt auch aus dem alten Link', async () => {
    renderSeite('kraefteuebersicht?ohne_auftrag=1');
    expect(await screen.findByText('Zeigt 3 von 3')).toBeInTheDocument();
  });

  it('die Suche rahmt, was passt, nennt dort den Namen und blendet nichts aus', async () => {
    renderSeite();
    await name('San-Zug');
    expect(document.body).not.toHaveTextContent('Person 2');
    await userEvent.type(suche(), 'person');
    expect(await zeilenVon('San-Zug')).toHaveAttribute('data-gefunden', 'aktuell');
    expect(await zeilenVon('San-Zug')).toHaveTextContent('Person 1; Person 2');
    expect(await zeilenVon('Betreuungsgruppe')).toHaveAttribute('data-gefunden', '');
    expect(await zeilenVon('Logistiktrupp')).not.toHaveAttribute('data-gefunden');
    expect(screen.getByText('1 von 2')).toBeInTheDocument();
    await userEvent.type(suche(), '{ArrowDown}');
    expect(screen.getByText('2 von 2')).toBeInTheDocument();
    expect(await zeilenVon('Betreuungsgruppe')).toHaveAttribute('data-gefunden', 'aktuell');
    await userEvent.type(suche(), '{ArrowDown}');
    expect(screen.getByText('1 von 2')).toBeInTheDocument();
    await userEvent.type(suche(), '{ArrowUp}');
    expect(screen.getByText('2 von 2')).toBeInTheDocument();
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht');
  });

  it('Enter in der Suche öffnet den gezeigten Treffer', async () => {
    renderSeite();
    await name('San-Zug');
    await userEvent.type(suche(), 'person{ArrowDown}');
    expect(screen.getByText('2 von 2')).toBeInTheDocument();
    await userEvent.type(suche(), '{Enter}');
    expect(await akte('Betreuungsgruppe')).toBeVisible();
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?einheit=2');
  });

  it('Enter auf einem Erwarteten öffnet sein Eintreffen', async () => {
    vi.mocked(listeNachforderungen).mockResolvedValue([nachforderung({ anzahl: 3 })]);
    renderSeite();
    await name('San-Zug');
    await userEvent.type(suche(), 'Betreuungsgruppe');
    // Das Erwartete steht vor den Abschnitten.
    await waitFor(() => expect(screen.getByText('1 von 2')).toBeInTheDocument());
    await userEvent.type(suche(), '{Enter}');
    await waitFor(() => expect(adresse()).toMatch(/\?eintreffen=\d+$/));
  });

  it('sagt, wenn nichts passt', async () => {
    renderSeite();
    await name('San-Zug');
    await userEvent.type(suche(), 'Hubschrauber');
    expect(screen.getByText('kein Treffer')).toBeInTheDocument();
  });
});

describe('Wege der Seite', () => {
  it('„Einheit bilden“ öffnet das Formular daneben; „Mehr“ nennt, was sonst geht', async () => {
    renderSeite();
    await name('San-Zug');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Kräfte');
    await userEvent.click(screen.getByRole('button', { name: 'Einheit bilden' }));
    expect(await screen.findByRole('complementary', { name: 'Einheit bilden' })).toBeVisible();
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?bilden=neu');
    for (const text of [
      'Personal holen',
      'Drucken oder als PDF',
      'In Lagebericht übernehmen',
      'Personen',
      'Verlauf',
    ])
      expect(screen.getByRole('button', { name: text })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Personen' }));
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen');
  });

  it('sperrt ohne Netz mit Grund, was schriebe; Drucken und die Ansichten bleiben', async () => {
    renderSeite();
    await name('San-Zug');
    const taste = (text: string) => screen.getByRole('button', { name: text });
    await waitFor(() => expect(taste('In Lagebericht übernehmen')).not.toHaveAttribute('title'));
    act(() => setzeOnline(false));
    for (const text of ['Personal holen', 'In Lagebericht übernehmen'])
      expect(taste(text)).toHaveAttribute('title', 'Ohne Verbindung nicht änderbar');
    for (const text of ['Drucken oder als PDF', 'Personen', 'Verlauf'])
      expect(taste(text)).not.toHaveAttribute('title');
  });

  it('sperrt den Lagebericht mit Grund, bis alle Listen da sind', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ material: { zugriff: false } }),
    );
    renderSeite();
    await name('San-Zug');
    expect(screen.getByRole('button', { name: 'In Lagebericht übernehmen' })).toHaveAttribute(
      'title',
      'Modul Material gesperrt',
    );
  });

  const uebernehmen = async () => {
    const taste = screen.getByRole('button', { name: 'In Lagebericht übernehmen' });
    await waitFor(() => expect(taste).not.toHaveAttribute('title'));
    await userEvent.click(taste);
  };

  it('schreibt die Kräfte samt Entlassenen in einen neuen Lagebericht und öffnet ihn', async () => {
    vi.mocked(legeLageberichtAn).mockClear();
    vi.mocked(listEntlassenesPersonal).mockResolvedValue([
      {
        ...person(9, null),
        name: 'Kim Beispiel',
        beendet_at: '2026-01-01 12:00:00',
        beendet_als: 'entlassen',
      },
    ]);
    renderSeite();
    await screen.findByText(/^Entlassen/);
    await uebernehmen();
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/lageberichte/99'));
    expect(legeLageberichtAn).toHaveBeenCalledExactlyOnceWith(7, {
      vorlage: 'freitext',
      titel: expect.stringMatching(/^Kräfteübersicht /),
      abschnitte: [{ schluessel: 'text', text: expect.stringContaining('San-Zug') }],
    });
    const { abschnitte } = vi.mocked(legeLageberichtAn).mock.calls[0][1];
    expect(abschnitte![0].text).toContain('Kim Beispiel');
  });

  it('sagt an der Seite, warum die Übernahme scheiterte, und versucht es noch einmal', async () => {
    vi.mocked(legeLageberichtAn).mockRejectedValueOnce(
      new ApiError(422, 'Einsatz ist abgeschlossen'),
    );
    renderSeite();
    await name('San-Zug');
    await uebernehmen();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nicht in den Lagebericht übernommen: Einsatz ist abgeschlossen',
    );
    expect(adresse()).toBe('/einsaetze/7/kraefteuebersicht');
    await userEvent.click(screen.getByRole('button', { name: 'Noch einmal' }));
    await waitFor(() => expect(adresse()).toBe('/einsaetze/7/lageberichte/99'));
  });

  it('zeigt darunter, wer entlassen und was aufgelöst ist', async () => {
    vi.mocked(listEntlassenesPersonal).mockResolvedValue([
      { ...person(9, null), name: 'Kim Beispiel', beendet_at: '2026-01-01 12:00:00' },
    ]);
    vi.mocked(listEntlasseneFahrzeuge).mockResolvedValue([
      { id: 30, funkrufname: 'RK 11-1', beendet_at: '2026-01-01 12:00:00' } as EinsatzFahrzeug,
    ]);
    vi.mocked(listAufgeloesteEinheiten).mockResolvedValue([einheit(8, 'Vorauskommando', null)]);
    renderSeite();
    const klappe = (await screen.findByText(/^Entlassen/)).closest('details')!;
    await waitFor(() => expect(klappe).toHaveTextContent('Entlassen 2'));
    expect(klappe).toHaveTextContent('Kim Beispiel');
    expect((await screen.findByText(/^Aufgelöst/)).closest('details')).toHaveTextContent(
      'Vorauskommando',
    );
    expect(screen.queryByText(/^Aus dem Einsatz genommen/)).toBeNull();
  });

  it('quittiert das Entlassen von der alten Seite und nimmt es zurück', async () => {
    vi.mocked(nimmEinheitEntlassungZurueck).mockResolvedValue({ ausgelassen: [] } as never);
    renderSeite();
    await name('San-Zug');
    await userEvent.click(screen.getByRole('button', { name: 'Zurück nach dem Entlassen' }));
    expect(await screen.findByText('Rettungsstaffel entlassen')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Zurücknehmen/ }));
    expect(nimmEinheitEntlassungZurueck).toHaveBeenCalledWith(7, 6);
  });
});

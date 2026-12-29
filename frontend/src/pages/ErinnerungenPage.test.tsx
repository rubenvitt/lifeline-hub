import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { Fragment } from 'react';
import { HandyRahmen } from '../test/HandyRahmen';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router';
import { App as AntApp } from 'antd';
import ErinnerungenPage from './ErinnerungenPage';
import {
  erledigeErinnerung,
  ladeErinnerungKennzahlen,
  legeErinnerungAn,
  listeAbgeschlosseneErinnerungen,
  listeOffeneErinnerungen,
  oeffneErinnerung,
  quittiereErinnerung,
} from '../api/erinnerungen';
import { ApiError } from '../api/client';
import type { Erinnerung } from '../api/types';
import { erinnerungenPfad } from '../routing/deeplinks';
import { einsatzKeys } from '../api/queryKeys';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeOffeneMeldungen } from '../api/meldungen';
import { listeOffeneAuftraege } from '../api/auftraege';
import { setzeOnline } from '../test/utils';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../offline/queue';
import { rechteFuer } from '../test/rechte';

vi.mock('../live/useEinsatzLiveStream', () => ({ useEinsatzLiveStream: () => {} }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ benutzer: { id: 1 } }) }));
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn().mockResolvedValue({
    id: 1,
    bezeichnung: 'Hochwasser',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    // Erst beim Zugriff: `vi.mock`/`vi.hoisted` laufen vor den Importen.
    get meine_rechte() {
      return rechteFuer('einsatzleitung');
    },
  }),
  ladeModulFreigaben: vi.fn(),
}));
// Nur `?nur=faellig` lädt die offenen Bezüge (LLH-2428); sonst bleiben beide unberührt.
vi.mock('../api/meldungen', () => ({ listeOffeneMeldungen: vi.fn() }));
vi.mock('../api/auftraege', () => ({ listeOffeneAuftraege: vi.fn() }));
vi.mock('../api/erinnerungen', () => {
  const basis = {
    einsatz_id: 1,
    beschreibung: null,
    intervall_minuten: 30,
    empfaenger_funktion: null,
    bezug_typ: null,
    bezug_id: null,
    quelle: 'manuell',
    erstellt_von_id: 1,
    erstellt_at: '2026-06-11 09:00:00',
    quittiert_at: null,
    quittiert_von_id: null,
    vollzug_status: 'offen',
    vollzogen_at: null,
    vollzogen_von_id: null,
  };
  const offen = {
    ...basis,
    id: 7,
    titel: 'Lagemeldung',
    faellig_at: '2026-06-11 10:00:00',
    status: 'offen',
    erledigt_at: null,
    ist_faellig: true,
  };
  const erledigt = {
    ...basis,
    id: 8,
    titel: 'Ablöse erledigt',
    faellig_at: '2026-06-10 10:00:00',
    status: 'erledigt',
    erledigt_at: '2026-06-10 11:00:00',
    ist_faellig: false,
  };
  const quittiert = {
    ...basis,
    id: 9,
    titel: 'Zur Kenntnis',
    faellig_at: '2026-06-10 12:00:00',
    status: 'quittiert',
    erledigt_at: null,
    quittiert_at: '2026-06-10 12:30:00',
    ist_faellig: false,
  };
  return {
    ERINNERUNGEN_SEITE: 100,
    erinnerungCursor: (e: typeof quittiert) => ({
      zeit: e.erledigt_at ?? e.quittiert_at ?? e.erstellt_at,
      id: e.id,
    }),
    // Getrennte Abrufe (LFH-940): offene per Vorgabe, abgeschlossene in Server-Ordnung.
    listeOffeneErinnerungen: vi.fn().mockResolvedValue([offen]),
    listeAbgeschlosseneErinnerungen: vi.fn().mockResolvedValue([quittiert, erledigt]),
    ladeErinnerungKennzahlen: vi.fn().mockResolvedValue({ offen: 1, abgeschlossen: 2 }),
    legeErinnerungAn: vi.fn(),
    erledigeErinnerung: vi.fn(),
    quittiereErinnerung: vi.fn(),
    // Rückweg der beiden Abschluss-Aktionen. Fehlte der Eintrag, wäre der Import zur Laufzeit
    // `undefined`, und der Bruch fiele erst beim Klick auf „Rückgängig" auf.
    oeffneErinnerung: vi.fn(),
  };
});

/** Wechselt in einen anderen Einsatz, ohne die Seite neu einzuhängen (Route ohne `key`). */
function ZuEinsatz2() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/einsaetze/2/erinnerungen')}>
      Zu Einsatz 2
    </button>
  );
}

/** Zeigt die aktuelle Adresse, damit ein Test das Räumen des Parameters sieht. */
function Ort() {
  const ort = useLocation();
  return <div data-testid="ort">{ort.pathname + ort.search}</div>;
}

function renderPage(
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  start = '/einsaetze/1/erinnerungen',
  isHandyRahmen = false,
) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  return render(
    <QueryClientProvider client={qc}>
      <AntApp>
        <MemoryRouter initialEntries={[start]}>
          <ZuEinsatz2 />
          <Ort />
          <Routes>
            <Route
              path="/einsaetze/:id/erinnerungen"
              element={
                <Rahmen>
                  <ErinnerungenPage />
                </Rahmen>
              }
            />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>,
  );
}

describe('ErinnerungenPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('zeigt standardmäßig die offenen Erinnerungen, abgeschlossene erst nach Umschalten', async () => {
    renderPage();
    // Offen-Ansicht (Default): nur die offene Erinnerung.
    await waitFor(() => expect(screen.getByText('Lagemeldung')).toBeInTheDocument());
    expect(screen.queryByText('Ablöse erledigt')).not.toBeInTheDocument();
    expect(screen.queryByText('Zur Kenntnis')).not.toBeInTheDocument();

    // Segmented zeigt die Counts: 1 offen, 2 abgeschlossen (erledigt + quittiert).
    expect(screen.getByText('Offen (1)')).toBeInTheDocument();
    expect(screen.getByText('Abgeschlossen (2)')).toBeInTheDocument();

    // Die abgeschlossenen kommen erst mit ihrer Ansicht (LFH-940).
    expect(listeAbgeschlosseneErinnerungen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Abgeschlossen (2)'));
    expect(await screen.findByText('Ablöse erledigt')).toBeInTheDocument();
    expect(screen.getByText('Zur Kenntnis')).toBeInTheDocument();
    expect(screen.queryByText('Lagemeldung')).not.toBeInTheDocument();
    expect(listeOffeneErinnerungen).toHaveBeenCalledWith(1);
    // Eine kurze Seite ist die letzte: kein Nachladen.
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).not.toBeInTheDocument();
  });

  it('stellt die fällige Erinnerung unter „Fällig“, nie unter „Überfällig“ (LLH-1911)', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('Lagemeldung')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Fällig (1)' })).toBeInTheDocument();
    expect(screen.queryByText(/Überfällig/)).not.toBeInTheDocument();
  });

  it('stellt eine Erinnerung, deren Zeit seit dem Abruf verstrichen ist, unter „Fällig“ (LLH-2491)', async () => {
    // Ein Stand von der Platte ohne Netz: der Server sagte beim Abruf noch „nicht fällig“.
    const vorEinerMinute = new Date(Date.now() - 60_000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    const [offen] = await listeOffeneErinnerungen(1);
    vi.mocked(listeOffeneErinnerungen).mockResolvedValueOnce([
      { ...offen, faellig_at: vorEinerMinute, ist_faellig: false },
    ]);
    renderPage();
    await waitFor(() => expect(screen.getByText('Lagemeldung')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Fällig (1)' })).toBeInTheDocument();
  });

  it('lädt ältere abgeschlossene mit dem Cursor der letzten Zeile nach (LFH-940)', async () => {
    const seite = (von: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: 1000 - von - i,
        einsatz_id: 1,
        titel: `Alt ${von + i}`,
        status: 'erledigt',
        faellig_at: '2026-06-10 10:00:00',
        erledigt_at: `2026-06-10 ${String(23 - Math.floor((von + i) / 60)).padStart(2, '0')}:${String(59 - ((von + i) % 60)).padStart(2, '0')}:00`,
        erstellt_at: '2026-06-10 09:00:00',
        quittiert_at: null,
        ist_faellig: false,
      })) as unknown as Erinnerung[];
    vi.mocked(listeAbgeschlosseneErinnerungen)
      .mockResolvedValueOnce(seite(0, 100))
      .mockResolvedValueOnce(seite(100, 3));
    vi.mocked(ladeErinnerungKennzahlen).mockResolvedValueOnce({ offen: 1, abgeschlossen: 103 });
    renderPage();
    await screen.findByText('Lagemeldung');
    fireEvent.click(await screen.findByText('Abgeschlossen (103)'));
    expect(await screen.findByText('Alt 0')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Ältere laden' }));
    expect(await screen.findByText('Alt 102')).toBeInTheDocument();
    const letzte = seite(99, 1)[0];
    expect(listeAbgeschlosseneErinnerungen).toHaveBeenLastCalledWith(1, {
      zeit: letzte.erledigt_at,
      id: letzte.id,
    });
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).not.toBeInTheDocument();
  });

  it('hält höchstens fünf Seiten und führt über „Zu den neuesten springen“ zurück (LLH-1687)', async () => {
    const seite = (von: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: 1000 - von - i,
        einsatz_id: 1,
        titel: `Alt ${von + i}`,
        status: 'erledigt',
        faellig_at: '2026-06-10 10:00:00',
        erledigt_at: `2026-06-10 ${String(23 - Math.floor((von + i) / 60)).padStart(2, '0')}:${String(59 - ((von + i) % 60)).padStart(2, '0')}:00`,
        erstellt_at: '2026-06-10 09:00:00',
        quittiert_at: null,
        ist_faellig: false,
      })) as unknown as Erinnerung[];
    // Die Vorgaben der Mocks gelten für die übrigen Tests der Datei (`clearAllMocks` setzt
    // Implementierungen nicht zurück): am Ende wiederherstellen.
    const listeVorher = vi.mocked(listeAbgeschlosseneErinnerungen).getMockImplementation();
    const zahlenVorher = vi.mocked(ladeErinnerungKennzahlen).getMockImplementation();
    onTestFinished(() => {
      vi.mocked(listeAbgeschlosseneErinnerungen).mockImplementation(listeVorher!);
      vi.mocked(ladeErinnerungKennzahlen).mockImplementation(zahlenVorher!);
    });
    // Seite n beginnt bei 100·n; der Kopf (ohne Cursor) ist Seite 0.
    vi.mocked(listeAbgeschlosseneErinnerungen).mockImplementation(async (_e, cursor) => {
      if (!cursor) return seite(0, 100);
      return seite(1000 - cursor.id + 1, 100);
    });
    vi.mocked(ladeErinnerungKennzahlen).mockResolvedValue({ offen: 1, abgeschlossen: 1000 });
    renderPage();
    await screen.findByText('Lagemeldung');
    fireEvent.click(await screen.findByText('Abgeschlossen (1000)'));
    expect(await screen.findByText('Alt 0')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Zu den neuesten springen' }),
    ).not.toBeInTheDocument();

    for (let n = 1; n <= 5; n++) {
      fireEvent.click(await screen.findByRole('button', { name: 'Ältere laden' }));
      expect(await screen.findByText(`Alt ${n * 100}`)).toBeInTheDocument();
    }
    // Die sechste Seite schob die neueste aus dem Fenster; ohne Kopf nennt die Zeile keine
    // Gesamtzahl, die Fensterlänge wäre keine Position.
    expect(screen.queryByText('Alt 0')).not.toBeInTheDocument();
    expect(screen.getByText('500 geladen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ältere laden' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zu den neuesten springen' }));
    expect(await screen.findByText('Alt 0')).toBeInTheDocument();
    expect(screen.queryByText('Alt 500')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Zu den neuesten springen' }),
    ).not.toBeInTheDocument();
  }, 60_000);

  /** Beide Abschluss-Aktionen schalten mit dem ersten Klick; der Rückweg steht im Toast. */
  it('erledigt mit einem Klick und nimmt es über den Rückgängig-Knopf zurück', async () => {
    vi.mocked(erledigeErinnerung).mockResolvedValue(
      {} as Awaited<ReturnType<typeof erledigeErinnerung>>,
    );
    renderPage();
    await waitFor(() => expect(screen.getByText('Lagemeldung')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    // Online ohne Erfassungszeit, mit dem Benutzer der Warteschlange (LLH-2495).
    await waitFor(() =>
      expect(erledigeErinnerung).toHaveBeenCalledWith(1, 7, null, { offlineQueueBenutzerId: 1 }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(oeffneErinnerung).toHaveBeenCalledWith(1, 7));
  });

  it('erübrigt mit einem Klick und bietet denselben Rückweg an', async () => {
    vi.mocked(quittiereErinnerung).mockResolvedValue(
      {} as Awaited<ReturnType<typeof quittiereErinnerung>>,
    );
    renderPage();
    await waitFor(() => expect(screen.getByText('Lagemeldung')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Erübrigt (zur Kenntnis)' }));
    await waitFor(() =>
      expect(quittiereErinnerung).toHaveBeenCalledWith(1, 7, null, { offlineQueueBenutzerId: 1 }),
    );
    // Der Toast sagt, was geschah, im Wortlaut der Erinnerung (LFH-959).
    expect(await screen.findByText('Erinnerung erübrigt')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(oeffneErinnerung).toHaveBeenCalledWith(1, 7));
  });
});

/**
 * Erledigt und Erübrigt ohne Netz (LLH-2495, ADR-0166): vorgemerkt bleibt die Karte unter „Offen“,
 * trägt den vorgemerkten Abschluss, und ihre Knöpfe sind gesperrt. Kein Rückgängig: es gibt noch
 * nichts, was der Server zurücknehmen könnte.
 */
describe('ErinnerungenPage · Erledigt/Erübrigt ohne Netz (LLH-2495)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await queueLeerenFuerTests();
    // Die Vormerkung sperrt die Karte: sie darf nicht in die nächsten Tests wandern.
    onTestFinished(async () => {
      setzeOnline(true);
      await queueLeerenFuerTests();
    });
  });

  it.each([
    ['Erledigt (durchgeführt)', 'erledigt', 'Erledigt vorgemerkt', 'Erinnerung erledigt'],
    ['Erübrigt (zur Kenntnis)', 'quittiert', 'Erübrigt vorgemerkt', 'Erinnerung erübrigt'],
  ] as const)('%s ohne Netz merkt vor', async (knopf, ziel, marke, was) => {
    renderPage();
    const titel = await screen.findByText('Lagemeldung');
    setzeOnline(false);
    fireEvent.click(screen.getByRole('button', { name: knopf }));

    expect(await screen.findByText(`Offline vorgemerkt: ${was}`)).toBeInTheDocument();
    const karte = titel.closest('[data-erinnerung-id="7"]') as HTMLElement;
    expect(await within(karte).findByText(marke)).toBeInTheDocument();
    expect(within(karte).getByRole('button', { name: 'Erledigt (durchgeführt)' })).toBeDisabled();
    expect(within(karte).getByRole('button', { name: 'Erübrigt (zur Kenntnis)' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Rückgängig' })).not.toBeInTheDocument();
    expect(erledigeErinnerung).not.toHaveBeenCalled();
    expect(quittiereErinnerung).not.toHaveBeenCalled();
    const [zeile] = await schreibaktionenLaden(1, 1);
    expect(zeile.aktion).toMatchObject({
      art: 'erinnerung_abschluss',
      erinnerung_id: 7,
      bezeichnung: 'Lagemeldung',
      daten: { ziel },
    });
  });
});

/**
 * Ablehnungen am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): Anlegen im Paneel,
 * Erledigt/Erübrigt an der Karte, Rückgängig im Seitenhinweis; kein Fehler-Toast.
 */
describe('ErinnerungenPage · Ablehnung am Ort (LFH-1077)', () => {
  beforeEach(() => vi.clearAllMocks());

  const karte = (titel: string) =>
    screen.getByText(titel).closest('[data-lfh="komm-karte"]') as HTMLElement;
  const seitenHinweis = () =>
    waitFor(() => {
      const h = document.querySelector<HTMLElement>('[data-lfh="seiten-beschreibung"]');
      expect(h).not.toBeNull();
      return h as HTMLElement;
    });
  const paneel = () => within(screen.getByRole('region', { name: 'Neue Erinnerung' }));

  async function legeAn() {
    await userEvent.click(screen.getByRole('button', { name: 'Erinnerung anlegen' }));
    await userEvent.type(paneel().getByLabelText('Titel'), 'Funkcheck');
    await userEvent.click(paneel().getByRole('button', { name: 'Erfassen' }));
  }

  it('Anlegen: der Grund steht im Paneel, die Eingabe bleibt, kein Toast', async () => {
    vi.mocked(legeErinnerungAn).mockRejectedValueOnce(new ApiError(422, 'Fälligkeit liegt zurück'));
    renderPage();
    await screen.findByText('Lagemeldung');
    await legeAn();

    const grund = await paneel().findByRole('alert');
    expect(grund).toHaveTextContent('Erinnerung nicht angelegt');
    expect(grund).toHaveTextContent('Fälligkeit liegt zurück');
    expect(paneel().getByLabelText('Titel')).toHaveValue('Funkcheck');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Anlegen: das nächste Absenden räumt den Grund', async () => {
    vi.mocked(legeErinnerungAn)
      .mockRejectedValueOnce(new ApiError(422, 'Fälligkeit liegt zurück'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Lagemeldung');
    await legeAn();
    await paneel().findByText('Fälligkeit liegt zurück');

    await userEvent.click(paneel().getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(legeErinnerungAn).toHaveBeenCalledTimes(2));
    expect(paneel().queryByText('Fälligkeit liegt zurück')).toBeNull();
    // Solange die Antwort aussteht, bleibt das Paneel offen.
    expect(paneel().getByRole('button', { name: 'Formular schließen' })).toBeDisabled();
  });

  it('Anlegen: Zuklappen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    vi.mocked(legeErinnerungAn).mockRejectedValueOnce(new ApiError(422, 'Fälligkeit liegt zurück'));
    renderPage();
    await screen.findByText('Lagemeldung');
    await legeAn();
    await paneel().findByText('Fälligkeit liegt zurück');

    await userEvent.click(paneel().getByRole('button', { name: 'Formular schließen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Erinnerung anlegen' }));
    expect(paneel().queryByRole('alert')).toBeNull();
  });

  it('Erledigt: der Grund steht an genau dieser Karte, kein Toast', async () => {
    vi.mocked(erledigeErinnerung).mockRejectedValueOnce(new ApiError(409, 'Bereits erledigt'));
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );

    expect(await within(karte('Lagemeldung')).findByText('Bereits erledigt')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  /** `useMutation` verfolgt nur den letzten Aufruf; der Grund kommt aus den Callbacks. */
  it('Erledigt: zwei Karten nebenläufig, die Ablehnung steht an ihrer Karte', async () => {
    const zweite = {
      id: 10,
      einsatz_id: 1,
      titel: 'Funkcheck',
      beschreibung: null,
      faellig_at: '2026-06-11 11:00:00',
      status: 'offen',
      ist_faellig: false,
      quelle: 'manuell',
      vollzug_status: 'offen',
    } as unknown as Erinnerung;
    const [erste] = await listeOffeneErinnerungen(1);
    vi.mocked(listeOffeneErinnerungen).mockResolvedValueOnce([erste, zweite]);
    let lehneAb: (e: Error) => void = () => {};
    vi.mocked(erledigeErinnerung).mockImplementation((_e, eid) =>
      eid === 7
        ? new Promise((_r, reject) => (lehneAb = reject))
        : Promise.resolve({} as Awaited<ReturnType<typeof erledigeErinnerung>>),
    );
    renderPage();
    await screen.findByText('Funkcheck');
    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );
    await userEvent.click(
      within(karte('Funkcheck')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );
    await waitFor(() => expect(erledigeErinnerung).toHaveBeenCalledTimes(2));
    await act(async () => lehneAb(new ApiError(409, 'Bereits erledigt')));

    expect(await within(karte('Lagemeldung')).findByText('Bereits erledigt')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(1);
    // Die zweite Karte hat Erfolg und damit ihren Rückgängig-Toast; ein Fehler-Toast fehlt.
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
    vi.mocked(erledigeErinnerung).mockReset();
  });

  /**
   * LLH-1874: Erledigt und Erübrigt gibt es nur an einer offenen Erinnerung. Hat das System sie
   * inzwischen geschlossen (Auto-Frist), lehnt der Server mit 422 ab; die Seite lädt dann neu,
   * statt die veraltete Karte stehen zu lassen.
   */
  it('Erledigt auf einer inzwischen geschlossenen Erinnerung lädt die Liste neu', async () => {
    const [offen] = await listeOffeneErinnerungen(1);
    let geschlossen = false;
    vi.mocked(listeOffeneErinnerungen).mockImplementation(async () => (geschlossen ? [] : [offen]));
    onTestFinished(() => {
      vi.mocked(listeOffeneErinnerungen).mockReset();
      vi.mocked(listeOffeneErinnerungen).mockResolvedValue([offen]);
    });
    vi.mocked(erledigeErinnerung).mockImplementationOnce(async () => {
      geschlossen = true;
      throw new ApiError(422, 'Die Erinnerung ist nicht mehr offen');
    });
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );

    await waitFor(() => expect(screen.queryByText('Lagemeldung')).toBeNull());
  });

  it('Erübrigt nach abgelehntem Erledigt räumt den Grund an der Karte', async () => {
    vi.mocked(erledigeErinnerung).mockRejectedValueOnce(new ApiError(409, 'Bereits erledigt'));
    vi.mocked(quittiereErinnerung).mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );
    await within(karte('Lagemeldung')).findByText('Bereits erledigt');

    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erübrigt (zur Kenntnis)' }),
    );
    await waitFor(() => expect(quittiereErinnerung).toHaveBeenCalledTimes(1));
    expect(within(karte('Lagemeldung')).queryByText('Bereits erledigt')).toBeNull();
  });

  it('Erledigt: nach Ansichtswechsel vor der Antwort steht der Grund im Seitenhinweis', async () => {
    let lehneAb: (e: Error) => void = () => {};
    vi.mocked(erledigeErinnerung).mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneAb = reject)),
    );
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await userEvent.click(screen.getByText('Abgeschlossen (2)'));
    await screen.findByText('Ablöse erledigt');
    await act(async () => lehneAb(new ApiError(409, 'Bereits erledigt')));

    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('„Lagemeldung“ nicht geändert');
    expect(grund).toHaveTextContent('Bereits erledigt');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    // Zurück in der Ansicht der Karte steht er an ihr, nicht doppelt oben.
    await userEvent.click(screen.getByText('Offen (1)'));
    expect(await within(karte('Lagemeldung')).findByText('Bereits erledigt')).toHaveAttribute(
      'data-fehler',
    );
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();
  });

  /** Gewandert in „Abgeschlossen“ hat die Karte keine Aktion mehr, die den Grund räumte. */
  it('Erledigt: wandert die Karte nach der Ablehnung, lässt sich der Hinweis schließen', async () => {
    vi.mocked(erledigeErinnerung).mockRejectedValueOnce(new ApiError(409, 'Bereits erledigt'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(qc);
    await screen.findByText('Lagemeldung');
    const [lage] = await listeOffeneErinnerungen(1);
    const frueher = await listeAbgeschlosseneErinnerungen(1);
    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await within(karte('Lagemeldung')).findByText('Bereits erledigt');

    // Ein fremder Abschluss kommt als Ereignis an: die Karte steht nun unter „Abgeschlossen“.
    const erledigt = { ...lage, status: 'erledigt', erledigt_at: '2026-06-11 10:30:00' };
    vi.mocked(listeOffeneErinnerungen).mockResolvedValueOnce([]);
    vi.mocked(listeAbgeschlosseneErinnerungen).mockResolvedValueOnce([
      erledigt as Erinnerung,
      ...frueher,
    ]);
    vi.mocked(ladeErinnerungKennzahlen).mockResolvedValueOnce({ offen: 0, abgeschlossen: 3 });
    await act(() => qc.invalidateQueries());

    const hinweis = await seitenHinweis();
    const grund = await within(hinweis).findByRole('alert');
    expect(grund).toHaveTextContent('„Lagemeldung“ nicht geändert');
    expect(grund).toHaveTextContent('Bereits erledigt');

    await userEvent.click(within(hinweis).getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull(),
    );
    // Verworfen, nicht nur ausgeblendet: auch an der Karte steht er nicht mehr.
    await userEvent.click(screen.getByText('Abgeschlossen (3)'));
    await screen.findByText('Ablöse erledigt');
    expect(within(karte('Lagemeldung')).queryByText('Bereits erledigt')).toBeNull();
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();
  });

  it('Erledigt: alle Gründe ohne gezeigte Karte stehen im Seitenhinweis', async () => {
    const zweite = {
      id: 10,
      einsatz_id: 1,
      titel: 'Funkcheck',
      beschreibung: null,
      faellig_at: '2026-06-11 11:00:00',
      status: 'offen',
      ist_faellig: false,
      quelle: 'manuell',
      vollzug_status: 'offen',
    } as unknown as Erinnerung;
    const [erste] = await listeOffeneErinnerungen(1);
    vi.mocked(listeOffeneErinnerungen).mockResolvedValueOnce([erste, zweite]);
    vi.mocked(erledigeErinnerung)
      .mockRejectedValueOnce(new ApiError(409, 'Bereits erledigt'))
      .mockRejectedValueOnce(new ApiError(409, 'Schon erübrigt'));
    renderPage();
    await screen.findByText('Funkcheck');
    await userEvent.click(
      within(karte('Lagemeldung')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );
    await userEvent.click(
      within(karte('Funkcheck')).getByRole('button', { name: 'Erledigt (durchgeführt)' }),
    );
    await within(karte('Funkcheck')).findByText('Schon erübrigt');

    await userEvent.click(screen.getByText('Abgeschlossen (2)'));
    await screen.findByText('Ablöse erledigt');
    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('„Lagemeldung“ · Bereits erledigt');
    expect(grund).toHaveTextContent('„Funkcheck“ · Schon erübrigt');
  });

  it('Erledigt: solange die andere Ansicht lädt, springt kein Grund in den Seitenhinweis', async () => {
    vi.mocked(erledigeErinnerung).mockRejectedValueOnce(new ApiError(409, 'Bereits erledigt'));
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await within(karte('Lagemeldung')).findByText('Bereits erledigt');

    const frueher = await listeAbgeschlosseneErinnerungen(1);
    let liefere: (l: Erinnerung[]) => void = () => {};
    vi.mocked(listeAbgeschlosseneErinnerungen).mockImplementationOnce(
      () => new Promise((r) => (liefere = r)),
    );
    await userEvent.click(screen.getByText('Abgeschlossen (2)'));
    await waitFor(() => expect(listeAbgeschlosseneErinnerungen).toHaveBeenCalledTimes(2));
    expect(document.querySelector('[data-lfh="seiten-beschreibung"] [role="alert"]')).toBeNull();

    await act(async () => liefere(frueher));
    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Bereits erledigt');
  });

  it('Rückgängig: abgelehnte Rücknahme im Seitenhinweis, die nächste räumt', async () => {
    vi.mocked(erledigeErinnerung).mockResolvedValue(
      {} as Awaited<ReturnType<typeof erledigeErinnerung>>,
    );
    vi.mocked(oeffneErinnerung)
      .mockRejectedValueOnce(new ApiError(409, 'Schon wieder offen'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    await screen.findByText('Lagemeldung');
    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));

    const grund = await within(await seitenHinweis()).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht wieder geöffnet');
    expect(grund).toHaveTextContent('Schon wieder offen');
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(0);
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    const rueckgaengig = await screen.findAllByRole('button', { name: 'Rückgängig' });
    await userEvent.click(rueckgaengig[rueckgaengig.length - 1]);
    await waitFor(() => expect(oeffneErinnerung).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Schon wieder offen')).toBeNull();
    vi.mocked(erledigeErinnerung).mockReset();
  });

  it('meldet Ablehnungen aus dem vorigen Einsatz nicht im neuen', async () => {
    let lehneErledigtAb: (e: Error) => void = () => {};
    let lehneAnlegenAb: (e: Error) => void = () => {};
    vi.mocked(erledigeErinnerung).mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneErledigtAb = reject)),
    );
    vi.mocked(legeErinnerungAn).mockImplementationOnce(
      () => new Promise((_r, reject) => (lehneAnlegenAb = reject)),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(qc);
    await screen.findByText('Lagemeldung');
    await userEvent.click(screen.getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await legeAn();
    await waitFor(() => expect(legeErinnerungAn).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole('button', { name: 'Zu Einsatz 2' }));
    await waitFor(() => expect(listeOffeneErinnerungen).toHaveBeenCalledWith(2));
    act(() => {
      lehneErledigtAb(new ApiError(409, 'Bereits erledigt'));
      lehneAnlegenAb(new ApiError(422, 'Fälligkeit liegt zurück'));
    });
    // Erst prüfen, wenn beide Ablehnungen angekommen sind und die Beobachter sie gesehen haben.
    await waitFor(() =>
      expect(
        qc.getMutationCache().findAll({ predicate: (m) => m.state.status === 'error' }),
      ).toHaveLength(2),
    );
    await act(() => new Promise((r) => setTimeout(r, 20)));
    await screen.findByText('Lagemeldung');
    expect(screen.queryByText('Bereits erledigt')).toBeNull();
    expect(screen.queryByText('Fälligkeit liegt zurück')).toBeNull();
    // Das laufende Anlegen des vorigen Einsatzes hält das Paneel hier nicht offen.
    expect(paneel().getByRole('button', { name: 'Formular schließen' })).toBeEnabled();
  });
});

describe('ErinnerungenPage · Sprung ?erinnerung= (LLH-1429)', () => {
  beforeEach(() => vi.clearAllMocks());

  /** Die Karte einer Erinnerung, sobald sie im DOM steht. */
  const karteVon = (id: number) =>
    waitFor(() => {
      const k = document.querySelector(`[data-erinnerung-id="${id}"]`);
      expect(k).not.toBeNull();
      return k as HTMLElement;
    });

  it('?erinnerung= auf eine offene hebt ihre Karte hervor, rollt sie ins Bild und räumt den Parameter (LLH-1429)', async () => {
    const scroll = vi.fn();
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      renderPage(undefined, erinnerungenPfad(1, { erinnerung: 7 }));
      const karte = await karteVon(7);
      expect(karte).toHaveAttribute('data-hervorgehoben', 'true');
      await waitFor(() => expect(scroll).toHaveBeenCalled());
      expect(scroll.mock.contexts[0]).toBe(karte);
      await waitFor(() =>
        expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/erinnerungen$/),
      );
      // Die abgeschlossenen braucht der Sprung auf eine offene nicht.
      expect(listeAbgeschlosseneErinnerungen).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  });

  it('?erinnerung= auf eine abgeschlossene wechselt in ihre Ansicht und hebt nur sie hervor (LLH-1429)', async () => {
    renderPage(undefined, erinnerungenPfad(1, { erinnerung: 9 }));
    const karte = await karteVon(9);
    expect(karte).toHaveAttribute('data-hervorgehoben', 'true');
    expect(screen.getByText('Zur Kenntnis')).toBeInTheDocument();
    expect(screen.queryByText('Lagemeldung')).not.toBeInTheDocument();
    expect(document.querySelector('[data-erinnerung-id="8"]')).not.toHaveAttribute(
      'data-hervorgehoben',
    );
    await waitFor(() =>
      // Der Sprung räumt `?erinnerung=`, die Ansicht bleibt Zustand der Adresse (LLH-1826).
      expect(screen.getByTestId('ort')).toHaveTextContent(
        /^\/einsaetze\/1\/erinnerungen\?sicht=abgeschlossen$/,
      ),
    );
  });

  // Review a12ms7g9 (F5): ein alter Stand der offenen im Cache kennt eine eben angelegte
  // Erinnerung nicht. Der erste Schritt wartet auf die frische Antwort, statt in die abgeschlossenen
  // zu suchen und „gibt es nicht“ zu melden.
  it('?erinnerung= mit altem Stand im Cache: kein Hinweis, die Karte der frischen Antwort ist hervorgehoben', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(einsatzKeys.erinnerungenPhase(1, 'offen'), [], { updatedAt: 0 });
    // Der Einsatz frisch im Cache: sonst wartete der Sprung schon auf ihn.
    qc.setQueryData(einsatzKeys.einsatz(1), {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    });
    renderPage(qc, erinnerungenPfad(1, { erinnerung: 7 }));
    const karte = await karteVon(7);
    await waitFor(() => expect(karte).toHaveAttribute('data-hervorgehoben', 'true'));
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/erinnerungen$/),
    );
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByText(/gibt es nicht \(mehr\)/)).toBeNull();
    expect(listeAbgeschlosseneErinnerungen).not.toHaveBeenCalled();
  });

  it('?erinnerung= mit unbekannter Kennung: Ansicht und Hervorhebung bleiben, der Parameter wird geräumt, der Hinweis steht (LLH-1429, LLH-1827)', async () => {
    renderPage(undefined, erinnerungenPfad(1, { erinnerung: 99 }));
    await screen.findByText('Lagemeldung');
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(/^\/einsaetze\/1\/erinnerungen$/),
    );
    await waitFor(() => expect(listeAbgeschlosseneErinnerungen).toHaveBeenCalled());
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.getByText('Lagemeldung')).toBeInTheDocument();
    expect(screen.queryByText('Zur Kenntnis')).not.toBeInTheDocument();
    expect(document.querySelector('[data-hervorgehoben="true"]')).toBeNull();
    expect(screen.getByText('Erinnerung #99 gibt es nicht (mehr)')).toBeInTheDocument();
  });
});

/** LLH-1826: die Ansicht steht in der Adresse und überlebt Weg und Zurück. */
describe('ErinnerungenPage — Ansicht in der Adresse (LLH-1826)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('die Wahl „Abgeschlossen“ steht in der Adresse', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('radio', { name: /^Abgeschlossen/ }));
    await waitFor(() =>
      expect(screen.getByTestId('ort')).toHaveTextContent(
        '/einsaetze/1/erinnerungen?sicht=abgeschlossen',
      ),
    );
  });

  it('?sicht=abgeschlossen zeigt die abgeschlossenen', async () => {
    renderPage(undefined, '/einsaetze/1/erinnerungen?sicht=abgeschlossen');
    expect(await screen.findByRole('radio', { name: /^Abgeschlossen/ })).toBeChecked();
  });
});

/**
 * LLH-1959 (Muster aus LLH-1823): Beim ersten Laden und bei einem gescheiterten Abruf ist die Lage
 * unbekannt, nicht leer. „0 offen“, „Offen (0)“ und „Keine Erinnerungen“ wären eine falsche Aussage.
 */
describe('ErinnerungenPage · Laden und Fehler ohne Bestand (LLH-1959)', () => {
  const OHNE_PLATZHALTER = 'script, style, [data-lfh="meta-platzhalter"]';

  beforeEach(() => {
    vi.clearAllMocks();
    setzeOnline(true);
    onTestFinished(() => setzeOnline(true));
  });

  it('zeigt beim ersten Laden das Skelett, keine Null und keinen Leerzustand', async () => {
    vi.mocked(listeOffeneErinnerungen).mockImplementationOnce(() => new Promise(() => {}));
    vi.mocked(ladeErinnerungKennzahlen).mockImplementationOnce(() => new Promise(() => {}));
    renderPage();
    expect(await screen.findByLabelText('Inhalt wird geladen')).toBeInTheDocument();
    expect(screen.queryByText('Keine Erinnerungen')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 offen/, { ignore: OHNE_PLATZHALTER })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Offen' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Abgeschlossen' })).toBeInTheDocument();
  });

  it('zeigt bei 500 den Abruffehler mit „Erneut abrufen“ und „—“ im Kopf', async () => {
    vi.mocked(listeOffeneErinnerungen).mockRejectedValueOnce(new ApiError(500, 'Interner Fehler'));
    vi.mocked(ladeErinnerungKennzahlen).mockRejectedValueOnce(new ApiError(500, 'Interner Fehler'));
    renderPage();
    expect(
      await screen.findByText('Erinnerungen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Keine Erinnerungen')).not.toBeInTheDocument();
    expect(screen.queryByText(/\b0 offen/, { ignore: OHNE_PLATZHALTER })).not.toBeInTheDocument();
    expect(screen.getByText('— offen · — abgeschlossen')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Offen' })).toBeInTheDocument();

    // Erneut abrufen holt die Liste; danach steht sie normal da.
    await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    expect(await screen.findByText('Lagemeldung')).toBeInTheDocument();
  });

  it('zeigt bei einem Fehler mit Bestand die Karten und den veralteten Stand', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderPage(client);
    await screen.findByText('Lagemeldung');
    vi.mocked(listeOffeneErinnerungen).mockRejectedValueOnce(new ApiError(500, 'Interner Fehler'));
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.erinnerungenPhase(1, 'offen') }));
    expect(
      await screen.findByText('Aktualisierung fehlgeschlagen · Stand womöglich veraltet'),
    ).toBeInTheDocument();
    expect(screen.getByText('Lagemeldung')).toBeInTheDocument();
  });

  it('zeigt ohne Netz und ohne Stand den Abruffehler mit „Erneut abrufen“ und „—“ im Kopf', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.einsatz(1), await ladeEinsatz(1));
    setzeOnline(false);
    renderPage(client);
    expect(
      await screen.findByText('Erinnerungen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Inhalt wird geladen')).not.toBeInTheDocument();
    expect(screen.getByText('— offen · — abgeschlossen')).toBeInTheDocument();
  });

  it('zeigt im Normalfall Zahlen in Kopf und Segmenten wie bisher', async () => {
    renderPage();
    await screen.findByText('Lagemeldung');
    expect(screen.getByText('1 offen · 2 abgeschlossen')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Offen (1)' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Abgeschlossen (2)' })).toBeInTheDocument();
  });
});

describe('ErinnerungenPage — ?nur=faellig zeigt, was der Zähler zählt (LLH-2428)', () => {
  const eintrag = (over: Partial<Erinnerung>) =>
    ({
      id: 7,
      einsatz_id: 1,
      titel: 'Lagemeldung absetzen',
      beschreibung: null,
      faellig_at: '2026-06-11 10:00:00',
      status: 'offen',
      ist_faellig: true,
      quelle: 'manuell',
      bezug_typ: null,
      bezug_id: null,
      vollzug_status: 'offen',
      ...over,
    }) as unknown as Erinnerung;
  const fristAn = (id: number, bezug_typ: string, bezug_id: number, titel: string) =>
    eintrag({ id, titel, quelle: 'auto_frist', bezug_typ, bezug_id } as Partial<Erinnerung>);
  const frei = (...module: string[]) =>
    Object.fromEntries(
      ['meldungen', 'auftraege', 'abloesung'].map((m) => [
        m,
        { sichtbar: module.includes(m), zugriff: module.includes(m) },
      ]),
    ) as unknown as Awaited<ReturnType<typeof ladeModulFreigaben>>;
  const band = () => document.querySelector('[data-lfh="filterhinweis"]');
  const ort = () => screen.getByTestId('ort').textContent;
  const scroll = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ladeModulFreigaben).mockResolvedValue(frei('meldungen', 'auftraege', 'abloesung'));
    vi.mocked(listeOffeneMeldungen).mockResolvedValue([{ id: 10 }] as never);
    vi.mocked(listeOffeneAuftraege).mockResolvedValue([{ id: 20, status: 'offen' }] as never);
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      eintrag({ id: 7 }),
      eintrag({
        id: 8,
        titel: 'Später fällig',
        ist_faellig: false,
        faellig_at: '2099-01-01 10:00:00',
      }),
      fristAn(20, 'meldung', 10, 'Frist an offener Meldung'),
      fristAn(21, 'meldung', 11, 'Frist an erledigter Meldung'),
      fristAn(22, 'auftrag', 20, 'Frist an offenem Auftrag'),
      fristAn(23, 'abloesung', 30, 'Frist der Ablösung'),
    ]);
    Element.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
  });

  it('zeigt fällige Erinnerungen ohne die am offenen Bezug getragenen Fristen', async () => {
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    expect(await screen.findByText('Frist an erledigter Meldung')).toBeInTheDocument();
    expect(screen.getByText('Lagemeldung absetzen')).toBeInTheDocument();
    expect(screen.queryByText('Später fällig')).not.toBeInTheDocument();
    expect(screen.queryByText('Frist an offener Meldung')).not.toBeInTheDocument();
    expect(screen.queryByText('Frist an offenem Auftrag')).not.toBeInTheDocument();
    expect(screen.queryByText('Frist der Ablösung')).not.toBeInTheDocument();
    expect(band()).toHaveTextContent('fällig');
    expect(ort()).toBe('/einsaetze/1/erinnerungen?nur=faellig');
  });

  it('am Handy nennt der Text des Bausteins die Eingrenzung, der Umschalter bleibt offen', async () => {
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }), true);
    await screen.findByText('Lagemeldung absetzen');
    expect(band()).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Ansicht' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Nur fällig aufheben' }));
    expect(ort()).toBe('/einsaetze/1/erinnerungen');
    expect(await screen.findByText('Später fällig')).toBeInTheDocument();
  });

  describe('Anlegen unter der Eingrenzung (LLH-2476)', () => {
    const legeAn = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Erinnerung anlegen' }));
      const paneel = within(screen.getByRole('region', { name: 'Neue Erinnerung' }));
      await userEvent.type(paneel.getByLabelText('Titel'), 'Funkcheck');
      await userEvent.click(paneel.getByRole('button', { name: 'Erfassen' }));
    };

    it('eine nicht fällige neue Erinnerung hebt nur auf', async () => {
      vi.mocked(legeErinnerungAn).mockResolvedValueOnce(
        eintrag({
          id: 9,
          titel: 'Funkcheck',
          ist_faellig: false,
          faellig_at: '2099-01-01 10:00:00',
        }),
      );
      renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
      await screen.findByText('Lagemeldung absetzen');
      await legeAn();
      await waitFor(() => expect(ort()).toBe('/einsaetze/1/erinnerungen'));
      expect(band()).toBeNull();
    });

    it('eine fällige neue Erinnerung lässt die Eingrenzung stehen', async () => {
      vi.mocked(legeErinnerungAn).mockResolvedValueOnce(eintrag({ id: 9, titel: 'Funkcheck' }));
      renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
      await screen.findByText('Lagemeldung absetzen');
      await legeAn();
      expect(await screen.findByText('Erinnerung angelegt')).toBeInTheDocument();
      expect(ort()).toBe('/einsaetze/1/erinnerungen?nur=faellig');
      expect(band()).toHaveTextContent('fällig');
    });
  });

  it('ohne nur lädt die Seite weder Freigaben noch Meldungen noch Aufträge und zeigt alles', async () => {
    renderPage();
    expect(await screen.findByText('Frist an offener Meldung')).toBeInTheDocument();
    expect(screen.getByText('Später fällig')).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(ladeModulFreigaben).not.toHaveBeenCalled();
    expect(listeOffeneMeldungen).not.toHaveBeenCalled();
    expect(listeOffeneAuftraege).not.toHaveBeenCalled();
  });

  it('ein nicht freies Bezugsmodul trägt nichts: seine Fristen erscheinen', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(frei('auftraege'));
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    expect(await screen.findByText('Frist an offener Meldung')).toBeInTheDocument();
    expect(screen.getByText('Frist der Ablösung')).toBeInTheDocument();
    expect(screen.queryByText('Frist an offenem Auftrag')).not.toBeInTheDocument();
    expect(listeOffeneMeldungen).not.toHaveBeenCalled();
  });

  it('solange die Meldungen laden, gilt ihre Frist als getragen und erscheint erst danach', async () => {
    let liefere: (m: never) => void = () => {};
    vi.mocked(listeOffeneMeldungen).mockReturnValue(
      new Promise((resolve) => (liefere = resolve)) as never,
    );
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    expect(await screen.findByText('Lagemeldung absetzen')).toBeInTheDocument();
    await waitFor(() => expect(listeOffeneMeldungen).toHaveBeenCalled());
    expect(screen.queryByText('Frist an erledigter Meldung')).not.toBeInTheDocument();
    await act(async () => liefere([{ id: 10 }] as never));
    expect(await screen.findByText('Frist an erledigter Meldung')).toBeInTheDocument();
    expect(screen.queryByText('Frist an offener Meldung')).not.toBeInTheDocument();
  });

  it('genau ein Treffer ist hervorgehoben und einmal in den Blick gerollt', async () => {
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      eintrag({ id: 7 }),
      fristAn(20, 'meldung', 10, 'Frist an offener Meldung'),
    ]);
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    await screen.findByText('Lagemeldung absetzen');
    await waitFor(() =>
      expect(document.querySelector('[data-erinnerung-id="7"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
  });

  it('ohne Treffer nennt die Liste die leere Menge, das Band bleibt', async () => {
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      fristAn(20, 'meldung', 10, 'Frist an offener Meldung'),
    ]);
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    expect(await screen.findByText('Keine fälligen Erinnerungen')).toBeInTheDocument();
    expect(band()).not.toBeNull();
  });

  it('„Filter zurücksetzen“ löscht nur und zeigt wieder alle', async () => {
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    await screen.findByText('Lagemeldung absetzen');
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(await screen.findByText('Später fällig')).toBeInTheDocument();
    expect(ort()).toBe('/einsaetze/1/erinnerungen');
    expect(band()).toBeNull();
  });

  it('der Wechsel auf „Abgeschlossen“ löscht nur', async () => {
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    await screen.findByText('Lagemeldung absetzen');
    await userEvent.click(screen.getByRole('radio', { name: /^Abgeschlossen/ }));
    await waitFor(() => expect(ort()).toBe('/einsaetze/1/erinnerungen?sicht=abgeschlossen'));
    expect(band()).toBeNull();
  });

  it('ein Einzel-Deeplink gewinnt und löscht nur', async () => {
    renderPage(undefined, '/einsaetze/1/erinnerungen?nur=faellig&erinnerung=8');
    expect(await screen.findByText('Später fällig')).toBeInTheDocument();
    await waitFor(() =>
      expect(document.querySelector('[data-erinnerung-id="8"]')).toHaveAttribute(
        'data-hervorgehoben',
        'true',
      ),
    );
    await waitFor(() => expect(ort()).toBe('/einsaetze/1/erinnerungen'));
    expect(band()).toBeNull();
  });

  it('gerollt wird zur angesprungenen Karte, nicht zum einzigen Treffer der Eingrenzung', async () => {
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      eintrag({ id: 7 }),
      eintrag({
        id: 8,
        titel: 'Später fällig',
        ist_faellig: false,
        faellig_at: '2099-01-01 10:00:00',
      }),
    ]);
    renderPage(undefined, '/einsaetze/1/erinnerungen?nur=faellig&erinnerung=8');
    expect(await screen.findByText('Später fällig')).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    await waitFor(() => expect(ort()).toBe('/einsaetze/1/erinnerungen'));
    const karte = document.querySelector('[data-erinnerung-id="8"]');
    expect(scroll.mock.contexts).toEqual([karte]);
  });

  it('solange eine Bezugsliste lädt und sonst nichts fällig ist, steht der Ladezustand statt der leeren Menge', async () => {
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      fristAn(21, 'meldung', 11, 'Frist an erledigter Meldung'),
    ]);
    let liefere: (m: never) => void = () => {};
    vi.mocked(listeOffeneMeldungen).mockReturnValue(
      new Promise((resolve) => (liefere = resolve)) as never,
    );
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    await waitFor(() => expect(listeOffeneMeldungen).toHaveBeenCalled());
    await waitFor(() => expect(band()).not.toBeNull());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(screen.queryByText('Keine fälligen Erinnerungen')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Inhalt wird geladen')).toBeInTheDocument();
    await act(async () => liefere([{ id: 10 }] as never));
    expect(await screen.findByText('Frist an erledigter Meldung')).toBeInTheDocument();
  });

  it('ohne Netz wartet die Bezugsliste angehalten: die Frist erscheint, statt endlos zu laden', async () => {
    vi.mocked(listeOffeneErinnerungen).mockResolvedValue([
      fristAn(20, 'meldung', 10, 'Frist an offener Meldung'),
    ]);
    let liefere: (f: never) => void = () => {};
    vi.mocked(ladeModulFreigaben).mockReturnValue(
      new Promise((resolve) => (liefere = resolve)) as never,
    );
    onTestFinished(() => onlineManager.setOnline(true));
    renderPage(undefined, erinnerungenPfad(1, { nur: 'faellig' }));
    await waitFor(() => expect(ladeModulFreigaben).toHaveBeenCalled());
    await waitFor(() => expect(band()).not.toBeNull());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    // Erst jetzt ohne Netz: die Liste der Erinnerungen steht, die der Meldungen startet angehalten.
    onlineManager.setOnline(false);
    await act(async () => liefere(frei('meldungen', 'auftraege', 'abloesung') as never));
    expect(await screen.findByText('Frist an offener Meldung')).toBeInTheDocument();
    expect(listeOffeneMeldungen).not.toHaveBeenCalled();
  });

  it('ein unbekannter Wert grenzt nicht ein', async () => {
    renderPage(undefined, '/einsaetze/1/erinnerungen?nur=quatsch');
    expect(await screen.findByText('Später fällig')).toBeInTheDocument();
    expect(band()).toBeNull();
  });

  it('neben der Sicht „Abgeschlossen“ grenzt nur nicht ein', async () => {
    renderPage(undefined, '/einsaetze/1/erinnerungen?nur=faellig&sicht=abgeschlossen');
    expect(await screen.findByRole('radio', { name: /Abgeschlossen/ })).toBeChecked();
    expect(band()).toBeNull();
    expect(listeOffeneMeldungen).not.toHaveBeenCalled();
  });
});

/** Startfläche des leeren Bestands (LLH-2640, Variante A): der Weg des Kopfes in „Offen“. */
describe('ErinnerungenPage · Startfläche (LLH-2640)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listeOffeneErinnerungen).mockResolvedValueOnce([]);
  });
  const leer = () =>
    vi.mocked(ladeErinnerungKennzahlen).mockResolvedValueOnce({ offen: 0, abgeschlossen: 0 });

  it('zeigt den Weg statt Leertext und Nullen; er öffnet das Formular', async () => {
    leer();
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Keine Erinnerungen' })).toBeInTheDocument();
    expect(
      screen.queryByText('0 offen · 0 abgeschlossen', {
        ignore: 'script, style, [data-lfh="meta-platzhalter"]',
      }),
    ).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erste Erinnerung anlegen' }));
    expect(await screen.findByText('Neue Erinnerung')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erste Erinnerung anlegen' })).toBeNull();
  });

  it('ohne Schreibrecht steht der Weg gesperrt mit Grund', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValueOnce({
      ...(await ladeEinsatz(1)),
      status: 'abgeschlossen',
    });
    leer();
    renderPage();
    const kachel = await screen.findByRole('button', { name: 'Erste Erinnerung anlegen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Einsatz abgeschlossen',
    );
  });

  it('mit abgeschlossenen Erinnerungen keine Startfläche', async () => {
    vi.mocked(ladeErinnerungKennzahlen).mockResolvedValueOnce({ offen: 0, abgeschlossen: 2 });
    renderPage();
    expect(await screen.findByText('Keine Erinnerungen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erste Erinnerung anlegen' })).toBeNull();
  });
});

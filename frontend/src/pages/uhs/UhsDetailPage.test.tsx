import { afterEach, describe, it, expect, onTestFinished, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createMemoryRouter,
  MemoryRouter,
  RouterProvider,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import UhsDetailPage from './UhsDetailPage';
import { AuthProvider } from '../../auth/AuthContext';
import { ladeEinsatz, ladeModulFreigaben } from '../../api/einsaetze';
import { freigabenFixture } from '../../test/fixtures';
import { ladeUhs, setzeUhsStatus, storniereUhs } from '../../api/einsatzUhs';
import { listePersonen } from '../../api/einsatzPerson';
import type { Person } from '../../api/types';
import { ApiError } from '../../api/client';
import { erwarteNichtGefunden } from '../../test/nichtGefunden';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { rechteFuer } from '../../test/rechte';

// Auto-Mocks: bei ungültiger ID wird ohnehin vor jedem Laden auf die Liste umgeleitet.
vi.mock('../../api/einsaetze');
vi.mock('../../api/einsatzUhs');
// Belegung der UHS für die Sperre von „Auflösen“; ohne Vorgabe ist niemand belegt.
vi.mock('../../api/einsatzPerson', () => ({ listePersonen: vi.fn(async () => []) }));
// Kind-Komponenten gestubbt: geprüft wird die Seiten-Komposition, nicht Grundriss/Material/
// Bewegungen.
// Die Instanz zählt mit: ein Wechsel der UHS baut den Grundriss neu (Gründe der vorigen weg).
vi.mock('./Grundriss', async () => {
  const { useState } = await import('react');
  let instanzen = 0;
  return {
    default: function GrundrissAttrappe({ belegungGesperrt }: { belegungGesperrt?: boolean }) {
      const [instanz] = useState(() => ++instanzen);
      return (
        <div
          data-testid="grundriss"
          data-instanz={instanz}
          data-belegung-gesperrt={String(!!belegungGesperrt)}
        >
          GRUNDRISS
        </div>
      );
    },
  };
});
vi.mock('./MaterialTab', () => ({ default: () => <div>MATERIAL-TAB</div> }));
vi.mock('./BewegungenTab', () => ({ default: () => <div>BEWEGUNGEN-TAB</div> }));
vi.mock('./UhsSwitcher', () => ({ default: () => <div>SWITCHER</div> }));
// Das Paneel „Angaben“ hat eigene Tests (`UhsAngaben.test.tsx`); hier zählt, ob die Seite es mit dem
// richtigen Recht einsetzt und ob ihr Merker den Bereichswechsel anhält: „ÄNDERN“ meldet eine
// geänderte Bearbeitung wie das echte Paneel.
vi.mock('./UhsAngaben', async () => {
  const { useOffeneBearbeitungBelegung } = await import('../../components/offeneBearbeitung');
  const { useState } = await import('react');
  return {
    default: function AngabenAttrappe(p: { bearbeitbar: boolean }) {
      const { melde } = useOffeneBearbeitungBelegung('Angaben');
      // Eigener Zustand wie eine offene Eingabe: er überlebt nur, solange das Paneel steht.
      const [geaendert, setGeaendert] = useState(false);
      return (
        <div>
          ANGABEN bearbeitbar={String(p.bearbeitbar)}
          {geaendert && <span>EINGABE-OFFEN</span>}
          <button
            type="button"
            onClick={() => {
              setGeaendert(true);
              melde('geaendert');
            }}
          >
            ÄNDERN
          </button>
        </div>
      );
    },
  };
});
vi.mock('./UhsAnhaenge', () => ({
  default: (p: { darfSchreiben: boolean; zeigeZugriffe: boolean }) => (
    <div>
      DATEIEN-TAB schreiben={String(p.darfSchreiben)} zugriffe={String(p.zeigeZugriffe)}
    </div>
  ),
}));

/** Macht Pfad+Query im DOM sichtbar — `window.location` ist unter einem `MemoryRouter` falsch. */
function LocationProbe() {
  const loc = useLocation();
  return (
    <span data-testid="pfad">
      {loc.pathname}
      {loc.search}
    </span>
  );
}

function aktuellerPfad() {
  return screen.getByTestId('pfad').textContent;
}

/** Öffnet das ⋮ des Kopfs und liefert das offene Menü. */
async function kopfMenue(bezeichnung = 'UHS Nord') {
  await userEvent.click(
    await screen.findByRole('button', { name: `Weitere Aktionen zu ${bezeichnung}` }),
  );
  return document.querySelector<HTMLElement>(
    '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
  )!;
}

/** Stornieren steht im Menü des Kopfs (drei Datensatz-Aktionen, LLH-1407); öffnet die Rückfrage. */
async function stornierenWaehlen(bezeichnung = 'UHS Nord') {
  await userEvent.click(
    within(await kopfMenue(bezeichnung)).getByRole('menuitem', { name: 'Stornieren' }),
  );
}

/**
 * Auflösen steht seit LLH-1722 ebenso rot im Menü des Kopfs: die UHS ist eine Fensterseite, unter
 * der Arbeitsfläche hängt kein Abschnitt. Öffnet die Rückfrage.
 */
async function aufloesenWaehlen(bezeichnung = 'UHS Nord') {
  await userEvent.click(
    within(await kopfMenue(bezeichnung)).getByRole('menuitem', { name: 'Auflösen' }),
  );
}

function renderBei(route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Data Router: der Merker der Seite hält Wechsel mit offener Änderung an (`useBlocker`).
  const router = createMemoryRouter(
    [
      { path: '/einsaetze/:id/unfallhilfsstellen/liste', element: <div>UHS-LISTE</div> },
      // Ziele außerhalb der Seite (Aufnahme): nur die Adresse zählt.
      { path: '*', element: <LocationProbe /> },
      {
        path: '/einsaetze/:id/unfallhilfsstellen/:uhsId',
        element: (
          <>
            <LocationProbe />
            <UhsDetailPage />
          </>
        ),
      },
    ],
    { initialEntries: [route] },
  );
  const ergebnis = render(
    <QueryClientProvider client={qc}>
      <AntApp>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
  return { ...ergebnis, qc };
}

describe('UhsDetailPage — Deeplink-Robustheit (LFH-25)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const muster = {
    titel: 'Diese Unfallhilfsstelle gibt es nicht (mehr)',
    knopf: 'Zu den Unfallhilfsstellen',
    liste: 'UHS-LISTE',
  };

  // Spec `seiten-zustaende`, „Ein Muster für ein Objekt, das es nicht gibt“ (LLH-1827, D4).
  it('zeigt bei ungültiger UHS-ID das Muster, die Adresse bleibt', async () => {
    renderBei('/einsaetze/1/unfallhilfsstellen/abc');
    expect(await screen.findByText(muster.titel)).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/abc');
    await erwarteNichtGefunden(muster);
  });

  it('zeigt bei 404 das Muster mit dem Weg zur Liste der Unfallhilfsstellen', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockRejectedValue(new ApiError(404, 'Nicht gefunden'));
    renderBei('/einsaetze/1/unfallhilfsstellen/99');
    await erwarteNichtGefunden(muster);
  });

  it('behält bei 500 den Abruffehler mit „Erneut abrufen“', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockRejectedValue(new ApiError(500, 'kaputt'));
    renderBei('/einsaetze/1/unfallhilfsstellen/99');
    expect(await screen.findByText('UHS konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText(muster.titel)).toBeNull();
  });
});

describe('UhsDetailPage — Bereiche über dem Grundriss (LLH-1133)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhs = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    status: 'aktiv',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };
  const geladen = () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
  };
  const leiste = () =>
    screen.findByRole('tablist', {
      name: 'Belegung, Material, Kräfte, Bewegungen, Dateien und Angaben',
    });

  it('Vorgabe ist die Belegung: der Grundriss steht im Bereich, die anderen nicht', async () => {
    geladen();
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await leiste();
    expect(screen.getByRole('tab', { name: 'Belegung' })).toHaveAttribute('aria-selected', 'true');
    const feld = screen.getByRole('tabpanel', { name: 'Belegung' });
    expect(within(feld).getByText('GRUNDRISS')).toBeInTheDocument();
    expect(screen.queryByText('MATERIAL-TAB')).not.toBeInTheDocument();
    expect(screen.queryByText('BEWEGUNGEN-TAB')).not.toBeInTheDocument();
  });

  it('die Leiste steht über dem Grundriss, nicht im Seitenfluss darunter', async () => {
    geladen();
    const { container } = renderBei('/einsaetze/1/unfallhilfsstellen/9');

    const tabs = await leiste();
    expect(
      tabs.compareDocumentPosition(screen.getByText('GRUNDRISS')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Unter der Arbeitsfläche hängt nichts mehr.
    expect(container.querySelector('[data-lfh="seiten-inhalt"]')).toBeNull();
  });

  it('die Lage der Stelle steht in Zahlen in der Belegung über dem Grundriss (LLH-1136)', async () => {
    geladen();
    // Zahlen nur mit Freigabe Personen (LLH-2247).
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    onTestFinished(() => {
      vi.mocked(ladeModulFreigaben).mockReset();
    });
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await leiste();
    const feld = screen.getByRole('tabpanel', { name: 'Belegung' });
    const zahlen = within(feld).getByRole('group', { name: 'Lage der Stelle' });
    await within(zahlen).findByText('Wartend');
    expect(
      zahlen.compareDocumentPosition(within(feld).getByText('GRUNDRISS')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    for (const titel of ['In der Stelle', /^von \d+ Plätzen? frei$/, 'Wartend', 'Unterwegs']) {
      expect(within(zahlen).getByText(titel)).toBeInTheDocument();
    }
    // Über dem Grundriss ist eine Zahl kein Sprung: die Fläche darunter zeigt dasselbe.
    expect(within(zahlen).queryAllByRole('link')).toHaveLength(0);
  });

  it('?bereich=material öffnet den Bereich Material an Stelle des Grundrisses', async () => {
    geladen();
    renderBei('/einsaetze/1/unfallhilfsstellen/9?bereich=material');

    await leiste();
    expect(screen.getByRole('tab', { name: 'Material' })).toHaveAttribute('aria-selected', 'true');
    expect(
      within(screen.getByRole('tabpanel', { name: 'Material' })).getByText('MATERIAL-TAB'),
    ).toBeInTheDocument();
    expect(screen.queryByText('GRUNDRISS')).not.toBeInTheDocument();
  });

  it('ein unbekannter Bereich fällt auf die Belegung zurück', async () => {
    geladen();
    renderBei('/einsaetze/1/unfallhilfsstellen/9?bereich=lager');

    await leiste();
    expect(screen.getByRole('tab', { name: 'Belegung' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('GRUNDRISS')).toBeInTheDocument();
  });

  it('der Wechsel schreibt den Bereich in die Adresse, die Belegung räumt ihn', async () => {
    geladen();
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await leiste();
    await userEvent.click(screen.getByRole('tab', { name: 'Bewegungen' }));
    expect(await screen.findByText('BEWEGUNGEN-TAB')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=bewegungen');
    expect(screen.queryByText('GRUNDRISS')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Belegung' }));
    expect(await screen.findByText('GRUNDRISS')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9');
  });
});

describe('UhsDetailPage — Materialzahl im Kopf (LLH-1133)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const posten = (id: number, status: string) => ({
    id,
    bezeichnung: `Posten ${id}`,
    art: 'geraet',
    menge: 1,
    ausgegeben: 0,
    status,
    uhs_id: 9,
  });
  const uhs = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    status: 'aktiv',
    standort: 'Halle 1',
    notiz: null,
    material: [posten(1, 'einsatzbereit'), posten(2, 'defekt'), posten(3, 'im_einsatz')],
    plaetze: [],
    belegungen: [],
  };
  const kopf = () => document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;

  it('nennt „3 Posten · 1 Ausfall“ im Kopf, ein Tippen wählt den Bereich Material', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await screen.findByText('GRUNDRISS');
    const link = await within(kopf()).findByRole('link', { name: '3 Posten · 1 Ausfall' });
    // Kein Quelltext im Kopf: ein Kommentar stand als JSX-Text vor der Zahl (LLH-1406).
    expect(kopf()).not.toHaveTextContent(/(^|\s)\/\/|\{\/\*/);
    await userEvent.click(link);
    await waitFor(() =>
      expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=material'),
    );
    expect(screen.getByRole('tab', { name: 'Material' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('MATERIAL-TAB')).toBeInTheDocument();
    vi.mocked(ladeModulFreigaben).mockReset();
  });

  it('ohne Freigabe Material steht keine Zahl im Kopf', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ material: { zugriff: false } }),
    );
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    // Positiver Anker zuerst: die Meta steht, nur die Zahl fehlt.
    await screen.findByText('GRUNDRISS');
    // Die Teile der Meta stehen je für sich (umbrechen darf sie nur zwischen ihnen); ohne Zahl
    // steht die Stärke zuletzt.
    await waitFor(() =>
      expect(kopf()).toHaveTextContent(/Patientenablage · Halle 1 · Stärke F\/UF\/M\/\/Σ/),
    );
    await waitFor(() => expect(vi.mocked(ladeModulFreigaben)).toHaveBeenCalled());
    // Die Freigaben sind da (Gegenprobe am Kopf: „Patient aufnehmen“ ist frei), die Zahl fehlt.
    expect(await screen.findByRole('button', { name: 'Patient aufnehmen' })).toBeEnabled();
    expect(within(kopf()).queryByText(/Posten/)).not.toBeInTheDocument();
    vi.mocked(ladeModulFreigaben).mockReset();
  });

  it('ohne Material steht keine Zahl im Kopf, der Bereich Material bleibt über die Leiste (LLH-1400)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    vi.mocked(ladeUhs).mockResolvedValue({ ...uhs, material: [] } as unknown as Awaited<
      ReturnType<typeof ladeUhs>
    >);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    // Positiver Anker zuerst: die Meta steht, nur die Zahl fehlt.
    await screen.findByText('GRUNDRISS');
    // Die Teile der Meta stehen je für sich (umbrechen darf sie nur zwischen ihnen); ohne Zahl
    // steht die Stärke zuletzt.
    await waitFor(() =>
      expect(kopf()).toHaveTextContent(/Patientenablage · Halle 1 · Stärke F\/UF\/M\/\/Σ/),
    );
    await waitFor(() => expect(vi.mocked(ladeModulFreigaben)).toHaveBeenCalled());
    // Die Freigaben sind da (Gegenprobe am Kopf: „Patient aufnehmen“ ist frei), die Zahl fehlt.
    expect(await screen.findByRole('button', { name: 'Patient aufnehmen' })).toBeEnabled();
    expect(within(kopf()).queryByText(/Posten/)).not.toBeInTheDocument();
    // Kein Sprung in den Bereich Material im Kopf (die Brotkrumen bleiben Links).
    expect(
      within(kopf())
        .queryAllByRole('link')
        .filter((a) => a.getAttribute('href')?.includes('bereich=material')),
    ).toHaveLength(0);

    await userEvent.click(screen.getByRole('tab', { name: 'Material' }));
    expect(await screen.findByText('MATERIAL-TAB')).toBeInTheDocument();
    vi.mocked(ladeModulFreigaben).mockReset();
  });
});

describe('UhsDetailPage — Reiter „Dateien“ (LFH-758)', () => {
  const uhs = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'BHP 50',
    typ: 'behandlungsplatz',
    status: 'aktiv',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };

  it.each([
    ['einsatzleitung', 'schreiben=true zugriffe=true'],
    ['fuehrungspersonal', 'schreiben=true zugriffe=false'],
    ['beobachter', 'schreiben=false zugriffe=false'],
  ])('%s: der dritte Reiter zeigt die Dateien (%s)', async (rolle, erwartet) => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: rolle,
      meine_rechte: rechteFuer(rolle),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    const leiste = await screen.findByRole('tablist', {
      name: 'Belegung, Material, Kräfte, Bewegungen, Dateien und Angaben',
    });
    expect(leiste).toBeInTheDocument();
    expect(screen.queryByText(/DATEIEN-TAB/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Dateien' }));
    expect(await screen.findByText(`DATEIEN-TAB ${erwartet}`)).toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: 'Dateien' })).toBeInTheDocument();
  });
});

describe('UhsDetailPage — gemeinsamer Modul-Seitenkopf (LFH-341 · C6)', () => {
  // Schreibberechtigt (aktiv + Einsatzleitung) — sonst rendert kein Statuswechsel-Knopf, und die
  // Primäraktions-Zählung hätte keinen Fall.
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhsBasis = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };

  it('zeigt den UHS-Typ als Beschriftung, nicht als Wire-Wert', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    expect(await screen.findByText(/Patientenablage/)).toBeInTheDocument();
    expect(screen.queryByText(/patientenablage/)).not.toBeInTheDocument();
  });

  it('trägt den Seitenkopf des Moduls, nicht einen eigenen', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    const { container } = renderBei('/einsaetze/1/unfallhilfsstellen/9');
    await screen.findByText('GRUNDRISS');

    // Der Aktionen-Slot ist die Zusicherung: an ihm hängt die Primäraktions-Zählung des Primitivs.
    expect(container.querySelector('[data-lfh="seitenkopf-aktionen"]')).not.toBeNull();
  });

  it('fragt vor dem Auflösen ohne Kürzel nach (LFH-948)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await aufloesenWaehlen();
    expect(await screen.findByText('Unfallhilfsstelle auflösen?')).toBeInTheDocument();
    expect(screen.queryByText('UHS auflösen?')).not.toBeInTheDocument();
  });

  it('hält die Primäraktionen im Kopf je Zustand auf der gezählten Zahl', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);

    for (const { status, primaer: erwartetePrimaeraktionen } of [
      { status: 'geplant', primaer: 1 },
      // „Patient aufnehmen" ist die Primäraktion einer aktiven UHS.
      { status: 'aktiv', primaer: 1 },
    ] as const) {
      vi.mocked(ladeUhs).mockResolvedValue({
        ...uhsBasis,
        typ: 'patientenablage',
        status,
      } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
      const { container, unmount } = renderBei('/einsaetze/1/unfallhilfsstellen/9');
      await screen.findByText('GRUNDRISS');

      const slot = container.querySelector('[data-lfh="seitenkopf-aktionen"]')!;
      const primaer = Array.from(slot.querySelectorAll('button')).filter((knopf) =>
        Array.from(knopf.classList).some((klasse) => klasse.endsWith('-btn-primary')),
      );
      expect(primaer, `Status ${status}`).toHaveLength(erwartetePrimaeraktionen);
      unmount();
    }
  });
});

describe('UhsDetailPage — Patientenaufnahme ohne Modulwechsel (LFH-341 · H38)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhsBasis = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };

  it('bietet „Patient aufnehmen" und schickt in die Aufnahme mit UHS-Auftrag', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      id: 7,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/7');

    await userEvent.click(await screen.findByRole('button', { name: 'Patient aufnehmen' }));
    // Die Adresse ist die Zusicherung: am `uhs`-Auftrag erkennt die Aufnahmeseite den
    // Wartebereich-Eintritt.
    await waitFor(() => expect(aktuellerPfad()).toBe('/einsaetze/1/personen/aufnahme?uhs=7'));
  });

  it('gesperrte Personen: „Patient aufnehmen" steht gesperrt mit Grund (LFH-888)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ personen: { zugriff: false } }),
    );
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      id: 7,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/7');

    // Der Grund steht sichtbar im Knopf, nicht nur im `title` (der auf Touch nie erscheint).
    const knopf = await screen.findByRole('button', {
      name: 'Patient aufnehmen (Keine Berechtigung)',
    });
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAttribute('title', 'Keine Berechtigung');
    vi.mocked(ladeModulFreigaben).mockReset();
  });

  it('bietet die Aufnahme in einer geplanten UHS nicht an', async () => {
    // Eine geplante UHS nimmt niemanden auf, dort ist „In Betrieb nehmen" die Primäraktion — die
    // Gegenaussage zur Zählung.
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      id: 8,
      typ: 'patientenablage',
      status: 'geplant',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/8'); // Status geplant

    expect(await screen.findByRole('button', { name: 'In Betrieb nehmen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Patient aufnehmen' })).not.toBeInTheDocument();
  });

  it('bietet die Aufnahme ohne Schreibrecht gar nicht erst an', async () => {
    // Der Weg endet in einem POST; ein 403 nach dem Ausfüllen wäre die späteste denkbare Absage.
    vi.mocked(ladeEinsatz).mockResolvedValue({
      ...einsatz,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      id: 7,
      typ: 'patientenablage',
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/7');

    // Seite ist da — Grundriss ist in dieser Datei gemockt (kein „Bett" im DOM).
    expect(await screen.findByText('GRUNDRISS')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Patient aufnehmen' })).not.toBeInTheDocument();
  });
});

describe('UhsDetailPage — Belegen fordert das Schreibrecht in Personen (LLH-2282)', () => {
  const uhsBasis = {
    id: 7,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    standort: 'Halle 1',
    notiz: null,
    typ: 'patientenablage',
    material: [],
    plaetze: [],
    belegungen: [],
  };
  it.each([
    ['einsatzleitung', 'false', rechteFuer('einsatzleitung')],
    ['fuehrungspersonal', 'false', rechteFuer('fuehrungspersonal')],
    ['eigene Rolle nur UHS', 'true', ['module:unfallhilfsstellen:write']],
  ])('%s: Belegung gesperrt = %s', async (_name, erwartet, rechte) => {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'beobachter',
      meine_rechte: rechte,
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      id: 7,
      status: 'aktiv',
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/7');
    const grundriss = await screen.findByTestId('grundriss');
    await waitFor(() => expect(grundriss).toHaveAttribute('data-belegung-gesperrt', erwartet));
  });
});

describe('UhsDetailPage — „Auflösen“ gesperrt, solange belegt (LFH-1078)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhs = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    status: 'aktiv',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };
  afterEach(() => {
    vi.mocked(listePersonen).mockResolvedValue([]);
    vi.mocked(listePersonen).mockClear();
    vi.mocked(ladeModulFreigaben).mockReset();
  });

  it('nennt die Zahl der Belegten sichtbar im gesperrten Knopf', async () => {
    // Die Belegten zählt die Seite nur mit Freigabe Personen (LLH-2247).
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    // Dauerhaft, nicht einmal: die Zahlzeile im Kopf (LLH-1136) liest denselben Cache und fragt
    // im Testclient ohne `staleTime` beim Einhängen nach.
    vi.mocked(listePersonen).mockResolvedValue([
      { id: 1, aktuelle_uhs_id: 9, storniert_at: null },
      { id: 2, aktuelle_uhs_id: 9, storniert_at: null },
      // Andere UHS und stornierte Personen zählen nicht.
      { id: 3, aktuelle_uhs_id: 4, storniert_at: null },
      { id: 4, aktuelle_uhs_id: 9, storniert_at: '2026-10-07 10:00:00' },
    ] as unknown as Person[]);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    // Der Grund steht im Eintrag (LFH-1078), der Eintrag ist gesperrt (LLH-1722).
    await screen.findByText('UHS Nord');
    await waitFor(async () => {
      const menu = await kopfMenue();
      expect(
        within(menu).getByRole('menuitem', { name: 'Auflösen · noch 2 Personen' }),
      ).toHaveAttribute('aria-disabled', 'true');
    });
    expect(screen.queryByText(/Nur möglich, wenn/)).not.toBeInTheDocument();
  });

  // LLH-2247: ohne Freigabe Personen fragt die Seite `/persons` nicht ab (kein 403); „Auflösen“
  // bleibt bedienbar, der Server prüft die Belegung selbst (409).
  it('ohne Freigabe Personen: kein Abruf der Personen, „Auflösen“ bedienbar', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(
      freigabenFixture({ personen: { zugriff: false } }),
    );
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    const menu = await kopfMenue();
    expect(within(menu).getByRole('menuitem', { name: 'Auflösen' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await waitFor(() => expect(vi.mocked(ladeModulFreigaben)).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(vi.mocked(listePersonen)).not.toHaveBeenCalled();
  });

  it('ohne Belegte ist „Auflösen“ bedienbar', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    const menu = await kopfMenue();
    expect(within(menu).getByRole('menuitem', { name: 'Auflösen' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('kein roter Knopf im Kopf: „Patient aufnehmen“ und das ⋮ (LLH-1722, LLH-1920)', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue(uhs as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await screen.findByRole('button', { name: 'Weitere Aktionen zu UHS Nord' });
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(
      within(kopf)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Patient aufnehmen', 'Weitere Aktionen zu UHS Nord']);
    expect(kopf.querySelector('.ant-btn-dangerous')).toBeNull();
  });
});

describe('UhsDetailPage — Stammdaten im Bereich „Angaben“ (LLH-1407, LLH-1920)', () => {
  const uhsBasis = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };
  function zeige(
    status: string,
    {
      meine_rolle = 'einsatzleitung',
      route = '/einsaetze/1/unfallhilfsstellen/9?bereich=angaben',
    } = {},
  ) {
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle,
      meine_rechte: rechteFuer(meine_rolle),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({ ...uhsBasis, status } as unknown as Awaited<
      ReturnType<typeof ladeUhs>
    >);
    return renderBei(route);
  }

  it.each(['geplant', 'aktiv'])(
    '%s: kein „Bearbeiten“ im Kopf, der Bereich „Angaben“ ist bearbeitbar',
    async (status) => {
      zeige(status);
      expect(await screen.findByText('ANGABEN bearbeitbar=true')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Angaben' })).toHaveAttribute('aria-selected', 'true');
      const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
      expect(within(kopf).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
      expect(screen.queryByRole('dialog', { name: 'Unfallhilfsstelle bearbeiten' })).toBeNull();
    },
  );

  it('der Reiter „Angaben“ schreibt den Bereich in die Adresse', async () => {
    zeige('aktiv', { route: '/einsaetze/1/unfallhilfsstellen/9' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Angaben' }));
    expect(await screen.findByText('ANGABEN bearbeitbar=true')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=angaben');
  });

  it('aufgelöst: Angaben nur zum Lesen', async () => {
    zeige('aufgeloest');
    expect(await screen.findByText('ANGABEN bearbeitbar=false')).toBeInTheDocument();
  });

  it('geänderte Angaben: ein Bereichswechsel fragt erst nach, „Bleiben“ behält die Bearbeitung', async () => {
    zeige('aktiv');
    await userEvent.click(await screen.findByRole('button', { name: 'ÄNDERN' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Material' }));
    const frage = await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' });
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=angaben');
    await userEvent.click(within(frage).getByRole('button', { name: 'Bleiben' }));
    expect(screen.getByText('ANGABEN bearbeitbar=true')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Angaben' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(screen.getByRole('tab', { name: 'Material' }));
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' })).getByRole(
        'button',
        { name: 'Verwerfen' },
      ),
    );
    expect(await screen.findByText('MATERIAL-TAB')).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=material');
  });

  // LLH-1947: React Query setzt `error` auch, wenn nur ein Neuabruf scheitert und die Daten noch
  // im Zwischenspeicher liegen. Dann bleiben Seite und Eingabe stehen, der Hinweis sagt es.
  it.each([
    ['der UHS', () => vi.mocked(ladeUhs).mockRejectedValue(new ApiError(500, 'kaputt'))],
    ['des Einsatzes', () => vi.mocked(ladeEinsatz).mockRejectedValue(new ApiError(500, 'kaputt'))],
  ])(
    'gescheiterter Neuabruf %s: Seite und offene Eingabe bleiben, der Hinweis zeigt den alten Stand',
    async (_was, scheitere) => {
      const { qc } = zeige('aktiv');
      await userEvent.click(await screen.findByRole('button', { name: 'ÄNDERN' }));
      expect(screen.getByText('EINGABE-OFFEN')).toBeInTheDocument();

      scheitere();
      await act(() => qc.refetchQueries());

      expect(
        await screen.findByText('Aktualisierung fehlgeschlagen · Stand womöglich veraltet'),
      ).toBeInTheDocument();
      expect(screen.getByText('EINGABE-OFFEN')).toBeInTheDocument();
      expect(screen.queryByText('UHS konnte nicht geladen werden')).toBeNull();
      expect(screen.queryByText('Einsatz nicht gefunden oder kein Zugriff')).toBeNull();
    },
  );

  it('geänderte Angaben: auch die Kopfzahl des Materials fragt erst nach', async () => {
    vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
    vi.mocked(ladeEinsatz).mockResolvedValue({
      id: 1,
      bezeichnung: 'Lage',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    } as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({
      ...uhsBasis,
      status: 'aktiv',
      material: [
        {
          id: 1,
          bezeichnung: 'Posten 1',
          art: 'geraet',
          menge: 1,
          ausgegeben: 0,
          status: 'defekt',
          uhs_id: 9,
        },
      ],
    } as unknown as Awaited<ReturnType<typeof ladeUhs>>);
    renderBei('/einsaetze/1/unfallhilfsstellen/9?bereich=angaben');
    await userEvent.click(await screen.findByRole('button', { name: 'ÄNDERN' }));
    await userEvent.click(await screen.findByRole('link', { name: '1 Posten · 1 Ausfall' }));
    expect(
      await screen.findByRole('dialog', { name: 'Ungespeicherte Änderungen' }),
    ).toBeInTheDocument();
    expect(aktuellerPfad()).toBe('/einsaetze/1/unfallhilfsstellen/9?bereich=angaben');
    vi.mocked(ladeModulFreigaben).mockReset();
  });

  it('am gekoppelten UHS-Gerät: kein Bereich „Angaben“, `?bereich=angaben` zeigt die Belegung', async () => {
    server.use(
      http.get('/api/auth/me', () =>
        HttpResponse.json({
          id: 9,
          anzeigename: 'UHS Nord · Laptop',
          benutzername: 'geraet-3',
          system_rolle: 'keiner',
          org_rolle: 'keine',
          aktiv: true,
          erstellt_at: '2026-10-04',
          totp_aktiviert: false,
          passwort_gesetzt: false,
          geraet: {
            kopplung_id: 3,
            einsatz_id: 1,
            ansicht: 'uhs-laptop',
            uhs_id: 9,
            stelle: 'UHS Nord',
            bezeichnung: 'Laptop',
            laeuft_ab_at: '2026-10-05 12:00:00',
          },
        }),
      ),
    );
    zeige('aktiv');
    expect(await screen.findByText('GRUNDRISS')).toBeInTheDocument();
    expect(screen.queryByText(/ANGABEN/)).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Angaben' })).not.toBeInTheDocument();
  });

  it('ohne Schreibrecht: Angaben nur zum Lesen', async () => {
    zeige('aktiv', { meine_rolle: 'beobachter' });
    expect(await screen.findByText('ANGABEN bearbeitbar=false')).toBeInTheDocument();
  });
});

describe('UhsDetailPage — Rückfragen nennen die Handlung (LFH-960)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhsBasis = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };

  it('aktiv: „Unfallhilfsstelle auflösen“ bestätigt rot und löst erst dann auf', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({ ...uhsBasis, status: 'aktiv' } as unknown as Awaited<
      ReturnType<typeof ladeUhs>
    >);
    vi.mocked(setzeUhsStatus).mockClear();
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await aufloesenWaehlen();
    const ok = await screen.findByRole('button', { name: 'Unfallhilfsstelle auflösen' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    expect(screen.queryByRole('button', { name: 'OK' })).not.toBeInTheDocument();
    expect(setzeUhsStatus).not.toHaveBeenCalled();
    await userEvent.click(ok);
    await waitFor(() => expect(setzeUhsStatus).toHaveBeenCalledWith(1, 9, 'aufgeloest'));
  });

  it('geplant: „Unfallhilfsstelle stornieren“ bestätigt rot und storniert erst dann', async () => {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({ ...uhsBasis, status: 'geplant' } as unknown as Awaited<
      ReturnType<typeof ladeUhs>
    >);
    vi.mocked(storniereUhs).mockClear();
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await stornierenWaehlen();
    expect(await screen.findByText('Unfallhilfsstelle stornieren?')).toBeInTheDocument();
    const ok = screen.getByRole('button', { name: 'Unfallhilfsstelle stornieren' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    expect(screen.queryByRole('button', { name: 'OK' })).not.toBeInTheDocument();
    expect(storniereUhs).not.toHaveBeenCalled();
    await userEvent.click(ok);
    await waitFor(() => expect(storniereUhs).toHaveBeenCalledWith(1, 9));
  });
});

describe('UhsDetailPage — Ablehnung im Seitenhinweis (LFH-1077)', () => {
  const einsatz = {
    id: 1,
    bezeichnung: 'Lage',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  };
  const uhsBasis = {
    id: 9,
    einsatz_id: 1,
    bezeichnung: 'UHS Nord',
    typ: 'patientenablage',
    standort: 'Halle 1',
    notiz: null,
    material: [],
    plaetze: [],
    belegungen: [],
  };
  /** Der Hinweis-Slot des Seitenkopfs. */
  const hinweis = () => document.querySelector<HTMLElement>('[data-lfh="seiten-beschreibung"]');

  function geplant() {
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz as Awaited<ReturnType<typeof ladeEinsatz>>);
    vi.mocked(ladeUhs).mockResolvedValue({ ...uhsBasis, status: 'geplant' } as unknown as Awaited<
      ReturnType<typeof ladeUhs>
    >);
  }

  it('Status: der Grund steht im Seitenhinweis, kein Toast', async () => {
    geplant();
    vi.mocked(setzeUhsStatus).mockReset();
    vi.mocked(setzeUhsStatus).mockRejectedValueOnce(new ApiError(409, 'Keine Plätze angelegt'));
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await userEvent.click(await screen.findByRole('button', { name: 'In Betrieb nehmen' }));

    const grund = await within(hinweis()!).findByRole('alert');
    expect(grund).toHaveTextContent('Keine Plätze angelegt');
    expect(grund).toHaveTextContent('Status nicht geändert');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Status: das nächste Absenden räumt den Grund, solange die Antwort aussteht', async () => {
    geplant();
    vi.mocked(setzeUhsStatus).mockReset();
    vi.mocked(setzeUhsStatus)
      .mockRejectedValueOnce(new ApiError(409, 'Keine Plätze angelegt'))
      .mockImplementationOnce(() => new Promise(() => {}));
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await userEvent.click(await screen.findByRole('button', { name: 'In Betrieb nehmen' }));
    await within(hinweis()!).findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'In Betrieb nehmen' }));

    await waitFor(() => expect(hinweis()).toBeNull());
  });

  it('Storno: der Grund steht im Seitenhinweis, „In Betrieb nehmen“ räumt ihn', async () => {
    geplant();
    vi.mocked(storniereUhs).mockReset();
    vi.mocked(storniereUhs).mockRejectedValueOnce(new ApiError(409, 'UHS hat Belegungen'));
    vi.mocked(setzeUhsStatus).mockReset();
    vi.mocked(setzeUhsStatus).mockImplementationOnce(() => new Promise(() => {}));
    renderBei('/einsaetze/1/unfallhilfsstellen/9');

    await stornierenWaehlen();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Unfallhilfsstelle stornieren' }),
    );

    const grund = await within(hinweis()!).findByRole('alert');
    expect(grund).toHaveTextContent('UHS hat Belegungen');
    expect(grund).toHaveTextContent('Nicht storniert');
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    // Derselbe Slot, die zuletzt begonnene Handlung zählt.
    await userEvent.click(screen.getByRole('button', { name: 'In Betrieb nehmen' }));
    await waitFor(() => expect(hinweis()).toBeNull());
  });

  it('Wechsel zu einer anderen UHS: der Grund der vorigen bleibt nicht stehen', async () => {
    /** Die Route hat keinen `key`: dieselbe Seite zeigt nach dem Wechsel die nächste UHS. */
    function Wechsel() {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" onClick={() => void navigate('/einsaetze/1/unfallhilfsstellen/8')}>
            Zur zweiten UHS
          </button>
          <button type="button" onClick={() => void navigate('/einsaetze/1/unfallhilfsstellen/9')}>
            Zur ersten UHS
          </button>
        </>
      );
    }
    geplant();
    vi.mocked(ladeUhs).mockImplementation(
      async (_einsatz, id) =>
        ({ ...uhsBasis, id, status: 'geplant' }) as unknown as Awaited<ReturnType<typeof ladeUhs>>,
    );
    vi.mocked(setzeUhsStatus).mockReset();
    vi.mocked(setzeUhsStatus).mockRejectedValueOnce(new ApiError(409, 'Keine Plätze angelegt'));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AntApp>
          <AuthProvider>
            <MemoryRouter initialEntries={['/einsaetze/1/unfallhilfsstellen/9']}>
              <Wechsel />
              <Routes>
                <Route
                  path="/einsaetze/:id/unfallhilfsstellen/:uhsId"
                  element={<UhsDetailPage />}
                />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </AntApp>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'In Betrieb nehmen' }));
    await within(hinweis()!).findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: 'Zur zweiten UHS' }));
    await waitFor(() => expect(vi.mocked(ladeUhs)).toHaveBeenCalledWith(1, 8));
    await screen.findByRole('button', { name: 'In Betrieb nehmen' });
    expect(hinweis()).toBeNull();

    // Zurück zur ersten, deren Daten im Cache liegen: kein Ladezustand dazwischen. Der Grundriss
    // (und die Reiter) tragen die UHS als `key` und werden trotzdem neu gebaut; ihre Gründe gehen.
    const vorher = screen.getByTestId('grundriss').dataset.instanz;
    await userEvent.click(screen.getByRole('button', { name: 'Zur ersten UHS' }));
    await waitFor(() => expect(screen.getByTestId('grundriss').dataset.instanz).not.toBe(vorher));
  });
});

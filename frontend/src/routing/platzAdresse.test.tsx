import { act, render, waitFor } from '@testing-library/react';
import {
  createBrowserRouter,
  createMemoryRouter,
  RouterProvider,
  useBlocker,
  useLocation,
} from 'react-router';
import { describe, expect, it } from 'vitest';
import {
  akteAuf,
  goOhneDruck,
  isGleicheSeite,
  isOhneDruck,
  platzStandVonAussen,
  usePlatzAdresse,
} from './platzAdresse';

/** Eine Liste mit Filter in der Adresse; die Akte steht an einer eigenen Adresse. */
function start(eintraege: string[] = ['/vorher', '/kraefte?frage=offen']) {
  const stand: { platz?: ReturnType<typeof usePlatzAdresse> } = {};
  function Seite() {
    stand.platz = usePlatzAdresse('/kraefte?frage=offen');
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: <Seite /> }], {
    initialEntries: eintraege,
    initialIndex: eintraege.length - 1,
  });
  render(<RouterProvider router={router} />);
  return {
    router,
    hier: () => router.state.location.pathname + router.state.location.search,
    open: (pfad: string) => act(async () => stand.platz!.open(pfad)),
    ersetze: (pfad: string) =>
      act(async () => void goOhneDruck(() => stand.platz!.open(pfad, { ersetzt: true }))),
    close: () => act(async () => stand.platz!.close()),
    geoeffnet: () => stand.platz!.geoeffnet,
    closeRoh: () => stand.platz!.close(),
    openRoh: (pfad: string) => stand.platz!.open(pfad),
    zurueck: () => act(() => router.navigate(-1)),
    vor: () => act(() => router.navigate(1)),
  };
}

describe('Der offene Platz in der Adresse', () => {
  it('Öffnen ist ein Schritt im Verlauf, Zurück schließt', async () => {
    const s = start();
    await s.open('/einheiten/5');
    expect(s.hier()).toBe('/einheiten/5');
    await s.zurueck();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('Schließen geht zur Liste zurück, dahinter bleibt keine offene Akte im Weg', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/6');
    await s.open('/einheiten/7');
    expect(s.hier()).toBe('/einheiten/7');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it.each([
    [49, '/vorher'],
    [50, '/einheiten/49'],
    [55, '/einheiten/54'],
  ])(
    'nach %i Akten schließt es auch: ab 50 liegt die Liste nicht mehr im Verlauf, sie ersetzt die Akte',
    async (anzahl, dahinter) => {
      const s = start();
      for (let i = 1; i <= anzahl; i++) await s.open(`/einheiten/${i}`);
      await s.close();
      expect(s.hier()).toBe('/kraefte?frage=offen');
      await s.zurueck();
      expect(s.hier()).toBe(dahinter);
    },
  );

  it('zwischen zwei Akten führt Zurück zur vorigen, und Schließen zählt richtig weiter', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/6');
    await s.zurueck();
    expect(s.hier()).toBe('/einheiten/5');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('tritt eine Akte an die Stelle der offenen, führt Zurück davor, und Schließen zählt richtig', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/kraefte?neu');
    await s.ersetze('/einheiten/6');
    expect(s.hier()).toBe('/einheiten/6');
    await s.zurueck();
    expect(s.hier()).toBe('/einheiten/5');
    await s.vor();
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('auch an die Stelle einer direkt geöffneten', async () => {
    const s = start(['/vorher', '/kraefte?neu']);
    await s.ersetze('/einheiten/6');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
    await s.vor();
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('direkt geöffnet ersetzt Schließen den Eintrag, statt die App zu verlassen', async () => {
    const s = start(['/vorher', '/einheiten/5']);
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('auch nach einer zweiten Akte hinter der direkt geöffneten', async () => {
    const s = start(['/vorher', '/einheiten/5']);
    await s.open('/einheiten/6');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('dieselbe Akte noch einmal gedrückt ist kein Schritt', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/5');
    await s.zurueck();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('zweimal schnell geschlossen verlässt die Seite nicht', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await act(async () => {
      // Beide Drücke fallen, bevor der Router den Rückschritt gezeichnet hat.
      s.closeRoh();
      s.closeRoh();
    });
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.vor();
    expect(s.hier()).toBe('/einheiten/5');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('nach einem Filter neben der offenen Akte führt Schließen zur gefilterten Liste', async () => {
    let grund = '/kraefte';
    const platz: { jetzt?: ReturnType<typeof usePlatzAdresse> } = {};
    function Seite() {
      platz.jetzt = usePlatzAdresse(grund);
      return null;
    }
    const router = createMemoryRouter([{ path: '*', element: <Seite /> }], {
      initialEntries: ['/kraefte'],
    });
    render(<RouterProvider router={router} />);
    await act(async () => platz.jetzt!.open('/kraefte?einheit=5'));
    grund = '/kraefte?frage=offen';
    // Auch wer den `state` des Eintrags mitnimmt: Er gehört zur Liste ohne Filter.
    await act(() =>
      router.navigate('/kraefte?einheit=5&frage=offen', {
        replace: true,
        state: router.state.location.state,
      }),
    );
    await act(async () => platz.jetzt!.open('/kraefte?einheit=6&frage=offen'));
    await act(async () => platz.jetzt!.close());
    expect(router.state.location.search).toBe('?frage=offen');
  });

  it('meldet jedes Öffnen, sobald seine Adresse gilt, auch dieselbe noch einmal', async () => {
    const s = start(['/kraefte?frage=offen']);
    expect(s.geoeffnet()).toBeNull();
    await s.open('/einheiten/5');
    const erstes = s.geoeffnet();
    expect(erstes).not.toBeNull();
    await s.open('/einheiten/5');
    expect(s.geoeffnet()).not.toBeNull();
    expect(s.geoeffnet()).not.toBe(erstes);
    // Von selbst da: über Zurück, einen Link, nach dem Laden.
    await s.zurueck();
    expect(s.geoeffnet()).toBeNull();
  });

  it('nach „Bleiben“ in der Verlassen-Rückfrage schließt der nächste Druck wieder', async () => {
    window.history.replaceState(null, '', '/kraefte');
    const platz: { jetzt?: ReturnType<typeof usePlatzAdresse> } = {};
    let blocker!: ReturnType<typeof useBlocker>;
    function Seite() {
      platz.jetzt = usePlatzAdresse('/kraefte');
      blocker = useBlocker(({ currentLocation }) => currentLocation.pathname === '/einheiten/5');
      return null;
    }
    // Der Verlauf des Browsers: Der abgelehnte Schritt geht wirklich hin und wieder her.
    const router = createBrowserRouter([{ path: '*', element: <Seite /> }]);
    render(<RouterProvider router={router} />);
    await act(async () => platz.jetzt!.open('/einheiten/5'));
    for (let i = 0; i < 2; i++) {
      act(() => platz.jetzt!.close());
      await waitFor(() => expect(blocker.state).toBe('blocked'));
      await waitFor(() => expect(window.location.pathname).toBe('/einheiten/5'));
      act(() => blocker.reset!());
      expect(blocker.state).toBe('unblocked');
    }
    act(() => platz.jetzt!.close());
    await waitFor(() => expect(blocker.state).toBe('blocked'));
    act(() => blocker.proceed!());
    await waitFor(() => expect(router.state.location.pathname).toBe('/kraefte'));
    router.dispose();
  });
});

describe('Ein Platz, den eine andere Seite öffnet (LLH-2773)', () => {
  const spring = async () => {
    const s = start(['/vorher', '/etb?q=Deich']);
    await act(() =>
      s.router.navigate('/kraefte?frage=offen&erteilen=5', {
        state: platzStandVonAussen('/kraefte?frage=offen'),
      }),
    );
    return s;
  };

  it('Schließen führt mit einem Schritt auf die Seite, von der er kam', async () => {
    const s = await spring();
    await s.close();
    expect(s.hier()).toBe('/etb?q=Deich');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('auch aus dem, was an seine Stelle tritt', async () => {
    const s = await spring();
    await s.ersetze('/kraefte?frage=offen&auftrag=9');
    await s.close();
    expect(s.hier()).toBe('/etb?q=Deich');
  });

  it('was jemand daneben aus der Liste öffnet, schließt zur Liste', async () => {
    const s = await spring();
    await s.open('/kraefte?frage=offen&auftrag=3');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('beginnt oben, wie jede andere Seite', async () => {
    const s = start(['/etb?q=Deich']);
    const davor = s.router.state.location;
    await act(() =>
      s.router.navigate('/kraefte?erteilen=5', { state: platzStandVonAussen('/kraefte') }),
    );
    expect(isGleicheSeite(davor, s.router.state.location)).toBe(false);
  });
});

describe('Eine Adresse, verschieden geschrieben', () => {
  /** Der Browser kodiert, was im Verlauf steht; der Verlauf im Speicher ließe es roh. */
  function startImBrowser(grund: string) {
    window.history.replaceState(null, '', grund);
    const platz: { jetzt?: ReturnType<typeof usePlatzAdresse> } = {};
    let schritte = 0;
    function Seite() {
      platz.jetzt = usePlatzAdresse(grund);
      return null;
    }
    const router = createBrowserRouter([{ path: '*', element: <Seite /> }]);
    router.subscribe((s) => void (s.navigation.state === 'idle' && schritte++));
    render(<RouterProvider router={router} />);
    return {
      router,
      open: (pfad: string) => act(async () => platz.jetzt!.open(pfad)),
      close: () => act(async () => platz.jetzt!.close()),
      geoeffnet: () => platz.jetzt!.geoeffnet,
      schritte: () => schritte,
      hier: () => window.location.pathname + window.location.search,
    };
  }

  it.each([
    ['nur die Angabe', '/kraefte', '?einheit=6', '/kraefte?einheit=6'],
    [
      'ein Umlaut',
      '/kraefte?frage=für',
      '/kraefte?frage=für&einheit=6',
      '/kraefte?frage=f%C3%BCr&einheit=6',
    ],
    ['ein Umlaut im Pfad', '/kräfte', '/kräfte/6', '/kr%C3%A4fte/6'],
    [
      'ein Leerzeichen',
      '/kraefte?q=San Zug',
      '/kraefte?q=San+Zug&einheit=6',
      '/kraefte?q=San+Zug&einheit=6',
    ],
  ])('%s: Der Druck gilt, zweimal ist ein Schritt, Schließen führt zurück', async (...fall) => {
    const [, grund, pfad, ziel] = fall;
    const s = startImBrowser(grund);
    await s.open(pfad);
    expect(s.hier()).toBe(ziel);
    const erstes = s.geoeffnet();
    expect(erstes).not.toBeNull();
    const vorher = s.schritte();
    await s.open(pfad);
    expect(s.schritte()).toBe(vorher);
    expect(s.geoeffnet()).not.toBeNull();
    expect(s.geoeffnet()).not.toBe(erstes);
    await s.close();
    // Ein Rückschritt, kein neuer Eintrag: Zurück öffnete sonst, was eben geschlossen wurde.
    await waitFor(() => expect(s.router.state.historyAction).toBe('POP'));
    expect(s.hier()).not.toBe(ziel);
    s.router.dispose();
  });

  it('die Reihenfolge der Parameter macht keine andere Akte', async () => {
    const s = start();
    await s.open('/kraefte?frage=offen&einheit=6');
    await s.open('/kraefte?einheit=6&frage=offen');
    expect(s.geoeffnet()).not.toBeNull();
    await s.zurueck();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('nur die Angabe gehört zur Seite samt Filtern, auch neben einer Akte an eigener Adresse', async () => {
    const s = start(['/kraefte?frage=offen']);
    await s.open('/kraefte/5');
    await s.open('?einheit=6');
    expect(s.hier()).toBe('/kraefte?frage=offen&einheit=6');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('eine volle Adresse gilt wörtlich, auch ohne die Filter der Seite', async () => {
    const s = start();
    await s.open('/kraefte?einheit=6');
    expect(s.hier()).toBe('/kraefte?einheit=6');
  });
});

describe('Ein `open` von vor einem Filterwechsel', () => {
  /** Merkt sich `open` und wechselt dann den Filter der Seite. */
  async function start(vorher: string, danach: string) {
    let platz!: ReturnType<typeof usePlatzAdresse>;
    function Seite() {
      const { search } = useLocation();
      platz = usePlatzAdresse(`/kraefte${search}`);
      return null;
    }
    const router = createMemoryRouter([{ path: '*', element: <Seite /> }], {
      initialEntries: [`/kraefte${vorher}`],
    });
    render(<RouterProvider router={router} />);
    const { open } = platz;
    await act(() => router.navigate(`/kraefte${danach}`, { replace: true }));
    return async (pfad: string) => {
      await act(async () => open(pfad));
      return router.state.location.pathname + router.state.location.search;
    };
  }

  it.each([
    ['', '?frage=offen', '/kraefte?einheit=6', '/kraefte?frage=offen&einheit=6'],
    ['?frage=offen', '', '/kraefte?frage=offen&einheit=6', '/kraefte?einheit=6'],
    [
      '?frage=offen',
      '?frage=neu&q=x',
      '/kraefte?frage=offen&einheit=6',
      '/kraefte?frage=neu&q=x&einheit=6',
    ],
    ['?frage=offen', '?frage=neu', '?frage=offen&einheit=6', '/kraefte?frage=neu&einheit=6'],
    // Ohne die Filter von damals war das Absicht, und woanders gelten sie nicht.
    ['?frage=offen', '?frage=neu', '/kraefte?einheit=6', '/kraefte?einheit=6'],
    ['', '?frage=offen', '/material/6', '/material/6'],
  ])('Filter „%s“ → „%s“: %s öffnet %s', async (vorher, danach, pfad, ziel) => {
    const open = await start(vorher, danach);
    expect(await open(pfad)).toBe(ziel);
  });
});

describe('Ein Schritt, den niemand gedrückt hat', () => {
  it('ist beim Wechsel zu erkennen und danach wieder vergessen', async () => {
    const s = start();
    await s.open('/einheiten/5');
    const akte = s.router.state.location;
    const beimWechsel: boolean[] = [];
    s.router.subscribe(({ location }) => {
      if (location.key === akte.key) return;
      beimWechsel.push(
        isOhneDruck(akte.key, location),
        isOhneDruck(akte.key, { ...location, pathname: '/material' }),
        isOhneDruck('anderer', location),
      );
    });
    await act(async () => void goOhneDruck(s.closeRoh));
    expect(s.hier()).toBe('/kraefte?frage=offen');
    expect(beimWechsel).toEqual([true, false, false]);
    // Vor und mit Zurück denselben Weg: Das war jemand.
    await s.vor();
    beimWechsel.length = 0;
    await s.zurueck();
    expect(beimWechsel[0]).toBe(false);
  });

  const go = async (schritt: () => void) => {
    let folge: ReturnType<typeof goOhneDruck> | undefined;
    await act(async () => {
      folge = goOhneDruck(schritt);
    });
    return folge;
  };

  it('öffnet, ohne als Druck zu gelten, und nennt es, wenn die Adresse schon gilt', async () => {
    const s = start();
    await s.open('/einheiten/5');
    expect(await go(() => undefined)).toBeNull();
    expect(await go(() => s.openRoh('/einheiten/6'))).toBe('weiter');
    expect(s.hier()).toBe('/einheiten/6');
    expect(s.geoeffnet()).toBeNull();
    await s.open('/einheiten/6');
    expect(await go(() => s.openRoh('/einheiten/6'))).toBe('gleich');
    // Was jetzt dort steht, hat niemand aufgedrückt.
    expect(s.geoeffnet()).toBeNull();
  });

  it.each([
    ['/kraefte?einheit=6', 'ohne die Filter'],
    ['/kraefte?frage=neu&einheit=6', 'mit anderen Filtern'],
  ])('%s (%s) ist die Akte, die schon offen ist: Ihre Adresse bleibt', async (pfad) => {
    const s = start();
    await s.open('?einheit=6');
    expect(await go(() => s.openRoh(pfad))).toBe('gleich');
    expect(s.hier()).toBe('/kraefte?frage=offen&einheit=6');
  });

  it('wer schon weitergegangen ist, bleibt dort, auch bevor es gezeichnet ist', async () => {
    const s = start();
    await s.open('/einheiten/5');
    for (const schritt of [s.closeRoh, () => s.openRoh('/einheiten/6')]) {
      let folge: ReturnType<typeof goOhneDruck> | undefined;
      await act(async () => {
        void s.router.navigate('/etb');
        await Promise.resolve();
        expect(s.hier()).toBe('/etb');
        folge = goOhneDruck(schritt);
      });
      expect(folge).toBe('weiter');
      expect(s.hier()).toBe('/etb');
      await s.zurueck();
      expect(s.hier()).toBe('/einheiten/5');
    }
    // Ein Druck auf eine andere Akte gilt weiter als Druck.
    await act(async () => {
      s.openRoh('/einheiten/6');
      await Promise.resolve();
      expect(s.hier()).toBe('/einheiten/6');
      goOhneDruck(() => s.openRoh('/einheiten/7'));
    });
    expect(s.hier()).toBe('/einheiten/6');
    expect(s.geoeffnet()).not.toBeNull();
  });
});

describe('Akte derselben Seite', () => {
  it.each([
    ['/kraefte', '/kraefte/5', '/kraefte/5'],
    ['/kraefte?frage=offen', '/kraefte/5', '/kraefte/5?frage=offen'],
    ['/kraefte?frage=offen', '/kraefte?einheit=5', '/kraefte?frage=offen&einheit=5'],
    ['/kraefte?einheit=4', '/kraefte?einheit=5', '/kraefte?einheit=5'],
    ['/kraefte?frage=x', '/kraefte?nr=1&nr=2', '/kraefte?frage=x&nr=1&nr=2'],
  ])('auf %s führt %s zu %s, die Filter bleiben', (grund, pfad, ziel) => {
    expect(akteAuf(grund, pfad)).toBe(ziel);
  });

  it.each(['/kraefte', '/kraefte/aufnahme', '/kraefteuebersicht/5', '/material/5', '/kraefte/5/x'])(
    '%s ist auf /kraefte keine Akte',
    (pfad) => {
      expect(akteAuf('/kraefte?frage=offen', pfad)).toBeNull();
    },
  );
});

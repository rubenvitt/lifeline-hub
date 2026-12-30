import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { erzeugeQueryClient } from '../api/queryClient';
import type { EinsatzAnzeige, Einsatzart } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import type { SitzungsBenutzer } from '../auth/identitaet';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { ThemeModeProvider } from '../theme/ThemeModeProvider';
import EinsatzRahmenWahl, { isNeueOberflaeche } from './EinsatzRahmenWahl';

vi.mock('./useModulZaehler', async (original) => ({
  ...(await original<typeof import('./useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
const schrift = vi.hoisted(() => ({ load: vi.fn(() => Promise.resolve()) }));
vi.mock('../lebenslinie/schrift', () => ({ loadLebenslinieSchrift: schrift.load }));

/**
 * Die Wahl gilt bis zum nächsten Laden der Seite und liegt deshalb im Modul, je Benutzer und
 * Einsatz. Jeder Test ist ein eigener Benutzer und beginnt damit ohne Wahl.
 */
let nextId = 100;
let ich: SitzungsBenutzer;
/** Die Einsätze am Server; ein Test ändert sie im Betrieb. */
let einsaetze: Record<number, EinsatzAnzeige>;
let abrufe: string[];
let listenabrufe: number;

const einsatz = (id: number, einsatzart: Einsatzart): EinsatzAnzeige =>
  einsatzFixture({ id, bezeichnung: `Einsatz ${id}`, einsatzart });

function prepare(neueOberflaeche: boolean, einsatzart: Einsatzart) {
  ich = benutzerFixture({ id: nextId++, neue_oberflaeche: neueOberflaeche });
  einsaetze = { 7: einsatz(7, einsatzart), 8: einsatz(8, 'realeinsatz'), 9: einsatz(9, 'uebung') };
}

beforeEach(() => {
  schrift.load.mockClear();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  abrufe = [];
  listenabrufe = 0;
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(ich)),
    http.get('/api/incidents', () => {
      listenabrufe += 1;
      return HttpResponse.json(Object.values(einsaetze));
    }),
    http.get('/api/incidents/:id', ({ request, params }) => {
      abrufe.push(new URL(request.url).pathname);
      return HttpResponse.json(einsaetze[Number(params.id)]);
    }),
    http.get('/api/incidents/:id/module-access', ({ request }) => {
      abrufe.push(new URL(request.url).pathname);
      return HttpResponse.json(freigabenFixture());
    }),
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
  );
});

/** Eine Seite mit angefangenem Text; „Benutzer neu laden“ holt `me` wie nach einer Änderung. */
function Seite() {
  const { aktualisiere, benutzer } = useAuth();
  return (
    <div data-testid="seite" data-schalter={String(benutzer?.neue_oberflaeche)}>
      <input aria-label="Text" />
      <button onClick={() => void aktualisiere()}>Benutzer neu laden</button>
      {[7, 8, 9].map((id) => (
        <Link key={id} to={`/einsaetze/${id}/etb`}>{`Zu ${id}`}</Link>
      ))}
      <Link to="/profil">Profil</Link>
    </div>
  );
}

function renderWahl(client = undefined as ReturnType<typeof erzeugeQueryClient> | undefined) {
  return renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<EinsatzRahmenWahl />}>
            <Route path="etb" element={<Seite />} />
          </Route>
          <Route path="/einsaetze" element={<div>Einsatzliste</div>} />
          <Route path="/profil" element={<Link to="/einsaetze/7/etb">Zurück</Link>} />
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route: '/einsaetze/7/etb', client },
  );
}

const alt = () => document.querySelector('[data-lfh="rahmen-kopf"]');
const neu = () => document.querySelector<HTMLElement>('[data-lfh="ll-rahmen-kopf"]');
/** Live-Ströme des Einsatzes 7, ohne den der Organisation. */
const stroeme = () => FakeEventSource.instanzen.filter((q) => q.url.includes('/incidents/7/live'));
const click = (name: string, rolle: 'link' | 'button' = 'link') =>
  userEvent.click(screen.getByRole(rolle, { name }));

async function erwarteAlt() {
  expect(await screen.findByTestId('seite')).toBeInTheDocument();
  expect(alt()).not.toBeNull();
  expect(neu()).toBeNull();
}

async function erwarteNeu(name = 'Einsatz 7') {
  await waitFor(() => expect(neu()).toHaveTextContent(name));
  expect(await screen.findByTestId('seite')).toBeInTheDocument();
  expect(alt()).toBeNull();
}

describe('isNeueOberflaeche', () => {
  const an = benutzerFixture({ neue_oberflaeche: true });
  const geraet = {
    id: 1,
    bezeichnung: 'Tablet',
    ansicht: 'uhs-tablet',
    einsatz_id: 7,
    kopplung_id: 1,
    laeuft_ab_at: '2026-12-31 00:00:00',
  } as SitzungsBenutzer['geraet'];

  it.each<[string, SitzungsBenutzer | null, Einsatzart | null, boolean]>([
    ['Schalter an, Übung', an, 'uebung', true],
    ['Schalter an, echter Einsatz', an, 'realeinsatz', false],
    ['Schalter an, Sanitätsdienst', an, 'sanitaetsdienst', false],
    ['Schalter an, Einsatz lädt', an, null, false],
    ['Schalter aus, Übung', benutzerFixture(), 'uebung', false],
    ['gekoppeltes Gerät, Übung', { ...an, geraet }, 'uebung', false],
    ['nicht angemeldet', null, 'uebung', false],
  ])('%s', (_fall, benutzer, art, erwartet) => {
    expect(isNeueOberflaeche(benutzer, art ? einsatz(7, art) : undefined)).toBe(erwartet);
  });
});

describe('Wahl des Einsatzrahmens', () => {
  it('Schalter aus: der alte Rahmen steht, ohne auf den Einsatz zu warten', async () => {
    prepare(false, 'uebung');
    server.use(http.get('/api/incidents/7', () => new Promise<never>(() => {})));
    renderWahl();
    await waitFor(() => expect(alt()).not.toBeNull());
    expect(neu()).toBeNull();
    expect(schrift.load).not.toHaveBeenCalled();
  });

  it('Schalter an im echten Einsatz: der alte Rahmen, ohne die neue Schrift', async () => {
    prepare(true, 'realeinsatz');
    renderWahl();
    await erwarteAlt();
    expect(schrift.load).not.toHaveBeenCalled();
  });

  it('Schalter an in einer Übung: der neue Rahmen, die alte Seite außerhalb der Wurzel `ll`', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    expect(schrift.load).toHaveBeenCalled();
    expect(neu()).toHaveClass('ll');
    expect(neu()).toHaveAttribute('data-licht', 'daemmerung');
    expect(neu()).toHaveAttribute('data-hand', 'maus');
    expect(screen.getByTestId('seite').closest('.ll')).toBeNull();
    expect(screen.getByTestId('seite').closest('main')).toHaveAttribute(
      'data-lfh',
      'sprungziel-inhalt',
    );
  });

  it('„Umstände“ geht im Kopf auf und bleibt beim Wählen offen; Druck daneben, Knopf und Esc schließen', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    const knopf = screen.getByRole('button', { name: 'Umstände' });
    const blatt = () => screen.queryByRole('complementary', { name: 'Umstände' });
    expect(blatt()).toBeNull();

    await userEvent.click(knopf);
    expect(blatt()).toHaveFocus();
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'Nacht' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Handschuh' }));
    expect(blatt()).toBeInTheDocument();
    // Bis eine Seite sich als neu anmeldet, ist jede alt: höchstens Dämmerung.
    expect(neu()).toHaveAttribute('data-licht', 'daemmerung');
    expect(neu()).toHaveAttribute('data-hand', 'handschuh');
    expect(localStorage.getItem('lifeline-hub.nacht')).toBe('1');

    await userEvent.keyboard('{Escape}');
    expect(blatt()).toBeNull();
    expect(knopf).toHaveFocus();

    await userEvent.click(knopf);
    await userEvent.click(knopf);
    expect(blatt()).toBeNull();

    await userEvent.click(knopf);
    await userEvent.click(screen.getByLabelText('Text'));
    expect(blatt()).toBeNull();
    expect(screen.getByLabelText('Text')).toHaveFocus();
  });

  it('„Umstände“ schließt auch mit Esc am Knopf und mit Tab auf die Seite', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    const knopf = screen.getByRole('button', { name: 'Umstände' });
    const blatt = () => screen.queryByRole('complementary', { name: 'Umstände' });
    await userEvent.click(knopf);
    await userEvent.tab({ shift: true });
    expect(knopf).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(blatt()).toBeNull();
    expect(knopf).toHaveFocus();

    await userEvent.click(knopf);
    screen.getByRole('button', { name: 'Heller' }).focus();
    await userEvent.tab();
    expect(blatt()).toBeNull();
    // Hinter dem Blatt kommt die Ortszeile, dann die Seite.
    expect(document.activeElement?.closest('[data-lfh="ll-ortszeile"]')).not.toBeNull();
  });

  it('ein gesperrtes Modul bleibt auch im neuen Rahmen zu', async () => {
    prepare(true, 'uebung');
    server.use(
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ etb: { zugriff: false } })),
      ),
    );
    renderWahl();
    await waitFor(() => expect(neu()).not.toBeNull());
    // Im Inhalt: Auch die Zeitlinie sagt, dass sie die Einträge nicht zeigen darf.
    expect(
      await within(screen.getByRole('main')).findByText(/nicht freigegeben|gesperrt/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('seite')).toBeNull();
  });

  it('solange der Einsatz lädt, steht das Gerippe, weder alt noch neu und ohne Live-Strom', async () => {
    prepare(true, 'uebung');
    let antworten!: () => void;
    const bereit = new Promise<void>((r) => (antworten = r));
    server.use(
      http.get('/api/incidents/7', async () => {
        await bereit;
        return HttpResponse.json(einsaetze[7]);
      }),
    );
    renderWahl();
    const gerippe = await screen.findByTestId('rahmen-gerippe');
    // Balken und Knopf erscheinen erst nach 120 ms: Lädt der Einsatz schneller, blitzt nichts.
    expect(gerippe.querySelector('.lfh-skelett--verzoegert')).not.toBeNull();
    expect(
      within(gerippe).getByRole('button', { name: 'Zur Einsatzliste' }).closest('.lfh-verzoegert'),
    ).not.toBeNull();
    expect(alt()).toBeNull();
    expect(neu()).toBeNull();
    expect(stroeme()).toHaveLength(0);
    antworten();
    await erwarteNeu();
    expect(screen.queryByTestId('rahmen-gerippe')).toBeNull();
  });

  it('lädt der Einsatz nicht, steht die Sackgasse; „Erneut“ führt in den neuen Rahmen', async () => {
    prepare(true, 'uebung');
    server.use(
      http.get('/api/incidents/7', () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    renderWahl();
    await userEvent.click(await screen.findByRole('button', { name: /erneut|wiederholen/i }));
    await erwarteNeu();
  });

  it('eine verbogene Kennung führt auf die Einsatzliste', async () => {
    prepare(true, 'uebung');
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id" element={<EinsatzRahmenWahl />} />
        <Route path="/einsaetze" element={<div>Einsatzliste</div>} />
      </Routes>,
      { route: '/einsaetze/abc' },
    );
    expect(await screen.findByText('Einsatzliste')).toBeInTheDocument();
  });
});

/**
 * Die Einsatzart lässt sich ändern (`PATCH /api/incidents/{id}`), und Liste wie Einsatz können von
 * der Platte kommen (Lagebild ohne Netz). Ein vorgehaltener Stand darf deshalb nur zum alten Rahmen
 * führen; der neue braucht die Antwort des Servers, solange einer antworten kann.
 */
describe('Vorgehaltener Stand', () => {
  const VOR_EINER_STUNDE = () => ({ updatedAt: Date.now() - 3_600_000 });
  let client: ReturnType<typeof erzeugeQueryClient>;
  /** Hält die Antwort auf den Einsatz an, bis der Test sie freigibt. */
  let release: () => void;

  beforeEach(() => {
    client = erzeugeQueryClient();
    const gate = new Promise<void>((r) => (release = r));
    server.use(
      http.get('/api/incidents/7', async () => {
        await gate;
        return HttpResponse.json(einsaetze[7]);
      }),
    );
  });
  afterEach(() => setzeOnline(true));

  const seedListe = (art: Einsatzart) =>
    client.setQueryData(globalKeys.einsaetze(), [einsatz(8, 'uebung'), einsatz(7, art)]);
  const seedEinsatz = (art: Einsatzart) =>
    client.setQueryData(einsatzKeys.einsatz(7), einsatz(7, art), VOR_EINER_STUNDE());

  it('steht der Einsatz als echt in der geladenen Liste, steht der alte Rahmen sofort', async () => {
    prepare(true, 'realeinsatz');
    seedListe('realeinsatz');
    renderWahl(client);
    await waitFor(() => expect(alt()).not.toBeNull());
    expect(screen.queryByTestId('rahmen-gerippe')).toBeNull();
    expect(neu()).toBeNull();
  });

  it('die Liste sagt noch Übung, der Einsatz ist inzwischen echt: der alte Rahmen', async () => {
    prepare(true, 'realeinsatz');
    seedListe('uebung');
    renderWahl(client);
    expect(await screen.findByTestId('rahmen-gerippe')).toBeInTheDocument();
    release();
    await erwarteAlt();
    expect(schrift.load).not.toHaveBeenCalled();
  });

  it('auch der vorgehaltene Einsatz sagt noch Übung: der alte Rahmen', async () => {
    prepare(true, 'realeinsatz');
    seedEinsatz('uebung');
    renderWahl(client);
    expect(await screen.findByTestId('rahmen-gerippe')).toBeInTheDocument();
    release();
    await erwarteAlt();
    expect(schrift.load).not.toHaveBeenCalled();
  });

  it('scheitert der Abruf, entscheidet die vorgehaltene Übung nichts: erst „Erneut“, dann der alte Rahmen', async () => {
    prepare(true, 'realeinsatz');
    seedEinsatz('uebung');
    server.use(
      http.get('/api/incidents/7', () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    renderWahl(client);
    const erneut = await screen.findByRole('button', { name: /erneut|wiederholen/i });
    expect(neu()).toBeNull();
    release();
    await userEvent.click(erneut);
    await erwarteAlt();
    expect(schrift.load).not.toHaveBeenCalled();
  });

  /**
   * Nach einem Neuladen ohne Server hält sich der Browser für verbunden: Der Abruf scheitert, statt
   * anzuhalten. Der erste Fehlversuch genügt, die Wiederholungen dauern gut drei Sekunden.
   */
  it.each<[string, () => Response, number]>([
    ['Netzfehler', () => HttpResponse.error(), 1],
    // Ein 502 wiederholt die App nicht; der zweite Abruf ist der des neuen Rahmens.
    ['Gateway ohne Server', () => new HttpResponse(null, { status: 502 }), 2],
  ])(
    '%s: schon der erste Fehlversuch gibt der alten vorgehaltenen Übung den neuen Rahmen',
    async (_fall, antwort, hoechstens) => {
      prepare(true, 'uebung');
      seedEinsatz('uebung');
      let versuche = 0;
      server.use(
        http.get('/api/incidents/7', () => {
          versuche += 1;
          return antwort();
        }),
      );
      renderWahl(client);
      await waitFor(() => expect(neu()).toHaveTextContent('Einsatz 7'));
      expect(versuche).toBeLessThanOrEqual(hoechstens);
      expect(alt()).toBeNull();
      expect(screen.queryByText('Einsatz konnte nicht geladen werden')).toBeNull();
    },
  );

  it('ohne vorgehaltenen Einsatz bleibt es bei der Sackgasse', async () => {
    prepare(true, 'uebung');
    server.use(http.get('/api/incidents/7', () => HttpResponse.error()));
    renderWahl();
    expect(await screen.findByText('Einsatz konnte nicht geladen werden')).toBeInTheDocument();
    expect(neu()).toBeNull();
  });

  it('hängt der Abruf, gilt die vorgehaltene Übung nach 3 s; antwortet der Server später „echt“, bleibt der Rahmen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      prepare(true, 'realeinsatz');
      einsaetze[7] = { ...einsaetze[7], bezeichnung: 'Jetzt echt' };
      seedEinsatz('uebung');
      renderWahl(client);
      expect(await screen.findByTestId('rahmen-gerippe')).toBeInTheDocument();
      await waitFor(() => expect(client.isFetching()).toBe(1));
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(neu()).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      await erwarteNeu();
      await userEvent
        .setup({ advanceTimers: vi.advanceTimersByTime })
        .type(screen.getByLabelText('Text'), 'angefangen');
      release();
      await erwarteNeu('Jetzt echt');
      expect(screen.getByLabelText('Text')).toHaveValue('angefangen');
    } finally {
      vi.useRealTimers();
    }
  });

  it('nach einem 500 entscheidet auch die Frist nichts: „Erneut“ wartet auf den Server', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      prepare(true, 'realeinsatz');
      seedEinsatz('uebung');
      server.use(
        http.get('/api/incidents/7', () => new HttpResponse(null, { status: 500 }), { once: true }),
      );
      renderWahl(client);
      const erneut = await screen.findByRole('button', { name: /erneut|wiederholen/i });
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(erneut);
      await waitFor(() => expect(client.isFetching()).toBe(1));
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(neu()).toBeNull();
      release();
      await erwarteAlt();
      expect(schrift.load).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('die Liste sagt noch echt, der Einsatz ist inzwischen eine Übung: der alte Rahmen bleibt', async () => {
    prepare(true, 'uebung');
    seedListe('realeinsatz');
    renderWahl(client);
    release();
    await erwarteAlt();
    await waitFor(() => expect(document.title).toContain('ÜBUNG'));
    await erwarteAlt();
  });

  it('ohne Netz gilt die vorgehaltene Übung: der neue Rahmen', async () => {
    prepare(true, 'uebung');
    seedEinsatz('uebung');
    setzeOnline(false);
    renderWahl(client);
    await waitFor(() => expect(neu()).toHaveTextContent('Einsatz 7'));
  });

  it('ohne vorgehaltenen Stand ruft die Wahl die Liste nicht ab, und das Gerippe führt zur Einsatzliste', async () => {
    prepare(true, 'uebung');
    renderWahl(client);
    expect(await screen.findByTestId('rahmen-gerippe')).toBeInTheDocument();
    expect(listenabrufe).toBe(0);
    await click('Zur Einsatzliste', 'button');
    expect(await screen.findByText('Einsatzliste')).toBeInTheDocument();
  });
});

describe('Die Wahl bleibt bis zum nächsten Laden der Seite', () => {
  it.each([
    { von: true, name: 'neu', erwarte: () => erwarteNeu() },
    { von: false, name: 'alt', erwarte: () => erwarteAlt() },
  ])(
    '$name: der Schalter wechselt im Betrieb, der Text bleibt stehen',
    async ({ von, erwarte }) => {
      prepare(von, 'uebung');
      renderWahl();
      await erwarte();
      await userEvent.type(screen.getByLabelText('Text'), 'angefangen');

      ich = { ...ich, neue_oberflaeche: !von };
      await click('Benutzer neu laden', 'button');
      await waitFor(() =>
        expect(screen.getByTestId('seite')).toHaveAttribute('data-schalter', String(!von)),
      );
      await erwarte();
      expect(screen.getByLabelText('Text')).toHaveValue('angefangen');
    },
  );

  it('das Übungskennzeichen wechselt im Betrieb: der Rahmen und der Text bleiben', async () => {
    prepare(true, 'uebung');
    const { client } = renderWahl();
    await erwarteNeu();
    await userEvent.type(screen.getByLabelText('Text'), 'angefangen');

    einsaetze[7] = { ...einsaetze[7], einsatzart: 'realeinsatz', bezeichnung: 'Jetzt echt' };
    await client.invalidateQueries({ queryKey: einsatzKeys.einsatz(7) });
    await erwarteNeu('Jetzt echt');
    expect(screen.getByLabelText('Text')).toHaveValue('angefangen');
  });

  it('eine andere Person im selben Tab entscheidet neu', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    ich = benutzerFixture({ id: nextId++, neue_oberflaeche: false });
    await click('Benutzer neu laden', 'button');
    await waitFor(() => expect(alt()).not.toBeNull());
    await erwarteAlt();
  });

  it('auch nach einem Weg aus dem Einsatz und zurück', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    ich = { ...ich, neue_oberflaeche: false };
    await click('Benutzer neu laden', 'button');
    await waitFor(() =>
      expect(screen.getByTestId('seite')).toHaveAttribute('data-schalter', 'false'),
    );
    await click('Profil');
    await click('Zurück');
    await erwarteNeu();
  });

  it('ein anderer Einsatz entscheidet neu, mit dem Wert von jetzt', async () => {
    prepare(true, 'uebung');
    renderWahl();
    await erwarteNeu();
    await click('Zu 8');
    await waitFor(() => expect(alt()).not.toBeNull());
    await erwarteAlt();

    ich = { ...ich, neue_oberflaeche: false };
    await click('Benutzer neu laden', 'button');
    await waitFor(() =>
      expect(screen.getByTestId('seite')).toHaveAttribute('data-schalter', 'false'),
    );
    // Einsatz 9 ist eine Übung, der Schalter jetzt aus.
    await click('Zu 9');
    await waitFor(() => expect(document.title).toContain('Einsatz 9'));
    await erwarteAlt();
  });
});

describe('Wechsel zwischen zwei Übungen', () => {
  it('nichts geht in den anderen Einsatz mit: weder Angefangenes noch ein offenes Blatt', async () => {
    prepare(true, 'uebung');
    // Der Client der App: Er hält den Stand von 7, während 9 offen ist. Sonst lüde die Seite neu.
    renderWahl(erzeugeQueryClient());
    await erwarteNeu();
    await click('Zu 9');
    await erwarteNeu('Einsatz 9');
    // Ab hier ist die Wahl für beide getroffen: Kein Gerippe trennt sie mehr.
    await userEvent.type(screen.getByLabelText('Text'), 'aus 9');
    const alarme = () => screen.queryByRole('complementary', { name: 'Alarme und Eingänge' });
    await userEvent.click(within(neu()!).getByRole('button', { name: /^Alarme/ }));
    expect(alarme()).not.toBeNull();
    await click('Zu 7');
    await erwarteNeu('Einsatz 7');
    expect(screen.getByLabelText('Text')).toHaveValue('');
    expect(alarme()).toBeNull();
    // Der Strom von 9 ist zu, für 7 steht genau einer.
    expect(FakeEventSource.instanzen.filter((q) => !q.closed && /incidents/.test(q.url))).toEqual([
      ...stroeme().slice(-1),
    ]);
  });

  it('wer im Menü wählt, steht danach am Namen des Einsatzes', async () => {
    prepare(true, 'uebung');
    renderWahl(erzeugeQueryClient());
    await erwarteNeu();
    await click('Zu 9');
    await erwarteNeu('Einsatz 9');
    await userEvent.click(within(neu()!).getByRole('button', { name: /^Einsatz / }));
    const menue = screen.getByRole('navigation', { name: 'Einsatz wechseln' });
    await userEvent.click(await within(menue).findByRole('link', { name: /Einsatz 7/ }));
    await waitFor(() => expect(neu()).toHaveTextContent('Einsatz 7'));
    await waitFor(() =>
      expect(within(neu()!).getByRole('button', { name: /^Einsatz / })).toHaveFocus(),
    );
  });
});

describe('Wechsel zwischen zwei Einsätzen im alten Rahmen (LLH-2679)', () => {
  /** Der Name des Einsatzes im alten Kopf, als Knopf des Wechslers. */
  const name = () => document.querySelector<HTMLElement>('[data-lfh="kopf-einsatzname"] button');

  it('derselbe Weg wie Zurück und Vor: Angefangenes geht nicht in den anderen Einsatz', async () => {
    prepare(false, 'realeinsatz');
    renderWahl(erzeugeQueryClient());
    await erwarteAlt();
    await click('Zu 8');
    await waitFor(() => expect(name()).toHaveTextContent('Einsatz 8'));
    await click('Zu 7');
    await waitFor(() => expect(name()).toHaveTextContent('Einsatz 7'));
    // Beide sind jetzt geladen: Kein Laden trennt sie mehr, nur der eigene Rahmen.
    await userEvent.type(screen.getByLabelText('Text'), 'aus 7');
    await click('Zu 8');
    await waitFor(() => expect(name()).toHaveTextContent('Einsatz 8'));
    expect(screen.getByLabelText('Text')).toHaveValue('');
  });

  it.each([
    { fall: 'schon geladen', zoegern: false },
    { fall: 'der Server zögert', zoegern: true },
  ])('wer im Menü wählt, steht danach am Namen des Einsatzes: $fall', async ({ zoegern }) => {
    prepare(false, 'realeinsatz');
    let freigeben = () => {};
    if (zoegern) {
      const gehalten = new Promise<void>((weiter) => (freigeben = weiter));
      server.use(
        http.get('/api/incidents/8', async () => {
          await gehalten;
          return HttpResponse.json(einsaetze[8]);
        }),
      );
    }
    renderWahl(erzeugeQueryClient());
    await erwarteAlt();
    if (!zoegern) {
      await click('Zu 8');
      await waitFor(() => expect(name()).toHaveTextContent('Einsatz 8'));
      await click('Zu 7');
    }
    await waitFor(() => expect(name()).toHaveTextContent('Einsatz 7'));
    await userEvent.click(name()!);
    await userEvent.click(await screen.findByRole('menuitem', { name: /Einsatz 8/ }));
    if (zoegern) {
      await waitFor(() => expect(name()).toBeNull());
      freigeben();
    }
    await waitFor(() => expect(name()).toHaveTextContent('Einsatz 8'));
    await waitFor(() => expect(name()).toHaveFocus());
  });
});

describe('Der Kern läuft genau einmal', () => {
  it.each<[string, Einsatzart]>([
    ['neu', 'uebung'],
    ['alt', 'realeinsatz'],
  ])('%s: ein Live-Strom, ein Titel, jeder Abruf einmal', async (_name, art) => {
    prepare(true, art);
    // Die Vorgaben der App, nicht die des Testclients: dessen `staleTime` 0 lüde bei jedem
    // Einhängen neu, was die App in den ersten zehn Sekunden nicht tut.
    const setzer = vi.spyOn(document, 'title', 'set');
    renderWahl(erzeugeQueryClient());
    await (art === 'uebung' ? erwarteNeu() : erwarteAlt());
    await waitFor(() => expect(document.title).toContain('Einsatz 7'));
    const titel = setzer.mock.calls.map(([wert]) => wert);
    setzer.mockRestore();

    expect(stroeme()).toHaveLength(1);
    expect(stroeme()[0].closed).toBe(false);
    expect([...abrufe].sort()).toEqual(['/api/incidents/7', '/api/incidents/7/module-access']);
    expect(titel).toEqual([`${art === 'uebung' ? 'ÜBUNG · ' : ''}ETB · Einsatz 7 · lifeline-hub`]);
  });
});

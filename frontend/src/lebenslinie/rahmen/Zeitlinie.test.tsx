import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation, useNavigate, type NavigateFunction } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zoneSetzen, zoneZuruecksetzenFuerTests } from '../../alarm/alarmZoneSpeicher';
import { drawNummer } from '../../alarm/reihenfolge';
import { erzeugeQueryClient } from '../../api/queryClient';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag, EinsatzAnzeige, Erinnerung, ModulFreigaben } from '../../api/types';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { setzeLiveStatusFuerTest } from '../../live/liveStatusStore';
import { FakeEventSource } from '../../test/eventSource';
import { lagebildLoeschen } from '../../offline/lagebildSitzung';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { meHandler, server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite, setzeViewportHoehe } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import Rahmen from './Rahmen';

vi.mock('../../einsatz/useModulZaehler', async (original) => ({
  ...(await original<typeof import('../../einsatz/useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
vi.mock('../../hilfe/HilfeSeitenleisteProvider', () => ({
  useHilfeSeitenleiste: () => ({ oeffneHilfe: vi.fn(), offen: false }),
}));
const ton = vi.hoisted(() => vi.fn());
vi.mock('../../alarm/alarmTon', async (original) => ({
  ...(await original<typeof import('../../alarm/alarmTon')>()),
  spieleAlarmTon: ton,
}));
vi.mock('../schrift', () => ({ loadLebenslinieSchrift: () => Promise.resolve() }));

/** 21.09.2026, 1858 in Berlin. Die Uhr steht. */
const JETZT = new Date('2026-09-21T16:58:00Z');
const SATZ = 'Zuletzt 1855. Jetzt 1858. Als Nächstes 1918 Lagebesprechung.';

let einsatz: EinsatzAnzeige;
let freigaben: ModulFreigaben;
let auftraege: Auftrag[];
let erinnerungen: Erinnerung[];
/** Wire-Zeiten der Einträge im Tagebuch. */
let eintraege: string[];
/** Jede Abfrage unter `/api/incidents/7/`. */
let fragen: string[];

const auftrag = (id: number, frist_at: string) =>
  ({
    id,
    frist_at,
    auftrag_text: 'Erika Mustermann abholen',
    bearbeitungsstatus: 'offen',
  }) as unknown as Auftrag;

const count = (from: number, to: number) => {
  const counts = Array<number>(Math.ceil((to - from) / 300_000)).fill(0);
  for (const e of eintraege) counts[Math.floor((Date.parse(`${e}Z`) - from) / 300_000)] += 1;
  return counts;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: JETZT });
  localStorage.clear();
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  setzeViewportHoehe(900);
  einsatz = einsatzFixture({
    id: 7,
    bezeichnung: 'Starkregen',
    begonnen_at: '2026-09-21 12:00:00',
    naechste_lagebesprechung_at: '2026-09-21 17:18:00',
  });
  freigaben = freigabenFixture();
  auftraege = [];
  erinnerungen = [];
  eintraege = ['2026-09-21 14:00:00', '2026-09-21 16:55:00'];
  fragen = [];
  seite = null;
  server.use(
    meHandler(benutzerFixture()),
    http.get('/api/incidents', () => HttpResponse.json([einsatz])),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigaben)),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({ zeitzone: 'Europe/Berlin' })),
    http.get('/api/incidents/7/tasks', () => HttpResponse.json(auftraege)),
    http.get('/api/incidents/7/reminders', () => HttpResponse.json(erinnerungen)),
    http.get('/api/incidents/7/etb/timeline', ({ request }) => {
      const q = new URL(request.url).searchParams;
      const [from, to] = [Date.parse(q.get('from')!), Date.parse(q.get('to')!)];
      return HttpResponse.json({
        from: new Date(from).toISOString().slice(0, 19).replace('T', ' '),
        step_minutes: 5,
        counts: count(from, to),
      });
    }),
  );
  server.events.on('request:start', merkeFrage);
});
const merkeFrage = ({ request }: { request: Request }) => {
  fragen.push(new URL(request.url).pathname.replace('/api/incidents/7/', ''));
};
afterEach(() => {
  server.events.removeListener('request:start', merkeFrage);
  setzeOnline(true);
  act(() => setzeLiveStatusFuerTest('idle'));
  vi.useRealTimers();
});

let navigate: NavigateFunction;
function Ort() {
  const { pathname, search } = useLocation();
  navigate = useNavigate();
  return (
    <div data-testid="ort">
      {pathname + search}
      {seite}
    </div>
  );
}
/** Was die Seite unter dem Rahmen selbst abfragt. */
let seite: ReactNode;
interface Wo {
  breite?: number;
  hand?: string;
  route?: string;
  client?: QueryClient;
}
async function renderRahmen({
  breite = 1440,
  hand = 'maus',
  route = '/einsaetze/7/etb',
  client,
}: Wo = {}) {
  setzeViewportBreite(breite);
  localStorage.setItem(
    'lifeline-hub.dichte',
    { maus: 'kompakt', hand: 'komfortabel', handschuh: 'handschuh' }[hand]!,
  );
  const ergebnis = renderMitProviders(
    <ThemeModeProvider>
      <CommandPaletteProvider>
        <Routes>
          <Route path="/einsaetze/:id" element={<Rahmen einsatzId={7} />}>
            <Route path="*" element={<Ort />} />
          </Route>
          {/* Die Einsatzliste steht außerhalb des Rahmens. */}
          <Route path="/einsaetze" element={<Ort />} />
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route, client },
  );
  await screen.findByTestId('ort');
  act(() => FakeEventSource.instanzen.forEach((q) => q.onopen?.()));
  return ergebnis;
}

const linie = () => screen.queryByRole('region', { name: 'Zeitlinie' });
const satz = () => linie()?.querySelector('p')?.textContent;
const waitForSatz = (text: string | RegExp) =>
  waitFor(() =>
    typeof text === 'string' ? expect(satz()).toBe(text) : expect(satz()).toMatch(text),
  );
const ort = () => screen.getByTestId('ort').textContent;

describe('Zeitlinie', () => {
  it('sagt in einem Satz, was war, was ist und was kommt', async () => {
    await renderRahmen();
    await waitForSatz(SATZ);
    expect(linie()!.querySelectorAll('[data-balken]')).toHaveLength(2);
    expect(linie()!.querySelector('polyline, linearGradient')).toBeNull();
  });

  it('ein Druck auf eine Marke führt zur Sache, ihr Name nennt Zeit, Art und Lage', async () => {
    auftraege = [auftrag(5, '2026-09-21 20:00:00')];
    await renderRahmen();
    const marke = await within(linie()!).findByRole('link', {
      name: '2200 Auftrag, in 3 h 02 min',
    });
    await userEvent.click(marke);
    expect(ort()).toBe('/einsaetze/7/auftraege?auftrag=5');
  });

  it('nirgends steht, worum es geht: Der Text kann einen Personennamen tragen', async () => {
    auftraege = [auftrag(5, '2026-09-21 14:40:00')];
    erinnerungen = [
      {
        id: 1,
        faellig_at: '2026-09-21 17:05:00',
        status: 'offen',
        titel: 'Rückruf bei Erika Mustermann',
      } as unknown as Erinnerung,
    ];
    await renderRahmen();
    await waitForSatz(
      'Zuletzt 1855. Jetzt 1858. Überfällig 1640 Auftrag. Als Nächstes 1905 Erinnerung.',
    );
    expect(linie()!.outerHTML).not.toContain('Mustermann');
  });

  it('ein Halt mit Tab, die Pfeile gehen von Marke zu Marke', async () => {
    auftraege = [auftrag(5, '2026-09-21 14:40:00'), auftrag(6, '2026-09-21 20:00:00')];
    await renderRahmen();
    await waitFor(() => expect(within(linie()!).getAllByRole('link')).toHaveLength(3));
    const marken = within(linie()!).getAllByRole('link');
    expect(marken.filter((m) => m.tabIndex === 0)).toHaveLength(1);
    act(() => marken[0].focus());
    await userEvent.keyboard('{ArrowRight}');
    expect(marken[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(marken[2]).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(ort()).toBe('/einsaetze/7/auftraege?auftrag=6');
  });

  it('eine Sammelmarke nennt ihre Zahl und zeigt, was dahinter liegt', async () => {
    auftraege = [auftrag(5, '2026-09-21 20:00:00'), auftrag(6, '2026-09-21 20:01:00')];
    await renderRahmen();
    const knopf = await within(linie()!).findByRole('button', { name: '2 Marken ab 2200' });
    expect(knopf).toHaveTextContent('2');
    await userEvent.click(knopf);
    const blatt = screen.getByRole('complementary', { name: '2 Marken' });
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    const eintraegeImBlatt = within(blatt).getAllByRole('link');
    expect(eintraegeImBlatt.map((e) => e.textContent)).toEqual([
      '2200Auftragin 3 h 02 min',
      '2201Auftragin 3 h 03 min',
    ]);
    await userEvent.click(eintraegeImBlatt[1]);
    expect(ort()).toBe('/einsaetze/7/auftraege?auftrag=6');
    expect(screen.queryByRole('complementary', { name: '2 Marken' })).toBeNull();
  });

  it('drei Aufträge im Abstand von 4 min sind an der Maus eine Marke', async () => {
    auftraege = [0, 4, 8].map((m) => auftrag(5 + m, `2026-09-21 20:0${m}:00`));
    await renderRahmen();
    await within(linie()!).findByRole('button', { name: '3 Marken ab 2200' });
    expect(within(linie()!).queryByRole('link', { name: /Auftrag/ })).toBeNull();
  });

  it('eine zweite Sammelmarke wechselt das Blatt, dieselbe schließt es', async () => {
    auftraege = [
      auftrag(5, '2026-09-21 19:00:00'),
      auftrag(6, '2026-09-21 19:01:00'),
      auftrag(7, '2026-09-21 21:00:00'),
      auftrag(8, '2026-09-21 21:01:00'),
      auftrag(9, '2026-09-21 21:02:00'),
    ];
    await renderRahmen();
    await userEvent.click(await within(linie()!).findByRole('button', { name: /^2 Marken/ }));
    const zweite = within(linie()!).getByRole('button', { name: /^3 Marken/ });
    await userEvent.click(zweite);
    expect(screen.getByRole('complementary', { name: '3 Marken' })).toBeVisible();
    expect(screen.queryByRole('complementary', { name: '2 Marken' })).toBeNull();
    await waitFor(async () => {
      await userEvent.click(zweite);
      expect(screen.queryByRole('complementary', { name: '3 Marken' })).toBeNull();
    });
  });
});

describe('Zeitlinie: was unbekannt ist', () => {
  it('ohne Netz endet sie bei ihrem Stand', async () => {
    await renderRahmen();
    await waitForSatz(SATZ);
    vi.setSystemTime(new Date('2026-09-21T16:59:00Z'));
    act(() => setzeOnline(false));
    await waitForSatz(/^Zuletzt 1855\. Stand 1858\. Jetzt/);
    expect(within(linie()!).getByText('Stand 1858')).toBeInTheDocument();
  });

  it('scheitert die Zählung, steht das da und nicht „nichts eingetragen“; die Marken bleiben', async () => {
    server.use(
      http.get('/api/incidents/7/etb/timeline', () => new HttpResponse(null, { status: 500 })),
    );
    await renderRahmen();
    await waitForSatz('Einträge nicht abrufbar. Jetzt 1858. Als Nächstes 1918 Lagebesprechung.');
    expect(within(linie()!).getByText('Einträge nicht abrufbar')).toBeInTheDocument();
    expect(within(linie()!).getByRole('link', { name: /Lagebesprechung/ })).toBeInTheDocument();
  });

  it('was die Rolle nicht lesen darf, wird nicht gefragt, aber genannt', async () => {
    const zu = { sichtbar: true, zugriff: false };
    freigaben = freigabenFixture({ etb: zu, auftraege: zu, erinnerungen: { sichtbar: false } });
    await renderRahmen({ route: '/einsaetze/7/material' });
    await waitForSatz(
      'Einträge nicht freigegeben. Jetzt 1858. Als Nächstes 1918 Lagebesprechung. Nicht freigegeben: Aufträge.',
    );
    expect(fragen).not.toContain('etb/timeline');
    expect(fragen).not.toContain('tasks');
    expect(fragen).not.toContain('reminders');
  });

  it('scheitert eine Quelle der Marken, fehlt sie nicht still', async () => {
    server.use(http.get('/api/incidents/7/tasks', () => new HttpResponse(null, { status: 500 })));
    await renderRahmen();
    await waitForSatz(`${SATZ} Nicht abrufbar: Aufträge.`);
    expect(within(linie()!).getByText('Nicht abrufbar: Aufträge.')).toBeInTheDocument();
  });

  it('fällt der Wetterdienst aus, nennt sie das Unwetter; ohne Internet abgeschaltet nicht (LLH-2680)', async () => {
    const wetter = (zustand: string) =>
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({
          ort: { name: 'Ort' },
          warnungen: { zustand },
          vorhersage: { zustand },
          aktuell: { zustand },
        }),
      );
    server.use(wetter('ausfall'));
    const { unmount } = await renderRahmen();
    await waitForSatz(`${SATZ} Nicht abrufbar: Unwetter.`);
    unmount();
    server.use(wetter('abgeschaltet'));
    await renderRahmen();
    await waitForSatz(SATZ);
    expect(within(linie()!).queryByText(/Unwetter/)).toBeNull();
  });

  it('passt der Satz dazu nicht hin, steht „unvollständig“ mit Zeichen da; vorgelesen wird alles', async () => {
    const kaputt = () => new HttpResponse(null, { status: 500 });
    server.use(
      ...['tasks', 'reminders', 'reliefs', 'gauges', 'agenda-items'].map((pfad) =>
        http.get(`/api/incidents/7/${pfad}`, kaputt),
      ),
    );
    await renderRahmen();
    await waitForSatz(
      `${SATZ} Nicht abrufbar: Aufträge, Erinnerungen, Ablösungen, Pegel, Programmpunkte.`,
    );
    const kurz = within(linie()!).getByText('unvollständig');
    expect(kurz.parentElement!.querySelector('path')).not.toBeNull();
  });

  it('ein neuer Einsatz ohne Eintrag sagt das', async () => {
    eintraege = [];
    await renderRahmen();
    await waitForSatz(/^Noch nichts eingetragen\. Jetzt 1858\./);
  });
});

describe('Zeitlinie: über die volle Stunde, mit den Vorgaben der App', () => {
  const MINUTE = 60_000;
  const vergehe = (minuten: number) => act(() => vi.advanceTimersByTimeAsync(minuten * MINUTE));
  let client: QueryClient;
  /** Die vorgehaltenen Zählungen. */
  const zaehlungen = (einsatzId = 7) =>
    client
      .getQueryCache()
      .findAll({ queryKey: einsatzKeys.etbTimeline(einsatzId, '', '').slice(0, 3) });
  /** Versuche der Leitung, die noch öffnen können. */
  const laufende = () => FakeEventSource.instanzen.filter((q) => !q.closed && q.onopen != null);

  beforeEach(() => {
    vi.useFakeTimers({
      // Auch `performance`: Die Leitung misst ihre Abstände damit (`liveVerbindung.ts`). Liefe es
      // echt weiter, stünde der letzte Versuch nach drei gestellten Stunden noch „gerade eben“, und
      // der nächste käme erst nach dem Mindestabstand von 5 s statt sofort mit dem Netz (LLH-2752).
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
      now: JETZT,
      shouldAdvanceTime: true,
    });
    client = erzeugeQueryClient();
  });
  afterEach(() => client.clear());

  it('ohne Netz bleibt ihr Stand, auch 8 min und 3 h nach dem Wechsel', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    act(() => setzeOnline(false));
    await waitForSatz(/^Zuletzt 1855\. Stand 1858\./);
    // 1908: Der neue Schlüssel fragt vergeblich, der alte hat niemanden mehr.
    await vergehe(10);
    expect(satz()).toMatch(/^Zuletzt 1855\. Stand 1858\. Jetzt 1908\./);
    expect(linie()!.querySelectorAll('[data-balken]').length).toBeGreaterThan(0);
    await vergehe(3 * 60);
    expect(satz()).toMatch(/^Zuletzt 1855\. Stand 1858\. Jetzt 2208\./);
    // Nur die laufende Stunde und der jüngste Vorgänger.
    expect(zaehlungen()).toHaveLength(2);

    // Der Aufbau von vorhin gab kein Zeichen und ist längst abgebrochen (Aufbaufrist, LLH-2677).
    // Mit dem Netz kommt ein neuer Versuch, und der öffnet.
    act(() => setzeOnline(true));
    await waitFor(() => expect(laufende()).toHaveLength(1));
    act(() => laufende()[0].onopen?.());
    await waitForSatz(/^Zuletzt 1855\. Jetzt 2208\./);
    expect(zaehlungen()).toHaveLength(1);
  });

  it('kommt der Live-Strom nach 40 min zurück, bleibt „Stand“, bis die Antwort da ist', async () => {
    vi.setSystemTime(new Date('2026-09-21T16:05:00Z'));
    eintraege = ['2026-09-21 16:00:00'];
    await renderRahmen({ client });
    await waitForSatz('Zuletzt 1800. Jetzt 1805. Als Nächstes 1918 Lagebesprechung.');
    // Ab hier schweigt die Leitung: Ihre Wache meldet es nach 45 s. Den Zustand von Hand zu setzen, hielte
    // nicht; die Leitung baut daneben weiter auf und meldet irgendwann wieder „wird verbunden“.
    await vergehe(39);
    // Ihr Takt ist gestreut: Zwischen zwei Versuchen liegt bis zu einer guten halben Minute Pause.
    for (let i = 0; i < 12 && laufende().length === 0; i += 1) await vergehe(1 / 12);
    expect(satz()).toMatch(/^Zuletzt 1800\. Stand 1805\. Jetzt 184[45]\./);
    eintraege.push('2026-09-21 16:30:00');
    let answer = () => {};
    const gate = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get('/api/incidents/7/etb/timeline', async () => {
        await gate;
        // Weiter zur Antwort aus `beforeEach`.
      }),
    );
    fragen = [];
    act(() => laufende()[0].onopen?.());
    // Verpasst ist nichts Bestimmtes: Ohne Nachfrage bliebe der alte Stand stehen.
    await waitFor(() => expect(fragen).toContain('etb/timeline'));
    expect(satz()).toMatch(/^Zuletzt 1800\. Stand 1805\. Jetzt 184[45]\./);
    answer();
    // Auch keine Quelle der Marken bleibt „nicht aktuell“.
    await waitForSatz(/^Zuletzt 1830\. Jetzt 184[45]\. Als Nächstes 1918 Lagebesprechung\.$/);
  });

  it('auch auf einer Seite ohne Linie geht er nicht verloren', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    act(() => setzeOnline(false));
    act(() => void navigate('/einsaetze/7/einstellungen'));
    expect(linie()).toBeNull();
    await vergehe(3 * 60);
    expect(zaehlungen()).toHaveLength(1);
    act(() => void navigate('/einsaetze/7/etb'));
    expect(satz()).toMatch(/^Zuletzt 1855\. Stand 1858\. Jetzt 2158\./);
  });

  it('wer den Einsatz verlässt, behält seine Zählung nur so lange wie andere Ergebnisse', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    act(() => void navigate('/einsaetze'));
    await vergehe(4);
    expect(zaehlungen()).toHaveLength(1);
    // Kommt niemand zurück, geht sie, auch ohne eine Zählung, die sie ablöst.
    await vergehe(2);
    expect(zaehlungen()).toEqual([]);
  });

  it('wer vorher zurückkommt, behält sie, auch ohne Netz über die volle Stunde', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    act(() => setzeOnline(false));
    act(() => void navigate('/einsaetze'));
    await vergehe(4);
    act(() => void navigate('/einsaetze/7/etb'));
    await vergehe(60);
    expect(satz()).toMatch(/^Zuletzt 1855\. Stand 1858\. Jetzt 2002\./);
  });

  it('ohne Live-Strom steht der Stand der vorigen Stunde auch da, während die neue lädt', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    server.use(http.get('/api/incidents/7/etb/timeline', () => new Promise<never>(() => {})));
    act(() => setzeLiveStatusFuerTest('lost'));
    await waitForSatz(/Stand 1858/);
    await vergehe(3);
    expect(satz()).toMatch(/^Zuletzt 1855\. Stand 1858\. Jetzt 1901\./);
  });

  it('mit ihrer Antwort geht jede andere Zählung, auch die eines anderen Einsatzes', async () => {
    const daten = { from: '2026-09-20 17:00:00', step_minutes: 5, counts: [] };
    client.setQueryData(einsatzKeys.etbTimeline(7, 'a', 'b'), daten);
    client.setQueryData(einsatzKeys.etbTimeline(8, 'a', 'b'), daten);
    client.setQueryData(einsatzKeys.etbLesemarke(8), { bleibt: true });
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    await waitFor(() => expect([zaehlungen(7).length, zaehlungen(8).length]).toEqual([1, 0]));
    expect(client.getQueryData(einsatzKeys.etbLesemarke(8))).toEqual({ bleibt: true });
  });

  it('beim Abmelden bleibt keine Zählung liegen', async () => {
    const { unmount } = await renderRahmen({ client });
    await waitForSatz(SATZ);
    unmount();
    await lagebildLoeschen(client);
    expect(zaehlungen()).toEqual([]);
  });
});

describe('Nach einer neuen Live-Verbindung', () => {
  /** Die Alarme, ihre Übernahmen und alles, woraus die Zeitlinie entsteht. */
  const FAECHER = [
    'alarms',
    'takeovers',
    'etb/timeline',
    'agenda-items',
    'tasks',
    'reminders',
    'reliefs',
    'gauges',
    'weather',
  ];
  const NUR_WETTER = Object.fromEntries(FAECHER.map((f) => [f, f === 'weather' ? 1 : 0]));
  const JE_EINMAL = Object.fromEntries(FAECHER.map((f) => [f, 1]));
  const count = () =>
    Object.fromEntries(FAECHER.map((f) => [f, fragen.filter((g) => g === f).length]));
  const vergehe = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const setSichtbarkeit = (wert: DocumentVisibilityState) =>
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => wert });
  let client: QueryClient;
  let ms: number;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      now: JETZT,
      shouldAdvanceTime: true,
    });
    client = erzeugeQueryClient();
    ms = 0;
    // Jede Antwort braucht `ms`; danach gelten die Antworten von oben.
    server.use(
      http.all('/api/incidents/7/*', async () => {
        if (ms > 0) await new Promise((r) => setTimeout(r, ms));
      }),
    );
  });
  afterEach(() => {
    // Zuerst der Rahmen: Mit geleertem Cache fragte er noch einmal, in den nächsten Test hinein.
    cleanup();
    client.clear();
    setSichtbarkeit('visible');
    zoneZuruecksetzenFuerTests();
  });

  /** Drei Herzschläge bleiben aus: Der Tab baut eine neue Verbindung auf, ohne `Last-Event-ID`. */
  async function reconnect() {
    const alte = FakeEventSource.instanzen.length;
    await vergehe(46_000);
    expect(FakeEventSource.instanzen).toHaveLength(alte + 1);
    fragen = [];
    act(() => FakeEventSource.instanzen[alte].onopen?.());
  }

  it.each([50, 500])('fragt jedes Fach genau einmal, Antwort nach %i ms', async (dauer) => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    ms = dauer;
    await reconnect();
    expect(satz()).toMatch(/Stand 1858/);
    // Die Alarme kommen spätestens mit dem Sammelfenster.
    await vergehe(320);
    expect(count()).toMatchObject({ alarms: 1, takeovers: 1 });
    await vergehe(5000);
    expect(count()).toEqual(JE_EINMAL);
    // Danach gilt jeder Stand wieder.
    await waitForSatz(/^Zuletzt 1855\. Jetzt 1858\. Als Nächstes 1918 Lagebesprechung\.$/);
  });

  it('fragt im verdeckten Tab nur nach dem Wetter, beim Zeigen den Rest, jedes genau einmal', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    ms = 50;
    setSichtbarkeit('hidden');
    await reconnect();
    await vergehe(5000);
    expect(count()).toEqual(NUR_WETTER);
    expect(satz()).toMatch(/Stand 1858/);
    setSichtbarkeit('visible');
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await vergehe(5000);
    expect(count()).toEqual(JE_EINMAL);
  });

  it('auch ein verpasster Alarm kostet keine zweite Frage nach den Alarmen', async () => {
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    ms = 50;
    await reconnect();
    // Die Zentrale reicht ihn nach, bevor die Liste ihn nennt.
    act(() =>
      zoneSetzen(Symbol('t'), [
        {
          schluessel: 'b-9',
          einsatzId: 7,
          benachrichtigungId: 9,
          nummer: drawNummer(),
          stufe: 'alarm',
          name: 'Sofortmeldung',
          titel: 'Sofortmeldung',
          seit: '2026-09-21 16:57:00',
          pfad: '/einsaetze/7/meldungen/9',
          oeffnen: vi.fn(),
          ausblenden: vi.fn(),
        },
      ]),
    );
    await vergehe(5000);
    expect(count()).toEqual(JE_EINMAL);
  });

  /** Das Unwetter erkennt nur der Browser: Wer es verdeckt nicht fragt, dem sagt es niemand. */
  describe('verdeckt, mit einer Unwetterwarnung aus der Unterbrechung', () => {
    const um = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    const warnung = () => ({
      stufe: 'schwer',
      ereignis: 'SCHWERES GEWITTER',
      ueberschrift: 'Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER',
      beginn: um(-1),
      ende: um(120),
    });
    const wetter = (...daten: object[]) =>
      HttpResponse.json({
        ort: { name: 'Ort' },
        warnungen: { zustand: 'ok', abgerufen_at: um(0), daten },
        vorhersage: { zustand: 'ausfall' },
      });
    const TAKT_MS = 5 * 60_000;
    /** Beantwortet den n-ten Abruf seit dem Laden des Rahmens. */
    let antworte: (n: number) => Response | Promise<Response>;
    let abrufe: number;

    beforeEach(async () => {
      ton.mockClear();
      abrufe = 0;
      antworte = () => wetter();
      server.use(http.get('/api/incidents/7/weather', () => antworte(abrufe++) as never));
      await renderRahmen({ client });
      await waitForSatz(SATZ);
      expect(abrufe).toBe(1);
      setSichtbarkeit('hidden');
    });

    /** Der Strom reißt ab und kommt erst `dauer` später zurück. */
    async function reconnectNach(dauer: number) {
      await vergehe(dauer);
      fragen = [];
      act(() => FakeEventSource.instanzen[FakeEventSource.instanzen.length - 1].onopen?.());
    }

    it('ruft sie nach dem Sammelfenster und der Antwort, die anderen Fächer bleiben still', async () => {
      antworte = async () => {
        await new Promise((r) => setTimeout(r, 200));
        return wetter(warnung());
      };
      await reconnectNach(46_000);
      await vergehe(250);
      expect(ton).not.toHaveBeenCalled();
      await vergehe(300);
      expect(ton.mock.calls).toEqual([['alarm', expect.any(String)]]);
      expect(screen.getAllByText(/Schweres Gewitter/).length).toBeGreaterThan(0);
      await vergehe(5000);
      expect(count()).toEqual(NUR_WETTER);
    });

    it('der Takt geht nach der Rückkehr nie später als vorher', async () => {
      await reconnectNach(4.5 * 60_000);
      await vergehe(320);
      expect(abrufe).toBe(2);
      await vergehe(TAKT_MS);
      expect(abrufe).toBe(3);
    });

    it('hängt der Abruf des Takts an der alten Leitung, folgt ihm sofort genau ein neuer', async () => {
      antworte = (n) => (n === 1 ? new Promise<never>(() => {}) : wetter(warnung()));
      await reconnectNach(TAKT_MS + 1000);
      expect(abrufe).toBe(2);
      await vergehe(320);
      expect(ton).toHaveBeenCalledTimes(1);
      await vergehe(5000);
      expect(count()).toEqual(NUR_WETTER);
    });

    it('kommt dessen Antwort noch, ruft sie, und gefragt wird trotzdem neu', async () => {
      let komm = () => {};
      antworte = async (n) => {
        if (n === 1) await new Promise<void>((ja) => (komm = ja));
        return wetter(warnung());
      };
      await reconnectNach(TAKT_MS + 1000);
      komm();
      await vergehe(100);
      expect(ton).toHaveBeenCalledTimes(1);
      expect(count().weather).toBe(0);
      await vergehe(5000);
      expect(ton).toHaveBeenCalledTimes(1);
      expect(count()).toEqual(NUR_WETTER);
    });

    it('auch wenn jemand den Tab zeigt, bevor das Sammelfenster endet', async () => {
      antworte = (n) => (n === 1 ? new Promise<never>(() => {}) : wetter(warnung()));
      await reconnectNach(TAKT_MS + 1000);
      await vergehe(100);
      setSichtbarkeit('visible');
      act(() => void window.dispatchEvent(new Event('visibilitychange')));
      await vergehe(320);
      expect(ton).toHaveBeenCalledTimes(1);
      await vergehe(5000);
      expect(count().weather).toBe(1);
    });

    it('scheiterte der Abruf des Takts am Netz, wird trotzdem gefragt', async () => {
      // TanStack hielte den Wiederholversuch im verdeckten Tab an, bis ihn jemand zeigt; der Wächter
      // des Unwetterhinweises bricht ihn ab (LLH-2683), der Takt bleibt frei.
      antworte = (n) => (n === 1 ? HttpResponse.error() : wetter(warnung()));
      await vergehe(TAKT_MS + 10_000);
      expect(client.getQueryState(einsatzKeys.wetter(7))?.fetchStatus).toBe('idle');
      await reconnectNach(0);
      await vergehe(320);
      expect(ton).toHaveBeenCalledTimes(1);
      await vergehe(5000);
      expect(count()).toEqual(NUR_WETTER);
    });
  });

  it('die Zählung wartet nicht auf eine Liste des Tagebuchs, die an der alten Leitung hängt', async () => {
    let listen = 0;
    const key = einsatzKeys.etbListe(7, { probe: true });
    function Liste() {
      useQuery({
        queryKey: key,
        queryFn: () => {
          listen += 1;
          return listen === 2 ? new Promise<never>(() => {}) : Promise.resolve([]);
        },
      });
      return null;
    }
    seite = <Liste />;
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    const alte = FakeEventSource.instanzen.length;
    await vergehe(46_000);
    act(() => void client.invalidateQueries({ queryKey: key }));
    await vergehe(100);
    expect(listen).toBe(2);
    fragen = [];
    act(() => FakeEventSource.instanzen[alte].onopen?.());
    await vergehe(400);
    expect(count()).toEqual(JE_EINMAL);
    expect(satz()).not.toMatch(/Stand/);
    await vergehe(5000);
    expect(count()).toEqual(JE_EINMAL);
    // Auch sie wird neu gefragt.
    expect(listen).toBe(3);
  });

  it.each([
    ['daneben im Tagebuch', einsatzKeys.etbListe(7, { probe: 'kette' })],
    ['bei den Aufträgen', [...einsatzKeys.auftraege(7), { probe: 'kette' }]],
  ])('eine nächste Seite, die gerade lädt, geht %s nicht verloren', async (_, queryKey) => {
    let weiter = () => {};
    let komm = () => {};
    let seiten = 0;
    function Kette() {
      const { data, fetchNextPage } = useInfiniteQuery({
        queryKey,
        queryFn: async ({ pageParam }) => {
          if (pageParam === 1 && seiten === 1) await new Promise<void>((ja) => (komm = ja));
          return pageParam;
        },
        initialPageParam: 0,
        getNextPageParam: (seite) => seite + 1,
      });
      weiter = () => void fetchNextPage();
      seiten = data?.pages.length ?? 0;
      return null;
    }
    seite = <Kette />;
    await renderRahmen({ client });
    await waitForSatz(SATZ);
    const alte = FakeEventSource.instanzen.length;
    await vergehe(46_000);
    act(() => weiter());
    await vergehe(100);
    act(() => FakeEventSource.instanzen[alte].onopen?.());
    await vergehe(100);
    act(() => komm());
    await vergehe(1000);
    expect(seiten).toBe(2);
  });
});

describe('Zeitlinie: abgeschlossener Einsatz', () => {
  it('endet am Abschluss, ohne jetzt, ohne Marken und ohne deren Abfragen', async () => {
    einsatz = {
      ...einsatz,
      status: 'abgeschlossen',
      abgeschlossen_at: '2026-09-21 16:57:00',
    };
    auftraege = [auftrag(5, '2026-09-21 20:00:00')];
    await renderRahmen();
    await waitForSatz('Zuletzt 1855. Abgeschlossen 1857.');
    expect(within(linie()!).queryAllByRole('link')).toEqual([]);
    expect(fragen).not.toContain('tasks');
    expect(fragen).not.toContain('agenda-items');
  });
});

describe('Zeitlinie: am Handy eine Zeile', () => {
  it('nennt das Nächste und führt hin', async () => {
    await renderRahmen({ breite: 390, hand: 'hand' });
    const zeile = await within(linie()!).findByRole('link');
    expect(zeile).toHaveTextContent('Als Nächstes 1918 Lagebesprechung');
    await userEvent.click(zeile);
    expect(ort()).toBe('/einsaetze/7/lagebesprechung');
    // Was war, steht dort nicht, also fragt auch niemand danach.
    expect(fragen).not.toContain('etb/timeline');
  });

  it('daneben steht, wie viel überfällig ist; ohne Nächstes steht es selbst da', async () => {
    auftraege = [auftrag(5, '2026-09-21 14:40:00')];
    const { unmount } = await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() =>
      expect(linie()).toHaveTextContent('Als Nächstes 1918 Lagebesprechung 1 überfällig'),
    );
    unmount();
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    await renderRahmen({ breite: 390, hand: 'hand' });
    const zeile = await within(linie()!).findByRole('link');
    expect(zeile).toHaveTextContent('Überfällig 1640 Auftrag');
  });

  it('Überfälliges verdrängt nicht, dass etwas fehlt', async () => {
    erinnerungen = [
      { id: 1, faellig_at: '2026-09-21 14:40:00', status: 'offen', titel: 'x' } as never,
    ];
    server.use(http.get('/api/incidents/7/tasks', () => new HttpResponse(null, { status: 500 })));
    const { unmount } = await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() =>
      expect(linie()).toHaveTextContent('Als Nächstes 1918 Lagebesprechung 1 fällig unvollständig'),
    );
    unmount();
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() =>
      expect(linie()).toHaveTextContent('1640 Erinnerung 1 fällig unvollständig'),
    );
  });

  it('fehlen dort mehr Quellen, als hinpassen, steht das kurz da', async () => {
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    const kaputt = () => new HttpResponse(null, { status: 500 });
    server.use(
      ...['tasks', 'reminders', 'reliefs', 'gauges'].map((pfad) =>
        http.get(`/api/incidents/7/${pfad}`, kaputt),
      ),
    );
    await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() => expect(linie()).toHaveTextContent(/^Termine unvollständig\.$/));
  });

  it.each([
    ['Erinnerungen, Programmpunkte', ['reminders', 'agenda-items']],
    ['Erinnerungen, Unwetter, Pegel', ['reminders', 'weather', 'gauges']],
    ['Erinnerungen, Ablösungen, Pegel', ['reminders', 'reliefs', 'gauges']],
  ])('auch %s: Bei 360 px wären es drei Zeilen', async (_, quellen) => {
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    server.use(
      ...quellen.map((pfad) =>
        http.get(`/api/incidents/7/${pfad}`, () => new HttpResponse(null, { status: 500 })),
      ),
    );
    await renderRahmen({ breite: 360, hand: 'hand' });
    await waitFor(() => expect(linie()).toHaveTextContent(/^Termine unvollständig\.$/));
  });

  it('ohne Termin steht kein Ziel da, und Unbekanntes sieht nicht nach Ruhe aus', async () => {
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    const { unmount } = await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() => expect(linie()).toHaveTextContent('Nichts Weiteres vorgemerkt.'));
    expect(within(linie()!).queryByRole('link')).toBeNull();
    unmount();
    server.use(http.get('/api/incidents/7/tasks', () => new HttpResponse(null, { status: 500 })));
    await renderRahmen({ breite: 390, hand: 'hand' });
    await waitFor(() => expect(linie()).toHaveTextContent('Nicht abrufbar: Aufträge.'));
    expect(linie()).not.toHaveTextContent('vorgemerkt');
  });
});

describe('Zeitlinie: wo sie steht', () => {
  it.each([
    // Mit der Schreibzeile darunter erst ab dieser Höhe.
    ['Rechner mit Handschuh', { breite: 1440, hand: 'handschuh' }, 1000],
    ['Tablet mit Hand', { breite: 1280, hand: 'hand' }, 900],
  ])('%s: ja', async (_fall, wo, hoehe) => {
    setzeViewportHoehe(hoehe);
    await renderRahmen(wo);
    await waitForSatz(SATZ);
  });

  it.each([
    ['Tablet mit Handschuh', { breite: 1280, hand: 'handschuh' }, 900],
    ['Handy mit Handschuh', { breite: 390, hand: 'handschuh' }, 900],
    ['niedriges Fenster', { breite: 1280, hand: 'hand' }, 700],
    ['Einstellungen', { route: '/einsaetze/7/einstellungen' }, 900],
    ['Druckansicht', { route: '/einsaetze/7/etb/druck' }, 900],
  ])('%s: nein, und niemand fragt danach', async (_fall, wo, hoehe) => {
    setzeViewportHoehe(hoehe);
    await renderRahmen(wo);
    await waitFor(() => expect(fragen).toContain('module-access'));
    await act(async () => {});
    expect(linie()).toBeNull();
    expect(fragen).not.toContain('etb/timeline');
    expect(fragen).not.toContain('agenda-items');
  });
});

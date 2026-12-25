import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auftrag, EinsatzAnzeige, Erinnerung, ModulFreigaben } from '../../api/types';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { setzeLiveStatusFuerTest } from '../../live/liveStatusStore';
import { FakeEventSource } from '../../test/eventSource';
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

function Ort() {
  const { pathname, search } = useLocation();
  return <div data-testid="ort">{pathname + search}</div>;
}
async function renderRahmen({ breite = 1440, hand = 'maus', route = '/einsaetze/7/etb' } = {}) {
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
        </Routes>
      </CommandPaletteProvider>
    </ThemeModeProvider>,
    { route },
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

  it('ein neuer Einsatz ohne Eintrag sagt das', async () => {
    eintraege = [];
    await renderRahmen();
    await waitForSatz(/^Noch nichts eingetragen\. Jetzt 1858\./);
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
      expect(linie()).toHaveTextContent('Als Nächstes 1918 Lagebesprechung1 überfällig'),
    );
    unmount();
    einsatz = { ...einsatz, naechste_lagebesprechung_at: null };
    await renderRahmen({ breite: 390, hand: 'hand' });
    const zeile = await within(linie()!).findByRole('link');
    expect(zeile).toHaveTextContent('Überfällig 1640 Auftrag');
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
    ['Rechner mit Handschuh', { breite: 1440, hand: 'handschuh' }],
    ['Tablet mit Hand', { breite: 1280, hand: 'hand' }],
  ])('%s: ja', async (_fall, wo) => {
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

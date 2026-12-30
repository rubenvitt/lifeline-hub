import { http, HttpResponse } from 'msw';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, Route, Routes, useLocation } from 'react-router';
import type { ReactNode } from 'react';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { einsatzKeys } from '../api/queryKeys';
import type { Lagebesprechung, LagebesprechungStand } from '../api/types';
import { AdresseSteht } from '../test/adresseSteht';
import { meHandler, server } from '../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import LagebesprechungPage from './LagebesprechungPage';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { bestaetigeVerwerfen } from '../test/verwerfen';
import { cssForm } from '../test/cssForm';
import { rechteFuer } from '../test/rechte';

/**
 * Seite „Lagebesprechung“ (LLH-1111): Termin, Vorbereitung (LFH-550), Abschluss und Verlauf — aus
 * der Stab-Seite herausgelöst. Die Seite fragt den Stab nie an: es gibt hier keinen Handler für
 * `/api/incidents/1/stab`, ein Abruf scheiterte an `onUnhandledFrame: 'error'`.
 */

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

const nutzer = benutzerFixture({ org_rolle: 'fuehrungskraft' });
const einsatz = (over: object = {}) => ({
  id: 1,
  bezeichnung: 'Lage',
  status: 'aktiv',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
  meine_sachgebiete: [],
  org_id: 5,
  begonnen_at: '2026-06-11 05:00:00',
  abgeschlossen_at: null,
  lagekennzahlen: [],
  ...over,
});

/** Quellen der Vorbereitung (LFH-550): dieselben Listen wie das Lage-Dashboard, plus Zähler. */
interface Lagequellen {
  personen?: object[];
  personenStatus?: number;
  personal?: object[];
  zaehler?: object;
  /** Zählt die Abrufe der modulgebundenen Listen (Schlüssel = letzter Pfadteil, LFH-669). */
  abrufe?: Record<string, number>;
}
const ZAEHLER = {
  auftraege: { offen: 5, in_arbeit: 2, ueberfaellig: 1 },
  meldungen: {
    offen: 3,
    ungesehen: 1,
    bestaetigung_ueberfaellig: 0,
    sofort_offen: 0,
    dringend_offen: 0,
  },
};
const leererStand: LagebesprechungStand = { anzahl_lagebesprechungen: 0 };
const GRUND = 'Einsatz ist abgeschlossen und schreibgeschützt';

const besprechung = (over: Partial<Lagebesprechung> = {}): Lagebesprechung => ({
  id: 2,
  einsatz_id: 1,
  lfd_nr: 2,
  abgehalten_at: '2026-06-11 08:00:00',
  entschluss: 'Lage unverändert',
  naechste_at: '2026-06-11 09:00:00',
  etb_eintrag_id: 77,
  erfasst_von_id: 1,
  erfasst_at: '2026-06-11 08:00:05',
  ...over,
});
/** Zwei abgeschlossene, die letzte mit Termin — für Vorbereitung und Verlauf. */
const ZWEI_VERLAUF = [
  besprechung(),
  besprechung({
    id: 1,
    lfd_nr: 1,
    abgehalten_at: '2026-06-11 07:00:00',
    naechste_at: '2026-06-11 08:00:00',
    etb_eintrag_id: 66,
  }),
];
const zweiStand: LagebesprechungStand = {
  anzahl_lagebesprechungen: 2,
  letzte_lagebesprechung: ZWEI_VERLAUF[0],
  naechste_lagebesprechung_at: '2026-06-11 09:00:00',
};

function Ort() {
  const ort = useLocation();
  return <output aria-label="Ort">{ort.pathname + ort.search}</output>;
}

function rendere({
  einsatzObj = einsatz(),
  stand = leererStand as LagebesprechungStand,
  /** `'haengt'` = antwortet nie. */
  standStatus = 200 as number | 'haengt',
  verlauf = [] as Lagebesprechung[],
  /** `'haengt'` = antwortet nie, `'fehler'` = 500 (Freigaben unbekannt, LFH-669). */
  freigaben = freigabenFixture() as ReturnType<typeof freigabenFixture> | 'haengt' | 'fehler',
  route = '/einsaetze/1/lagebesprechung',
  post = () => HttpResponse.json(leererStand, { status: 201 }) as Response,
  lage = {} as Lagequellen,
  /** Hält den Router-Commit an (LLH-1530). */
  adresseSteht = false,
  /** Neben der Seite, etwa ein Link auf eine Adresse derselben Seite. */
  daneben = null as ReactNode,
  /** Vorbelegter Query-Client (etwa mit dem Einsatz aus dem Offline-Speicher). */
  client = undefined as QueryClient | undefined,
} = {}) {
  const zaehle = (liste: string) => {
    if (lage.abrufe) lage.abrufe[liste] = (lage.abrufe[liste] ?? 0) + 1;
  };
  const termine: Array<Record<string, unknown>> = [];
  server.use(
    meHandler(nutzer),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatzObj)),
    http.get('/api/incidents/1/briefing', () => {
      if (standStatus === 'haengt') return new Promise<Response>(() => {});
      return standStatus === 200
        ? HttpResponse.json(stand)
        : HttpResponse.json({ error: 'kaputt' }, { status: standStatus });
    }),
    http.get('/api/incidents/1/briefings', () => HttpResponse.json(verlauf)),
    http.post('/api/incidents/1/briefings', () => post()),
    http.put('/api/incidents/1/briefing/schedule', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      termine.push(body);
      return HttpResponse.json({ ...stand, naechste_lagebesprechung_at: body.naechste_at });
    }),
    http.get('/api/incidents/1/module-access', () => {
      if (freigaben === 'haengt') return new Promise<Response>(() => {});
      if (freigaben === 'fehler') return new HttpResponse(null, { status: 500 });
      return HttpResponse.json(freigaben);
    }),
    http.get('/api/incidents/1/personnel', () => {
      zaehle('personal');
      return HttpResponse.json(lage.personal ?? []);
    }),
    http.get('/api/incidents/1/persons', () => {
      zaehle('personen');
      return lage.personenStatus
        ? HttpResponse.json({ error: 'gesperrt' }, { status: lage.personenStatus })
        : HttpResponse.json(lage.personen ?? []);
    }),
    ...[
      'uhs',
      'schaeden',
      'gefahrengebiete',
      'lageberichte',
      'einheiten',
      'fahrzeuge',
      'material',
      'abschnitte',
    ].map((l) =>
      // Gezählt wird der Modulname, abgefragt der englische Pfad (ADR-0097).
      http.get(
        `/api/incidents/1/${({ einheiten: 'units', fahrzeuge: 'vehicles' } as Record<string, string>)[l] ?? l}`,
        () => {
          zaehle(l);
          return HttpResponse.json([]);
        },
      ),
    ),
    http.get('/api/incidents/1/module-counts', () => HttpResponse.json(lage.zaehler ?? ZAEHLER)),
  );
  const seite = (
    <Routes>
      <Route
        path="/einsaetze/:id/lagebesprechung"
        element={
          <>
            <LagebesprechungPage />
            <Ort />
          </>
        }
      />
      <Route path="/einsaetze/:id/lageberichte/:lbId" element={<Ort />} />
    </Routes>
  );
  const ergebnis = renderMitProviders(
    <>
      {adresseSteht ? <AdresseSteht>{seite}</AdresseSteht> : seite}
      {daneben}
    </>,
    { route, client },
  );
  return { ...ergebnis, termine };
}

const terminPaneel = () => screen.findByRole('region', { name: 'Termin' });
const verlaufPaneel = () => screen.findByRole('region', { name: 'Verlauf' });
const vorbereitungPaneel = () => screen.findByRole('region', { name: 'Vorbereitung' });
const kopfaktion = () => screen.findByRole('button', { name: 'Lagebesprechung abschließen' });
const STAND_FEHLER = 'Stand der Lagebesprechung konnte nicht geladen werden';
/** Primäraktionen IM Kopf — derselbe Zuschnitt wie die Dev-Warnung von `EinsatzSeite`. */
function primaerImKopf(): number {
  const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
  return [...(kopf?.querySelectorAll('button') ?? [])].filter((b) =>
    [...b.classList].some((k) => k.endsWith('-btn-primary')),
  ).length;
}
const vorbereitungZeile = (p: HTMLElement, schluessel: string) =>
  p.querySelector<HTMLElement>(`[data-lfh="vorbereitung-zeile"][data-schluessel="${schluessel}"]`)!;
const SCHNELLWAHL = ['+30 min', '+1 h', '+2 h'] as const;

describe('LagebesprechungPage · Aufbau', () => {
  it('trägt den Modulnamen als Titel und die Paneele Termin, Vorbereitung, Verlauf', async () => {
    rendere();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Lagebesprechung' }),
    ).toBeInTheDocument();
    await verlaufPaneel();
    const regionen = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'));
    const namen = regionen.map((id) => document.getElementById(id ?? '')?.textContent);
    expect(namen).toEqual(['Termin', 'Vorbereitung', 'Verlauf']);
  });

  it('der Verlauf nennt die Zahl als Meta und zeigt alle Einträge', async () => {
    rendere({ stand: zweiStand, verlauf: ZWEI_VERLAUF });
    const verlauf = await verlaufPaneel();
    await waitFor(() =>
      expect(verlauf.querySelector('[data-lfh="paneel-meta"]')).toHaveTextContent(
        '2 abgeschlossen',
      ),
    );
    await waitFor(() =>
      expect(
        within(verlauf)
          .getAllByRole('heading', { level: 3 })
          .map((h) => h.textContent),
      ).toEqual([expect.stringContaining('Nr. 2'), expect.stringContaining('Nr. 1')]),
    );
  });

  it('ohne Besprechung: „kein Termin“ und „noch keine“, der Verlauf hat seinen Leertext', async () => {
    const { client } = rendere();
    const termin = await terminPaneel();
    expect(await within(termin).findByText('noch keine')).toBeInTheDocument();
    // An der Notiz, nicht über den Text: der Knopf „kein Termin“ steht auch ohne Stand da.
    expect(termin.querySelector('[data-lfh="kennzahl-notiz"]')).toHaveTextContent('kein Termin');
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.lagebesprechungen(1))?.status).toBe('success'),
    );
    const verlauf = await verlaufPaneel();
    expect(
      within(verlauf).getByText('Noch keine Lagebesprechung abgeschlossen'),
    ).toBeInTheDocument();
    expect(verlauf.querySelector('[data-lfh="paneel-meta"]')).toHaveTextContent('0 abgeschlossen');
  });

  it('Fehler ist nicht leer: ohne Stand kein „kein Termin“ und keine Schnellwahl', async () => {
    rendere({ standStatus: 500 });
    expect(await screen.findByText(STAND_FEHLER)).toBeInTheDocument();
    expect(screen.queryByText('kein Termin')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Termin' })).toBeNull();
    // Die Vorbereitung bleibt und nennt die Lücke statt eines Werts.
    const p = await vorbereitungPaneel();
    await waitFor(() =>
      expect(vorbereitungZeile(p, 'termin')).toHaveAttribute('data-zustand', 'fehler'),
    );
    expect(vorbereitungZeile(p, 'termin')).toHaveTextContent('—');
  });

  it('der Fehler bleibt stehen, solange „Erneut abrufen" lädt (LLH-1581)', async () => {
    rendere({ standStatus: 500 });
    expect(await screen.findByText(STAND_FEHLER)).toBeInTheDocument();
    const knopf = screen.getByRole('button', { name: 'Erneut abrufen' });
    await waitFor(() => expect(knopf).not.toHaveClass('ant-btn-loading'));

    server.use(http.get('/api/incidents/1/briefing', () => new Promise<never>(() => {})));
    await userEvent.click(knopf);

    await waitFor(() => expect(knopf).toHaveClass('ant-btn-loading'));
    expect(screen.getByText(STAND_FEHLER)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Termin' })).toBeNull();
  });

  it('scheitert neben dem Verlauf auch der Stand, spricht der Kopf trotz des Hinweises am Verlauf', async () => {
    const VERALTET = /Stand womöglich veraltet/;
    const { client } = rendere({ stand: zweiStand, verlauf: ZWEI_VERLAUF });
    expect(await within(await verlaufPaneel()).findAllByRole('listitem')).toHaveLength(2);
    const ausfall = (...namen: string[]) => {
      server.use(
        ...namen.map((n) =>
          http.get(`/api/incidents/1/${n}`, () => new HttpResponse('<html>', { status: 502 })),
        ),
      );
      return act(async () => {
        await client.refetchQueries({ queryKey: einsatzKeys.lagebesprechungen(1) });
        await client.refetchQueries({ queryKey: einsatzKeys.lagebesprechung(1) });
      });
    };

    // Nur der Verlauf: Sein Hinweis steht bei ihm, der Kopf schweigt.
    await ausfall('briefings');
    const amVerlauf = await within(await verlaufPaneel()).findByText(VERALTET);
    expect(screen.getAllByText(VERALTET)).toEqual([amVerlauf]);

    // Auch der Stand mit dem nächsten Termin: Den deckt der Hinweis am Verlauf nicht.
    await ausfall('briefing', 'briefings');
    await waitFor(() => expect(screen.getAllByText(VERALTET)).toHaveLength(2));
    expect(within(await verlaufPaneel()).getAllByText(VERALTET)).toHaveLength(1);
  });

  it('der Termin aus dem Paneel geht per PUT hinaus und steht danach in der Seite', async () => {
    const { termine } = rendere();
    const termin = await terminPaneel();
    const knopf = within(termin).getByRole('button', { name: '+1 h' });
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    await waitFor(() => expect(termine).toHaveLength(1));
    expect(termine[0].naechste_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    // Die Antwort ersetzt den Stand (`setQueryData`): der Zustand steht nicht mehr auf „kein Termin“.
    await waitFor(() =>
      expect(termin.querySelector('[data-lfh="kennzahl-notiz"]')?.textContent ?? '').toMatch(
        /^in /,
      ),
    );
  });
});

describe('LagebesprechungPage · ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('zeigt den Ladefehler statt „kein Termin“, „noch keine“ und des leeren Verlaufs', async () => {
    // Kaltstart ohne Netz: der Einsatz kommt aus dem vorgehaltenen Lagebild, Stand und Verlauf
    // der Lagebesprechung nicht; ihre Abfragen halten an.
    const client = neuerQueryClient();
    const einsatzObj = einsatz();
    client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.einsatz(1), einsatzObj);
    setzeOnline(false);
    rendere({ einsatzObj, client });
    expect(await screen.findByText(STAND_FEHLER)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Termin' })).toBeNull();
    expect(screen.queryByText('noch keine')).toBeNull();
    const verlauf = await verlaufPaneel();
    expect(
      within(verlauf).getByText('Verlauf der Lagebesprechungen konnte nicht geladen werden'),
    ).toBeInTheDocument();
    expect(within(verlauf).queryByText('Noch keine Lagebesprechung abgeschlossen')).toBeNull();
    expect(verlauf.querySelector('[data-lfh="paneel-meta"]')).toBeNull();
  });
});

describe('LagebesprechungPage · Rechte', () => {
  it('Beobachter sieht Termin, Vorbereitung und Verlauf; Primäraktion und Schnellwahl gesperrt', async () => {
    rendere({
      einsatzObj: einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      stand: zweiStand,
      verlauf: ZWEI_VERLAUF,
    });
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
    const termin = await terminPaneel();
    const p = await vorbereitungPaneel();
    const verlauf = await verlaufPaneel();
    await waitFor(() =>
      expect(termin).toHaveTextContent(zeitKurz('2026-06-11 09:00:00', DEFAULT_KONVENTIONEN)),
    );
    await waitFor(() => expect(vorbereitungZeile(p, 'besprechung')).toHaveTextContent('Nr. 2'));
    expect(await within(verlauf).findByText(/Nr\. 1/)).toBeInTheDocument();
    expect(await kopfaktion()).toBeDisabled();
    expect(primaerImKopf()).toBe(1);
    for (const name of [...SCHNELLWAHL, 'kein Termin']) {
      expect(within(termin).getByRole('button', { name })).toBeDisabled();
    }
    expect(within(termin).getByLabelText('Termin wählen')).toBeDisabled();
  });

  it('mit gesperrtem Stab arbeitet die Seite voll — es gilt nur die eigene Freigabe', async () => {
    rendere({
      stand: zweiStand,
      verlauf: ZWEI_VERLAUF,
      freigaben: freigabenFixture({ stab: { sichtbar: false, zugriff: false } }),
    });
    const termin = await terminPaneel();
    const p = await vorbereitungPaneel();
    await waitFor(() => expect(vorbereitungZeile(p, 'besprechung')).toHaveTextContent('Nr. 2'));
    expect(vorbereitungZeile(p, 'besprechung')).toHaveAttribute('data-zustand', 'daten');
    expect(vorbereitungZeile(p, 'termin')).toHaveAttribute('data-zustand', 'daten');
    for (const name of SCHNELLWAHL) {
      expect(within(termin).getByRole('button', { name })).toBeEnabled();
    }
    const knopf = await kopfaktion();
    await waitFor(() => expect(knopf).toBeEnabled());
    await userEvent.click(knopf);
    expect(
      await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' }),
    ).toBeInTheDocument();
  });
});

describe('LagebesprechungPage · Kopfaktion „Lagebesprechung abschließen"', () => {
  it('ist mit Schreibrecht die eine Primäraktion und öffnet die Maske', async () => {
    rendere();
    const knopf = await kopfaktion();
    await waitFor(() => expect(knopf).toBeEnabled());
    expect(primaerImKopf()).toBe(1);
    await userEvent.click(knopf);
    expect(
      await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' }),
    ).toBeInTheDocument();
  });

  it('ist als Beobachter gesperrt statt versteckt, der Hinweis nennt den Grund', async () => {
    rendere({
      einsatzObj: einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
    });
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
    expect(await kopfaktion()).toBeDisabled();
    expect(primaerImKopf()).toBe(1);
  });

  it('ist im abgeschlossenen Einsatz gesperrt', async () => {
    rendere({ einsatzObj: einsatz({ status: 'abgeschlossen' }) });
    await screen.findByText('Einsatz abgeschlossen');
    expect(await kopfaktion()).toBeDisabled();
  });

  it('ist gesperrt, solange der Stand lädt', async () => {
    rendere({ standStatus: 'haengt' });
    // Schreibrecht besteht (kein Rechte-Hinweis) — sonst wäre „gesperrt" aus dem falschen Grund richtig.
    await terminPaneel();
    expect(screen.queryByText('Nur Ansicht')).toBeNull();
    expect(await kopfaktion()).toBeDisabled();
  });

  /**
   * Ohne Stand fehlte der Termin zur Vorbelegung. Die Positivhälfte steht davor (Schreibrecht
   * besteht) und dahinter (der Stand kommt an → frei) — sonst wäre „gesperrt" aus dem falschen
   * Grund richtig.
   */
  it('ist bei dauerhaft gescheitertem Stand gesperrt, ohne eigenen Hinweis', async () => {
    rendere({ standStatus: 500 });
    expect(await screen.findByText(STAND_FEHLER)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Nur Ansicht')).toBeNull());
    expect(await kopfaktion()).toBeDisabled();

    server.use(http.get('/api/incidents/1/briefing', () => HttpResponse.json(leererStand)));
    await userEvent.click(screen.getByRole('button', { name: /Wiederholen|Erneut/ }));
    await waitFor(async () => expect(await kopfaktion()).toBeEnabled());
  });

  /**
   * Fallen die Rechte bei offener Maske weg, ist sie weg — und sie steht nicht wieder auf, wenn die
   * Rechte zurückkommen. Die Positivhälfte (Kopfaktion wieder frei) steht vor der Negativaussage:
   * ohne sie belegte „kein Dialog" nur eine gesperrte Seite.
   */
  it('schließt die Maske beim Rechteverlust und öffnet sie danach nicht von selbst', async () => {
    const { client } = rendere();
    const u = userEvent.setup();
    const knopf = await kopfaktion();
    await waitFor(() => expect(knopf).toBeEnabled());
    await u.click(knopf);
    await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });

    server.use(
      http.get('/api/incidents/1', () => HttpResponse.json(einsatz({ status: 'abgeschlossen' }))),
    );
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    expect(await screen.findByText('Einsatz abgeschlossen')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0));

    server.use(http.get('/api/incidents/1', () => HttpResponse.json(einsatz())));
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(async () => expect(await kopfaktion()).toBeEnabled());
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  });

  /**
   * Öffnen = Montieren, jede Öffnung hat eine frische Mutation. Die Maske wird beim Schließen
   * ausgehängt (nicht `open=false`) — deshalb darf auf das Verschwinden des Dialogs gewartet
   * werden.
   */
  it('öffnet nach einem Fehler ohne den Grund des vorigen Versuchs', async () => {
    rendere({ post: () => HttpResponse.json({ error: GRUND }, { status: 409 }) as Response });
    const u = userEvent.setup();
    const knopf = await kopfaktion();
    await waitFor(() => expect(knopf).toBeEnabled());

    await u.click(knopf);
    const erster = await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
    await u.type(within(erster).getByLabelText('Entschluss'), 'Lage unverändert');
    await u.click(within(erster).getByRole('button', { name: 'Abschließen' }));
    expect(await within(erster).findByText(GRUND)).toBeInTheDocument();

    await u.click(within(erster).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen(u);
    await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0));

    await u.click(knopf);
    const zweiter = await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
    expect(within(zweiter).queryByText(GRUND)).toBeNull();
  });
});

describe('LagebesprechungPage · ?neu=1 (Schnellaktion)', () => {
  const ort = () => screen.getByRole('status', { name: 'Ort' });

  it('öffnet die Maske mit Schreibrecht und räumt den Parameter', async () => {
    rendere({ route: '/einsaetze/1/lagebesprechung?neu=1' });
    expect(
      await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(ort()).toHaveTextContent(/^\/einsaetze\/1\/lagebesprechung$/));
  });

  it('öffnet als Beobachter keine Maske, räumt den Parameter aber trotzdem', async () => {
    rendere({
      einsatzObj: einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      route: '/einsaetze/1/lagebesprechung?neu=1',
    });
    // Positiv zuerst: der Leser ist gelaufen. Sonst wäre das `null` unten trivial.
    await waitFor(() => expect(ort()).toHaveTextContent(/^\/einsaetze\/1\/lagebesprechung$/));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1530): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen neu an,
   * öffnet die Maske nicht noch einmal. Die Positivhälfte (Kopfaktion wieder frei) steht vor der
   * Negativaussage.
   */
  it('ein hängender Router-Commit öffnet die geschlossene Maske nach neuem Recht nicht wieder (LLH-1530)', async () => {
    const { client } = rendere({ route: '/einsaetze/1/lagebesprechung?neu=1', adresseSteht: true });
    const u = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
    await u.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0));

    server.use(
      http.get('/api/incidents/1', () =>
        HttpResponse.json(
          einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
        ),
      ),
    );
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();

    server.use(http.get('/api/incidents/1', () => HttpResponse.json(einsatz())));
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) }));
    await waitFor(async () => expect(await kopfaktion()).toBeEnabled());
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  });

  it('ein neuer Link ?neu=1 öffnet die Maske wieder (LLH-1530)', async () => {
    rendere({
      route: '/einsaetze/1/lagebesprechung?neu=1',
      daneben: <Link to="/einsaetze/1/lagebesprechung?neu=1">neuer-link</Link>,
    });
    const u = userEvent.setup();
    const dialog = await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' });
    await waitFor(() => expect(ort()).toHaveTextContent(/^\/einsaetze\/1\/lagebesprechung$/));
    await u.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryAllByRole('dialog')).toHaveLength(0));

    await u.click(screen.getByRole('link', { name: 'neuer-link' }));
    expect(
      await screen.findByRole('dialog', { name: 'Lagebesprechung abschließen' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(ort()).toHaveTextContent(/^\/einsaetze\/1\/lagebesprechung$/));
  });
});

describe('LagebesprechungPage · Vorbereitung der Lagebesprechung (LFH-550)', () => {
  const paneel = vorbereitungPaneel;
  const zeile = vorbereitungZeile;
  const person = (id: number, over: object = {}) => ({
    id,
    status: 'erfasst',
    aktuelle_sichtung: null,
    erfasst_at: '2026-06-11 06:00:00',
    ...over,
  });

  it('zeigt den Lagestand mit Quelle je Zeile — Aufträge und Meldungen vom Modulzähler', async () => {
    rendere({ lage: { personen: [person(1), person(2, { status: 'vermisst' })] } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'betroffene')).toHaveTextContent('2'));
    expect(zeile(p, 'betroffene')).toHaveTextContent('Quelle: Betroffene');
    expect(zeile(p, 'vermisste')).toHaveTextContent('1');
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
    expect(zeile(p, 'auftraege')).toHaveTextContent('1 überfällig');
    expect(zeile(p, 'meldungen')).toHaveTextContent('3');
    expect(zeile(p, 'meldungen')).toHaveTextContent('Quelle: Meldungen');
  });

  it('stellt den Wert direkt neben die Bezeichnung, Quelle und Notiz darunter (LLH-1747)', async () => {
    rendere({ lage: { personen: [person(1), person(2, { status: 'vermisst' })] } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('1 überfällig'));
    const z = zeile(p, 'auftraege');
    // Die Bezeichnungsspalte ist gedeckelt (16 em, auf schmalen Schirmen 40 %), der Wert beginnt
    // linksbündig direkt daneben, nicht am anderen Rand der Paneelbreite.
    expect(z.style.gridTemplateColumns).toBe(
      cssForm('grid-template-columns', 'minmax(0, min(16em, 40%)) minmax(0, 1fr)'),
    );
    const wert = z.querySelector<HTMLElement>('[data-teil="wert"]')!;
    expect(wert.style.textAlign).toBe('');
    expect([...z.children].map((k) => k.textContent)).toEqual([
      'Aufträge offen',
      '5',
      'Quelle: Aufträge/Befehle',
      '1 überfällig',
    ]);
  });

  it('„Letzte Lagebesprechung“ und „Nächster Termin“ kommen aus dem Modul Lagebesprechung', async () => {
    rendere({ stand: zweiStand, verlauf: ZWEI_VERLAUF });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'besprechung')).toHaveTextContent('Nr. 2'));
    expect(zeile(p, 'besprechung')).toHaveTextContent('Letzte Lagebesprechung');
    expect(zeile(p, 'besprechung')).toHaveTextContent(
      `abgehalten ${zeitKurz('2026-06-11 08:00:00', DEFAULT_KONVENTIONEN)}`,
    );
    expect(zeile(p, 'besprechung')).toHaveTextContent('Quelle: Lagebesprechung');
    expect(zeile(p, 'termin')).toHaveTextContent('Nächster Termin');
    expect(zeile(p, 'termin')).toHaveTextContent(
      zeitKurz('2026-06-11 09:00:00', DEFAULT_KONVENTIONEN),
    );
  });

  it('ohne Besprechung: „keine“ und „kein Termin“, nie „—“', async () => {
    rendere();
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'besprechung')).toHaveTextContent('keine'));
    expect(zeile(p, 'besprechung')).toHaveTextContent('noch keine abgehalten');
    expect(zeile(p, 'termin')).toHaveTextContent('kein Termin');
    expect(zeile(p, 'termin')).not.toHaveTextContent('—');
  });

  it('aktualisiert sich live, ohne Neuladen', async () => {
    let offen = 3;
    const { client } = rendere({});
    server.use(
      http.get('/api/incidents/1/module-counts', () =>
        HttpResponse.json({ ...ZAEHLER, meldungen: { ...ZAEHLER.meldungen, offen } }),
      ),
    );
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'meldungen')).toHaveTextContent('3'));
    offen = 4;
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.modulZaehler(1) }));
    await waitFor(() => expect(zeile(p, 'meldungen')).toHaveTextContent('4'));
  });

  it('eine gesperrte Quelle steht als „—“ mit Grund, nie als 0; der Rest bleibt', async () => {
    rendere({ lage: { personenStatus: 403 } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'betroffene')).toHaveTextContent('nicht freigegeben'));
    expect(zeile(p, 'betroffene')).toHaveTextContent('—');
    expect(zeile(p, 'betroffene')).not.toHaveTextContent(/\b0\b/);
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
  });

  /*
   * Modulgrenze (LFH-669, Spec `modul-freigabe`): die Vorbereitung fragt die Liste eines fremden
   * Moduls nur bei Freigabe des Servers an. Gesperrt ist kein Ausfall, sondern „—“ mit Grund.
   */
  const kurzWarten = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

  it('ein gesperrtes Modul wird nicht angefragt: „—“ mit Grund, keine 0, kein Ausfall', async () => {
    const abrufe: Record<string, number> = {};
    rendere({
      freigaben: freigabenFixture({
        personen: { zugriff: false },
        einheiten: { zugriff: false },
        lageberichte: { zugriff: false },
      }),
      lage: { abrufe, personen: [person(1)] },
    });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'betroffene')).toHaveTextContent('nicht freigegeben'));
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
    await kurzWarten();
    // Vorbedingung: die freien Quellen liefen.
    expect(abrufe.personal).toBe(1);
    expect(abrufe.personen).toBeUndefined();
    expect(abrufe.einheiten).toBeUndefined();
    expect(abrufe.lageberichte).toBeUndefined();
    for (const s of ['betroffene', 'vermisste', 'sichtung', 'kraefte', 'lagebericht']) {
      expect(zeile(p, s), s).toHaveAttribute('data-zustand', 'gesperrt');
      expect(zeile(p, s), s).toHaveTextContent('—');
      expect(zeile(p, s), s).not.toHaveTextContent('nicht geladen');
    }
    expect(zeile(p, 'betroffene')).not.toHaveTextContent(/\b0\b/);
  });

  it('Kräfte hängen nur an Personal und Einheiten (LFH-887): gesperrte Fahrzeuge zeigen die Stärke', async () => {
    const abrufe: Record<string, number> = {};
    rendere({
      freigaben: freigabenFixture({
        fahrzeuge: { zugriff: false },
        material: { zugriff: false },
        einsatzabschnitte: { zugriff: false },
      }),
      lage: {
        abrufe,
        personal: [
          { id: 1, name: 'A', staerke_position: 'mannschaft', status_kategorie: 'verfuegbar' },
        ],
      },
    });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'kraefte')).toHaveAttribute('data-zustand', 'daten'));
    expect(zeile(p, 'kraefte')).toHaveTextContent('0/0/1//1');
    expect(zeile(p, 'kraefte')).not.toHaveTextContent('nicht freigegeben');
    expect(abrufe.fahrzeuge).toBeUndefined();
    expect(abrufe.material).toBeUndefined();
  });

  it('solange die Freigaben laden: keine modulgebundene Anfrage, die Zeilen „lädt“', async () => {
    const abrufe: Record<string, number> = {};
    rendere({ freigaben: 'haengt', lage: { abrufe } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
    await kurzWarten();
    expect(abrufe).toEqual({});
    expect(zeile(p, 'betroffene')).toHaveAttribute('data-zustand', 'laden');
    expect(zeile(p, 'kraefte')).toHaveAttribute('data-zustand', 'laden');
  });

  it('scheitert der Freigaben-Abruf: „nicht geladen“ statt ruhiger Lage, keine Anfrage', async () => {
    const abrufe: Record<string, number> = {};
    rendere({ freigaben: 'fehler', lage: { abrufe } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'betroffene')).toHaveTextContent('nicht geladen'));
    await kurzWarten();
    expect(abrufe).toEqual({});
    for (const s of ['betroffene', 'kraefte', 'warnstufe', 'lagebericht']) {
      expect(zeile(p, s), s).toHaveAttribute('data-zustand', 'fehler');
      expect(zeile(p, s), s).toHaveTextContent('—');
    }
  });

  it('ein freies Modul, dessen Liste scheitert, bleibt ein Ausfall wie bisher', async () => {
    const abrufe: Record<string, number> = {};
    rendere({ lage: { abrufe, personenStatus: 500 } });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'betroffene')).toHaveTextContent('nicht geladen'));
    expect(zeile(p, 'betroffene')).toHaveAttribute('data-zustand', 'fehler');
    expect(abrufe.personen).toBe(1);
  });

  it('„Lagevortrag anlegen“ legt EINEN Lagevortrag zur Information an und öffnet ihn (LLH-2293)', async () => {
    const anfragen: Array<Record<string, unknown>> = [];
    rendere({ lage: { personen: [person(1)] } });
    server.use(
      http.post('/api/incidents/1/situation-reports', async ({ request }) => {
        anfragen.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ id: 77 }, { status: 201 });
      }),
    );
    const p = await paneel();
    const knopf = await within(p).findByRole('button', { name: 'Lagevortrag anlegen' });
    await userEvent.click(knopf);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Ort' })).toHaveTextContent(
        '/einsaetze/1/lageberichte/77',
      ),
    );
    expect(anfragen).toHaveLength(1);
    expect(anfragen[0]).toMatchObject({ vorlage: 'lagebericht' });
    expect(String(anfragen[0].titel)).toMatch(/^Lageüberblick /);
    const abschnitte = anfragen[0].abschnitte as Array<{ schluessel: string; text: string }>;
    expect(abschnitte.map((a) => a.schluessel)).toContain('eigene_lage');
  });

  it('ein Doppelklick auf „Lagevortrag anlegen“ legt nur einen an', async () => {
    let posts = 0;
    rendere({});
    server.use(
      http.post('/api/incidents/1/situation-reports', () => {
        posts += 1;
        return HttpResponse.json({ id: 78 }, { status: 201 });
      }),
    );
    const p = await paneel();
    const knopf = await within(p).findByRole('button', { name: 'Lagevortrag anlegen' });
    await userEvent.dblClick(knopf);
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Ort' })).toHaveTextContent(
        '/einsaetze/1/lageberichte/78',
      ),
    );
    expect(posts).toBe(1);
  });

  it('scheitert das Anlegen, steht der Fehler an der Seite, und es geht nicht weiter', async () => {
    rendere({});
    server.use(
      http.post('/api/incidents/1/situation-reports', () =>
        HttpResponse.json({ error: 'abgelehnt' }, { status: 422 }),
      ),
    );
    const p = await paneel();
    const knopf = await within(p).findByRole('button', { name: 'Lagevortrag anlegen' });
    await userEvent.click(knopf);
    expect(await within(p).findByText('Lagevortrag nicht angelegt')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Ort' })).toHaveTextContent(
      /^\/einsaetze\/1\/lagebesprechung$/,
    );
  });

  it('nennt die Vorbereitung nirgends „Lagebericht übernehmen“', async () => {
    rendere({});
    const p = await paneel();
    await within(p).findByRole('button', { name: 'Lagevortrag anlegen' });
    expect(within(p).queryByText(/In Lagebericht übernehmen/)).toBeNull();
  });

  it('ohne Schreibrecht: Lagestand ja, Lagevortrag anlegen nein', async () => {
    rendere({
      einsatzObj: einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
    });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
    expect(within(p).queryByRole('button', { name: 'Lagevortrag anlegen' })).toBeNull();
  });

  it('ohne Freigabe der Lageberichte fehlt „Lagevortrag anlegen“', async () => {
    rendere({ freigaben: freigabenFixture({ lageberichte: { sichtbar: false } }) });
    const p = await paneel();
    await waitFor(() => expect(zeile(p, 'auftraege')).toHaveTextContent('5'));
    expect(within(p).queryByRole('button', { name: 'Lagevortrag anlegen' })).toBeNull();
  });
});

describe('LagebesprechungPage · Großbild (LLH-1747, Spec `grossbild-ansicht`)', () => {
  it('nennt ohne Netz einen nie geladenen Termin „ohne Netz nicht geladen“, nicht „wird abgerufen“', async () => {
    // Kaltstart ohne Netz: der Einsatz kommt aus dem Offline-Speicher, der Stand der
    // Lagebesprechung nicht (Key nicht in `LAGEBILD_OFFLINE`); seine Abfrage pausiert.
    const client = neuerQueryClient();
    const einsatzObj = einsatz();
    client.setQueryData(einsatzKeys.einsatz(1), einsatzObj);
    onlineManager.setOnline(false);
    try {
      rendere({ einsatzObj, client });
      await userEvent.click(await screen.findByRole('button', { name: 'Großbild' }));
      const dialog = screen.getByRole('dialog', { name: 'Lagebesprechung' });
      const termin = within(dialog)
        .getByText('Abgeschlossen')
        .closest('[data-lfh="gross-kennzahl"]') as HTMLElement;
      expect(termin).toHaveTextContent('—ohne Netz nicht geladen');
      expect(termin).not.toHaveTextContent('wird abgerufen');
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('bietet „Großbild“ auch ohne Schreibrecht an, öffnet und schließt es', async () => {
    rendere({
      einsatzObj: einsatz({ meine_rolle: 'beobachter', meine_rechte: rechteFuer('beobachter') }),
      stand: zweiStand,
      verlauf: ZWEI_VERLAUF,
    });
    const knopf = await screen.findByRole('button', { name: 'Großbild' });
    expect(knopf).toBeEnabled();
    expect(primaerImKopf()).toBe(1);
    await userEvent.click(knopf);
    const dialog = screen.getByRole('dialog', { name: 'Lagebesprechung' });
    const vorbereitung = within(dialog).getByRole('region', { name: 'Vorbereitung' });
    await waitFor(() => expect(vorbereitung).toHaveTextContent('Letzte Lagebesprechung'));
    expect(vorbereitung).toHaveTextContent('Nr. 2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Großbild verlassen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await vorbereitungPaneel()).toBeInTheDocument();
  });
});

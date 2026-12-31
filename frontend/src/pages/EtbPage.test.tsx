import { modulName } from '../einsatz/modulRegistry';
import { http, HttpResponse, type RequestHandler } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Link, Route, Routes, useLocation } from 'react-router';
import { HandyRahmen } from '../test/HandyRahmen';
import { act, Fragment, useEffect, type ReactElement } from 'react';
import { meHandler, server } from '../test/server';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import {
  neuerQueryClient,
  renderMitProviders as renderMitBasisProviders,
  setzeOnline,
} from '../test/utils';
import { EINSATZ_STREAM_EVENTS, einsatzKeys } from '../api/queryKeys';
import { sendeBreitenAenderung, setzeViewportBreite } from '../test/viewport';
import { entwuerfeLaden, entwuerfeLeerenFuerTests } from '../etb/entwuerfe/entwurfStore';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../components/ungewoehnlichRiegel';
import { queueEinreihen, queueLaden, queueLeerenFuerTests } from '../offline/queue';
import EtbPage from './EtbPage';
import type { EtbEintragAnzeige } from '../api/types';
import { adminFixture, freigabenFixture } from '../test/fixtures';
import { SCHLUESSEL_ETB_STANDARD_RUFNAME } from '../etb/standardRufname';
import { offenesMenue, warteAufMenueFokus } from '../test/menue';
import { AdresseSteht } from '../test/adresseSteht';
import { bestaetigeVerwerfen, ohneVerwerfenRueckfrage } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

/**
 * Sperre vor dem Laden der Entwürfe: offen, bis ein Test sie schließt. Damit montiert die
 * Erfassung nachweislich erst nach dem ersten getippten Zeichen (LFH-1089), statt je nach Last.
 */
const entwurfSperre = vi.hoisted(() => ({ offen: Promise.resolve() }));
vi.mock('../etb/entwuerfe/entwurfStore', async (importOriginal) => {
  const echt = await importOriginal<typeof import('../etb/entwuerfe/entwurfStore')>();
  return {
    ...echt,
    entwuerfeLaden: async (...args: Parameters<typeof echt.entwuerfeLaden>) => {
      await entwurfSperre.offen;
      return echt.entwuerfeLaden(...args);
    },
  };
});

function renderMitProviders(
  ui: ReactElement,
  options?: Parameters<typeof renderMitBasisProviders>[1],
) {
  const ergebnis = renderMitBasisProviders(
    <CommandPaletteProvider>{ui}</CommandPaletteProvider>,
    options,
  );
  const basisRerender = ergebnis.rerender;
  return {
    ...ergebnis,
    rerender: (naechstesUi: ReactElement) =>
      basisRerender(<CommandPaletteProvider>{naechstesUi}</CommandPaletteProvider>),
  };
}

beforeEach(async () => {
  entwurfSperre.offen = Promise.resolve();
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  localStorage.clear();
});

const admin = adminFixture();
const einsatz = {
  id: 7,
  bezeichnung: 'Hochwasser Nord',
  stichwort: 'THW',
  status: 'aktiv',
  begonnen_at: '2026-05-23 09:00:00',
  abgeschlossen_at: null,
  abgeschlossen_von: null,
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
};
const eintrag = {
  id: 1,
  lfd_nr: 1,
  typ: 'meldung',
  inhalt: 'Erste Meldung',
  von: null,
  an: null,
  meldeweg: null,
  veranlassung: null,
  erfasser_id: 1,
  erfasser_name: 'Admin',
  ereigniszeit: '2026-05-23 10:00:00',
  received_at: '2026-05-23 10:00:01',
  erfasst_lokal_at: null,
  berichtigt_eintrag_id: null,
  folgeauftraege: [],
  anhaenge: [],
};

/**
 * Wählt eine Zeilenaktion der ETB-Zeitachse: erst den Menü-Auslöser, dann den Eintrag (Rolle
 * `menuitem`). Der Eintrag wird über das geöffnete Menü geholt: antd lässt die Portale
 * geschlossener Dropdowns im Baum stehen. Gewählt wird erst, wenn das Menü seinen Fokus hat
 * (`test/menue.ts`): sonst zieht ihn der späte `autoFocus` aus dem danach geöffneten Dialog
 * (LLH-1390).
 */
async function waehleZeilenaktion(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: /^Aktionen zu Eintrag/ }));
  const menue = document.querySelector<HTMLElement>(
    '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
  );
  if (!menue) throw new Error('Das Zeilen-Aktionsmenü ließ sich nicht öffnen');
  await warteAufMenueFokus();
  await user.click(within(menue).getByRole('menuitem', { name }));
}

/**
 * Eine Meldung — der Typ jedes neuen Entwurfs — trägt als Vorgabe nur An = eigene Stelle; Von ist
 * Pflicht (Change `kwc2yszv-etb-neuentwurf`, Spec `etb-absender-empfaenger`). Wer senden will,
 * setzt Von über die Feldzeile; Enter übernimmt und springt in den Inhalt. Eingefügt statt
 * getippt: jeder Tastendruck zeichnet die Erfassung neu (LFH-672).
 */
async function setzeVon(user: ReturnType<typeof userEvent.setup>, wert = 'Florian 3') {
  const von = await screen.findByRole('combobox', { name: 'Von' });
  await user.clear(von);
  await user.paste(wert);
  await user.keyboard('{Enter}');
}

/** Die Feldzeile der Erfassung (Zeit, Von, An, Meldeweg) steht: die Leiste ist aufgeklappt. */
const feldzeile = () => screen.queryByRole('textbox', { name: 'Zeit' });

/**
 * Serverzählung für Kopf und Bilanz, bewusst unabhängig vom geladenen Fenster: der Kopf zeigt, was
 * der Server zählt.
 */
function zaehlung(jeTyp: Partial<Record<EtbEintragAnzeige['typ'], number>>) {
  const je_typ = {
    meldung: 0,
    anordnung: 0,
    lage: 0,
    entscheidung: 0,
    system: 0,
    berichtigung: 0,
    ...jeTyp,
  };
  const gesamt = Object.values(je_typ).reduce((a, b) => a + b, 0);
  return http.get('/api/incidents/7/etb/counts', () => HttpResponse.json({ gesamt, je_typ }));
}

/**
 * Jeder Search-String, den die Seite je getragen hat. Ein Deeplink-Param wie `?eintrag=` räumt
 * die Seite nach dem Sprung selbst wieder ab; wann, hängt an der Last. Wer den Sprung prüft,
 * sucht ihn hier statt im Momentbild von `ort-suche`.
 */
const besuchteSuchen: string[] = [];

/** Zeigt den aktuellen Search-String im DOM — ermöglicht Param-Bereinigung zu prüfen. */
function OrtSpy() {
  const ort = useLocation();
  useEffect(() => {
    besuchteSuchen.push(ort.search);
  }, [ort.search]);
  return <div data-testid="ort-suche">{ort.search}</div>;
}

function setupMSW() {
  server.use(
    meHandler(admin),
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/etb', () => HttpResponse.json([eintrag])),
    zaehlung({ meldung: 1 }),
    http.get('/api/etb-snippets', () => HttpResponse.json([])),
    // Schnellerfassung lädt via useFunkrufnamen disponierte Fahrzeuge/Einheiten
    // (Absender/Empfänger-Vorschläge). Leere Listen genügen für diesen Test.
    http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
    http.get('/api/incidents/7/units', () => HttpResponse.json([])),
    // Auftrags-Ziele für das ETB→Auftrag-Formular.
    http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
    // Standard-Rufname gesetzt (LFH-894): ohne ihn sperrte die Von/An-Pflicht jedes Absenden.
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { [SCHLUESSEL_ETB_STANDARD_RUFNAME]: '{"von":"ELW 1","an":"ELW 1"}' },
      }),
    ),
  );
}

function setup(route = '/einsaetze/7/etb', zusatz: RequestHandler[] = [], isHandyRahmen = false) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  setupMSW();
  // Nach den Vorgaben: `server.use` stellt voran, der zuletzt gesetzte Handler gewinnt.
  server.use(...zusatz);
  return renderMitProviders(
    <Rahmen>
      <Routes>
        <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
      </Routes>
      <OrtSpy />
    </Rahmen>,
    { route },
  );
}

describe('EtbPage', () => {
  it('LLH-1830: zeigt, solange der Einsatz lädt, schon den Seitenkopf mit Modulnamen', async () => {
    setup('/einsaetze/7/etb', [http.get('/api/incidents/7', () => new Promise<never>(() => {}))]);
    const gerippe = await screen.findByTestId('modul-gerippe');
    expect(
      within(gerippe).getByRole('heading', { level: 1, name: modulName('etb') }),
    ).toBeInTheDocument();
  });

  it('LFH-611: zeigt die Lesemarke im Rahmen der Zeitachse, über ihr', async () => {
    setupMSW();
    server.use(
      http.get('/api/incidents/7/etb/read-marker', () =>
        HttpResponse.json({ neue_anzahl: 4, hoechste_lfd_nr: 1 }),
      ),
    );
    setup();
    const text = await screen.findByText('4 noch nicht gesichtete Einträge');
    const rahmen = document.querySelector('[data-lfh="etb-zeitachse-rahmen"]')!;
    const banner = text.closest('[data-lfh="sammelbanner"]')!;
    expect(rahmen.contains(banner)).toBe(true);
    const zeitachse = screen.getByRole('region', { name: 'Einsatztagebuch' });
    // Im Fluss VOR der Zeitachse, nicht als Überlagerung in ihr.
    expect(zeitachse.contains(banner)).toBe(false);
    expect(
      banner.compareDocumentPosition(zeitachse) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('die Lesemarke zählt wie die Achse: ohne Systemeinträge, solange sie ausgeblendet sind (Review S4)', async () => {
    const abrufe: string[] = [];
    const handler = [
      http.get('/api/incidents/7/etb/read-marker', ({ request }) => {
        abrufe.push(new URL(request.url).search);
        return HttpResponse.json({ neue_anzahl: 4, hoechste_lfd_nr: 1 });
      }),
    ];
    const { unmount } = setup('/einsaetze/7/etb', handler);
    await screen.findByText('4 noch nicht gesichtete Einträge');
    expect(abrufe.length).toBeGreaterThan(0);
    expect(abrufe.every((s) => s === '?ohne_system=true')).toBe(true);
    unmount();

    abrufe.length = 0;
    setup('/einsaetze/7/etb?system=an', handler);
    await screen.findByText('4 noch nicht gesichtete Einträge');
    expect(abrufe.length).toBeGreaterThan(0);
    expect(abrufe.every((s) => s === '')).toBe(true);
  });

  it('LLH-1149: steht die Marke im Fenster, ist sie eine Linie IN der Achse, unter Filter ein Banner', async () => {
    const zwei = { ...eintrag, id: 2, lfd_nr: 2, inhalt: 'Zweite Meldung' };
    const handler = [
      http.get('/api/incidents/7/etb', () => HttpResponse.json([zwei, eintrag])),
      http.get('/api/incidents/7/etb/read-marker', () =>
        HttpResponse.json({
          neue_anzahl: 1,
          hoechste_lfd_nr: 2,
          gesichtet_lfd_nr: 1,
          gesichtet_at: '2026-05-23 10:00:00',
        }),
      ),
    ];
    const { unmount } = setup('/einsaetze/7/etb', handler);
    const linie = await screen.findByText(/^Neu seit \d{4,6} · 1 Eintrag$/);
    const zeitachse = screen.getByRole('region', { name: 'Einsatztagebuch' });
    expect(zeitachse.contains(linie)).toBe(true);
    unmount();

    setup('/einsaetze/7/etb?typ=meldung', handler);
    const banner = await screen.findByText(/^1 neuer Eintrag seit der letzten Sichtung/);
    expect(screen.getByRole('region', { name: 'Einsatztagebuch' }).contains(banner)).toBe(false);
  });

  it.each(['2099-09-09 15:17:43', null])(
    'LFH-463: lädt beim Öffnen den inzwischen geänderten Termin frisch (%s)',
    async (termin) => {
      setupMSW();
      server.use(
        http.get('/api/incidents/7', () =>
          HttpResponse.json({
            ...einsatz,
            naechste_lagebesprechung_at: '2099-09-09 13:17:43',
          }),
        ),
      );
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>,
        { route: '/einsaetze/7/etb' },
      );
      await screen.findByText('Erste Meldung');
      let freigeben!: () => void;
      const antwort = new Promise<void>((resolve) => {
        freigeben = resolve;
      });
      let abrufe = 0;
      server.use(
        http.get('/api/incidents/7', async () => {
          abrufe++;
          await antwort;
          return HttpResponse.json({ ...einsatz, naechste_lagebesprechung_at: termin });
        }),
      );
      let gesendet: Record<string, unknown> | undefined;
      server.use(
        http.post('/api/incidents/7/reminders', async ({ request }) => {
          gesendet = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json({ id: 1 });
        }),
      );
      const user = userEvent.setup();
      try {
        await waehleZeilenaktion(user, 'Wiedervorlage');
        expect(
          screen.queryByRole('button', { name: 'Nächste Lagebesprechung' }),
        ).not.toBeInTheDocument();
        await waitFor(() => expect(abrufe).toBe(1));
      } finally {
        freigeben();
      }
      if (termin) {
        await user.click(await screen.findByRole('button', { name: 'Nächste Lagebesprechung' }));
        await user.click(
          within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }),
        );
        await waitFor(() => expect(gesendet?.faellig_at).toBe(termin));
      } else {
        await waitFor(() => expect(screen.getByRole('button', { name: '+30 min' })).toBeEnabled());
        expect(
          screen.queryByRole('button', { name: 'Nächste Lagebesprechung' }),
        ).not.toBeInTheDocument();
      }
    },
  );

  it('LFH-463: reicht den Einsatztermin an die Wiedervorlage weiter', async () => {
    setupMSW();
    server.use(
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          naechste_lagebesprechung_at: '2099-09-09 13:17:43',
        }),
      ),
    );
    let gesendet: Record<string, unknown> | undefined;
    server.use(
      http.post('/api/incidents/7/reminders', async ({ request }) => {
        gesendet = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 1 });
      }),
    );
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
      </Routes>,
      { route: '/einsaetze/7/etb' },
    );
    const user = userEvent.setup();
    await waehleZeilenaktion(user, 'Wiedervorlage');
    await user.click(await screen.findByRole('button', { name: 'Nächste Lagebesprechung' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(gesendet?.faellig_at).toBe('2099-09-09 13:17:43'));
  });

  it('LFH-894: fragt ohne Standard nach dem Rufnamen, schlägt die Führungsstelle vor und sendet danach mit ihm', async () => {
    let gespeichert: string | null = null;
    let body: Record<string, unknown> | null = null;
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7', () =>
        HttpResponse.json({ ...einsatz, meine_fuehrungsstelle: 'Florian Leitung' }),
      ),
      http.get('/api/user-settings', () => HttpResponse.json({ eintraege: {} })),
      http.put('/api/user-settings/:schluessel', async ({ params, request }) => {
        gespeichert = ((await request.json()) as { wert: string }).wert;
        return HttpResponse.json({
          eintraege: { [String(params.schluessel)]: gespeichert },
          geaendert_at: '2026-10-04 18:00:00',
        });
      }),
      http.post('/api/incidents/7/etb', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...eintrag, id: 2, lfd_nr: 2 }, { status: 201 });
      }),
    ]);
    const user = userEvent.setup();
    const abfrage = await screen.findByRole('group', {
      name: 'Mit welchem Rufnamen ins ETB schreiben?',
    });
    expect(within(abfrage).getByRole('combobox', { name: 'Rufname für Von und An' })).toHaveValue(
      'Florian Leitung',
    );

    // Lage: Von und An tragen beide die eigene Stelle (Spec `etb-absender-empfaenger`); eine
    // Meldung nähme den Standard nur für An.
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Typ des Eintrags' })).getByRole('radio', {
        name: 'Lage',
      }),
    );
    // Ohne Rufname hält die Pflicht den Eintrag zurück; der Text bleibt stehen.
    const feld = screen.getByPlaceholderText(/Inhalt/);
    await user.type(feld, 'Pegel steigt{Enter}');
    expect(
      await screen.findByText('Absender und Empfänger fehlen – Rufname oben eintragen'),
    ).toBeInTheDocument();
    expect(body).toBeNull();
    expect(feld).toHaveValue('Pegel steigt');

    await user.click(within(abfrage).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() =>
      expect(gespeichert).toBe('{"von":"Florian Leitung","an":"Florian Leitung"}'),
    );
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: /Rufnamen/ })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('combobox', { name: 'Von' })).toHaveValue('Florian Leitung');
    expect(screen.getByRole('combobox', { name: 'An' })).toHaveValue('Florian Leitung');

    await user.type(screen.getByPlaceholderText(/Inhalt/), '{Enter}');
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      inhalt: 'Pegel steigt',
      von: 'Florian Leitung',
      an: 'Florian Leitung',
    });
  });

  it('zeigt Seitentitel, Ortspfad ohne Einsatz, Einträge und die Serverzahl im Kopf', async () => {
    setup();
    // Der Seitenkopf trägt den Modultitel. Den Einsatz nennt der Pfad nicht, sonst bräche der Kopf
    // bei 1440 px um (Spec `seiten-orientierung`, Ortspfad; gemessen in `e2e/etb-zeilenhoehe`).
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { name: 'ETB' })).toBeInTheDocument();
    const pfad = document.querySelector('.lfh-seitenkopf__pfad')!;
    expect(pfad).toHaveTextContent('Einsätze');
    expect(pfad).not.toHaveTextContent('Hochwasser Nord');
    expect(await screen.findByText('Erste Meldung')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Datenstand \d{4}$/)).toBeInTheDocument();
    // Kein Filter: der Kopf nennt die Gesamtzahl der Serverzählung.
    const kopf = document.querySelector('[data-lfh="seitenkopf"]')!;
    await waitFor(() => expect(kopf).toHaveTextContent('1 Eintrag'));
    expect(kopf).not.toHaveTextContent('geladen');
  });

  it('startet mit ausgeschaltetem „Werte behalten"', async () => {
    // Der Zustand liegt in EtbPage, also hält nur dieser Test die Vorgabe; die Tabs-Tests reichen
    // ihn als Prop herein.
    setup();
    expect(await screen.findByRole('checkbox', { name: 'Werte behalten' })).not.toBeChecked();
  });

  it.each([390, 1024, 1366])(
    'hebt per ?eintrag=<id> bei %i px hervor, rollt hin und räumt den Param (LFH-25)',
    async (breite) => {
      setzeViewportBreite(breite);
      const gerollt: unknown[] = [];
      const vorher = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (this: Element, arg?: unknown) {
        if (this.getAttribute('data-zeile') === 'eintrag-1') gerollt.push(arg);
      };
      try {
        const { container } = setup('/einsaetze/7/etb?eintrag=1');
        await screen.findByText('Erste Meldung');
        await waitFor(() =>
          // Die Zeitachse trägt die Kartenmarke, an der `scrolleZurZeile` springt (kein
          // `data-row-key`).
          expect(container.querySelector('[data-zeile="eintrag-1"]')).toHaveClass(
            'zeile-hervorgehoben',
          ),
        );
        expect(container.querySelector('[data-row-key]')).toBeNull();
        // Der Sprung selbst: ohne ihn stünde die markierte Zeile irgendwo außer Sicht.
        await waitFor(() => expect(gerollt).toContainEqual({ block: 'center' }));
      } finally {
        Element.prototype.scrollIntoView = vorher;
      }
      // Adressier-Param wird nach dem Anwenden geräumt (apply-then-clean).
      await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(''));
    },
  );

  it('lädt ältere Seiten nach, bis der ?eintrag=<id> gefunden ist (laden-bis-gefunden)', async () => {
    setzeViewportBreite(1366);
    const seite1 = Array.from({ length: 100 }, (_, i) => ({
      ...eintrag,
      id: 101 + i,
      lfd_nr: 200 - i,
      inhalt: `Eintrag ${101 + i}`,
    }));
    const ziel = { ...eintrag, id: 5, lfd_nr: 1, inhalt: 'Ziel-Eintrag' };
    server.use(
      meHandler(admin),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/etb', ({ request }) => {
        const url = new URL(request.url);
        return HttpResponse.json(url.searchParams.has('before_lfd_nr') ? [ziel] : seite1);
      }),
      zaehlung({ meldung: 412 }),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/7/units', () => HttpResponse.json([])),
      http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
    );
    const { container } = renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
      </>,
      { route: '/einsaetze/7/etb?eintrag=5' },
    );
    // Der Ziel-Eintrag liegt erst auf Seite 2 → muss automatisch nachgeladen werden.
    expect(await screen.findByText('Ziel-Eintrag')).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-5"]')).toHaveClass(
        'zeile-hervorgehoben',
      ),
    );
    // Der Kopf nennt die Serverzahl, nicht die 101 geladenen Einträge.
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="seitenkopf"]')).toHaveTextContent('412 Einträge'),
    );
    // Nur die Zahl vor „Einträge“: der Kopf trägt auch den Stand („Stand 2101“), der um 21:01 die
    // Ziffern 101 enthält.
    expect(document.querySelector('[data-lfh="seitenkopf"]')).not.toHaveTextContent(
      /\b101 Einträge/,
    );
  });

  it('räumt ?eintrag= ohne Highlight, wenn der Eintrag nicht existiert (Pagination erschöpft, kein Endlos-Fetch)', async () => {
    let folgeSeiten = 0;
    server.use(
      meHandler(admin),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
      http.get('/api/incidents/7/etb', ({ request }) => {
        if (new URL(request.url).searchParams.has('before_lfd_nr')) folgeSeiten += 1;
        return HttpResponse.json([eintrag]); // 1 < SEITENGROESSE → keine weitere Seite
      }),
      zaehlung({ meldung: 1 }),
      http.get('/api/incidents/7/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/7/units', () => HttpResponse.json([])),
      http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
    );
    const { container } = renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
      </>,
      // Mit eingeblendeten Systemeinträgen: in der Vorgabe blendete der Sprung sie erst ein, weil
      // das Ziel ein ausgeblendeter Systemeintrag sein könnte (kwc2yszv D6).
      { route: '/einsaetze/7/etb?eintrag=999&system=an' },
    );
    await screen.findByText('Erste Meldung');
    // Param geräumt, kein Highlight — und keine Folge-Seite nachgeladen (Abbruchbedingung greift).
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^\?system=an$/));
    expect(container.querySelector('.zeile-hervorgehoben')).toBeNull();
    // Kein endloses Nachladen: keine before_lfd_nr-Folgeseite, weil hasNextPage=false.
    expect(folgeSeiten).toBe(0);
  });

  it('erteilt aus einem ETB-Eintrag einen Auftrag (Text vorbefüllt, POST an /etb/:id/auftrag)', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/incidents/7/etb/1/task', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 42 }, { status: 201 });
      }),
    );
    setup();
    const user = userEvent.setup();

    await waehleZeilenaktion(user, 'Auftrag erteilen');
    // Auftragstext ist aus dem Eintragstext vorbefüllt.
    expect(await screen.findByDisplayValue('Erste Meldung')).toBeInTheDocument();
    // Einen Funktions-Empfänger ergänzen (Pflicht: ≥ 1). Strukturierte Ziele und freie
    // Funktionstexte teilen ein Feld.
    await user.type(screen.getByLabelText('Empfänger'), 'S3{Enter}');
    /*
     * Der Modal-Submit ist der einzige Knopf dieses Namens: der Zeilen-Auslöser heißt „Aktionen zu
     * Eintrag <lfd_nr>", und der Menü-Eintrag trägt die Rolle `menuitem`.
     */
    await user.click(screen.getByRole('button', { name: 'Auftrag erteilen' }));

    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.auftrag_text).toBe('Erste Meldung');
    expect(body!.empfaenger).toEqual([{ empfaenger_typ: 'funktion', funktion_text: 'S3' }]);
  });

  it('erfasst einen neuen Eintrag über den Entwurf-Tab (POST an /etb)', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/incidents/7/etb', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          { ...eintrag, id: 2, lfd_nr: 2, inhalt: 'Neuer Eintrag X' },
          { status: 201 },
        );
      }),
    );
    setup();
    const user = userEvent.setup();
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.type(feld, 'Neuer Eintrag X{Enter}');
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.inhalt).toBe('Neuer Eintrag X');
    // Von aus der Feldzeile, An aus dem Standard-Rufnamen (LFH-894; Vorgabe einer Meldung).
    expect(body).toMatchObject({ von: 'Florian 3', an: 'ELW 1' });
  });

  it('entfernt den Entwurf auch bei Offline-Enqueue (Netzwerkfehler → eingereiht statt abgelehnt)', async () => {
    // erfasseEtb wirft bei Netzwerkfehler einen TypeError → useEtbErfassung reiht offline ein und
    // löst auf (kein throw). Der Entwurf muss trotzdem entfernt werden: weg, sobald erfassen ohne
    // Exception zurückkehrt.
    server.use(http.post('/api/incidents/7/etb', () => HttpResponse.error()));
    setup();
    const user = userEvent.setup();
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.type(feld, 'Offline-Eintrag{Enter}');
    await waitFor(async () => expect(await entwuerfeLaden(admin.id, 7)).toHaveLength(0));
  });

  it('LFH-937: ein zu langer Baustein-Text geht weder hinaus noch in die Offline-Queue', async () => {
    const langerText = 'x'.repeat(20_001);
    let gesendet = 0;
    setup('/einsaetze/7/etb', [
      http.get('/api/etb-snippets', () =>
        HttpResponse.json([
          {
            id: 1,
            label: 'Langer Baustein',
            typ: 'meldung',
            inhalt: langerText,
            meldeweg: null,
            veranlassung: null,
            sortier: 0,
          },
        ]),
      ),
      // Ein Leitungsfehler reihte einen Eintrag ein: hier darf es gar nicht so weit kommen.
      http.post('/api/incidents/7/etb', () => {
        gesendet += 1;
        return HttpResponse.error();
      }),
    ]);
    const user = userEvent.setup();
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.type(feld, '/langer');
    await user.click(await screen.findByText('Langer Baustein'));
    await waitFor(() => expect(feld).toHaveValue(langerText));
    await user.click(screen.getByRole('button', { name: 'Erfassen' }));

    expect(await screen.findByText(/Inhalt ist zu lang/)).toHaveTextContent('20.000');
    expect(gesendet).toBe(0);
    expect(await queueLaden(admin.id, 7)).toHaveLength(0);
    expect(feld).toHaveValue(langerText);
  });

  it('legt aus einem ETB-Eintrag eine Wiedervorlage mit ETB-Bezug an', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/incidents/7/reminders', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 99 }, { status: 201 });
      }),
    );
    setup();
    const user = userEvent.setup();

    await waehleZeilenaktion(user, 'Wiedervorlage');
    // Titel ist aus dem Eintragstext vorbefüllt.
    expect(await screen.findByDisplayValue(/Wiedervorlage: Erste Meldung/)).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Erfassen' }));

    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.bezug_typ).toBe('etb');
    expect(body!.bezug_id).toBe(1);
    expect(body!.titel).toMatch(/Erste Meldung/);
  });

  it('verarbeitet ?neu=1 und entfernt den Param', async () => {
    setup('/einsaetze/7/etb?neu=1');
    // Erfassungszeile ist bei Schreibrecht (aktiv + einsatzleitung) vorhanden.
    await waitFor(() => expect(document.querySelector('.etb-erfassung-sticky')).toBeTruthy());
    // Der ?neu=1-Handler muss den Param aus der URL entfernen.
    await waitFor(() => expect(screen.getByTestId('ort-suche').textContent).not.toContain('neu'));
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Bis der Router die Räumung committet, steht `?neu=1` noch
   * in der Adresse der Seite (`AdresseSteht`). Wer die Leiste verlässt, bekommt sie bei der
   * nächsten Datenänderung nicht wieder aufgeklappt: der Render liest den verbrauchten Auftrag
   * nicht mehr als Fokus in der Leiste. Unter `md`, wo die Leiste ohne Fokus einklappt.
   */
  it('ein hängender Router-Commit klappt die verlassene Leiste bei neuen Daten nicht wieder auf (LLH-1558)', async () => {
    setzeViewportBreite(390);
    setupMSW();
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/7/etb?neu=1' },
    );
    await screen.findByPlaceholderText(/^Inhalt/);
    // Der Fokus steht im ersten leeren Pflichtfeld der Leiste: eine Meldung ohne Von (Spec „Fokus
    // im ersten leeren Pflichtfeld“).
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());
    expect(feldzeile()).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() => expect(feldzeile()).toBeNull());

    const zwei = { ...eintrag, id: 2, lfd_nr: 2, inhalt: 'Zweite Meldung' };
    server.use(http.get('/api/incidents/7/etb', () => HttpResponse.json([zwei, eintrag])));
    await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
    expect(await screen.findByText('Zweite Meldung')).toBeInTheDocument();
    expect(feldzeile()).toBeNull();
  });

  it('ein neuer Link ?neu=1 fokussiert die verlassene Leiste wieder (LLH-1558)', async () => {
    setzeViewportBreite(390);
    setupMSW();
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
        <Link to="/einsaetze/7/etb?neu=1">neuer-link</Link>
      </>,
      { route: '/einsaetze/7/etb?neu=1' },
    );
    await screen.findByPlaceholderText(/^Inhalt/);
    // Fokus im ersten leeren Pflichtfeld der Leiste: Von einer Meldung.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^$/));
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() => expect(feldzeile()).toBeNull());

    await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());
    expect(feldzeile()).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^$/));
  });

  /**
   * Einmal je Verlaufseintrag (LLH-1558): Lädt das Tagebuch nach dem Sprung neu, bevor der Router
   * die Räumung von `?eintrag=` committet (`AdresseSteht`), springt die Seite nicht noch einmal
   * hin. Ein zweiter Sprung rollte die Person aus dem, was sie inzwischen liest.
   */
  it('ein hängender Router-Commit springt nach neuen Daten nicht noch einmal zum ?eintrag= (LLH-1558)', async () => {
    setzeViewportBreite(1366);
    const gerollt: unknown[] = [];
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, arg?: unknown) {
      if (this.getAttribute('data-zeile') === 'eintrag-1') gerollt.push(arg);
    };
    try {
      setupMSW();
      const { client, container } = renderMitProviders(
        <AdresseSteht>
          <Routes>
            <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
          </Routes>
        </AdresseSteht>,
        { route: '/einsaetze/7/etb?eintrag=1' },
      );
      await waitFor(() =>
        expect(container.querySelector('[data-zeile="eintrag-1"]')).toHaveClass(
          'zeile-hervorgehoben',
        ),
      );
      await waitFor(() => expect(gerollt).toContainEqual({ block: 'center' }));
      const spruenge = gerollt.length;

      const zwei = { ...eintrag, id: 2, lfd_nr: 2, inhalt: 'Zweite Meldung' };
      server.use(http.get('/api/incidents/7/etb', () => HttpResponse.json([zwei, eintrag])));
      await act(() => client.invalidateQueries({ queryKey: einsatzKeys.etb(7) }));
      expect(await screen.findByText('Zweite Meldung')).toBeInTheDocument();
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(gerollt).toHaveLength(spruenge);
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  });
});

/**
 * Der Zustandsraum des Tagebuchs ist vierteilig: laden / Fehler / leer ohne Filter / leer mit
 * Filter.
 *
 * Die Zusicherungen „Leertitel nicht im DOM" sind Regressionsklammern; ihre Beweiskraft liegt in
 * `etb/EtbZeitachse.test.tsx`, wo die Zeitachse in allen drei Fällen montiert bleibt. Hier steht
 * die Partnerhälfte mit gleichem Literal.
 */
describe('EtbPage – Datenzustände (LFH-331 · B3)', () => {
  const LEER_TITEL = 'Noch keine Einträge';

  /** Wie `setup`, aber mit Handlern, die die Grundausstattung überschreiben (MSW: zuletzt gewinnt). */
  function setupMit(zusatz: RequestHandler[], route = '/einsaetze/7/etb') {
    setupMSW();
    server.use(...zusatz);
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
      </>,
      { route },
    );
  }

  it('zeigt beim Laden des Einsatzes Skelettbalken statt eines Kreisels', async () => {
    const { container } = setup();
    expect(container.querySelector('.lfh-skelett')).not.toBeNull();
    expect(screen.getByLabelText(/wird geladen/i)).toBeInTheDocument();
    // Auflaufen lassen, damit kein Zustandswechsel nach Testende passiert.
    await screen.findByRole('heading', { name: 'ETB' });
  });

  it('bietet beim gescheiterten Einsatz-Abruf einen erneuten Abruf an', async () => {
    setupMit([
      http.get('/api/incidents/7', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    ]);
    expect(await screen.findByText('Einsatz nicht gefunden oder kein Zugriff')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
  });

  it('zeigt bei gescheitertem ETB-Abruf den Fehler und behauptet keine leere Menge', async () => {
    setupMit([
      http.get('/api/incidents/7/etb', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    ]);
    expect(
      await screen.findByText('ETB-Einträge konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText(LEER_TITEL)).not.toBeInTheDocument();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt „Noch keine Einträge“', async () => {
      setzeOnline(false);
      setupMSW();
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, das Tagebuch nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(7), einsatz);
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>,
        { route: '/einsaetze/7/etb', client },
      );
      expect(
        await screen.findByText('ETB-Einträge konnten nicht geladen werden'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText(LEER_TITEL)).toBeNull();
      expect(screen.queryByLabelText(/Inhalt wird geladen/)).toBeNull();
    });
  });

  /** Rechteentzug (LFH-723, design.md D6): nach einer 403 steht der entzogene Stand nicht
   *  mehr da — weder als Zeitachse noch unter einem „veraltet"-Hinweis. */
  it('zeigt nach einer 403 den Fehler und nicht mehr die zuvor geladenen Einträge', async () => {
    const { client } = setupMit([]);
    expect(await screen.findByText('Erste Meldung')).toBeInTheDocument();
    server.use(
      http.get('/api/incidents/7/etb', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    await client.refetchQueries({ queryKey: einsatzKeys.etbListe(7, {}).slice(0, 2) });
    expect(
      await screen.findByText('ETB-Einträge konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Erste Meldung')).not.toBeInTheDocument();
  });

  it('nennt die leere Menge beim Namen und führt zur Erfassung (Schreibrecht)', async () => {
    setupMit([http.get('/api/incidents/7/etb', () => HttpResponse.json([]))]);
    // Die Startfläche (LLH-2640) trägt den Titel als Überschrift und den Weg als Kachel.
    expect(await screen.findByRole('heading', { name: LEER_TITEL })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ersten Eintrag erfassen' })).toBeEnabled();
    // Die Kachel zeigt den Weg; kein Satz über die Erfassungszeile (LFH-1078).
    expect(screen.queryByText(/Erfassungszeile/)).toBeNull();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
  });

  it('„Ersten Eintrag erfassen“ legt den Fokus in die Erfassung (LLH-2640)', async () => {
    setupMit([http.get('/api/incidents/7/etb', () => HttpResponse.json([]))]);
    await userEvent.click(await screen.findByRole('button', { name: 'Ersten Eintrag erfassen' }));
    await waitFor(() => expect(besuchteSuchen).toContain('?neu=1'));
  });

  it('zeigt Lesenden denselben Leertitel, die Kachel gesperrt mit Grund', async () => {
    setupMit([
      http.get('/api/auth/me', () =>
        HttpResponse.json({ ...admin, system_rolle: 'keiner', anzeigename: 'Beobachter' }),
      ),
      http.get('/api/incidents/7', () =>
        HttpResponse.json({
          ...einsatz,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
      http.get('/api/incidents/7/etb', () => HttpResponse.json([])),
    ]);
    expect(await screen.findByText(LEER_TITEL)).toBeInTheDocument();
    // Die Erfassungsleiste wird für Lesende gar nicht gerendert — ein Fokussprung zeigte auf einen
    // Knoten, den es nicht gibt.
    expect(document.querySelector('.etb-erfassung-sticky')).toBeNull();
    const kachel = screen.getByRole('button', { name: 'Ersten Eintrag erfassen' });
    expect(kachel).toBeDisabled();
    expect(document.getElementById(kachel.getAttribute('aria-describedby')!)).toHaveTextContent(
      'ohne Erfassungsrecht in ETB',
    );
    // Statt „Sobald jemand mit Schreibrecht …“: „Nur Ansicht · Grund“ im Kopf (LFH-1078).
    expect(screen.queryByText(/Sobald jemand/)).toBeNull();
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toHaveTextContent(
      'Nur Ansicht ohne Erfassungsrecht in ETB',
    );
  });

  it('unterscheidet leer-mit-Filter und setzt beim Zurücksetzen auch das Eingabefeld zurück', async () => {
    setupMit([
      http.get('/api/incidents/7/etb', ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
      ),
    ]);
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');

    await user.type(screen.getByPlaceholderText('Volltextsuche'), 'zzz');
    expect(await screen.findByText('Kein Eintrag passt zum Filter')).toBeInTheDocument();
    expect(screen.queryByText(LEER_TITEL)).not.toBeInTheDocument();

    // Nur der Knopf, kein Satz daneben (LFH-1078).
    expect(screen.queryByText(/Suchbegriff/)).toBeNull();
    // Der Knopf des Leerzustands; das Filterband trägt einen zweiten (LLH-1071).
    await user.click(
      within(screen.getByRole('region', { name: 'Einsatztagebuch' })).getByRole('button', {
        name: 'Filter zurücksetzen',
      }),
    );

    // Die unterscheidende Zusicherung: ein Reset, der nur den Seitenzustand räumt, ließe die
    // sichtbare Eingabe stehen.
    expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue('');
    expect(await screen.findByText('Erste Meldung')).toBeInTheDocument();
  });

  it('Strg/⌘ + Backspace in der Filterleiste leert sichtbaren und internen Filterzustand', async () => {
    setupMit([
      http.get('/api/incidents/7/etb', ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
      ),
    ]);
    await screen.findByText('Erste Meldung');
    const suche = screen.getByPlaceholderText('Volltextsuche');
    await userEvent.type(suche, 'zzz');
    expect(await screen.findByText('Kein Eintrag passt zum Filter')).toBeInTheDocument();

    const ereignis = new KeyboardEvent('keydown', {
      key: 'Backspace',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(suche, ereignis);

    expect(ereignis.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue(''));
    expect(await screen.findByText('Erste Meldung')).toBeInTheDocument();

    // Der Reset remountet die unkontrollierte Filterleiste. Die Registry darf die veraltete aktive
    // Ebene nicht für ein Folgeereignis außerhalb der Root wiederverwenden.
    const neueSuche = screen.getByPlaceholderText('Volltextsuche');
    expect(neueSuche).not.toBe(suche);
    const ausserhalb = new KeyboardEvent('keydown', {
      key: 'Backspace',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(document.body, ausserhalb);

    expect(ausserhalb.defaultPrevented).toBe(false);
    expect(screen.getByPlaceholderText('Volltextsuche')).toBe(neueSuche);
  });

  it('übernimmt native Wortlöschung nicht aus der Schnellerfassung', async () => {
    setupMit([
      http.get('/api/incidents/7/etb', ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
      ),
    ]);
    await screen.findByText('Erste Meldung');
    const suche = screen.getByPlaceholderText('Volltextsuche');
    await userEvent.type(suche, 'zzz');
    expect(await screen.findByText('Kein Eintrag passt zum Filter')).toBeInTheDocument();

    const schnellerfassung = screen.getByPlaceholderText(/Inhalt/);
    schnellerfassung.focus();
    const ereignis = new KeyboardEvent('keydown', {
      key: 'Backspace',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(schnellerfassung, ereignis);

    expect(ereignis.defaultPrevented).toBe(false);
    expect(suche).toHaveValue('zzz');
  });

  it('lässt die spät montierte Erfassung der Suche nicht den Fokus nehmen (LFH-1089)', async () => {
    let freigeben = () => {};
    entwurfSperre.offen = new Promise<void>((r) => {
      freigeben = r;
    });
    setupMit([
      http.get('/api/incidents/7/etb', ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
      ),
    ]);
    await screen.findByText('Erste Meldung');
    const user = userEvent.setup();
    const suche = screen.getByPlaceholderText('Volltextsuche');
    await user.type(suche, 'z');

    // Die Entwürfe treffen erst jetzt ein; die Erfassung montiert, während weiter getippt wird.
    freigeben();
    const inhalt = await screen.findByPlaceholderText(/Inhalt/);
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await user.keyboard('zz');

    expect(suche).toHaveFocus();
    expect(suche).toHaveValue('zzz');
    expect(inhalt).toHaveValue('');
  });

  /** Der Filter steht in der URL: er überlebt einen Reload und ist teilbar. */
  describe('Filter in der URL', () => {
    it('liest einen Filter beim Kaltstart aus der URL — Abruf UND sichtbare Leiste', async () => {
      const abrufe: string[] = [];
      setupMit(
        [
          http.get('/api/incidents/7/etb', ({ request }) => {
            const p = new URL(request.url).searchParams;
            abrufe.push(p.toString());
            return HttpResponse.json(p.get('q') === 'brand' ? [eintrag] : []);
          }),
        ],
        '/einsaetze/7/etb?q=brand&typ=meldung',
      );
      await screen.findByText('Erste Meldung');
      // Der Abruf trägt den Filter — ohne das wäre die Leiste bloß Zierde.
      expect(abrufe.some((a) => a.includes('q=brand') && a.includes('typ=meldung'))).toBe(true);
      // Und die Leiste zeigt ihn — ein Filter nur im Query-Key wäre von außen nicht als gesetzt
      // erkennbar.
      expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue('brand');
      // Der Typ steht in der Segmentleiste des Seitenkopfs; das gewählte Segment wird aus der URL
      // gelesen.
      const segmente = screen.getByRole('radiogroup', { name: 'Einträge nach Typ filtern' });
      expect(within(segmente).getByRole('radio', { name: 'Meldung' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      expect(within(segmente).getByRole('radio', { name: 'Alle' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });

    it('schreibt einen getippten Suchbegriff in die URL', async () => {
      setupMit([
        http.get('/api/incidents/7/etb', ({ request }) =>
          HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
        ),
      ]);
      await screen.findByText('Erste Meldung');
      await userEvent.type(screen.getByPlaceholderText('Volltextsuche'), 'zzz');
      // Die Leiste entprellt 300 ms nach dem letzten Zeichen; unter Last reicht die Vorgabe von
      // `waitFor` (1 s) dafür nicht immer.
      await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent('q=zzz'), {
        timeout: 5000,
      });
    });

    it('räumt beim Zurücksetzen die URL, nicht nur den Seitenzustand', async () => {
      setupMit(
        [
          http.get('/api/incidents/7/etb', ({ request }) =>
            HttpResponse.json(new URL(request.url).searchParams.has('q') ? [] : [eintrag]),
          ),
        ],
        '/einsaetze/7/etb?q=zzz',
      );
      await userEvent.click(
        within(await screen.findByRole('region', { name: 'Einsatztagebuch' })).getByRole('button', {
          name: 'Filter zurücksetzen',
        }),
      );
      await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(''));
      // Die Leiste wird dabei neu aufgesetzt — ein Remount in derselben Runde schriebe den alten
      // Begriff zurück ins Feld.
      expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue('');
    });

    it('lässt die Sprungmarke ?eintrag= unberührt neben dem Filter stehen', async () => {
      const abrufe: string[] = [];
      setupMit(
        [
          http.get('/api/incidents/7/etb', ({ request }) => {
            abrufe.push(new URL(request.url).searchParams.toString());
            return HttpResponse.json([eintrag]);
          }),
        ],
        '/einsaetze/7/etb?typ=meldung&eintrag=1',
      );
      await screen.findByText('Erste Meldung');
      // `eintrag` wird nach dem Sprung geräumt, der Filter NICHT mitgerissen.
      await waitFor(() =>
        expect(screen.getByTestId('ort-suche')).not.toHaveTextContent('eintrag='),
      );
      expect(screen.getByTestId('ort-suche')).toHaveTextContent('typ=meldung');
      // Und `eintrag` ist nie in den Abruf geraten — eine Sprungmarke, kein Filter.
      expect(abrufe.every((a) => !a.includes('eintrag='))).toBe(true);
    });
  });
});

describe('EtbPage – Mitarbeit (LLH-1817)', () => {
  const mitarbeit = [
    http.get('/api/incidents/7', () =>
      HttpResponse.json({
        ...einsatz,
        meine_rolle: 'mitarbeit',
        meine_rechte: rechteFuer('mitarbeit'),
      }),
    ),
  ];

  it('bietet zur Erfassung genau die Typen Meldung und Lage', async () => {
    setup('/einsaetze/7/etb', mitarbeit);
    const leiste = await waitFor(() => {
      const l = document.querySelector<HTMLElement>('.etb-erfassung-sticky');
      expect(l).not.toBeNull();
      return l!;
    });
    const typ = await within(leiste).findByRole('radiogroup', { name: 'Typ des Eintrags' });
    expect(within(typ).getByRole('radio', { name: 'Meldung' })).toBeInTheDocument();
    expect(within(typ).getByRole('radio', { name: 'Lage' })).toBeInTheDocument();
    expect(within(typ).queryByRole('radio', { name: 'Anordnung' })).toBeNull();
    expect(within(typ).queryByRole('radio', { name: 'Entscheidung' })).toBeNull();
    expect(within(typ).getAllByRole('radio')).toHaveLength(2);
  });

  it('bietet „Auch in den Meldungseingang“ bei Meldung, nicht bei Lage', async () => {
    setup('/einsaetze/7/etb', mitarbeit);
    const typ = await screen.findByRole('radiogroup', { name: 'Typ des Eintrags' });
    expect(await screen.findByText('Auch in den Meldungseingang')).toBeInTheDocument();
    await userEvent.click(within(typ).getByRole('radio', { name: 'Lage' }));
    await waitFor(() => expect(screen.queryByText('Auch in den Meldungseingang')).toBeNull());
  });

  // Der Server lehnt Lage mit Meldungseingang ab, wenn in den Meldungen nur erfasst wird; das
  // Recht im ETB entscheidet es nicht (LLH-2525).
  const eigeneRolle = (rechte: string[]) => [
    http.get('/api/incidents/7', () =>
      HttpResponse.json({ ...einsatz, meine_rolle: null, meine_rechte: rechte }),
    ),
  ];

  it('eigene Rolle: Lage geht ohne Schreibrecht in Meldungen nicht in den Meldungseingang (LLH-2525)', async () => {
    setup(
      '/einsaetze/7/etb',
      eigeneRolle(['module:etb:record', 'module:etb:write', 'module:meldungen:record']),
    );
    const typ = await screen.findByRole('radiogroup', { name: 'Typ des Eintrags' });
    expect(await screen.findByText('Auch in den Meldungseingang')).toBeInTheDocument();
    await userEvent.click(within(typ).getByRole('radio', { name: 'Lage' }));
    await waitFor(() => expect(screen.queryByText('Auch in den Meldungseingang')).toBeNull());
  });

  it('eigene Rolle: Lage geht mit Schreibrecht in Meldungen auch bei nur erfassendem ETB in den Meldungseingang (LLH-2525)', async () => {
    setup(
      '/einsaetze/7/etb',
      eigeneRolle(['module:etb:record', 'module:meldungen:record', 'module:meldungen:write']),
    );
    const typ = await screen.findByRole('radiogroup', { name: 'Typ des Eintrags' });
    await userEvent.click(within(typ).getByRole('radio', { name: 'Lage' }));
    expect(await screen.findByText('Auch in den Meldungseingang')).toBeInTheDocument();
  });

  async function menuepunkte(eintraege: unknown[]) {
    setup('/einsaetze/7/etb', [
      ...mitarbeit,
      http.get('/api/incidents/7/etb', () => HttpResponse.json(eintraege)),
    ]);
    await userEvent.click(await screen.findByRole('button', { name: /^Aktionen zu Eintrag/ }));
    const menue = await waitFor(() => offenesMenue());
    return within(menue)
      .getAllByRole('menuitem')
      .map((i) => i.textContent);
  }

  it('berichtigt einen eigenen Eintrag, ohne Wiedervorlage und Auftrag', async () => {
    expect(await menuepunkte([eintrag])).toEqual(['Berichtigen', 'Verfasser: Admin']);
  });

  it('berichtigt einen fremden Eintrag nicht und bietet auch dort keine Wiedervorlage und keinen Auftrag', async () => {
    const punkte = await menuepunkte([{ ...eintrag, erfasser_id: 99 }]);
    expect(punkte).toEqual(['Verfasser: Admin']);
  });
});

describe('EtbPage – Zeitachse (Neuentwurf S4)', () => {
  it('schreibt den Typ aus der Segmentleiste in die URL, „Alle" nimmt ihn heraus', async () => {
    setup();
    await screen.findByText('Erste Meldung');
    const segmente = screen.getByRole('radiogroup', { name: 'Einträge nach Typ filtern' });
    await userEvent.click(within(segmente).getByRole('radio', { name: 'Anordnung' }));
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent('typ=anordnung'));
    expect(within(segmente).getByRole('radio', { name: 'Anordnung' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.click(within(segmente).getByRole('radio', { name: 'Alle' }));
    await waitFor(() => expect(screen.getByTestId('ort-suche')).not.toHaveTextContent('typ='));
  });

  it('LFH-616: filtert nach der Einheit aus der URL und schreibt eine Wahl zurück', async () => {
    const abrufe: string[] = [];
    setupMSW();
    server.use(
      http.get('/api/incidents/7/units', () =>
        HttpResponse.json([
          { id: 5, name: '1. Zug' },
          { id: 6, name: '2. Zug' },
        ]),
      ),
      http.get('/api/incidents/7/etb', ({ request }) => {
        abrufe.push(new URL(request.url).search);
        return HttpResponse.json([eintrag]);
      }),
    );
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
      </>,
      { route: '/einsaetze/7/etb?einheit_id=5' },
    );
    await screen.findByText('Erste Meldung');
    // Der Deeplink der Lagekarte kommt am Server an …
    expect(abrufe.some((a) => a.includes('einheit_id=5'))).toBe(true);
    // … und die Wahl ist sichtbar benannt, nicht als rohe Zahl.
    const wahl = screen.getByRole('combobox', { name: 'Nach Einheit filtern' });
    const feld = wahl.closest('.ant-select') as HTMLElement;
    await waitFor(() => expect(within(feld).getByText('1. Zug')).toBeInTheDocument());
    // Erst den Fokus beim Laden abwarten (Meldung ohne Von: Feld Von). Er kommt einen Frame nach
    // dem Mount der Erfassung und schlösse eine eben geöffnete Liste wieder.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());

    await userEvent.click(wahl);
    const option = await screen.findByTitle('2. Zug');
    await userEvent.click(option);
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent('einheit_id=6'));
  });

  it('ein Nachläufer der Suchfrist verliert den eben gewählten Typ nicht', async () => {
    /*
     * Wettlauf über die Komponentengrenze: Suche entprellt (300 ms) in der Leiste, Typ sofort im
     * Seitenkopf. Meldete die Leiste ihre ganze Kopie, schriebe der Nachläufer die URL ohne Typ
     * zurück.
     */
    setupMSW();
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <OrtSpy />
      </>,
      { route: '/einsaetze/7/etb' },
    );
    await screen.findByText('Erste Meldung');
    const suche = screen.getByPlaceholderText('Volltextsuche');
    fireEvent.change(suche, { target: { value: 'pegel' } });
    // Innerhalb der Frist das Segment wählen …
    fireEvent.click(screen.getByRole('radio', { name: 'Lage' }));
    // … und nach Ablauf stehen beide in der URL.
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent('q=pegel'));
    expect(screen.getByTestId('ort-suche')).toHaveTextContent('typ=lage');
    // Der Segmentklick hat die Leiste nicht neu aufgesetzt: das Feld ist dasselbe.
    expect(screen.getByPlaceholderText('Volltextsuche')).toBe(suche);
  });

  it('zeigt jeden Eintrag als Zeitachseneintrag mit Typkante, Typwort und Nr.', async () => {
    const { container } = setup();
    await screen.findByText('Erste Meldung');
    const zeile = container.querySelector('[data-zeile="eintrag-1"]')!;
    expect(zeile).toHaveAttribute('data-lfh-eintrag', 'zeitachse');
    expect(zeile).toHaveAttribute('data-typ', 'meldung');
    // In der Spaltenzeile (kompakt ab `lg`) steht die Zahl unter dem Kopf „Nr.“; „Nr. “ davor
    // liest nur der Vorleser (`EtbSpaltenzeile`).
    expect(zeile).toHaveTextContent('Nr. 1');
    expect(zeile.querySelector('[data-lfh="typwort"]')).toHaveTextContent('Meldung');
    expect(zeile.querySelector('[data-lfh="typkante"]')).not.toBeNull();
  });

  it('stellt die Erfassung an den Seitenfuß, nach der Zeitachse', async () => {
    setup();
    await screen.findByText('Erste Meldung');
    const leiste = document.querySelector('.etb-erfassung-sticky')!;
    const zeitachse = document.querySelector('[data-lfh="etb-zeitachse"]')!;
    // DOCUMENT_POSITION_FOLLOWING: die Leiste steht im Baum hinter der Zeitachse.
    expect(
      zeitachse.compareDocumentPosition(leiste) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Die Erfassung trägt den Typ als Segment „Typ des Eintrags“ in der Feldzeile (nach dem
    // Laden der Entwürfe; LLH-1112, Change `kwc2yszv-etb-neuentwurf`, Aufgabe 3.1).
    const typ = await within(leiste as HTMLElement).findByRole('radiogroup', {
      name: 'Typ des Eintrags',
    });
    expect(within(typ).getByRole('radio', { name: 'Meldung' })).toBeChecked();
  });

  it('rollt nach einem angenommenen eigenen Eintrag ans Ende — nicht nach einer Ablehnung', async () => {
    // Funkprotokoll (LLH-1149): der eigene Eintrag steht unten direkt über dem Feld. Das Ende ist
    // die Unterkante der Spalte über der Erfassung; jsdom legt nicht aus, die Spalte endet hier
    // deshalb gestellt tief unter dem Fenster, und gerollt wird um den Rest (`scrollBy`).
    const vorher = window.scrollBy;
    const aufrufe: unknown[] = [];
    window.scrollBy = ((arg?: unknown) => {
      aufrufe.push(arg);
    }) as typeof window.scrollBy;
    const rechteck = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: 0, bottom: 5000, left: 0, right: 0, width: 0, height: 0 } as DOMRect);
    let status = 422;
    server.use(
      http.post('/api/incidents/7/etb', () =>
        status === 201
          ? HttpResponse.json({ ...eintrag, id: 2, lfd_nr: 2, inhalt: 'Neu' }, { status: 201 })
          : HttpResponse.json({ error: 'abgelehnt' }, { status }),
      ),
    );
    try {
      setup();
      const user = userEvent.setup();
      const feld = await screen.findByPlaceholderText(/Inhalt/);
      await screen.findByText('Erste Meldung');
      await setzeVon(user);
      aufrufe.length = 0;
      await user.type(feld, 'Wird abgelehnt{Enter}');
      await waitFor(() => expect(feld).toHaveValue('Wird abgelehnt'));
      expect(aufrufe).toEqual([]);
      status = 201;
      await user.type(feld, '{Enter}');
      await waitFor(() =>
        expect(aufrufe).toContainEqual(expect.objectContaining({ behavior: 'instant' })),
      );
    } finally {
      window.scrollBy = vorher;
      rechteck.mockRestore();
    }
  });

  /**
   * Die Erfassung hängt auf jeder Breite an derselben Stelle im Baum — als `fuss` der Seitenwurzel.
   * Hinge sie je nach Breite woanders, hängte ein Wechsel über `xl` (Tablet drehen) sie neu ein,
   * und der Text einer laufenden Berichtigung wäre ohne Rückfrage weg.
   */
  it('behält die Erfassung beim Wechsel über xl — derselbe Knoten, derselbe Text', async () => {
    setzeViewportBreite(1366);
    setup();
    await screen.findByText('Erste Meldung');
    // Die Entwurfs-Reiter laden aus IndexedDB — das Feld erscheint nach der Zeitachse.
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await userEvent.type(feld, 'Angefangener Eintrag');
    act(() => {
      sendeBreitenAenderung(800);
    });
    expect(screen.getByPlaceholderText(/Inhalt/)).toBe(feld);
    expect(feld).toHaveValue('Angefangener Eintrag');
  });
});

/**
 * Spec `etb-zaehler`, „ETB-Kopf und Typ-Segmente zeigen die exakte Zahl“ (kwc2yszv D7): das
 * Bilanz-Paneel entfällt; die Zahl je Typ steht am Typ-Segment, der Kopf nennt Einträge und
 * ausgeblendete Systemeinträge, der Sendestatus steht als Marke im Kopf.
 */
describe('EtbPage – Kopf und Typ-Segmente zeigen die exakte Zahl (kwc2yszv)', () => {
  /** Zählung wie der Server: 412 Einträge, davon 300 Systemeinträge; der Ausschluss nimmt sie heraus. */
  function zaehler412(zaehlQueries: string[] = []) {
    return http.get('/api/incidents/7/etb/counts', ({ request }) => {
      const p = new URL(request.url).searchParams;
      zaehlQueries.push(p.toString());
      const ohne = p.get('ohne_system') === 'true';
      if (p.get('q') === 'Deich') {
        return HttpResponse.json({
          gesamt: 7,
          je_typ: {
            meldung: 5,
            anordnung: 0,
            lage: 2,
            entscheidung: 0,
            system: 0,
            berichtigung: 0,
          },
        });
      }
      return HttpResponse.json({
        gesamt: ohne ? 112 : 412,
        je_typ: {
          meldung: 80,
          anordnung: 20,
          lage: 2,
          entscheidung: 9,
          system: ohne ? 0 : 300,
          berichtigung: 1,
        },
      });
    });
  }

  const kopf = () => document.querySelector('[data-lfh="seitenkopf"]') as HTMLElement;
  const segment = (name: string) =>
    within(screen.getByRole('radiogroup', { name: 'Einträge nach Typ filtern' })).getByRole(
      'radio',
      { name },
    );

  it('Kopf ohne Filter: Handeinträge und ausgeblendete Systemeinträge', async () => {
    setzeViewportBreite(1440);
    setup('/einsaetze/7/etb', [zaehler412()]);
    await screen.findByText('Erste Meldung');
    await waitFor(() =>
      expect(kopf()).toHaveTextContent('112 Einträge · 300 Systemeinträge ausgeblendet'),
    );
    // Kein Paneel „Bilanz“ mehr (Spec: eine eigene Bilanz-Leiste MUST es nicht geben).
    expect(screen.queryByRole('complementary', { name: 'Bilanz des Tagebuchs' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Bilanz/ })).toBeNull();
  });

  it('die Kopfzahl wartet auf die Systemzählung, statt zweimal umzubrechen (Review S3)', async () => {
    setzeViewportBreite(1440);
    let systemFreigeben: () => void = () => undefined;
    const systemDa = new Promise<void>((r) => (systemFreigeben = r));
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/etb/counts', async ({ request }) => {
        const ohne = new URL(request.url).searchParams.get('ohne_system') === 'true';
        if (!ohne) await systemDa;
        return HttpResponse.json({
          gesamt: ohne ? 112 : 412,
          je_typ: {
            meldung: 80,
            anordnung: 20,
            lage: 2,
            entscheidung: 9,
            system: ohne ? 0 : 300,
            berichtigung: 1,
          },
        });
      }),
    ]);
    await screen.findByText('Erste Meldung');
    // Die Handzählung ist da, die Systemzählung nicht: es steht noch der Platzhalter.
    await new Promise((r) => setTimeout(r, 50));
    expect(kopf()).not.toHaveTextContent('112 Einträge');
    systemFreigeben();
    await waitFor(() =>
      expect(kopf()).toHaveTextContent('112 Einträge · 300 Systemeinträge ausgeblendet'),
    );
  });

  it('nennt im Kopf die Einzahl', async () => {
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/etb/counts', ({ request }) => {
        const ohne = new URL(request.url).searchParams.get('ohne_system') === 'true';
        return HttpResponse.json({
          gesamt: ohne ? 1 : 2,
          je_typ: {
            meldung: 1,
            anordnung: 0,
            lage: 0,
            entscheidung: 0,
            system: ohne ? 0 : 1,
            berichtigung: 0,
          },
        });
      }),
    ]);
    await screen.findByText('Erste Meldung');
    await waitFor(() =>
      expect(kopf()).toHaveTextContent('1 Eintrag · 1 Systemeintrag ausgeblendet'),
    );
  });

  it('Kopf mit eingeblendeten Systemeinträgen nennt nur die Handeinträge', async () => {
    setup('/einsaetze/7/etb?system=an', [zaehler412()]);
    await screen.findByText('Erste Meldung');
    await waitFor(() => expect(kopf()).toHaveTextContent('112 Einträge'));
    expect(kopf()).not.toHaveTextContent('ausgeblendet');
    expect(kopf()).not.toHaveTextContent('Treffer');
  });

  it('Typ-Segmente zeigen die Zahl aus je_typ, „Alle“ die Summe der Handeinträge', async () => {
    setzeViewportBreite(1440);
    setup('/einsaetze/7/etb', [zaehler412()]);
    await screen.findByText('Erste Meldung');
    await waitFor(() => expect(segment('Meldung')).toHaveTextContent('80'));
    expect(segment('Alle')).toHaveTextContent('112');
    expect(segment('Anordnung')).toHaveTextContent('20');
    expect(segment('Entscheidung')).toHaveTextContent('9');
    expect(segment('Berichtigung')).toHaveTextContent('1');
    // Spec `bedien-wortlaut`, „Bilanz des ETB“: das Segment trägt das Typwort „Lage“, sein Titel
    // nennt „Lagefeststellungen“, nie „Lagemeldungen“.
    const lage = segment('Lage');
    expect(lage).toHaveTextContent(/^Lage\s*2$/);
    expect(lage).toHaveAttribute('title', 'Lagefeststellungen: 2');
    expect(lage).toHaveAccessibleDescription('Lagefeststellungen: 2');
    expect(document.body).not.toHaveTextContent('Lagemeldungen');
  });

  it('Kopf mit Filter: „7 Treffer“, und die Typ-Segmente summieren sich zu 7', async () => {
    setzeViewportBreite(1440);
    const zaehlQueries: string[] = [];
    setup('/einsaetze/7/etb?q=Deich', [zaehler412(zaehlQueries)]);
    await screen.findByText('Erste Meldung');
    await waitFor(() => expect(kopf()).toHaveTextContent('7 Treffer'));
    expect(kopf()).not.toHaveTextContent('ausgeblendet');
    // Dieselben Filtermerkmale wie die Liste gehen an die Zählung.
    expect(zaehlQueries.some((q) => new URLSearchParams(q).get('q') === 'Deich')).toBe(true);
    await waitFor(() => expect(segment('Meldung')).toHaveTextContent('5'));
    expect(segment('Lage')).toHaveTextContent('2');
    expect(segment('Alle')).toHaveTextContent('7');
    const summe = ['Meldung', 'Anordnung', 'Entscheidung', 'Lage', 'Berichtigung']
      .map((n) => Number(segment(n).textContent?.match(/\d+$/)?.[0] ?? 0))
      .reduce((a, b) => a + b, 0);
    expect(summe).toBe(7);
  });

  it('unter einem Typfilter zählen die Segmente ohne den Typ, der Kopf die Treffer', async () => {
    setzeViewportBreite(1440);
    setup('/einsaetze/7/etb?typ=meldung', [
      http.get('/api/incidents/7/etb/counts', ({ request }) => {
        const p = new URL(request.url).searchParams;
        const nurMeldung = p.get('typ') === 'meldung';
        return HttpResponse.json({
          gesamt: nurMeldung ? 80 : 100,
          je_typ: {
            meldung: 80,
            anordnung: nurMeldung ? 0 : 20,
            lage: 0,
            entscheidung: 0,
            system: 0,
            berichtigung: 0,
          },
        });
      }),
    ]);
    await screen.findByText('Erste Meldung');
    await waitFor(() => expect(kopf()).toHaveTextContent('80 Treffer'));
    // Ein anderes Segment nennt, was ein Wechsel zeigen würde — nicht 0.
    await waitFor(() => expect(segment('Anordnung')).toHaveTextContent('20'));
    expect(segment('Alle')).toHaveTextContent('100');
  });

  it('Zählung schlägt fehl: Kopf und Typ-Segmente zeigen keine Zahl, die Liste bleibt bedienbar', async () => {
    setzeViewportBreite(1440);
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/etb/counts', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    ]);
    await screen.findByText('Erste Meldung');
    // `findBy`: die Erfassung steht erst, wenn die Entwürfe aus der IndexedDB geladen sind; die
    // Zählung kann früher ankommen.
    expect(await screen.findByPlaceholderText(/Inhalt/)).toBeEnabled();
    expect(kopf()).not.toHaveTextContent(/\d+ (Einträge|Eintrag|Treffer|Systemeint)/);
    for (const name of ['Alle', 'Meldung', 'Anordnung', 'Entscheidung', 'Lage', 'Berichtigung']) {
      expect(segment(name)).not.toHaveTextContent(/\d/);
    }
    expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).not.toHaveTextContent(
      /\d/,
    );
    // Bedienbar: ein Segment wählt weiter.
    await userEvent.click(segment('Anordnung'));
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent('typ=anordnung'));
  });

  it('Sendestatus: ohne Puffer steht „alles übertragen“ im Kopf', async () => {
    setzeViewportBreite(1440);
    setup();
    await screen.findByText('Erste Meldung');
    const marke = kopf().querySelector('[data-lfh="sendestatus"]');
    expect(marke).toHaveTextContent('alles übertragen');
    expect(marke).toHaveAttribute('data-zustand', 'uebertragen');
  });

  it('Vorgemerkte Einträge: „2 ausstehend“ statt „alles übertragen“, mit Sprung zu den Zeilen', async () => {
    setzeViewportBreite(1440);
    server.use(http.post('/api/incidents/7/etb', () => HttpResponse.error()));
    const gerollt: Element[] = [];
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      gerollt.push(this);
    };
    try {
      setup();
      const user = userEvent.setup();
      // Eine Meldung braucht ein Von (Change `kwc2yszv-etb-neuentwurf`).
      await setzeVon(user);
      await user.type(await screen.findByPlaceholderText(/Inhalt/), 'Erster offline{Enter}');
      // Der Entwurf geht in die Warteschlange; die Leiste steht danach mit einem leeren Feld.
      await waitFor(() => expect(screen.getByPlaceholderText(/Inhalt/)).toHaveValue(''));
      await setzeVon(user);
      await user.type(screen.getByPlaceholderText(/Inhalt/), 'Zweiter offline{Enter}');
      const knopf = await within(kopf()).findByRole('button', { name: /2 ausstehend/ });
      expect(kopf()).not.toHaveTextContent('alles übertragen');
      // Der gepufferte Eintrag steht als eigene Zeile in der Zeitachse.
      expect(await screen.findAllByText('Erster offline')).not.toHaveLength(0);
      gerollt.length = 0;
      await user.click(knopf);
      expect(gerollt.some((el) => el.getAttribute('data-zeile')?.startsWith('ausstehend-'))).toBe(
        true,
      );
      // Der Zustand in wenigen Wörtern über der Erfassung bleibt (LFH-1078).
      expect(await screen.findByText('2 Einträge offline vorgemerkt')).toBeInTheDocument();
    } finally {
      Element.prototype.scrollIntoView = vorher;
    }
  }, 30_000);
});

describe('EtbPage – Anhänge an der Erfassung (LFH-117, Review C1)', () => {
  async function openWahl(): Promise<HTMLInputElement> {
    await userEvent.click(screen.getByRole('button', { name: 'Anhang' }));
    const el = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!el) throw new Error('Dateieingabe fehlt');
    return el;
  }

  it('eine abgebrochene Berichtigung lässt die gewählten Dateien der Entwürfe stehen', async () => {
    setup();
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    // Eingefügt statt getippt: jeder Tastendruck zeichnet die Erfassung neu (LFH-672).
    await user.click(feld);
    await user.paste('Zwei Fotos vom Deich');
    await user.upload(await openWahl(), new File(['x'], 'foto-a.jpg', { type: 'image/jpeg' }));
    expect(screen.getByRole('list', { name: 'Gewählte Anhänge' })).toHaveTextContent('foto-a.jpg');
    await waitFor(async () =>
      expect((await entwuerfeLaden(admin.id, 7))[0]?.inhalt).toBe('Zwei Fotos vom Deich'),
    );

    await waehleZeilenaktion(user, 'Berichtigen');
    await screen.findByText(/Berichtigung zu Nr\./);
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByText(/Berichtigung zu Nr\./)).toBeNull());

    expect(await screen.findByPlaceholderText(/Inhalt/)).toHaveValue('Zwei Fotos vom Deich');
    expect(await screen.findByRole('list', { name: 'Gewählte Anhänge' })).toHaveTextContent(
      'foto-a.jpg',
    );
  });

  it('hält auch einen Entwurf, der nur Dateien trägt, über die Berichtigung', async () => {
    setup();
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    await screen.findByPlaceholderText(/Inhalt/);
    await user.upload(await openWahl(), new File(['x'], 'foto-b.jpg', { type: 'image/jpeg' }));
    // Ein Entwurf ohne Text läge sonst nur im Speicher: nach dem Abbrechen käme ein neuer mit neuer
    // id, und die Dateien hingen an keinem Reiter mehr.
    await waitFor(async () => expect(await entwuerfeLaden(admin.id, 7)).toHaveLength(1));

    await waehleZeilenaktion(user, 'Berichtigen');
    await screen.findByText(/Berichtigung zu Nr\./);
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByText(/Berichtigung zu Nr\./)).toBeNull());

    expect(await screen.findByRole('list', { name: 'Gewählte Anhänge' })).toHaveTextContent(
      'foto-b.jpg',
    );
  });

  // LFH-748 (D2): getippter und wieder ganz gelöschter Text entfernte den nur-Dateien-Entwurf aus
  // dem Speicher; nach der Berichtigung kam ein neuer Reiter, die Dateien hingen an keinem.
  it('hält einen Entwurf mit Dateien auch, nachdem sein Text getippt und ganz gelöscht wurde', async () => {
    setup();
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await user.upload(await openWahl(), new File(['x'], 'foto-c.jpg', { type: 'image/jpeg' }));
    await user.type(feld, 'Deich');
    await waitFor(async () => expect((await entwuerfeLaden(admin.id, 7))[0]?.inhalt).toBe('Deich'));
    await user.clear(feld);
    await waitFor(async () => expect((await entwuerfeLaden(admin.id, 7))[0]?.inhalt).toBe(''));

    await waehleZeilenaktion(user, 'Berichtigen');
    await screen.findByText(/Berichtigung zu Nr\./);
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByText(/Berichtigung zu Nr\./)).toBeNull());

    expect(await screen.findByRole('list', { name: 'Gewählte Anhänge' })).toHaveTextContent(
      'foto-c.jpg',
    );
  });

  it('der zweite Druck eines Doppeldrucks auf „Berichtigung erfassen“ trägt den Entwurf dahinter nicht ein', async () => {
    const gesendet: string[] = [];
    let antworte = () => {};
    const antwort = new Promise<void>((resolve) => (antworte = resolve));
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb', async ({ request }) => {
        const { inhalt } = (await request.json()) as { inhalt: string };
        gesendet.push(inhalt);
        await antwort;
        return HttpResponse.json({ ...eintrag, id: 9, lfd_nr: 9, inhalt }, { status: 201 });
      }),
    ]);
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.click(feld);
    await user.paste('Halber Sa');
    await waitFor(async () => expect(await entwuerfeLaden(admin.id, 7)).toHaveLength(1));
    await waehleZeilenaktion(user, 'Berichtigen');
    await screen.findByText(/Berichtigung zu Nr\./);
    await user.click(screen.getByPlaceholderText(/Inhalt/));
    await user.paste('Richtig');

    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    let uhr = 1000;
    const stopp = vi.spyOn(performance, 'now').mockImplementation(() => uhr);
    onTestFinished(() => stopp.mockRestore());
    await user.click(screen.getByRole('button', { name: /^Berichtigung erfassen/ }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Der Server braucht länger als der Riegel; der Entwurf steht erst mit der Antwort da.
    uhr += UNGEWOEHNLICH_SPERRE_MS;
    antworte();
    const erfassen = await screen.findByRole('button', { name: /^Erfassen/ });
    await user.click(erfassen);
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(gesendet).toHaveLength(1);
    uhr += UNGEWOEHNLICH_SPERRE_MS;
    await user.click(erfassen);
    await waitFor(() => expect(gesendet[1]).toBe('Halber Sa'));
  });

  // LFH-748 (D3): der Sendezustand lag in den Entwurfs-Reitern und ging mit der Berichtigung.
  it('lässt den Grund eines gescheiterten Uploads über eine Berichtigung stehen', async () => {
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb/attachments', () =>
        HttpResponse.json({ error: 'Speicher des Servers ist voll' }, { status: 507 }),
      ),
    ]);
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.upload(await openWahl(), new File(['x'], 'foto-d.jpg', { type: 'image/jpeg' }));
    await user.type(feld, 'Foto{Enter}');
    expect(await screen.findByText(/Speicher des Servers ist voll/)).toBeInTheDocument();

    await waehleZeilenaktion(user, 'Berichtigen');
    await screen.findByText(/Berichtigung zu Nr\./);
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByText(/Berichtigung zu Nr\./)).toBeNull());

    expect(await screen.findByText(/Speicher des Servers ist voll/)).toBeInTheDocument();
    expect(await screen.findByPlaceholderText(/Inhalt/)).toHaveValue('Foto');
    expect(screen.getByRole('list', { name: 'Gewählte Anhänge' })).toHaveTextContent('foto-d.jpg');
  });

  /**
   * Ein Queue-Eintrag, dessen client_id schon für einen anderen Eintrag steht, landet mit dem
   * Wortlaut des Servers unter „abgelehnt". „Erneut senden" nimmt einen neuen Schlüssel — mit dem
   * alten liefe er in denselben 409.
   */
  it('ein client_id-Konflikt der Queue steht unter „abgelehnt"; „Erneut senden" nimmt einen neuen Schlüssel', async () => {
    const konflikt =
      'client_id bereits für einen anderen Eintrag verwendet: dieser Wortlaut ist nicht erfasst.';
    await queueEinreihen(admin.id, 7, {
      typ: 'meldung',
      inhalt: 'Wortlaut aus Tab 2',
      client_id: 'entwurf-x',
    });
    const gesendet: string[] = [];
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb', async ({ request }) => {
        const body = (await request.json()) as { client_id?: string };
        gesendet.push(body.client_id ?? '');
        return body.client_id === 'entwurf-x'
          ? HttpResponse.json({ error: konflikt }, { status: 409 })
          : HttpResponse.json(
              { ...eintrag, id: 9, lfd_nr: 9, inhalt: 'Wortlaut aus Tab 2' },
              { status: 201 },
            );
      }),
    ]);
    const user = userEvent.setup();
    expect(
      (await screen.findAllByText(/client_id bereits für einen anderen Eintrag/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText('Wortlaut aus Tab 2').length).toBeGreaterThan(0);

    await user.click(await screen.findByRole('button', { name: 'Erneut senden' }));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet[0]).toBe('entwurf-x');
    expect(gesendet[1]).not.toBe('entwurf-x');
    expect(gesendet[1]).toBeTruthy();
  });

  it('sperrt „Berichtigen", solange ein Entwurf sendet — mit Grund', async () => {
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb/attachments', () => new Promise<Response>(() => {})),
    ]);
    const user = userEvent.setup();
    await screen.findByText('Erste Meldung');
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    await user.upload(await openWahl(), new File(['x'], 'foto.jpg', { type: 'image/jpeg' }));
    await user.type(feld, 'Foto{Enter}');
    await screen.findByText('Lädt hoch (1/1) …');

    await user.click(await screen.findByRole('button', { name: /^Aktionen zu Eintrag/ }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    if (!menue) throw new Error('Menü nicht offen');
    await warteAufMenueFokus();
    const punkt = within(menue).getByRole('menuitem', { name: /Berichtigen/ });
    expect(punkt).toHaveAttribute('aria-disabled', 'true');
    expect(punkt).toHaveTextContent('erst nach dem Senden');
    await user.click(punkt);
    // Die Entwurfs-Reiter stehen weiter — keine Berichtigung hat sie ersetzt.
    expect(screen.queryByText(/Berichtigung zu Nr\./)).toBeNull();
    expect(screen.getByText('Lädt hoch (1/1) …')).toBeInTheDocument();
  });
});

/**
 * ── Ablehnungen am Ort (LFH-1077) ──
 *
 * Der Grund einer Ablehnung steht dort, wo gehandelt wurde, bis zum nächsten Absenden; kein
 * Fehler-Toast (`frontend/AGENTS.md`, „Rückwege und Fehler“).
 */
describe('EtbPage — Ablehnungen am Ort (LFH-1077)', () => {
  const notizen = () => document.querySelectorAll('.ant-message-notice');

  it('Schnellerfassung: Ablehnung in der Leiste, ein 409 genau einmal, kein Toast', async () => {
    const konflikt = 'Einsatz ist abgeschlossen: dieser Wortlaut ist nicht erfasst.';
    let aufrufe = 0;
    let freigeben: () => void = () => {};
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb', async () => {
        aufrufe += 1;
        if (aufrufe > 1) await new Promise<void>((r) => (freigeben = r));
        return HttpResponse.json({ error: konflikt }, { status: 409 });
      }),
    ]);
    const user = userEvent.setup();
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    await setzeVon(user);
    // Eingefügt statt getippt: jeder Tastendruck zeichnet die Erfassung neu (LFH-672).
    await user.click(feld);
    await user.paste('Wird abgelehnt');
    await user.keyboard('{Enter}');

    const leiste = document.querySelector<HTMLElement>('.etb-erfassung-sticky')!;
    expect(await within(leiste).findByText(konflikt)).toBeInTheDocument();
    expect(screen.getAllByText(konflikt)).toHaveLength(1);
    expect(notizen()).toHaveLength(0);
    expect(feld).toHaveValue('Wird abgelehnt');

    // Das nächste Absenden räumt den Grund, solange die Antwort aussteht.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Erfassen$/ })).not.toHaveClass('ant-btn-loading'),
    );
    await user.click(screen.getByRole('button', { name: /Erfassen$/ }));
    await waitFor(() => expect(aufrufe).toBe(2));
    await waitFor(() => expect(within(leiste).queryByText(konflikt)).toBeNull());
    await act(async () => freigeben());
    expect(await within(leiste).findByText(konflikt)).toBeInTheDocument();
    expect(notizen()).toHaveLength(0);
  });

  /**
   * Zwei abgelehnte Einträge, beide erneut gesendet, bevor eine Antwort kommt: jede Ablehnung steht
   * an ihrer Zeile, auch die der zuerst gesendeten (Speicher je Zeile, nicht die letzte Anfrage).
   */
  it('„Erneut senden“ nennt eine Ablehnung an genau dieser Zeile, je Zeile', async () => {
    await queueEinreihen(admin.id, 7, { typ: 'meldung', inhalt: 'Wortlaut A', client_id: 'alt-a' });
    await queueEinreihen(admin.id, 7, { typ: 'meldung', inhalt: 'Wortlaut B', client_id: 'alt-b' });
    const warten = new Map<string, () => void>();
    setup('/einsaetze/7/etb', [
      http.post('/api/incidents/7/etb', async ({ request }) => {
        const body = (await request.json()) as { client_id?: string; inhalt: string };
        if (body.client_id?.startsWith('alt-')) {
          return HttpResponse.json({ error: 'erster Grund' }, { status: 422 });
        }
        await new Promise<void>((r) => warten.set(body.inhalt, r));
        return HttpResponse.json({ error: `Grund zu ${body.inhalt}` }, { status: 422 });
      }),
    ]);
    const user = userEvent.setup();
    const zeile = (inhalt: string) =>
      [...document.querySelectorAll<HTMLElement>('li.etb-abgelehnt')].find((li) =>
        li.textContent?.includes(inhalt),
      )!;
    await waitFor(() => expect(document.querySelectorAll('li.etb-abgelehnt')).toHaveLength(2));

    await user.click(within(zeile('Wortlaut A')).getByRole('button', { name: 'Erneut senden' }));
    await user.click(within(zeile('Wortlaut B')).getByRole('button', { name: 'Erneut senden' }));
    await waitFor(() => expect(warten.size).toBe(2));

    await act(async () => warten.get('Wortlaut A')!());
    await waitFor(() =>
      expect(zeile('Wortlaut A').querySelector('[data-fehler]')).toHaveTextContent(
        'Grund zu Wortlaut A',
      ),
    );
    expect(zeile('Wortlaut B').querySelector('[data-fehler]')).toBeNull();
    await act(async () => warten.get('Wortlaut B')!());
    await waitFor(() =>
      expect(zeile('Wortlaut B').querySelector('[data-fehler]')).toHaveTextContent(
        'Grund zu Wortlaut B',
      ),
    );
    expect(zeile('Wortlaut A').querySelector('[data-fehler]')).toHaveTextContent(
      'Grund zu Wortlaut A',
    );
    expect(notizen()).toHaveLength(0);

    // Ein neuer Versuch an A räumt nur A, solange die Antwort aussteht.
    warten.clear();
    await user.click(within(zeile('Wortlaut A')).getByRole('button', { name: 'Erneut senden' }));
    await waitFor(() => expect(zeile('Wortlaut A').querySelector('[data-fehler]')).toBeNull());
    expect(zeile('Wortlaut B').querySelector('[data-fehler]')).not.toBeNull();
    await waitFor(() => expect(warten.size).toBe(1));
    await act(async () => warten.get('Wortlaut A')!());
  });

  describe('Auftrag aus ETB', () => {
    async function oeffneUndSende(user: ReturnType<typeof userEvent.setup>) {
      await waehleZeilenaktion(user, 'Auftrag erteilen');
      const dialog = (await screen.findAllByRole('dialog')).slice(-1)[0];
      await within(dialog).findByDisplayValue('Erste Meldung');
      await user.type(within(dialog).getByLabelText('Empfänger'), 'S3{Enter}');
      await user.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
      return dialog;
    }

    it('nennt die Ablehnung im offenen Dialog; das nächste Absenden räumt sie', async () => {
      let aufrufe = 0;
      let freigeben: () => void = () => {};
      setup('/einsaetze/7/etb', [
        http.post('/api/incidents/7/etb/1/task', async () => {
          aufrufe += 1;
          if (aufrufe > 1) await new Promise<void>((r) => (freigeben = r));
          return HttpResponse.json({ error: 'Abschnitt aufgelöst' }, { status: 422 });
        }),
      ]);
      const user = userEvent.setup();
      const dialog = await oeffneUndSende(user);

      const fehler = await within(dialog).findByRole('alert');
      expect(fehler).toHaveTextContent('Auftrag nicht erteilt');
      expect(fehler).toHaveTextContent('Abschnitt aufgelöst');
      expect(notizen()).toHaveLength(0);
      expect(within(dialog).getByLabelText('Auftrag / Was')).toHaveValue('Erste Meldung');

      await user.click(within(dialog).getByRole('button', { name: 'Auftrag erteilen' }));
      await waitFor(() => expect(aufrufe).toBe(2));
      await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull());
      // Solange die Antwort aussteht, schließt der Dialog nicht.
      expect(dialog.querySelector('.ant-modal-close')).toBeDisabled();
      await act(async () => freigeben());
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Abschnitt aufgelöst');
    });

    it('eigene Rolle, die das ETB schreibt, aber keine Aufträge: der Punkt steht gesperrt (LLH-2282)', async () => {
      setup('/einsaetze/7/etb', [
        http.get('/api/incidents/7', () =>
          HttpResponse.json({
            ...einsatz,
            meine_rolle: 'beobachter',
            meine_rechte: ['module:etb:record', 'module:etb:write'],
          }),
        ),
      ]);
      const user = userEvent.setup();
      await user.click(await screen.findByRole('button', { name: /^Aktionen zu Eintrag/ }));
      const menue = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      )!;
      expect(within(menue).queryByRole('menuitem', { name: 'Auftrag erteilen' })).toBeNull();
      expect(
        within(menue).getByRole('menuitem', { name: 'Auftrag erteilen (Keine Berechtigung)' }),
      ).toHaveAttribute('aria-disabled', 'true');
    });

    it('zeigt nach Schließen und erneutem Öffnen keinen alten Grund', async () => {
      setup('/einsaetze/7/etb', [
        http.post('/api/incidents/7/etb/1/task', () =>
          HttpResponse.json({ error: 'Abschnitt aufgelöst' }, { status: 422 }),
        ),
      ]);
      const user = userEvent.setup();
      const dialog = await oeffneUndSende(user);
      await within(dialog).findByRole('alert');

      // rc-dialog friert den schließenden Dialog in jsdom ein: am neuen Dialog prüfen.
      await user.click(dialog.querySelector<HTMLElement>('.ant-modal-close')!);
      // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
      await bestaetigeVerwerfen(user);
      await waehleZeilenaktion(user, 'Auftrag erteilen');
      const wieder = ohneVerwerfenRueckfrage(await screen.findAllByRole('dialog')).slice(-1)[0];
      await within(wieder).findByDisplayValue('Erste Meldung');
      expect(within(wieder).queryByRole('alert')).toBeNull();
    });
  });
});

/**
 * ── Einstieg in den Druck (LFH-22) ──
 *
 * „Druckansicht" öffnet die Druckansicht und sendet nichts ab — deshalb im Kopf-Slot, als Link
 * mit Knopfgestalt (Strg+Klick öffnet einen Tab). Er nimmt den aktiven Filter mit, sonst druckte
 * die Person eine andere Auswahl als die sichtbare.
 */
describe('EtbPage — Einstieg in den Druck (LFH-22)', () => {
  it('verlinkt im Kopf auf die Druckansicht mit dem aktiven Filter', async () => {
    setup('/einsaetze/7/etb?typ=meldung&q=Damm&einheit_id=5');
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
    const link = await within(kopf).findByRole('link', { name: 'Druckansicht' });
    const ziel = new URL(link.getAttribute('href')!, 'http://x');
    expect(ziel.pathname).toBe('/einsaetze/7/etb/druck');
    expect(Object.fromEntries(ziel.searchParams)).toEqual({
      typ: 'meldung',
      q: 'Damm',
      einheit_id: '5',
      // Der Ausschluss der Seite reist ausdrücklich mit: ohne Merkmal druckte der Druck alles.
      system: 'aus',
    });
  });

  it('ist sekundär: im Kopf steht höchstens eine Primäraktion, und das ist nicht der Druck', async () => {
    setup();
    const kopf = await waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });
    const link = await within(kopf).findByRole('link', { name: 'Druckansicht' });
    expect(link).not.toHaveClass('ant-btn-primary');
    expect(kopf.querySelectorAll('.ant-btn-primary').length).toBeLessThanOrEqual(1);
  });
});

describe('EtbPage — Dokumente mit ETB-Bezug (LFH-743)', () => {
  const plan = {
    id: 3,
    einsatz_id: 7,
    kategorie: 'lagekarte_plan',
    titel: 'Lageplan Nord',
    dateiname: 'plan.pdf',
    mime: 'application/pdf',
    groesse: 2048,
    bezug_etb_eintrag_id: 1,
    bezug_etb_lfd_nr: 1,
    etb_eintrag_id: 9,
    abgelegt_von_id: 1,
    abgelegt_at: '2026-05-23 10:05:00',
  };
  // `undefined` fällt beim Serialisieren weg — wie das Feld auf dem Wire (`skip_serializing_if`).
  const ohneBezug = {
    ...plan,
    id: 4,
    titel: 'Ohne Bezug',
    bezug_etb_eintrag_id: undefined,
    bezug_etb_lfd_nr: undefined,
  };

  function zeileEins(): HTMLElement {
    const z = document.querySelector<HTMLElement>('[data-zeile="eintrag-1"]');
    if (!z) throw new Error('Zeile eintrag-1 fehlt');
    return z;
  }

  it('zeigt am Eintrag einen Verweis auf die Dokument-Route, mit EINER Sammelabfrage', async () => {
    let abrufe = 0;
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/documents', () => {
        abrufe += 1;
        return HttpResponse.json([plan, ohneBezug]);
      }),
    ]);
    const verweis = await within(await waitFor(zeileEins)).findByRole('link', {
      name: 'Dokument „Lageplan Nord“, 2,0 KB, zu Nr. 1 herunterladen',
    });
    expect(verweis).toHaveAttribute('href', '/api/incidents/7/documents/3/file');
    expect(screen.queryByRole('link', { name: /Ohne Bezug/ })).toBeNull();
    expect(abrufe).toBe(1);
  });

  it('fragt ohne Modulrecht Abschnitte und Einheiten nicht ab (kein 403, LLH-1839)', async () => {
    const abgefragt: string[] = [];
    const { client } = setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(
          freigabenFixture({
            einsatzabschnitte: { zugriff: false },
            einheiten: { zugriff: false },
          }),
        ),
      ),
      http.get('/api/incidents/7/sectors', () => {
        abgefragt.push('abschnitte');
        return HttpResponse.json([]);
      }),
      http.get('/api/incidents/7/units', () => {
        abgefragt.push('einheiten');
        return HttpResponse.json([]);
      }),
    ]);
    await screen.findByText('Erste Meldung');
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(7))?.status).toBe('success'),
    );
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(abgefragt).toEqual([]);
  });

  it('fragt ohne Modulrecht `dokumente` keine Dokumente ab und zeigt keinen Verweis', async () => {
    let abgefragt = false;
    const { client } = setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/module-access', () =>
        HttpResponse.json(freigabenFixture({ dokumente: { zugriff: false } })),
      ),
      http.get('/api/incidents/7/documents', () => {
        abgefragt = true;
        return HttpResponse.json([plan]);
      }),
    ]);
    await screen.findByText('Erste Meldung');
    // Erst mit geladenen Freigaben wäre ein Abruf erfolgt; danach einen Takt für ihn lassen.
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.modulFreigaben(7))?.status).toBe('success'),
    );
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(abgefragt).toBe(false);
    expect(zeileEins().querySelector('[data-lfh="etb-dokumente"]')).toBeNull();
    // Auch ein Bestand im Cache (Dokumentenseite vor dem Entzug offen) zeigt sich nicht:
    // `enabled: false` hält nur den Abruf an, nicht die Daten.
    act(() => {
      client.setQueryData(einsatzKeys.dokumente(7), [plan]);
    });
    // Der Query-Client benachrichtigt gebündelt im nächsten Takt.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(zeileEins().querySelector('[data-lfh="etb-dokumente"]')).toBeNull();
  });

  it('nimmt ein neues Dokument nach dem Live-Ereignis `dokument` auf', async () => {
    let liste: unknown[] = [];
    const { client } = setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/documents', () => HttpResponse.json(liste)),
    ]);
    await screen.findByText('Erste Meldung');
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.dokumente(7))?.status).toBe('success'),
    );
    expect(zeileEins().querySelector('[data-lfh="etb-dokumente"]')).toBeNull();
    liste = [plan];
    await act(async () => {
      for (const key of EINSATZ_STREAM_EVENTS.dokument) {
        await client.invalidateQueries({ queryKey: [key] });
      }
    });
    expect(
      await within(zeileEins()).findByRole('link', { name: /^Dokument .*zu Nr\. 1 / }),
    ).toBeInTheDocument();
  });
});

/**
 * Handschirm zuerst die Zeitachse (LFH-955, design.md D4): bei 390 × 844 stand beim Öffnen kein
 * Eintrag im Bild. Unter `md` liegt der Druck im Menü „Weitere“ (der Abschluss steht seit LFH-960
 * auf den Einsatzdaten), die Filter hinter „Filter (n)“, der Typfilter rollt einzeilig, und die
 * Erfassungsleiste startet eingeklappt. Die Pixel misst `e2e/leisten-flaeche.spec.ts`.
 */
describe('EtbPage — Handschirm (LFH-955)', () => {
  const kopf = () =>
    waitFor(() => {
      const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]');
      expect(k).not.toBeNull();
      return k!;
    });

  async function weitereWaehlen(name: string) {
    await userEvent.click(
      await screen.findByRole('button', { name: 'Weitere Aktionen zum Einsatztagebuch' }),
    );
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    await warteAufMenueFokus();
    await userEvent.click(within(menue).getByRole('menuitem', { name }));
  }

  it('der Druck steht im Menü „Weitere“, kein Abschluss als Knopf im Kopf', async () => {
    setzeViewportBreite(390);
    setup('/einsaetze/7/etb?typ=meldung');
    const k = await kopf();
    await within(k).findByRole('button', { name: 'Weitere Aktionen zum Einsatztagebuch' });
    expect(within(k).queryByRole('link', { name: 'Druckansicht' })).toBeNull();
    expect(within(k).queryByRole('button', { name: 'Einsatz abschließen' })).toBeNull();
    await weitereWaehlen('Druckansicht');
    await waitFor(() =>
      expect(screen.getByTestId('ort-suche').textContent).toBe('?typ=meldung&system=aus'),
    );
  });

  it('auch die Einsatzleitung findet im Menü keinen Abschluss, nur Druck und Ordnung (LFH-960)', async () => {
    setzeViewportBreite(390);
    setup();
    await kopf();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Weitere Aktionen zum Einsatztagebuch' }),
    );
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Druckansicht', 'Nach Nr. ordnen', 'Nach Zeit ordnen']);
  });

  it('die Filter stehen hinter „Filter“ und klappen auf', async () => {
    setzeViewportBreite(390);
    setup();
    const knopf = await screen.findByRole('button', { name: 'Filter' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByPlaceholderText('Volltextsuche')).toBeNull();
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByPlaceholderText('Volltextsuche')).toBeInTheDocument();
  });

  it('ein aktiver Filter zählt am Knopf und hält die Leiste offen', async () => {
    setzeViewportBreite(390);
    setup('/einsaetze/7/etb?q=Damm&einheit_id=5&typ=meldung');
    const knopf = await screen.findByRole('button', { name: 'Filter (2)' });
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue('Damm');
  });

  it('der Sendestatus steht in der Aktionszeile, die Zahl hält ihren Platz, bevor sie kommt (kwc2yszv)', async () => {
    // Läge der Sendestatus in der Meta-Zeile, bräche sie mit der spät kommenden Zahl um und schöbe
    // die Zeitachse (`e2e/leisten-flaeche.spec.ts`, „Laden ohne Sprung“).
    setzeViewportBreite(390);
    let freigeben: () => void = () => {};
    const zaehlung = new Promise<void>((r) => {
      freigeben = r;
    });
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/etb/counts', async () => {
        await zaehlung;
        return HttpResponse.json({
          gesamt: 1,
          je_typ: {
            meldung: 1,
            anordnung: 0,
            lage: 0,
            entscheidung: 0,
            system: 0,
            berichtigung: 0,
          },
        });
      }),
    ]);
    const aktionen = await kopf();
    await screen.findByText('Erste Meldung');
    const k = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(aktionen.querySelector('[data-lfh="sendestatus"]')).toHaveTextContent(
      'alles übertragen',
    );
    expect(k.querySelector('.lfh-seitenkopf__meta [data-lfh="sendestatus"]')).toBeNull();
    // Solange die Zählung aussteht, hält ein stummer Platzhalter die Breite der Zahl.
    expect(k.querySelector('[data-lfh="meta-platzhalter"]')).toHaveTextContent(/Einträge/);
    freigeben();
    await waitFor(() => expect(k).toHaveTextContent('1 Eintrag'));
    expect(k.querySelector('[data-lfh="meta-platzhalter"]')).toBeNull();
  });

  it('der Typfilter steht einzeilig und rollt waagerecht', async () => {
    setzeViewportBreite(390);
    setup();
    const leiste = await screen.findByRole('radiogroup', { name: 'Einträge nach Typ filtern' });
    expect(leiste).toHaveStyle({ flexWrap: 'nowrap', overflowX: 'auto' });
  });

  describe('am Handy im neuen Rahmen', () => {
    const FILTER = /^Filter( \(\d+\))?$/;
    const filter = () => screen.getByRole('button', { name: FILTER });

    // Quer ist ein Handy so breit wie ein Tablet, aber zu flach für eine offene Leiste.
    it.each([
      ['hochkant', 390],
      ['quer', 844],
    ])(
      '%s bleibt die Suche offen, der Rest steht hinter einer Taste „Filter“',
      async (_, breite) => {
        setzeViewportBreite(breite);
        setup('/einsaetze/7/etb', [], true);
        await screen.findByText('Erste Meldung');
        expect(screen.getByPlaceholderText('Volltextsuche')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: FILTER })).toHaveLength(1);
        expect(screen.queryByRole('radiogroup', { name: 'Einträge nach Typ filtern' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Systemeinträge zeigen' })).toBeNull();

        await userEvent.click(filter());
        expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).toBeInTheDocument();
        const typ = screen.getByRole('radiogroup', { name: 'Einträge nach Typ filtern' });
        await userEvent.click(within(typ).getByRole('radio', { name: /^Meldung/ }));
        const gesetzt = await screen.findByRole('group', { name: 'Gesetzte Filter' });
        expect(within(gesetzt).getByText('Typ: Meldung')).toBeInTheDocument();
        expect(filter()).toHaveAccessibleName('Filter (1)');
      },
    );

    it('der Sendestatus steht nur im Kopf, wenn etwas aussteht', async () => {
      setzeViewportBreite(390);
      setup('/einsaetze/7/etb', [], true);
      await screen.findByText('Erste Meldung');
      expect((await kopf()).querySelector('[data-lfh="sendestatus"]')).toBeNull();
    });

    it('nennt das Gesetzte statt des Hinweises „Gefiltert“ und hebt alles samt Suche auf', async () => {
      setzeViewportBreite(390);
      setup('/einsaetze/7/etb?q=Deich&typ=meldung&einheit_id=3&system=an', [], true);
      const gesetzt = await screen.findByRole('group', { name: 'Gesetzte Filter' });
      expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
      expect(filter()).toHaveAccessibleName('Filter (2)');
      expect(within(gesetzt).getByText('Mit Systemeinträgen')).toBeInTheDocument();
      const suche = () => screen.getByPlaceholderText('Volltextsuche');
      expect(suche()).toHaveValue('Deich');

      await userEvent.click(within(gesetzt).getByRole('button', { name: 'Alle aufheben' }));
      await waitFor(() => expect(suche()).toHaveValue(''));
      expect(screen.queryByText('Typ: Meldung')).toBeNull();
      // Erweitert die Liste, verbirgt nichts: bleibt stehen.
      expect(screen.getByText('Mit Systemeinträgen')).toBeInTheDocument();
      expect(filter()).toHaveAccessibleName('Filter');
      expect(filter()).toHaveFocus();
    });

    it('nennt unten auch den Suchbegriff, dessen Feld oben steht, und räumt beide', async () => {
      setzeViewportBreite(390);
      setup('/einsaetze/7/etb?q=Deich', [], true);
      await userEvent.click(await screen.findByRole('button', { name: 'Suche: „Deich“ aufheben' }));
      await waitFor(() => expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue(''));
      expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull();
    });
  });

  it('ab md bleibt der Kopf: Druck und Filter stehen offen, kein Knopf „Filter“', async () => {
    setzeViewportBreite(820);
    setup();
    const k = await kopf();
    await within(k).findByRole('link', { name: 'Druckansicht' });
    expect(screen.getByPlaceholderText('Volltextsuche')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
  });

  it('die Erfassungsleiste startet eingeklappt, ohne Fokus, und klappt beim Fokus auf', async () => {
    setzeViewportBreite(390);
    setup();
    const feld = await screen.findByPlaceholderText(/^Inhalt/);
    await waitFor(() => expect(screen.getAllByText('Erste Meldung').length).toBeGreaterThan(0));
    expect(feld).not.toHaveFocus();
    // Eingeklappt: eine Zeile aus Typ-Knopf und Inhalt, ohne Feldzeile und „Erfassen“.
    expect(feldzeile()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Erfassen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Typ des Eintrags: Meldung' })).toBeInTheDocument();
    expect(document.querySelector('.etb-erfassung-sticky .ant-tabs-nav')).toHaveStyle({
      display: 'none',
    });
    act(() => feld.focus());
    await waitFor(() => expect(feldzeile()).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Erfassen' })).toBeInTheDocument();
    // Aufgeklappt bleibt das Reiterband weg: es gibt nur einen Entwurf (Spec „Entwurfsreiter
    // und Vorschau nur bei Bedarf“).
    expect(document.querySelector('.etb-erfassung-sticky .ant-tabs-nav')).toHaveStyle({
      display: 'none',
    });
  });

  it('klappt beim Verlassen nur zu, solange der Entwurf leer ist', async () => {
    setzeViewportBreite(390);
    setup();
    const feld = await screen.findByPlaceholderText(/^Inhalt/);
    act(() => feld.focus());
    await waitFor(() => expect(feldzeile()).toBeInTheDocument());
    act(() => feld.blur());
    await waitFor(() => expect(feldzeile()).toBeNull());

    act(() => feld.focus());
    await userEvent.type(feld, 'Pegel steigt');
    act(() => feld.blur());
    // Mit Inhalt bleibt alles stehen: gesetzte Felder wären sonst unsichtbar.
    await new Promise((r) => setTimeout(r, 50));
    expect(feldzeile()).toBeInTheDocument();
  });

  it('ein Fokuswechsel in ein schwebendes Teil der Leiste klappt sie nicht zu', async () => {
    setzeViewportBreite(390);
    setup();
    const feld = await screen.findByPlaceholderText(/^Inhalt/);
    act(() => feld.focus());
    await waitFor(() => expect(feldzeile()).toBeInTheDocument());
    // Das Typ-Menü und die Vorschlags- und Auswahllisten der Feldzeile hängt antd an
    // `document.body`.
    const schwebe = document.createElement('div');
    schwebe.className = 'ant-select-dropdown';
    const ziel = document.createElement('button');
    schwebe.appendChild(ziel);
    document.body.appendChild(schwebe);
    try {
      act(() => {
        fireEvent.focusOut(feld, { relatedTarget: ziel });
        ziel.focus();
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(feldzeile()).toBeInTheDocument();
    } finally {
      schwebe.remove();
    }
  });

  it('?neu=1 fokussiert die Leiste auch unter md und klappt sie auf', async () => {
    setzeViewportBreite(390);
    setup('/einsaetze/7/etb?neu=1');
    await screen.findByPlaceholderText(/^Inhalt/);
    // Fokus im ersten leeren Pflichtfeld: Von einer Meldung (Spec „Fokus im ersten leeren
    // Pflichtfeld“); die Leiste ist dabei aufgeklappt.
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());
    expect(feldzeile()).toBeInTheDocument();
  });

  it('ein geleerter Filter lässt die offene Filterleiste stehen', async () => {
    setzeViewportBreite(390);
    setup('/einsaetze/7/etb?q=Damm');
    const suche = await screen.findByPlaceholderText('Volltextsuche');
    await userEvent.clear(suche);
    await waitFor(() => expect(screen.getByTestId('ort-suche').textContent).toBe(''));
    expect(screen.getByPlaceholderText('Volltextsuche')).toBe(suche);
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('ein Filter von außen (Sprung „ETB ›“) klappt die Leiste auf', async () => {
    setzeViewportBreite(390);
    setupMSW();
    renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/etb" element={<EtbPage />} />
        </Routes>
        <Link to="/einsaetze/7/etb?einheit_id=5">Sprung</Link>
      </>,
      { route: '/einsaetze/7/etb' },
    );
    expect(await screen.findByRole('button', { name: 'Filter' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Sprung' }));
    expect(await screen.findByRole('button', { name: 'Filter (1)' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByPlaceholderText('Volltextsuche')).toBeInTheDocument();
  });

  it('„Filter (n)“ klappt die Leiste auch mit gesetztem Filter zu', async () => {
    setzeViewportBreite(390);
    setup('/einsaetze/7/etb?q=Damm');
    const knopf = await screen.findByRole('button', { name: 'Filter (1)' });
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByPlaceholderText('Volltextsuche')).toBeNull();
  });

  it('ab md ist die Leiste nie eingeklappt, der Fokus steht im ersten leeren Pflichtfeld', async () => {
    setzeViewportBreite(820);
    setup();
    await screen.findByPlaceholderText(/^Inhalt/);
    // Meldung ohne Von: der Fokus steht im Feld Von (Spec „Fokus im ersten leeren Pflichtfeld“,
    // Szenario „Fokus beim Laden“).
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Von' })).toHaveFocus());
    expect(feldzeile()).toBeInTheDocument();
  });
});

/**
 * Schalter „Systemeinträge zeigen“ (LFH-958): ein Filter wie die übrigen, Zustand in der URL,
 * Liste und Zählung über denselben Parameter.
 */
/**
 * Spec `etb-zeitachse-darstellung`, „Systemeinträge zeigen“ (kwc2yszv D6): Vorgabe aus; ohne
 * Merkmal schickt die Seite `ohne_system=true`, eingeblendet steht `system=an` in der Adresse.
 */
describe('EtbPage: Systemeinträge in der Vorgabe aus (kwc2yszv)', () => {
  it('steht ab md mit dem Typ in der Filterleiste, nicht im Seitenkopf (LLH-1065)', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb', serverSystem());
    await screen.findByText('Erste Meldung');
    const leiste = document.querySelector('[data-lfh="etb-filterleiste"]')!;
    const kopf = document.querySelector('[data-lfh="seitenkopf"]')!;
    const typ = screen.getByRole('radiogroup', { name: 'Einträge nach Typ filtern' });
    expect(leiste.contains(typ)).toBe(true);
    expect(kopf.contains(typ)).toBe(false);
    expect(leiste.contains(screen.getByRole('button', { name: 'Systemeinträge zeigen' }))).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: /^Zeitraum/ })).toBeInTheDocument();
  });

  const systemEintrag = {
    ...eintrag,
    id: 2,
    lfd_nr: 2,
    typ: 'system',
    inhalt: 'Person erfasst',
  };
  /** Drei weitere Systemeinträge derselben Stunde: sie stehen eingeblendet als Bündel (LLH-1106). */
  const systemFolge = [3, 4, 5].map((n) => ({
    ...eintrag,
    id: n,
    lfd_nr: n,
    typ: 'system',
    inhalt: `Abschnitt ${n} angelegt`,
    // Pünktlich erfasst: ein Nachtrag bräche die Folge (LLH-1106).
    ereigniszeit: `2026-05-23 10:0${n}:00`,
    received_at: `2026-05-23 10:0${n}:00`,
  }));
  const abrufe: string[] = [];
  const zaehlAbrufe: string[] = [];

  function serverSystem({ folge = false }: { folge?: boolean } = {}) {
    abrufe.length = 0;
    zaehlAbrufe.length = 0;
    const system = folge ? [...systemFolge].reverse() : [systemEintrag];
    return [
      http.get('/api/incidents/7/etb', ({ request }) => {
        const p = new URL(request.url).searchParams;
        abrufe.push(p.toString());
        return HttpResponse.json(
          p.get('ohne_system') === 'true' ? [eintrag] : [...system, eintrag],
        );
      }),
      http.get('/api/incidents/7/etb/counts', ({ request }) => {
        const p = new URL(request.url).searchParams;
        zaehlAbrufe.push(p.toString());
        const ohne = p.get('ohne_system') === 'true';
        return HttpResponse.json({
          gesamt: ohne ? 1 : 99,
          je_typ: {
            meldung: 1,
            anordnung: 0,
            lage: 0,
            entscheidung: 0,
            system: ohne ? 0 : 98,
            berichtigung: 0,
          },
        });
      }),
    ];
  }

  it('Vorgabe: ohne Merkmal kein Systemeintrag, Knopf aus mit der Zahl als Beschreibung', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb', serverSystem());
    await screen.findByText('Erste Meldung');
    expect(screen.queryByText('Person erfasst')).toBeNull();
    // Liste UND Zählung gehen mit dem Ausschluss an den Server.
    expect(abrufe.length).toBeGreaterThan(0);
    expect(abrufe.every((a) => new URLSearchParams(a).get('ohne_system') === 'true')).toBe(true);
    expect(zaehlAbrufe.some((a) => new URLSearchParams(a).get('ohne_system') === 'true')).toBe(
      true,
    );
    const schalter = screen.getByRole('button', { name: 'Systemeinträge zeigen' });
    expect(schalter).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(schalter).toHaveAccessibleDescription('98'));
    expect(schalter).toHaveTextContent('System98');
    // Die Vorgabe ist kein Filter: kein Band, der Kopf zählt Einträge, keine Treffer.
    expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
    const kopf = document.querySelector('[data-lfh="seitenkopf"]')!;
    await waitFor(() =>
      expect(kopf).toHaveTextContent('1 Eintrag · 98 Systemeinträge ausgeblendet'),
    );
  });

  it('Einblenden: Systemeinträge stehen gebündelt in der Zeitachse, der Zustand in der Adresse', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb', serverSystem({ folge: true }));
    await screen.findByText('Erste Meldung');
    expect(document.querySelector('[data-testid="etb-buendelzeile"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Systemeinträge zeigen' }));
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^\?system=an$/));
    const buendel = await screen.findByTestId('etb-buendelzeile');
    expect(buendel).toHaveTextContent('3 Systemeinträge');
    expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(abrufe.some((a) => !new URLSearchParams(a).has('ohne_system'))).toBe(true);
  });

  it('Ausblenden: kein Systemeintrag mehr, der Kopf nennt die Zahl der ausgeblendeten', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb?system=an', serverSystem());
    expect(await screen.findByText('Person erfasst')).toBeInTheDocument();
    const schalter = screen.getByRole('button', { name: 'Systemeinträge zeigen' });
    expect(schalter).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(schalter);
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^$/));
    await waitFor(() => expect(screen.queryByText('Person erfasst')).toBeNull());
    expect(screen.getByText('Erste Meldung')).toBeInTheDocument();
    const kopf = document.querySelector('[data-lfh="seitenkopf"]')!;
    await waitFor(() => expect(kopf).toHaveTextContent('98 Systemeinträge ausgeblendet'));
  });

  it('Neuladen: mit `system=an` bleiben sie eingeblendet', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb?system=an', serverSystem());
    expect(await screen.findByText('Person erfasst')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(abrufe.every((a) => !new URLSearchParams(a).has('ohne_system'))).toBe(true);
  });

  it('ein alter Link mit ohne_system=true gilt als Vorgabe', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb?ohne_system=true', serverSystem());
    await screen.findByText('Erste Meldung');
    expect(screen.queryByText('Person erfasst')).toBeNull();
    expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('Sprung auf einen ausgeblendeten Eintrag: blendet ein, hebt hervor und sagt es', async () => {
    setzeViewportBreite(1366);
    const { container } = setup('/einsaetze/7/etb?eintrag=2', serverSystem());
    expect(
      await screen.findByText('Systemeinträge eingeblendet, um den Eintrag zu zeigen'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-2"]')).toHaveClass(
        'zeile-hervorgehoben',
      ),
    );
    // Der Sprungparameter ist geräumt, das Einblenden bleibt in der Adresse.
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^\?system=an$/));
    expect(screen.getByRole('button', { name: 'Systemeinträge zeigen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('Sprung unter einem Typfilter: der Ausschluss bleibt, der Parameter geht ohne Hinweis', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb?typ=meldung&eintrag=2', serverSystem());
    await screen.findByText('Erste Meldung');
    await waitFor(() =>
      expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^\?typ=meldung$/),
    );
    expect(screen.queryByText('Systemeinträge eingeblendet, um den Eintrag zu zeigen')).toBeNull();
    expect(abrufe.every((a) => new URLSearchParams(a).get('ohne_system') === 'true')).toBe(true);
  });

  it('Zustand für Hilfsmittel: fester Name, aria-pressed, die Zahl als Beschreibung', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb', serverSystem());
    await screen.findByText('Erste Meldung');
    const schalter = screen.getByRole('button', { name: 'Systemeinträge zeigen' });
    expect(schalter).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(schalter).toHaveAccessibleDescription('98'));
  });

  it('ein Sprung auf einen sichtbaren Eintrag behält den Ausschluss', async () => {
    setzeViewportBreite(1366);
    const { container } = setup('/einsaetze/7/etb?eintrag=1', serverSystem());
    await waitFor(() =>
      expect(container.querySelector('[data-zeile="eintrag-1"]')).toHaveClass(
        'zeile-hervorgehoben',
      ),
    );
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(/^$/));
    expect(screen.queryByText('Systemeinträge eingeblendet, um den Eintrag zu zeigen')).toBeNull();
    expect(screen.queryByText('Person erfasst')).toBeNull();
  });

  it('der Druck nimmt eingeblendete Systemeinträge mit', async () => {
    setzeViewportBreite(1366);
    setup('/einsaetze/7/etb?system=an', serverSystem());
    await screen.findByText('Person erfasst');
    // Eingeblendet heißt für den Druck: kein Ausschluss, also gar kein Merkmal (Review S7).
    expect(screen.getByRole('link', { name: 'Druckansicht' })).toHaveAttribute(
      'href',
      '/einsaetze/7/etb/druck',
    );
  });
});

/**
 * Spec `etb-filterleiste`, „An der Arbeitsposition“ (kwc2yszv D8): Seitenkopf und Filterleiste
 * kleben unter dem Rahmen, ein gesetzter Filter bleibt am Ende der Zeitachse sichtbar. Die
 * Geometrie misst `e2e/etb-filterleiste.spec.ts`; hier der Aufbau.
 */
describe('EtbPage: Filterleiste klebt unter dem Seitenkopf (kwc2yszv)', () => {
  const wurzelStil = () => document.documentElement.style;

  it('ab md kleben Seitenkopf und Filterleiste, die Unterkante steht am Seitencontainer', async () => {
    setzeViewportBreite(1440);
    setup('/einsaetze/7/etb?q=Deich');
    await screen.findByText('Erste Meldung');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    await waitFor(() => expect(kopf.style.position).toBe('sticky'));
    // Der Seitenkopf hängt unter der Kopfleiste und zählt selbst zur Rahmenhöhe (zjt7c073 D2/D5).
    expect(kopf.style.top).toBe('var(--lfh-kopf-oben, 0px)');
    const leiste = document.getElementById('etb-filterleiste')!;
    expect(leiste).toHaveAttribute('data-lfh', 'etb-kopf-klebt');
    expect(leiste.style.position).toBe('sticky');
    expect(leiste.style.top).toBe('var(--lfh-rahmen-oben, 0px)');
    // Vertrag mit dem Spaltenkopf der Zeitachse: er klebt an `--etb-kopf-unterkante`.
    const container = leiste.closest<HTMLElement>('[data-lfh="etb-seite"]')!;
    expect(container.style.getPropertyValue('--etb-kopf-unterkante')).toBe(
      'calc(var(--lfh-rahmen-oben, 0px) + var(--lfh-etb-filterleiste-hoehe, 0px))',
    );
    // Die Zeitachse liegt darunter im Container.
    expect(container.contains(screen.getByRole('region', { name: 'Einsatztagebuch' }))).toBe(true);
    // Die gemessenen Höhen stehen am Dokument (Fokusabstand, `index.css`).
    expect(wurzelStil().getPropertyValue('--lfh-etb-filterleiste-hoehe')).toMatch(/px$/);
    // Der Filter ist an der Arbeitsposition löschbar: die Suche steht in der klebenden Leiste.
    expect(leiste.contains(screen.getByPlaceholderText('Volltextsuche'))).toBe(true);
  });

  it('unter md klebt nichts, und am Dokument steht kein Abstand', async () => {
    setzeViewportBreite(390);
    setup();
    await screen.findByText('Erste Meldung');
    const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(kopf.style.position).not.toBe('sticky');
    expect(document.getElementById('etb-filterleiste')!.style.position).not.toBe('sticky');
    expect(wurzelStil().getPropertyValue('--lfh-etb-filterleiste-hoehe')).toBe('');
  });

  it('klebt nicht, wenn die Köpfe mehr als ein Drittel der Fensterhöhe nähmen', async () => {
    setzeViewportBreite(1440);
    // jsdom legt nicht aus: jede Höhe gestellt auf 200 px, das Fenster ist 768 px hoch.
    const hoehe = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    try {
      setup();
      await screen.findByText('Erste Meldung');
      await waitFor(() =>
        expect(document.getElementById('etb-filterleiste')).not.toHaveAttribute(
          'data-lfh',
          'etb-kopf-klebt',
        ),
      );
      const kopf = document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
      expect(kopf.style.position).not.toBe('sticky');
      expect(wurzelStil().getPropertyValue('--lfh-etb-filterleiste-hoehe')).toBe('');
      // Die Leiste misst klebend und rollend gleich hoch (Review S1): ihr Abstand nach unten liegt
      // in beiden Zuständen in ihr, sonst schaltete das Kleben an der Grenze hin und her.
      expect(document.getElementById('etb-filterleiste')!.style.display).toBe('flow-root');
    } finally {
      hoehe.mockRestore();
    }
  });
});

describe('EtbPage: Filterband (LLH-1071)', () => {
  /**
   * Zählung je Filter: ungefiltert 134, mit Typ 7. Der Ausschluss der Systemeinträge ist die
   * Vorgabe, kein Filter (kwc2yszv D6).
   */
  function zaehlerJeFilter() {
    return http.get('/api/incidents/7/etb/counts', ({ request }) => {
      const p = new URL(request.url).searchParams;
      p.delete('ohne_system');
      const gefiltert = p.size > 0;
      const gesamt = gefiltert ? 7 : 134;
      return HttpResponse.json({
        gesamt,
        je_typ: {
          meldung: gesamt,
          anordnung: 0,
          lage: 0,
          entscheidung: 0,
          system: 0,
          berichtigung: 0,
        },
      });
    });
  }

  it.each([
    ['?typ=meldung', 'Meldung'],
    ['?q=Deich', '„Deich“'],
    ['?von=2026-05-23%2008%3A00%3A00', 'seit'],
    ['?einheit_id=3', 'eine Einheit'],
  ])('zeigt bei %s „Gefiltert · n von m“ über der Erfassung', async (suche, merkmal) => {
    setup(`/einsaetze/7/etb${suche}`, [zaehlerJeFilter()]);
    const band = await screen.findByText('Gefiltert');
    const flaeche = band.closest('[data-lfh="filterhinweis"]')!;
    await waitFor(() => expect(flaeche).toHaveTextContent('7 von 134 Einträgen sichtbar'));
    expect(flaeche).toHaveTextContent(merkmal);
    // Im Fuß, über der Erfassung — dort ist der Blick in der Funkprotokoll-Ordnung.
    const fuss = document.querySelector('.etb-erfassung-sticky')!;
    expect(fuss.contains(flaeche)).toBe(true);
  });

  it('steht ohne Filter nicht da, und „Filter zurücksetzen“ räumt alles', async () => {
    setup('/einsaetze/7/etb?typ=meldung&q=Deich', [zaehlerJeFilter()]);
    const knopf = await screen.findByRole('button', { name: 'Filter zurücksetzen' });
    await userEvent.click(knopf);
    await waitFor(() => expect(screen.getByTestId('ort-suche')).toHaveTextContent(''));
    expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
    // Die Leiste ist neu aufgesetzt: das Suchfeld ist leer.
    await waitFor(() => expect(screen.getByPlaceholderText('Volltextsuche')).toHaveValue(''));
  });

  it('nennt ohne Zählung keine Zahl', async () => {
    setup('/einsaetze/7/etb?typ=meldung', [
      http.get('/api/incidents/7/etb/counts', () => HttpResponse.json({}, { status: 500 })),
    ]);
    const band = (await screen.findByText('Gefiltert')).closest('[data-lfh="filterhinweis"]')!;
    expect(band).not.toHaveTextContent(/\d+ von \d+/);
  });

  it('meldet einen eigenen Eintrag außerhalb des Filters und springt auf „anzeigen“ ohne Filter', async () => {
    server.use(
      http.post('/api/incidents/7/etb', () =>
        HttpResponse.json(
          { ...eintrag, id: 2, lfd_nr: 135, typ: 'anordnung', inhalt: 'Räumen' },
          { status: 201 },
        ),
      ),
    );
    setup('/einsaetze/7/etb?typ=meldung', [zaehlerJeFilter()]);
    const feld = await screen.findByPlaceholderText(/Inhalt/);
    const user = userEvent.setup();
    await setzeVon(user);
    await user.type(feld, 'Räumen{Enter}');
    const band = () => document.querySelector('[data-lfh="filterhinweis"]') as HTMLElement;
    await waitFor(() =>
      expect(band()).toHaveTextContent(/Nr\. 135 erfasst – außerhalb des Filters · anzeigen/),
    );
    besuchteSuchen.length = 0;
    await userEvent.click(within(band()).getByRole('button', { name: 'anzeigen' }));
    await waitFor(() => expect(besuchteSuchen).toContain('?eintrag=2'));
    expect(screen.getByTestId('ort-suche').textContent).not.toContain('typ=');
  });

  it('nennt Nachträge vor der Lagebesprechung unter „seit LB“', async () => {
    setup('/einsaetze/7/etb?von=2026-05-23%2011%3A30%3A00', [
      zaehlerJeFilter(),
      http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigabenFixture())),
      http.get('/api/incidents/7/briefing', () =>
        HttpResponse.json({
          anzahl_lagebesprechungen: 1,
          letzte_lagebesprechung: {
            // Sekundengenau vom Server; Wahl und Grenze laufen auf der vollen Minute.
            abgehalten_at: '2026-05-23 11:30:42',
            einsatz_id: 7,
            entschluss: '',
            erfasst_at: '2026-05-23 11:35:00',
            erfasst_von_id: 1,
            etb_eintrag_id: 50,
            id: 1,
            lfd_nr: 1,
          },
        }),
      ),
      http.get('/api/incidents/7/etb', ({ request }) => {
        const p = new URL(request.url).searchParams;
        // Nachtrag Nr. 52 um 11:20:35, Nr. 45 lag schon vorher in derselben Minute (11:20:20).
        const nachtrag = {
          ...eintrag,
          id: 52,
          lfd_nr: 52,
          inhalt: 'Nachtrag',
          ereigniszeit: '2026-05-23 11:20:35',
        };
        const gleicheMinute = {
          ...eintrag,
          id: 45,
          lfd_nr: 45,
          inhalt: 'Gleiche Minute',
          ereigniszeit: '2026-05-23 11:20:20',
        };
        if (p.get('bis') === '2026-05-23 11:30:00') {
          return HttpResponse.json([
            nachtrag,
            { ...eintrag, id: 50, lfd_nr: 50, ereigniszeit: '2026-05-23 11:30:00' },
            gleicheMinute,
            { ...eintrag, id: 40, lfd_nr: 40, ereigniszeit: '2026-05-23 11:00:00' },
          ]);
        }
        // Der Server filtert `von` sekundengenau: nur die volle Minute holt Nr. 45 mit.
        if (p.get('von') === '2026-05-23 11:20:00') {
          return HttpResponse.json([nachtrag, gleicheMinute]);
        }
        if (p.get('von') === '2026-05-23 11:20:35') return HttpResponse.json([nachtrag]);
        return HttpResponse.json([eintrag]);
      }),
    ]);
    const band = (await screen.findByText('Gefiltert')).closest('[data-lfh="filterhinweis"]')!;
    // Das Datum der Probe ist nicht heute: die Grenze trägt den Tag (`231330`), heute nur `1330`.
    await waitFor(() => expect(band).toHaveTextContent(/\+1 Nachtrag vor (\d{2})?\d{4} erfasst/));
    expect(band).toHaveTextContent('seit LB');

    // „anzeigen“ setzt die Grenze auf die volle Minute des frühesten Nachtrags (LLH-1565).
    await userEvent
      .setup()
      .click(within(band as HTMLElement).getByRole('button', { name: 'anzeigen' }));
    await waitFor(() =>
      expect(
        new URLSearchParams(screen.getByTestId('ort-suche').textContent ?? '').get('von'),
      ).toBe('2026-05-23 11:20:00'),
    );
    expect(await screen.findByText('Gleiche Minute')).toBeInTheDocument();
  });
});

describe('EtbPage: Berichtigung einer Berichtigung (LLH-1099)', () => {
  it('nennt in der Erfassung die Kette', async () => {
    const grund = { ...eintrag, id: 1, lfd_nr: 134, berichtigt_durch: [{ id: 2, lfd_nr: 135 }] };
    const b = {
      ...eintrag,
      id: 2,
      lfd_nr: 135,
      typ: 'berichtigung',
      inhalt: 'Korrektur',
      berichtigt_eintrag_id: 1,
    };
    setup('/einsaetze/7/etb', [
      http.get('/api/incidents/7/etb', () => HttpResponse.json([b, grund])),
    ]);
    await screen.findByText('Korrektur');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Aktionen zu Eintrag 135' }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    )!;
    await warteAufMenueFokus();
    await user.click(within(menue).getByRole('menuitem', { name: 'Berichtigen' }));
    expect(
      await screen.findByText('Berichtigung zu Nr. 135 (berichtigt Nr. 134)'),
    ).toBeInTheDocument();
  });
});

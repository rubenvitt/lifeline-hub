import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { server } from '../test/server';
import { stilBisher, stilNeu } from '../test/randkante';
import { setzeOnline } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import { AuthProvider } from '../auth/AuthContext';
import type { PegelAnzeige, PegelVerlauf, WetterAnzeige } from '../api/types';
import { ladeEinsatz } from '../api/einsaetze';
import type { EinsatzAnzeige, Lagekennzahl } from '../api/types';
import WetterPegelPage, { verlaufLuecke, warnungenMeta } from './WetterPegelPage';
import { rechteFuer } from '../test/rechte';

vi.mock('../api/einsaetze', () => ({ ladeEinsatz: vi.fn() }));

/** Der Einsatz; `lagekennzahlen` trägt die Entscheidung „Pegel festgelegt“ (LFH-640). */
const einsatz = (lagekennzahlen: Lagekennzahl[]) =>
  ({
    id: 1,
    bezeichnung: 'Hochwasser',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
    lagekennzahlen,
  }) as unknown as EinsatzAnzeige;

const MIN = 60_000;
/** RFC 3339 relativ zu jetzt (die Seite rechnet gegen die echte Uhr). */
const vor = (ms: number) => new Date(Date.now() - ms).toISOString();
const in_ = (ms: number) => new Date(Date.now() + ms).toISOString();

const pegel = (over: Partial<PegelAnzeige> & { id: number }): PegelAnzeige => ({
  station_uuid: `uuid-${over.id}`,
  name: `STATION ${over.id}`,
  gewaesser: 'WESER',
  reihenfolge: over.id - 1,
  messung: { wasserstand_cm: 684, zeitpunkt: vor(10 * MIN), trend_cm_pro_h: 9 },
  ...over,
});

const verlauf = (pegelId: number, n = 3): PegelVerlauf => ({
  pegel_id: pegelId,
  punkte: Array.from({ length: n }, (_, i) => ({
    zeitpunkt: vor((n - 1 - i) * 60 * MIN),
    wasserstand_cm: 600 + i * 40,
  })),
});

const wetterOk = (over: Partial<WetterAnzeige> = {}): WetterAnzeige => ({
  ort: { name: 'Stadt Bremen', kreis: 'Bremen', land: 'Bremen' },
  warnungen: {
    zustand: 'ok',
    abgerufen_at: vor(2 * MIN),
    daten: [
      {
        stufe: 'maessig',
        ereignis: 'STURMBÖEN',
        ueberschrift: 'Amtliche WARNUNG vor STURMBÖEN',
        beschreibung: 'Es treten Sturmböen um 70 km/h auf.',
        handlungsempfehlung: 'Achten Sie auf herabstürzende Äste.',
        beginn: vor(60 * MIN),
        ende: in_(120 * MIN),
      },
      {
        stufe: 'schwer',
        ereignis: 'ORKANARTIGE BÖEN',
        ueberschrift: 'Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN',
        beginn: in_(180 * MIN),
        ende: in_(300 * MIN),
      },
    ],
  },
  vorhersage: {
    zustand: 'ok',
    abgerufen_at: vor(5 * MIN),
    daten: {
      station: 'BREMEN',
      entfernung_m: 4200,
      // 28 Einträge wie das Backend (27 h): acht volle Blöcke auch nach einem Stundenwechsel.
      stunden: Array.from({ length: 28 }, (_, i) => ({
        zeitpunkt: new Date(
          Math.floor(Date.now() / 3_600_000) * 3_600_000 + i * 3_600_000,
        ).toISOString(),
        temperatur_c: 18.6,
        niederschlag_mm: 0,
        // Eine Stunde des ersten Blocks ohne Wahrscheinlichkeit: fehlend, nicht 0.
        ...(i === 1 ? {} : { niederschlag_wahrscheinlichkeit: 20 }),
        wind_kmh: 11.1,
        boeen_kmh: 18.5,
        windrichtung_grad: 192,
      })),
    },
  },
  aktuell: {
    zustand: 'ok',
    abgerufen_at: vor(3 * MIN),
    daten: {
      gemessen_at: vor(10 * MIN),
      station: { name: 'Bremen', entfernung_m: 3887 },
      symbol: 'regen',
      temperatur_c: 15.3,
      wind_kmh: 10.8,
      windrichtung_grad: 140,
      boeen_kmh: 16.6,
      niederschlag_mm: 0.4,
      ergaenzt: [],
    },
  },
  ...over,
});

function antworten({
  liste = [pegel({ id: 1 }), pegel({ id: 2, messung: undefined })],
  // Station 2 HAT eine Reihe, aber keine Messung: die Linie muss am Ausfall scheitern,
  // nicht an fehlenden Punkten.
  reihen = [verlauf(1), verlauf(2)] as PegelVerlauf[] | 'fehler',
  wetter = wetterOk() as WetterAnzeige,
} = {}) {
  server.use(
    http.get('/api/incidents/1/gauges', () => HttpResponse.json(liste)),
    http.get('/api/incidents/1/gauges/history', () =>
      reihen === 'fehler'
        ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
        : HttpResponse.json(reihen),
    ),
    http.get('/api/incidents/1/weather', () => HttpResponse.json(wetter)),
  );
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <AuthProvider>
          <MemoryRouter initialEntries={['/einsaetze/1/wetter-pegel']}>
            <Routes>
              <Route path="/einsaetze/:id/wetter-pegel" element={<WetterPegelPage />} />
              <Route
                path="/einsaetze/:id/einstellungen/pegel"
                element={<div>Pegel-Einstellungen</div>}
              />
              <Route path="/einsaetze/:id/einsatzdaten" element={<div>Einsatzdaten</div>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
}

async function waitForPaneel(): Promise<HTMLElement> {
  await screen.findByText('Aktuelle Bedingungen');
  return document.querySelector('[data-lfh="wetter-aktuell"]') as HTMLElement;
}

const pegelZeilen = () => document.querySelectorAll('[data-lfh="pegel-zeile"]');

/** Die Paneel-Überschriften in Dokumentfolge, ohne Zusatz („Vorhersage 24 h“ → „Vorhersage“). */
const paneelFolge = () =>
  Array.from(document.querySelectorAll('h2')).map((h) =>
    (h.textContent ?? '').replace(/\s*\(.*$/, '').replace(/ 24 h$/, ''),
  );

describe('reine Helfer der Seite', () => {
  it('warnungenMeta: Singular und Plural', () => {
    expect(warnungenMeta(0)).toBe('0 Warnungen');
    expect(warnungenMeta(1)).toBe('1 Warnung');
    expect(warnungenMeta(2)).toBe('2 Warnungen');
  });

  it('verlaufLuecke: Messwert da, Reihe fehlt oder leer → nachziehen; Ausfall allein nicht', () => {
    const mit = pegel({ id: 1 });
    const ohne = pegel({ id: 2, messung: undefined });
    expect(verlaufLuecke([mit], [verlauf(1)])).toBe(false);
    expect(verlaufLuecke([mit], [{ pegel_id: 1, punkte: [] }])).toBe(true);
    expect(verlaufLuecke([mit], [])).toBe(true);
    // Ohne Messung fehlt beides — das ist ein Ausfall, kein Wettlauf.
    expect(verlaufLuecke([ohne], [{ pegel_id: 2, punkte: [] }])).toBe(false);
    // Solange der Verlauf lädt oder scheitert, entscheidet die Abfrage selbst.
    expect(verlaufLuecke([mit], undefined)).toBe(false);
  });
});

describe('WetterPegelPage (LFH-633)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Vorgabe: Hochwasserlage, Pegel festgelegt.
    vi.mocked(ladeEinsatz).mockResolvedValue(einsatz(['pegel']));
  });

  describe('Reihenfolge: das Kommende zuerst (LLH-2421), der Pegel nach der Entscheidung am Einsatz (LLH-1117)', () => {
    it('ohne festgelegten Pegel: Warnungen, Vorhersage, Bedingungen, der Pegel als Zeile zuletzt', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      renderPage();
      const zeile = await screen.findByRole('region', { name: 'Pegel' });
      expect(zeile.closest('[data-lfh="pegel-leerzeile"]')).not.toBeNull();
      expect(within(zeile).getByText('kein Pegel festgelegt')).toBeInTheDocument();
      await screen.findByText('Aktuelle Bedingungen');
      expect(paneelFolge()).toEqual([
        'Amtliche Warnungen',
        'Vorhersage',
        'Aktuelle Bedingungen',
        'Pegel',
      ]);
      expect(pegelZeilen()).toHaveLength(0);
    });

    it('ohne festgelegten Pegel: keine Primäraktion im Kopf, die Pflege steht als Nebenweg', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      renderPage();
      await screen.findByText('kein Pegel festgelegt');
      const kopf = document.querySelector('[data-lfh="seitenkopf-aktionen"]') as HTMLElement;
      expect(kopf.querySelectorAll('.ant-btn-primary')).toHaveLength(0);
      const nebenweg = within(kopf).getByRole('button', { name: 'Pegel festlegen' });
      expect(nebenweg.className).not.toMatch(/ant-btn-primary/);
      await userEvent.click(nebenweg);
      expect(await screen.findByText('Pegel-Einstellungen')).toBeInTheDocument();
    });

    it('die Pegelzeile führt zu Einstellungen › Pegel', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      renderPage();
      const zeile = await screen.findByRole('region', { name: 'Pegel' });
      await userEvent.click(
        within(zeile).getByRole('button', { name: 'Zu Einstellungen › Pegel' }),
      );
      expect(await screen.findByText('Pegel-Einstellungen')).toBeInTheDocument();
    });

    it('mit festgelegtem Pegel: Warnungen, Vorhersage, Pegel, zuletzt die Bedingungen', async () => {
      antworten();
      renderPage();
      await screen.findByText('STATION 1 · WESER');
      expect(paneelFolge()).toEqual([
        'Amtliche Warnungen',
        'Vorhersage',
        'Pegel',
        'Aktuelle Bedingungen',
      ]);
      const kopf = document.querySelector('[data-lfh="seitenkopf-aktionen"]') as HTMLElement;
      expect(kopf.querySelectorAll('.ant-btn-primary')).toHaveLength(0);
      expect(within(kopf).getByRole('button', { name: 'Pegel festlegen' })).toBeInTheDocument();
    });

    it('der Zuschnitt hält beim Betrachten: ein neu festgelegter Pegel erscheint zuletzt', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderPage(client);
      await screen.findByText('kein Pegel festgelegt');
      await screen.findByText('Aktuelle Bedingungen');
      // Jemand legt währenddessen einen Pegel fest: Einsatz und Liste kommen neu.
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz(['pegel']));
      antworten({ liste: [pegel({ id: 1 })], reihen: [verlauf(1)] });
      await client.invalidateQueries();
      expect(await screen.findByText('STATION 1 · WESER')).toBeInTheDocument();
      expect(paneelFolge()).toEqual([
        'Amtliche Warnungen',
        'Vorhersage',
        'Aktuelle Bedingungen',
        'Pegel',
      ]);
      expect(vi.mocked(ladeEinsatz).mock.calls.length).toBeGreaterThan(1);
    });

    it('die Seite ist einspaltig: jedes Paneel in voller Breite', async () => {
      antworten();
      renderPage();
      await screen.findByText('Aktuelle Bedingungen');
      const raster = document.querySelector('[data-lfh="wetter-pegel-raster"]') as HTMLElement;
      expect(raster.style.gridTemplateColumns).toBe('');
      expect(raster.style.display).toBe('grid');
    });

    it('Kopf-Meta: Warnungen vorn, „0 Pegel“ entfällt', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      renderPage();
      expect(await screen.findByText('2 Warnungen')).toBeInTheDocument();
      expect(screen.queryByText(/0 Pegel/)).toBeNull();
    });

    it('Kopf-Meta mit Pegel: „2 Warnungen · 2 Pegel“', async () => {
      antworten();
      renderPage();
      expect(await screen.findByText('2 Warnungen · 2 Pegel')).toBeInTheDocument();
    });
  });

  describe('Quellenzeile (LLH-2421, W4)', () => {
    const quellen = () => document.querySelectorAll('[data-lfh="wetter-quellen"]');

    it('eine Zeile am Seitenende nennt die Datenbasis; mit Pegel-Paneel auch PEGELONLINE', async () => {
      antworten();
      renderPage();
      await screen.findByText('STATION 1 · WESER');
      expect(quellen()).toHaveLength(1);
      expect(quellen()[0]).toHaveTextContent(
        'Datenbasis: Deutscher Wetterdienst, bezogen über Bright Sky · Wasserstände: PEGELONLINE',
      );
      expect(screen.getAllByText(/Datenbasis: Deutscher Wetterdienst/)).toHaveLength(1);
      // Nach dem letzten Paneel.
      const paneele = document.querySelectorAll('[data-lfh="paneel"]');
      expect(
        paneele[paneele.length - 1].compareDocumentPosition(quellen()[0]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('ohne Pegel-Paneel kein PEGELONLINE; die Pegelzeile steht darunter', async () => {
      vi.mocked(ladeEinsatz).mockResolvedValue(einsatz([]));
      antworten({ liste: [], reihen: [] });
      renderPage();
      const zeile = await screen.findByRole('region', { name: 'Pegel' });
      expect(quellen()[0]).toHaveTextContent(
        /^Datenbasis: Deutscher Wetterdienst, bezogen über Bright Sky$/,
      );
      expect(
        quellen()[0].compareDocumentPosition(zeile) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('steht auch bei Ausfall und ohne Einsatzort genau einmal; kein „SYNOP“, kein „MOSMIX“', async () => {
      antworten({
        wetter: {
          warnungen: { zustand: 'ausfall' },
          vorhersage: { zustand: 'kein_ort' },
          aktuell: { zustand: 'ausfall' },
        },
      });
      renderPage();
      await screen.findByText('STATION 1 · WESER');
      expect(screen.getAllByText(/Datenbasis: Deutscher Wetterdienst/)).toHaveLength(1);
      expect(document.body).not.toHaveTextContent('SYNOP');
      expect(document.body).not.toHaveTextContent('MOSMIX');
    });

    it('auch mit allen Daten steht nirgends „SYNOP“ oder „MOSMIX“', async () => {
      antworten();
      renderPage();
      await screen.findByRole('table', { name: 'Vorhersage je drei Stunden' });
      expect(document.body).not.toHaveTextContent('SYNOP');
      expect(document.body).not.toHaveTextContent('MOSMIX');
    });
  });

  describe('Pegel', () => {
    it('zeigt die Pegel in Reihenfolge mit Wert, Trend und Verlauf; Ausfall ohne Linie', async () => {
      antworten();
      renderPage();
      expect(await screen.findByText('STATION 1 · WESER')).toBeInTheDocument();
      const [erste, zweite] = [...pegelZeilen()];
      expect(within(erste as HTMLElement).getByText('6,84')).toBeInTheDocument();
      expect(within(erste as HTMLElement).getByText(/steigend \+9 cm\/h/)).toBeInTheDocument();
      expect(
        await within(erste as HTMLElement).findByRole('img', {
          name: /^Verlauf 24 h: 6,00 m bis 6,80 m/,
        }),
      ).toBeInTheDocument();
      // Station 2 ohne Messung: „—", „Stand unbekannt", keine Linie.
      expect(zweite.getAttribute('data-fall')).toBe('ausfall');
      expect(within(zweite as HTMLElement).getByText('—')).toBeInTheDocument();
      expect(within(zweite as HTMLElement).getByText(/Stand unbekannt/)).toBeInTheDocument();
      expect(within(zweite as HTMLElement).queryByRole('img')).toBeNull();
    });

    it('ein alter Messwert bleibt mit „veraltet" und Kante stehen', async () => {
      antworten({
        liste: [
          pegel({
            id: 1,
            messung: { wasserstand_cm: 684, zeitpunkt: vor(90 * MIN), trend_cm_pro_h: 0 },
          }),
        ],
        reihen: [verlauf(1)],
      });
      renderPage();
      await screen.findByText('STATION 1 · WESER');
      const zeile = pegelZeilen()[0] as HTMLElement;
      expect(zeile.getAttribute('data-ton')).toBe('achtung');
      expect(within(zeile).getByText(/veraltet/)).toBeInTheDocument();
      expect(within(zeile).getByText('6,84')).toBeInTheDocument();
      // Die Kante ist der zweite Kanal neben dem Wort — der Ton allein belegt sie nicht.
      expect(stilBisher(zeile, 'boxShadow')).toMatch(/^inset 3px 0 0 0 /);
      // Im neuen Einsatzrahmen steht statt der Kante das Zeichen am Wort.
      expect(stilNeu(zeile, 'boxShadow')).toBe('0 0 0 0 transparent');
      expect(zeile.querySelector('[data-statt-kante="achtung"]')).not.toBeNull();
    });

    it('eine frische Messung trägt keine Kante (Gegenstück)', async () => {
      antworten({ liste: [pegel({ id: 1 })], reihen: [verlauf(1)] });
      renderPage();
      await screen.findByText('STATION 1 · WESER');
      const zeile = pegelZeilen()[0] as HTMLElement;
      expect(zeile.getAttribute('data-ton')).toBe('neutral');
      expect(zeile.style.boxShadow).toBe('');
    });

    it('fällt nur der Verlauf aus, bleiben die Werte stehen', async () => {
      antworten({ liste: [pegel({ id: 1 })], reihen: 'fehler' });
      renderPage();
      expect(await screen.findByText('Verlauf nicht abrufbar')).toBeInTheDocument();
      expect(screen.getByText('6,84')).toBeInTheDocument();
    });

    it('Entscheidung da, Liste gerade leer: das Paneel sagt „kein Pegel festgelegt" mit Weg', async () => {
      antworten({ liste: [], reihen: [] });
      renderPage();
      expect(await screen.findByText('kein Pegel festgelegt')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Zu Einstellungen › Pegel' }));
      expect(await screen.findByText('Pegel-Einstellungen')).toBeInTheDocument();
    });
  });

  describe('Warnungen', () => {
    it('trennt „gilt jetzt" von „angekündigt", mit amtlicher Stufe und Gemeinde', async () => {
      antworten();
      renderPage();
      const jetztGruppe = await screen.findByRole('region', { name: 'Gilt jetzt' });
      expect(within(jetztGruppe).getByText('Sturmböen')).toBeInTheDocument();
      expect(within(jetztGruppe).getByText('Markantes Wetter')).toBeInTheDocument();
      expect(within(jetztGruppe).getByText(/^seit /)).toBeInTheDocument();
      const angekuendigt = screen.getByRole('region', { name: 'Angekündigt' });
      expect(within(angekuendigt).getByText('Orkanartige Böen')).toBeInTheDocument();
      expect(within(angekuendigt).getByText('Unwetterwarnung')).toBeInTheDocument();
      expect(within(angekuendigt).getByText(/^ab /)).toBeInTheDocument();
      expect(screen.getAllByText(/Stadt Bremen/).length).toBeGreaterThan(0);
    });

    it('Beschreibung und Handlungsempfehlung stehen inline hinter einem Umschalter', async () => {
      antworten();
      renderPage();
      const knopf = await screen.findByRole('button', {
        name: 'Beschreibung und Handlungsempfehlung zu Sturmböen',
      });
      expect(knopf).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByText('Achten Sie auf herabstürzende Äste.')).toBeNull();
      await userEvent.click(knopf);
      expect(screen.getByText('Achten Sie auf herabstürzende Äste.')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Beschreibung ausblenden zu Sturmböen' }),
      ).toHaveAttribute('aria-expanded', 'true');
    });

    it('die Überschrift des DWD steht nicht in der Zeile, sondern als erster Absatz im Wortlaut', async () => {
      antworten();
      renderPage();
      const knopf = await screen.findByRole('button', {
        name: 'Beschreibung und Handlungsempfehlung zu Sturmböen',
      });
      expect(screen.queryByText('Amtliche WARNUNG vor STURMBÖEN')).toBeNull();
      await userEvent.click(knopf);
      const wortlaut = document.getElementById(knopf.getAttribute('aria-controls') as string);
      // Amtlicher Text, unverändert geschrieben.
      expect(wortlaut?.firstElementChild).toHaveTextContent(/^Amtliche WARNUNG vor STURMBÖEN$/);
      expect(wortlaut).toHaveTextContent('Es treten Sturmböen um 70 km/h auf.');
    });

    it('eine Warnung nur mit Überschrift hat den Umschalter trotzdem: nichts Amtliches verschwindet', async () => {
      antworten();
      renderPage();
      // Die angekündigte Warnung der Fixture trägt weder Beschreibung noch Handlungsempfehlung.
      const knopf = await screen.findByRole('button', {
        name: 'Beschreibung und Handlungsempfehlung zu Orkanartige Böen',
      });
      await userEvent.click(knopf);
      expect(
        screen.getByText('Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN'),
      ).toBeInTheDocument();
    });

    it('das Paneel heißt „Amtliche Warnungen“', async () => {
      antworten();
      renderPage();
      expect(
        await screen.findByRole('heading', { name: /^Amtliche Warnungen/ }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Warnungen \(DWD\)/)).toBeNull();
    });

    it('zwei Warnungen mit Text: zwei unterscheidbare Umschalter (Zeilenkennung im Namen)', async () => {
      const w = wetterOk();
      const daten = (w.warnungen.daten ?? []).map((x) => ({
        ...x,
        beschreibung: `Text zu ${x.ereignis}`,
      }));
      antworten({ wetter: { ...w, warnungen: { ...w.warnungen, daten } } });
      renderPage();
      expect(
        await screen.findByRole('button', {
          name: 'Beschreibung und Handlungsempfehlung zu Sturmböen',
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', {
          name: 'Beschreibung und Handlungsempfehlung zu Orkanartige Böen',
        }),
      ).toBeInTheDocument();
    });

    it('eine seit dem Abruf abgelaufene Warnung zählt im Kopf nicht mit; eine einzelne heißt „1 Warnung"', async () => {
      const w = wetterOk();
      const [sturm, orkan] = w.warnungen.daten ?? [];
      const abgelaufen = { ...sturm, ereignis: 'FROST', beginn: vor(120 * MIN), ende: vor(MIN) };
      antworten({
        wetter: { ...w, warnungen: { ...w.warnungen, daten: [orkan, abgelaufen] } },
      });
      renderPage();
      expect(await screen.findByText('Orkanartige Böen')).toBeInTheDocument();
      // Sie steht unter „Abgelaufen“ (LLH-2491), nicht mehr unter „Gilt jetzt“.
      const vorbei = screen.getByRole('region', { name: 'Abgelaufen' });
      expect(within(vorbei).getByText('Frost')).toBeInTheDocument();
      expect(screen.getByText(/1 Warnung(?!en)/)).toBeInTheDocument();
    });

    it('der Verlauf des Servers steht unter „Abgelaufen“: aufgehoben, andere Gemeinde (LLH-2509)', async () => {
      const w = wetterOk();
      const [sturm, orkan] = w.warnungen.daten ?? [];
      const abgelaufen = [
        {
          ...sturm,
          ereignis: 'GEWITTER',
          kennung: 'g1',
          beginn: vor(180 * MIN),
          ende: vor(-120 * MIN),
          aufgehoben_at: vor(20 * MIN),
          warnzelle: 'Stadt Bremen',
        },
        {
          ...sturm,
          ereignis: 'FROST',
          kennung: 'f1',
          beginn: vor(600 * MIN),
          ende: vor(300 * MIN),
          warnzelle: 'Gemeinde Musterheim',
        },
      ];
      antworten({
        wetter: { ...w, warnungen: { ...w.warnungen, daten: [orkan], abgelaufen } },
      });
      renderPage();
      const vorbei = await screen.findByRole('region', { name: 'Abgelaufen' });
      const zeilen = vorbei.querySelectorAll('[data-lfh="wetter-warnung"]');
      expect(zeilen).toHaveLength(2);
      expect(zeilen[0].getAttribute('data-aufgehoben')).toBe('true');
      expect(within(vorbei).getByText(/^aufgehoben um \d/)).toBeInTheDocument();
      expect(within(vorbei).getByText(/^abgelaufen um \d/)).toBeInTheDocument();
      // Die heutige Gemeinde steht nicht dabei, eine andere schon.
      expect(within(vorbei).queryByText(/für Stadt Bremen/)).toBeNull();
      expect(within(vorbei).getByText(/· für Gemeinde Musterheim/)).toBeInTheDocument();
      // Gezählt wird nur die geltende.
      expect(screen.getByText(/1 Warnung(?!en)/)).toBeInTheDocument();
    });

    it('der Verlauf steht auch bei ausgefallener Quelle (LLH-2509)', async () => {
      const w = wetterOk();
      const [sturm] = w.warnungen.daten ?? [];
      antworten({
        wetter: {
          ...w,
          warnungen: {
            zustand: 'ausfall',
            abgelaufen: [{ ...sturm, kennung: 's1', beginn: vor(240 * MIN), ende: vor(60 * MIN) }],
          },
        },
      });
      renderPage();
      const vorbei = await screen.findByRole('region', { name: 'Abgelaufen' });
      expect(within(vorbei).getByText('Sturmböen')).toBeInTheDocument();
    });

    it('keine gültige Warnung: ausdrücklich gesagt, mit Gemeinde', async () => {
      antworten({
        wetter: wetterOk({ warnungen: { zustand: 'ok', abgerufen_at: vor(MIN), daten: [] } }),
      });
      renderPage();
      expect(
        await screen.findByText('Keine gültigen Warnungen für Stadt Bremen.'),
      ).toBeInTheDocument();
    });

    it('alter Stand (45 min): Liste bleibt, mit „veraltet" und Abrufzeit', async () => {
      const w = wetterOk();
      antworten({ wetter: { ...w, warnungen: { ...w.warnungen, abgerufen_at: vor(45 * MIN) } } });
      renderPage();
      expect(
        await screen.findByText(/· veraltet — die Aktualisierung gelingt gerade nicht/),
      ).toBeInTheDocument();
      expect(screen.getByText('Sturmböen')).toBeInTheDocument();
    });
  });

  describe('ohne Netz aus dem vorgehaltenen Stand (LLH-2491)', () => {
    afterEach(() => setzeOnline(true));

    /** Wie nach einem `hydrate`: alles liegt im Cache, nichts lädt nach. Stand von vor 2 h. */
    function vorgehalten(warnungen: NonNullable<WetterAnzeige['warnungen']['daten']>) {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const w = wetterOk();
      const alt = {
        ...w,
        warnungen: { zustand: 'ok' as const, abgerufen_at: vor(120 * MIN), daten: warnungen },
      };
      for (const key of [
        einsatzKeys.einsatz(1),
        einsatzKeys.pegel(1),
        einsatzKeys.pegelVerlauf(1),
        einsatzKeys.wetter(1),
      ]) {
        client.setQueryDefaults(key, { staleTime: Infinity });
      }
      client.setQueryData(einsatzKeys.einsatz(1), einsatz(['pegel']));
      client.setQueryData(einsatzKeys.pegel(1), [
        pegel({
          id: 1,
          messung: { wasserstand_cm: 684, zeitpunkt: vor(120 * MIN), trend_cm_pro_h: 9 },
        }),
      ]);
      client.setQueryData(einsatzKeys.pegelVerlauf(1), [verlauf(1)]);
      client.setQueryData(einsatzKeys.wetter(1), alt);
      setzeOnline(false);
      return client;
    }
    const sturm = (ende: string) => ({
      stufe: 'maessig' as const,
      ereignis: 'STURMBÖEN',
      ueberschrift: 'Amtliche WARNUNG vor STURMBÖEN',
      beginn: vor(240 * MIN),
      ende,
    });
    const frost = (ende: string) => ({
      stufe: 'gering' as const,
      ereignis: 'FROST',
      ueberschrift: 'Amtliche WARNUNG vor FROST',
      beginn: vor(240 * MIN),
      ende,
    });

    it('Pegel und Warnungen zeigen „veraltet“ mit ihrer Zeit', async () => {
      antworten();
      renderPage(vorgehalten([sturm(in_(120 * MIN))]));
      const zeile = (await screen.findAllByText(/veraltet/)).length;
      expect(zeile).toBeGreaterThanOrEqual(2);
      const pegelZeile = document.querySelector('[data-lfh="pegel-zeile"]') as HTMLElement;
      expect(within(pegelZeile).getByText(/veraltet/)).toBeInTheDocument();
      expect(
        screen.getByText(/· veraltet — die Aktualisierung gelingt gerade nicht/),
      ).toBeInTheDocument();
    });

    it('eine seither abgelaufene Warnung steht unter „Abgelaufen“, nicht unter „Gilt jetzt“', async () => {
      antworten();
      const ende = vor(30 * MIN);
      renderPage(vorgehalten([sturm(in_(120 * MIN)), frost(ende)]));
      const gilt = await screen.findByRole('region', { name: 'Gilt jetzt' });
      expect(gilt.querySelectorAll('[data-lfh="wetter-warnung"]')).toHaveLength(1);
      expect(within(gilt).queryByText('Frost')).toBeNull();
      const vorbei = screen.getByRole('region', { name: 'Abgelaufen' });
      const zeilen = vorbei.querySelectorAll('[data-lfh="wetter-warnung"]');
      expect(zeilen).toHaveLength(1);
      expect(zeilen[0].getAttribute('data-abgelaufen')).toBe('true');
      expect(within(vorbei).getByText('Frost')).toBeInTheDocument();
      expect(within(vorbei).getByText(/^abgelaufen um \d/)).toBeInTheDocument();
      // Gezählt wird nur, was gilt oder angekündigt ist.
      expect(screen.getByText(/1 Warnung(?!en)/)).toBeInTheDocument();
    });

    it('nur abgelaufene: „Keine gültigen Warnungen“ und darunter „Abgelaufen“', async () => {
      antworten();
      renderPage(vorgehalten([frost(vor(30 * MIN))]));
      expect(
        await screen.findByText('Keine gültigen Warnungen für Stadt Bremen.'),
      ).toBeInTheDocument();
      const vorbei = screen.getByRole('region', { name: 'Abgelaufen' });
      expect(within(vorbei).getByText('Frost')).toBeInTheDocument();
    });
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Warnungen, Bedingungen, Vorhersage und Pegel zeigen den Ladefehler, keinen Leerzustand', async () => {
      antworten();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, Wetter und Pegel nicht.
      client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
      client.setQueryData(einsatzKeys.einsatz(1), einsatz(['pegel']));
      setzeOnline(false);
      renderPage(client);
      await waitFor(() =>
        expect(document.querySelectorAll('[data-lfh="paneel-fehler"]')).toHaveLength(4),
      );
      expect(screen.queryByText(/Keine gültigen Warnungen/)).toBeNull();
      expect(screen.queryByText(/Keine Vorhersagewerte/)).toBeNull();
      expect(document.querySelector('[data-lfh="wetter-keine-warnung"]')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zu Einstellungen › Pegel' })).toBeNull();
      expect(screen.queryByText('kein Pegel festgelegt')).toBeNull();
      expect(ladeEinsatz).not.toHaveBeenCalled();
    });
  });

  describe('Ausfall und kein Ort', () => {
    it('Wetterquelle ausgefallen: „Stand unbekannt" ohne Liste, die Pegel bleiben unberührt', async () => {
      antworten({
        wetter: {
          warnungen: { zustand: 'ausfall' },
          vorhersage: { zustand: 'ausfall' },
          aktuell: { zustand: 'ausfall' },
        },
      });
      renderPage();
      const hinweise = await screen.findAllByRole('status');
      const unbekannt = hinweise.filter(
        (h) => h.getAttribute('data-lfh') === 'wetter-stand-unbekannt',
      );
      expect(unbekannt).toHaveLength(3);
      // Stand unbekannt ist kein fehlender Einsatzort: kein Seitenhinweis (LLH-1752).
      expect(document.querySelectorAll('[data-lfh="wetter-kein-ort"]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-lfh="wetter-warnung"]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-lfh="wetter-block"]')).toHaveLength(0);
      expect(screen.getByText('6,84')).toBeInTheDocument();
    });

    it('kein Einsatzort: EINE Erklärung auf der Seite, EIN Weg, die Paneele knapp (LLH-1752)', async () => {
      antworten({
        wetter: {
          warnungen: { zustand: 'kein_ort' },
          vorhersage: { zustand: 'kein_ort' },
          aktuell: { zustand: 'kein_ort' },
        },
      });
      renderPage();
      const hinweis = await screen.findByText(
        'Einsatzort nicht verortet — Warnungen, Vorhersage und aktuelle Bedingungen brauchen eine Koordinate',
      );
      expect(hinweis.closest('[data-lfh="wetter-kein-ort"]')).not.toBeNull();
      expect(document.querySelectorAll('[data-lfh="wetter-kein-ort"]')).toHaveLength(1);
      expect(screen.getAllByText('ohne Einsatzort')).toHaveLength(3);
      const wege = screen.getAllByRole('button', {
        name: 'Einsatzort in den Einsatzdaten verorten',
      });
      expect(wege).toHaveLength(1);
      await userEvent.click(wege[0]);
      expect(await screen.findByText('Einsatzdaten')).toBeInTheDocument();
    });
  });

  describe('Aktuelle Bedingungen (LFH-864)', () => {
    it('zeigt die Messung der Station mit Messzeit', async () => {
      antworten();
      renderPage();
      const paneel = await waitForPaneel();
      expect(paneel).toHaveTextContent('Station Bremen, 3,9 km · Messung');
      expect(paneel).toHaveTextContent('15,3');
      expect(paneel).toHaveTextContent('Regen');
    });

    it('Ausfall reißt die anderen Teile nicht mit', async () => {
      antworten({ wetter: wetterOk({ aktuell: { zustand: 'ausfall' } }) });
      renderPage();
      const paneel = await waitForPaneel();
      await waitFor(() =>
        expect(paneel.querySelector('[data-lfh="wetter-stand-unbekannt"]')).not.toBeNull(),
      );
      expect(paneel).not.toHaveTextContent('15,3');
      expect(screen.getByText('Sturmböen')).toBeInTheDocument();
      expect(document.querySelectorAll('[data-lfh="wetter-block"]')).toHaveLength(8);
      expect(screen.getByText('6,84')).toBeInTheDocument();
    });
  });

  describe('Vorhersage', () => {
    it('acht Blöcke zu drei Stunden als Tabelle, die Station im Kopf; fehlender Wert ist ein Strich', async () => {
      antworten();
      renderPage();
      const tabelle = await screen.findByRole('table', { name: 'Vorhersage je drei Stunden' });
      const zeilen = Array.from(tabelle.querySelectorAll<HTMLElement>('[data-lfh="wetter-block"]'));
      expect(zeilen).toHaveLength(8);
      const zellen = (z: HTMLElement) =>
        Array.from(z.children)
          .slice(1, 6)
          .map((c) => c.textContent?.replace(/\s+/g, ' ').trim());
      // Regen und Wahrscheinlichkeit aus den drei Stunden NACH dem Blockbeginn, Summe in 3 h.
      expect(zellen(zeilen[0])).toEqual(['18,6', '0,0', '—', 'S 11', '19']);
      expect(zellen(zeilen[1])).toEqual(['18,6', '0,0', '20', 'S 11', '19']);
      const paneel = tabelle.closest('[data-lfh="paneel"]') as HTMLElement;
      expect(paneel).toHaveTextContent(/Station Bremen, 4,2 km · Stand/);
      // Kein Quellenjargon mehr im Paneel (W4).
      expect(screen.queryByText(/MOSMIX/)).toBeNull();
    });
  });
});

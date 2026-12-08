import { delay, http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../../test/server';
import { adminFixture } from '../../test/fixtures';
import { renderMitProviders } from '../../test/utils';
import { mitProzessZone } from '../../test/prozessZone';
import { waehleMenueEintrag, warteAufMenueFokus } from '../../test/menue';
import { eintraegeVon, erwarteBrowsermenue, oeffneKontextmenue } from '../../test/kontextmenue';
import { AnzeigeKonventionenProvider } from '../../anzeige/AnzeigeKonventionenContext';
import { QueryClient } from '@tanstack/react-query';
import { einsatzKeys } from '../../api/queryKeys';
import EinsatzPegel, { stationenAus, stationsLabel, verschiebe, wendeAn } from './EinsatzPegel';
import { rechteFuer } from '../../test/rechte';

/**
 * Sektion „Pegel": Sofort-Speichern wie die Modul-Liste, keine Speicher-Leiste — Begründung im
 * Dateikopf der Sektion.
 */

const UUID_HMUE = '47174d8f-1b8e-4599-8a59-b580dd55bc87';
const UUID_WAHN = '5f9c1b54-3c41-4d93-bb48-2b7c7c3f5a61';
const UUID_KASS = 'a1b2c3d4-0000-4000-8000-000000000003';

const SPIEGEL = {
  gegenstelle: 'ELW 1',
  beendet: false,
  antraege_ausstehend: 0,
  antraege_abgelehnt: 0,
  bruchstelle: 0,
};

const einsatz = (meine_rolle = 'einsatzleitung', spiegel: unknown = null) => ({
  id: 1,
  bezeichnung: 'Hochwasser Weser',
  status: 'aktiv',
  meine_rolle,
  meine_rechte: rechteFuer(meine_rolle),
  spiegel,
});

const pegel = (uuid: string, name: string, gewaesser: string, reihenfolge: number) => ({
  id: reihenfolge + 1,
  station_uuid: uuid,
  name,
  gewaesser,
  reihenfolge,
  messung: {
    wasserstand_cm: 684,
    zeitpunkt: '2026-09-22T14:05:00+02:00',
    trend_cm_pro_h: -3.2,
  },
});

const HMUE = pegel(UUID_HMUE, 'HANN. MÜNDEN', 'WESER', 0);
const WAHN = { ...pegel(UUID_WAHN, 'WAHNHAUSEN', 'FULDA', 1), messung: undefined };

const feature = (uuid: string | null, titel: string, gewaesser: string, km: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [9.6, 51.4] },
  properties: { titel, kategorie: 'pegel', uuid, gewaesser, km },
});

const FEATURES = [
  feature(UUID_HMUE, 'HANN. MÜNDEN', 'WESER', 0.5),
  feature(UUID_WAHN, 'WAHNHAUSEN', 'FULDA', 97.4),
  feature(UUID_KASS, 'KASSEL', 'FULDA', 81.73),
  feature(null, 'OHNE UUID', 'IRGENDWO', 1),
];

/** Wire-Form von `GET /api/map/overlays/pegelonline` (`FachebeneAntwort`). */
const antwort = (status: 'ok' | 'offline' | 'leer', features: unknown[]) => ({
  quelle: 'pegelonline',
  status,
  attribution: 'WSV',
  features: { type: 'FeatureCollection', features },
});

interface Aufbau {
  rolle?: string;
  /** Rechte einer eigenen Rolle statt der mitgelieferten (LLH-2282). */
  rechte?: string[];
  spiegel?: unknown;
  liste?: unknown[];
  stationenStatus?: number;
  /** Das Backend antwortet 200, meldet die Quelle aber `offline` ohne Cache-Bestand. */
  stationenOffline?: boolean;
  /** Das Backend antwortet 200 mit `leer` — erreichbar, aber ohne Station. */
  stationenLeer?: boolean;
  pegelStatus?: number;
  putStatus?: number;
  /** Schreibende Antworten verzögern (ms) — für die Rückmeldung vor der Serverantwort. */
  verzoegerung?: number;
}

/** Stellt die Endpunkte bereit und zeichnet die schreibenden Aufrufe auf. */
function stelleBereit(a: Aufbau = {}) {
  const aufrufe: { methode: string; body: unknown }[] = [];
  let liste = a.liste ?? [HMUE, WAHN];
  server.use(
    http.get('/api/incidents/1', () =>
      HttpResponse.json({
        ...einsatz(a.rolle, a.spiegel),
        ...(a.rechte ? { meine_rechte: a.rechte } : {}),
      }),
    ),
    http.get('/api/incidents/1/settings', () =>
      HttpResponse.json({ einsatz_id: 1, org_defaults: { org_id: 1 } }),
    ),
    http.get('/api/incidents/1/gauges', () =>
      a.pegelStatus ? new HttpResponse(null, { status: a.pegelStatus }) : HttpResponse.json(liste),
    ),
    http.get('/api/map/overlays/pegelonline', () =>
      a.stationenStatus
        ? new HttpResponse(null, { status: a.stationenStatus })
        : HttpResponse.json(
            a.stationenOffline
              ? antwort('offline', [])
              : a.stationenLeer
                ? antwort('leer', [])
                : antwort('ok', FEATURES),
          ),
    ),
    http.put('/api/incidents/1/gauges', async ({ request }) => {
      const body = (await request.json()) as {
        stationen: { station_uuid: string; name: string; gewaesser?: string | null }[];
      };
      aufrufe.push({ methode: 'PUT', body });
      if (a.verzoegerung) await delay(a.verzoegerung);
      if (a.putStatus) {
        return HttpResponse.json({ error: 'station doppelt' }, { status: a.putStatus });
      }
      liste = body.stationen.map((s, i) => ({
        id: i + 1,
        station_uuid: s.station_uuid,
        name: s.name,
        gewaesser: s.gewaesser,
        reihenfolge: i,
      }));
      return HttpResponse.json(liste);
    }),
    http.post('/api/incidents/1/gauges', async ({ request }) => {
      const body = (await request.json()) as {
        station_uuid: string;
        name: string;
        gewaesser?: string | null;
      };
      aufrufe.push({ methode: 'POST', body });
      if (a.verzoegerung) await delay(a.verzoegerung);
      liste = [...liste, { id: 9, reihenfolge: liste.length, ...body }];
      return HttpResponse.json(liste, { status: 201 });
    }),
  );
  // `setzeListe` spielt eine Änderung von anderer Stelle nach (Karten-Schnellweg, zweiter
  // Arbeitsplatz): der Server hat einen neuen Stand, der Cache der Seite noch nicht.
  return Object.assign(aufrufe, {
    setzeListe: (neu: unknown[]) => {
      liste = neu;
    },
  });
}

function rendern(client?: QueryClient) {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/pegel" element={<EinsatzPegel />} />
    </Routes>,
    { route: '/einsaetze/1/einstellungen/pegel', client },
  );
}

/** Eigener Client, damit ein Test den Cache von außen erneuern kann (kein `gcTime: 0`). */
const eigenerClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

const KASS = pegel(UUID_KASS, 'KASSEL', 'FULDA', 2);

/** Die Zeilen der Liste (Titel samt Ordnungsnummer). */
const zeilentitel = () =>
  Array.from(document.querySelectorAll('.listen-eintrag [data-lfh="pegel-titel"]')).map(
    (h) => h.textContent,
  );

/** Öffnet das Zeilenmenü und klickt einen Eintrag — immer im zuletzt geöffneten Menü. */
async function zeilenaktion(name: string, eintrag: RegExp) {
  await waehleMenueEintrag(
    screen.getByRole('button', { name: `Aktionen zu Pegel ${name}` }),
    eintrag,
  );
}

async function waehleStation(label: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Station wählen' }));
  const knoten = await waitFor(() => {
    const k = document.querySelector<HTMLElement>(
      `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${label}"]`,
    );
    expect(k).not.toBeNull();
    return k!;
  });
  await userEvent.click(knoten);
}

describe('EinsatzPegel — reine Helfer', () => {
  it('liest nur Stationen mit uuid, nimmt `titel` als Namen, sortiert nach Namen', () => {
    expect(stationenAus(FEATURES)).toEqual([
      { uuid: UUID_HMUE, name: 'HANN. MÜNDEN', gewaesser: 'WESER', km: 0.5 },
      { uuid: UUID_KASS, name: 'KASSEL', gewaesser: 'FULDA', km: 81.73 },
      { uuid: UUID_WAHN, name: 'WAHNHAUSEN', gewaesser: 'FULDA', km: 97.4 },
    ]);
  });

  it('Label „Name · Gewässer · km" mit deutschem Komma, fehlende Teile fallen weg', () => {
    expect(stationsLabel({ name: 'KASSEL', gewaesser: 'FULDA', km: 81.73 })).toBe(
      'KASSEL · FULDA · km 81,73',
    );
    expect(stationsLabel({ name: 'X', gewaesser: null, km: null })).toBe('X');
  });

  it('wendeAn benennt die Station über die uuid; fehlt sie, gibt es nichts zu senden', () => {
    const l = ['a', 'b', 'c'].map((station_uuid) => ({ station_uuid }));
    expect(wendeAn(l, { art: 'verschieben', uuid: 'B', richtung: -1 })).toEqual(
      ['b', 'a', 'c'].map((station_uuid) => ({ station_uuid })),
    );
    expect(wendeAn(l, { art: 'entfernen', uuid: 'c' })).toEqual(
      ['a', 'b'].map((station_uuid) => ({ station_uuid })),
    );
    expect(wendeAn(l, { art: 'entfernen', uuid: 'x' })).toBeNull();
  });

  it('verschiebt um eine Stelle und bleibt an den Enden stehen', () => {
    expect(verschiebe(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(verschiebe(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(verschiebe(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });
});

describe('EinsatzPegel', () => {
  it('zeigt die Liste in Reihenfolge, den Leitpegel markiert, Messung oder „Stand unbekannt"', async () => {
    stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN', '2. WAHNHAUSEN']));
    const leit = document.querySelectorAll('[data-lfh="leitpegel"]');
    expect(leit).toHaveLength(1);
    expect(leit[0].closest('.listen-eintrag')).toHaveTextContent('HANN. MÜNDEN');
    expect(screen.getByText(/WESER · 6,84 m · fallend −3 cm\/h · Stand/)).toBeInTheDocument();
    expect(screen.getByText('FULDA · Stand unbekannt')).toBeInTheDocument();
    // Der Zähler ersetzt den Satz zur Höchstzahl; unter dem Maximum bleibt „Hinzufügen“ offen.
    expect(document.querySelector('[data-lfh="pegel-zaehler"]')?.textContent).toBe('2/5');
    expect(screen.queryByText('Maximum erreicht')).toBeNull();
  });

  it('Hinzufügen: POST mit Name und Gewässer der Station, danach steht sie hinten', async () => {
    const aufrufe = stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    // Schon festgelegte Stationen sind in der Auswahl gesperrt.
    await userEvent.click(screen.getByRole('combobox', { name: 'Station wählen' }));
    const gesperrt = await waitFor(() => {
      const k = document.querySelector(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="HANN. MÜNDEN · WESER · km 0,5"]',
      );
      expect(k).not.toBeNull();
      return k!;
    });
    expect(gesperrt.className).toContain('ant-select-item-option-disabled');

    await waehleStation('KASSEL · FULDA · km 81,73');
    await userEvent.click(screen.getByRole('button', { name: 'Hinzufügen' }));

    await waitFor(() =>
      expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN', '2. WAHNHAUSEN', '3. KASSEL']),
    );
    expect([...aufrufe]).toEqual([
      {
        methode: 'POST',
        body: { station_uuid: UUID_KASS, name: 'KASSEL', gewaesser: 'FULDA' },
      },
    ]);
    expect(await screen.findByText('Pegel gespeichert')).toBeInTheDocument();
  });

  it('„Nach unten" schickt die ganze Liste umgeordnet als PUT; der neue Erste ist Leitpegel', async () => {
    const aufrufe = stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await zeilenaktion('HANN. MÜNDEN', /Nach unten/);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. WAHNHAUSEN', '2. HANN. MÜNDEN']));
    expect([...aufrufe]).toEqual([
      {
        methode: 'PUT',
        body: {
          stationen: [
            { station_uuid: UUID_WAHN, name: 'WAHNHAUSEN', gewaesser: 'FULDA' },
            { station_uuid: UUID_HMUE, name: 'HANN. MÜNDEN', gewaesser: 'WESER' },
          ],
        },
      },
    ]);
    expect(
      document.querySelector('[data-lfh="leitpegel"]')?.closest('.listen-eintrag'),
    ).toHaveTextContent('WAHNHAUSEN');
  });

  it('an den Enden ist die Richtung gesperrt, nicht weggelassen — das Menü bleibt ein Menü', async () => {
    stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Pegel HANN. MÜNDEN' }));
    await warteAufMenueFokus();
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    expect(within(menue).getByRole('menuitem', { name: /Nach oben/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(menue).getByRole('menuitem', { name: /Nach unten/ })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('„Entfernen" schickt die Liste ohne den Eintrag — ohne Rückfrage (umkehrbar)', async () => {
    const aufrufe = stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await zeilenaktion('WAHNHAUSEN', /Entfernen/);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN']));
    expect([...aufrufe]).toEqual([
      {
        methode: 'PUT',
        body: {
          stationen: [{ station_uuid: UUID_HMUE, name: 'HANN. MÜNDEN', gewaesser: 'WESER' }],
        },
      },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('eine gesendete Änderung erneuert den Einsatz — dort steht der Auslöser der Lagekennzahl (LFH-640)', async () => {
    // Sonst sähe das Lage-Dashboard den neuen Zuschnitt erst beim nächsten Einsatz-Abruf.
    stelleBereit();
    let einsatzAbrufe = 0;
    server.use(
      http.get('/api/incidents/1', () => {
        einsatzAbrufe++;
        return HttpResponse.json(einsatz());
      }),
    );
    rendern(eigenerClient());
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    const vorher = einsatzAbrufe;
    await zeilenaktion('WAHNHAUSEN', /Entfernen/);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN']));
    await waitFor(() => expect(einsatzAbrufe).toBeGreaterThan(vorher));
  });

  it('Rückmeldung vor der Serverantwort: während des PUT sind die Zeilenmenüs gesperrt', async () => {
    // Prüfliste Kriterium 3: kein optimistisches Update, aber sofort sichtbarer Zustand.
    stelleBereit({ verzoegerung: 400 });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await zeilenaktion('HANN. MÜNDEN', /Nach unten/);
    for (const k of screen.getAllByRole('button', { name: /^Aktionen zu Pegel/ })) {
      expect(k).toBeDisabled();
    }
    await waitFor(() => expect(zeilentitel()).toEqual(['1. WAHNHAUSEN', '2. HANN. MÜNDEN']));
    for (const k of screen.getAllByRole('button', { name: /^Aktionen zu Pegel/ })) {
      expect(k).toBeEnabled();
    }
  });

  it('Rückmeldung vor der Serverantwort: „Hinzufügen" zeigt Laden, bis der POST antwortet', async () => {
    stelleBereit({ verzoegerung: 400 });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await waehleStation('KASSEL · FULDA · km 81,73');
    const knopf = screen.getByRole('button', { name: 'Hinzufügen' });
    await userEvent.click(knopf);
    expect(knopf.className).toContain('ant-btn-loading');
    await waitFor(() => expect(zeilentitel()).toHaveLength(3));
    expect(knopf.className).not.toContain('ant-btn-loading');
  });

  it('ganz ohne Maus: Auswahl per Tippen + Enter, dann Tab und Enter auf „Hinzufügen"', async () => {
    // Prüfliste Kriterium 15 (volle Tastaturbedienung): `getByLabelText` findet das Feld nur über
    // das `<label for>`.
    const aufrufe = stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    const feld = screen.getByLabelText('Station wählen');
    expect(screen.getByText('Station wählen', { selector: 'label' })).toBeVisible();
    await userEvent.click(feld);
    await userEvent.keyboard('KASS');
    await waitFor(() =>
      expect(
        document.querySelector(
          '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-active',
        ),
      ).not.toBeNull(),
    );
    // rc-select wertet am Enter das legacy `keyCode` aus, das `userEvent` v14 nicht setzt.
    fireEvent.keyDown(feld, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeEnabled());
    // Der Weg zum Knopf: Tab (über den Leeren-Knopf des Feldes, den antd fokussierbar macht).
    for (let i = 0; i < 3 && document.activeElement?.textContent !== 'Hinzufügen'; i += 1) {
      await userEvent.tab();
    }
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(zeilentitel()).toHaveLength(3));
    expect([...aufrufe]).toEqual([
      { methode: 'POST', body: { station_uuid: UUID_KASS, name: 'KASSEL', gewaesser: 'FULDA' } },
    ]);
  });

  it('bei fünf Pegeln ist Hinzufügen gesperrt, mit Grund', async () => {
    const fuenf = [0, 1, 2, 3, 4].map((i) =>
      pegel(`00000000-0000-4000-8000-00000000000${i}`, `P${i}`, 'WESER', i),
    );
    stelleBereit({ liste: fuenf });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(5));
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeDisabled();
    expect(screen.getByText('Maximum erreicht')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="pegel-zaehler"]')?.textContent).toBe('5/5');
  });

  it('wird die Liste bei GEWÄHLTER Station voll, sperrt „Hinzufügen“ trotzdem', async () => {
    // Nicht trivial grün: die Auswahl steht, erst der fünfte Pegel von anderer Stelle sperrt.
    const vier = [0, 1, 2, 3].map((i) =>
      pegel(`00000000-0000-4000-8000-00000000000${i}`, `P${i}`, 'WESER', i),
    );
    const server = stelleBereit({ liste: vier });
    const client = eigenerClient();
    rendern(client);
    await waitFor(() => expect(zeilentitel()).toHaveLength(4));
    await waehleStation('KASSEL · FULDA · km 81,73');
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeEnabled();
    server.setzeListe([...vier, pegel(UUID_WAHN, 'WAHNHAUSEN', 'FULDA', 4)]);
    await client.invalidateQueries({ queryKey: einsatzKeys.pegel(1) });
    await waitFor(() => expect(zeilentitel()).toHaveLength(5));
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
  });

  it('verliert man bei GEWÄHLTER Station das Schreibrecht, sperrt „Hinzufügen“', async () => {
    const aufbau: Aufbau = {};
    stelleBereit(aufbau);
    const client = eigenerClient();
    rendern(client);
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await waehleStation('KASSEL · FULDA · km 81,73');
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeEnabled();
    aufbau.rolle = 'beobachter';
    await client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) });
    expect(await screen.findByText('ohne Schreibrecht')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
  });

  it('während eines laufenden PUT ist auch „Hinzufügen“ gesperrt — kein POST parallel', async () => {
    const aufrufe = stelleBereit({ verzoegerung: 400 });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await waehleStation('KASSEL · FULDA · km 81,73');
    // Vorbedingung: mit gewählter Station ist der Knopf bedienbar — sonst bewiese die Sperre unten
    // nichts.
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeEnabled();
    await zeilenaktion('HANN. MÜNDEN', /Nach unten/);
    const knopf = screen.getByRole('button', { name: 'Hinzufügen' });
    expect(knopf).toBeDisabled();
    await userEvent.click(knopf);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. WAHNHAUSEN', '2. HANN. MÜNDEN']));
    expect(aufrufe.map((x) => x.methode)).toEqual(['PUT']);
    // Nach dem PUT ist die Auswahl weiter da und der Knopf wieder bedienbar.
    expect(knopf).toBeEnabled();
  });

  it('Umordnen arbeitet auf dem FRISCHEN Serverstand: „B nach oben“ bei [A,B,C] schickt [B,A,C]', async () => {
    // Cache [A,B], Server [A,B,C] (C über die Karte festgelegt): ein PUT aus dem Cache nähme C
    // still heraus.
    const aufrufe = stelleBereit({ liste: [HMUE, WAHN] });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    aufrufe.setzeListe([HMUE, WAHN, KASS]);
    await zeilenaktion('WAHNHAUSEN', /Nach oben/);
    await waitFor(() =>
      expect(zeilentitel()).toEqual(['1. WAHNHAUSEN', '2. HANN. MÜNDEN', '3. KASSEL']),
    );
    expect([...aufrufe]).toEqual([
      {
        methode: 'PUT',
        body: {
          stationen: [
            { station_uuid: UUID_WAHN, name: 'WAHNHAUSEN', gewaesser: 'FULDA' },
            { station_uuid: UUID_HMUE, name: 'HANN. MÜNDEN', gewaesser: 'WESER' },
            { station_uuid: UUID_KASS, name: 'KASSEL', gewaesser: 'FULDA' },
          ],
        },
      },
    ]);
  });

  it('ist die gemeinte Station inzwischen weg, wird nichts gesendet und die Liste erneuert', async () => {
    const aufrufe = stelleBereit({ liste: [HMUE, WAHN] });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    aufrufe.setzeListe([HMUE]);
    await zeilenaktion('WAHNHAUSEN', /Entfernen/);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN']));
    expect([...aufrufe]).toEqual([]);
    expect(await screen.findByText(/nicht mehr festgelegt/)).toBeInTheDocument();
  });

  it('unter fünf steht kein Grenzhinweis — die Gegenaussage', async () => {
    stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(document.querySelector('[data-lfh="pegel-grenze"]')).toBeNull();
  });

  it('ohne Schreibrecht: Grund oben, Auswahl und Hinzufügen gesperrt, keine Zeilenmenüs', async () => {
    stelleBereit({ rolle: 'beobachter' });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(await screen.findByText('ohne Schreibrecht')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Pegel/ })).toBeNull();
  });

  // Die Pegel-Routen fordern `wetter-pegel:write` (LLH-2282): wer nur die Lagekarte schreibt,
  // ändert keinen Pegel.
  it('eigene Rolle „S2 Lage“ (nur Lagekarte schreiben): Pegel gesperrt mit Grund (LLH-2282)', async () => {
    stelleBereit({ rolle: 'beobachter', rechte: ['module:lagekarte:write'] });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(await screen.findByText('ohne Schreibrecht')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Pegel/ })).toBeNull();
  });

  it('eigene Rolle mit Schreibrecht in Wetter & Pegel: Pegel bedienbar (LLH-2282)', async () => {
    stelleBereit({ rolle: 'beobachter', rechte: ['module:wetter-pegel:write'] });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(screen.queryByText('ohne Schreibrecht')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Aktionen zu Pegel/ })).toHaveLength(2);
  });

  // LLH-1675: Am Spiegel sperrt die führende Instanz, nicht die Rolle.
  it('am Spiegel nennt der Grund die führende Instanz statt der Rollen', async () => {
    stelleBereit({ spiegel: SPIEGEL });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(await screen.findByText('Spiegel von ELW 1')).toBeInTheDocument();
    expect(screen.queryByText('ohne Schreibrecht')).toBeNull();
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
  });

  it('der Admin der Einsatz-Org ohne Rolle ist gesperrt: die Pegel-Routen verlangen eine Schreibrolle (LFH-1118)', async () => {
    stelleBereit();
    server.use(
      meHandler(adminFixture({ org_id: 1 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ ...einsatz(), org_id: 1, meine_rolle: null, meine_rechte: [] }),
      ),
    );
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(await screen.findByText('ohne Schreibrecht')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hinzufügen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Aktionen zu Pegel/ })).toBeNull();
  });

  it('mit Schreibrecht steht kein Rechtehinweis und jede Zeile hat ihr Menü', async () => {
    stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    expect(screen.queryByText('ohne Schreibrecht')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Aktionen zu Pegel/ })).toHaveLength(2);
  });

  it('Fachebene nicht erreichbar: Hinweis, Auswahl gesperrt, die Liste bleibt bedienbar', async () => {
    const aufrufe = stelleBereit({ stationenStatus: 503 });
    rendern();
    expect(
      await screen.findByText('Die Stationsliste von PEGELONLINE ist gerade nicht erreichbar.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeDisabled();
    await zeilenaktion('WAHNHAUSEN', /Nach oben/);
    await waitFor(() => expect(zeilentitel()).toEqual(['1. WAHNHAUSEN', '2. HANN. MÜNDEN']));
    expect(aufrufe).toHaveLength(1);
  });

  it('Quelle offline ohne Bestand: derselbe Hinweis, obwohl der Abruf selbst gelang', async () => {
    stelleBereit({ stationenOffline: true });
    rendern();
    expect(
      await screen.findByText('Die Stationsliste von PEGELONLINE ist gerade nicht erreichbar.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeDisabled();
  });

  it('Quelle leer: die Auswahl ist gesperrt und sagt warum, statt leer aufzuklappen', async () => {
    stelleBereit({ stationenLeer: true });
    rendern();
    expect(
      await screen.findByText('PEGELONLINE liefert gerade keine wählbare Station.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeDisabled();
  });

  it('Quelle erreichbar: kein Hinweis — die Gegenaussage', async () => {
    stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Station wählen' })).toBeEnabled(),
    );
    expect(screen.queryByText(/PEGELONLINE ist gerade nicht erreichbar/)).toBeNull();
    expect(screen.queryByText(/keine wählbare Station/)).toBeNull();
  });

  it('ein abgelehnter PUT steht als Fehler an der Seite, die Liste bleibt beim Serverstand', async () => {
    stelleBereit({ putStatus: 422 });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    await zeilenaktion('HANN. MÜNDEN', /Nach unten/);
    expect(await screen.findByText('Nicht gespeichert')).toBeInTheDocument();
    expect(screen.getByText('station doppelt')).toBeInTheDocument();
    expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN', '2. WAHNHAUSEN']);
    expect(screen.queryByText('Pegel gespeichert')).toBeNull();
  });

  it('ein gescheiterter Pegel-Abruf fällt NICHT in die leere Liste', async () => {
    stelleBereit({ pegelStatus: 500 });
    rendern();
    expect(await screen.findByText(/Pegel nicht ladbar/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Station wählen' })).toBeNull();
    expect(screen.queryByText(/Noch kein Pegel festgelegt/)).toBeNull();
  });
});

describe('EinsatzPegel — Prognose (LFH-628)', () => {
  const ZUKUNFT = '2099-09-22 16:00:00';
  const VORBEI = '2020-09-22 16:00:00';
  const mitPrognose = (zeitpunkt: string) => ({
    ...HMUE,
    prognose: { hoechststand_cm: 710, zeitpunkt, gesetzt_at: '2026-09-22 12:00:00' },
  });

  /** Prognose-Routen: zeichnet PUT/DELETE auf und antwortet mit der angepassten Liste. */
  function prognoseRouten(start: unknown[], vorhersage: 'ja' | 'nein' | 'fehler' = 'nein') {
    const aufrufe: { methode: string; body?: unknown }[] = [];
    let liste = start as { id: number; prognose?: unknown }[];
    server.use(
      http.get('/api/incidents/1/gauges', () => HttpResponse.json(liste)),
      http.put('/api/incidents/1/gauges/:pid/forecast', async ({ request, params }) => {
        const body = (await request.json()) as { hoechststand_cm: number; zeitpunkt: string };
        aufrufe.push({ methode: 'PUT', body });
        liste = liste.map((p) =>
          p.id === Number(params.pid)
            ? { ...p, prognose: { ...body, gesetzt_at: '2026-09-22 12:00:00' } }
            : p,
        );
        return HttpResponse.json(liste);
      }),
      http.delete('/api/incidents/1/gauges/:pid/forecast', ({ params }) => {
        aufrufe.push({ methode: 'DELETE' });
        liste = liste.map((p) => (p.id === Number(params.pid) ? { ...p, prognose: undefined } : p));
        return HttpResponse.json(liste);
      }),
      http.get('/api/incidents/1/gauges/:pid/prediction', () =>
        vorhersage === 'fehler'
          ? HttpResponse.json({ error: 'weg' }, { status: 502 })
          : HttpResponse.json(
              vorhersage === 'ja'
                ? {
                    vorhersage: {
                      hoechststand_cm: 723,
                      zeitpunkt: '2099-09-23T06:00:00+02:00',
                      erstellt: '2099-09-22T07:00:00+02:00',
                      abschaetzung: false,
                    },
                  }
                : {},
            ),
      ),
    );
    return aufrufe;
  }

  it('Zeile zeigt eine offene Prognose, eine verstrichene als „abgelaufen"', async () => {
    stelleBereit();
    prognoseRouten([mitPrognose(ZUKUNFT), { ...WAHN, prognose: mitPrognose(VORBEI).prognose }]);
    rendern();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-lfh="pegel-prognose"]')).toHaveLength(2),
    );
    const [offen, vorbei] = Array.from(document.querySelectorAll('[data-lfh="pegel-prognose"]'));
    expect(offen.textContent).toMatch(/^Prognose 7,10 m bis /);
    expect(offen.textContent).not.toContain('abgelaufen');
    expect(vorbei.textContent).toMatch(/^Prognose 7,10 m bis .* · abgelaufen$/);
  });

  it('ohne Prognose keine Prognose-Zeile und kein „Prognose löschen" im Menü', async () => {
    stelleBereit();
    prognoseRouten([HMUE]);
    rendern();
    await waitFor(() => expect(zeilentitel()).toEqual(['1. HANN. MÜNDEN']));
    expect(document.querySelector('[data-lfh="pegel-prognose"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Pegel HANN. MÜNDEN' }));
    await warteAufMenueFokus();
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    expect(within(menue).getByRole('menuitem', { name: /Prognose erfassen/ })).toBeInTheDocument();
    expect(within(menue).queryByRole('menuitem', { name: /Prognose löschen/ })).toBeNull();
  });

  it('mit Prognose: Einheitsform des Menüs — neutral, EIN Trenner, dann rot Löschen und Entfernen (LFH-683)', async () => {
    // Spec `datensatz-aktionsmenue`, Szenario „Pegel mit Prognose". Vorher trennte ein zweiter
    // Trenner das Verschieben von der Prognose; das Einheitsmenü kennt genau einen.
    stelleBereit();
    prognoseRouten([mitPrognose(ZUKUNFT)]);
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Pegel HANN. MÜNDEN' }));
    await warteAufMenueFokus();
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });
    const folge = [...menue.children].map((k) =>
      k.classList.contains('ant-dropdown-menu-item-divider') ? '—' : k.textContent,
    );
    expect(folge).toEqual([
      'Nach oben',
      'Nach unten',
      'Prognose ändern …',
      '—',
      'Prognose löschen',
      'Entfernen',
    ]);
    for (const name of [/Prognose löschen/, /Entfernen/]) {
      expect(within(menue).getByRole('menuitem', { name })).toHaveClass(
        'ant-dropdown-menu-item-danger',
      );
    }
  });

  it('Erfassen: Vorschlag aus der Vorhersage übernehmen und speichern → PUT in cm', async () => {
    stelleBereit();
    const aufrufe = prognoseRouten([HMUE], 'ja');
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(1));
    await zeilenaktion('HANN. MÜNDEN', /Prognose erfassen/);

    const vorschlag = await waitFor(() => {
      const v = document.querySelector<HTMLElement>('[data-lfh="pegel-vorhersage"]');
      expect(v).not.toBeNull();
      return v!;
    });
    expect(vorschlag.textContent).toContain('höchster Wert 7,23 m');
    await userEvent.click(within(vorschlag).getByRole('button', { name: 'Übernehmen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].methode).toBe('PUT');
    expect(aufrufe[0].body).toEqual({
      hoechststand_cm: 723,
      zeitpunkt: new Date('2099-09-23T06:00:00+02:00').toISOString(),
    });
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="pegel-prognose"]')?.textContent).toMatch(
        /^Prognose 7,23 m bis /,
      ),
    );
  });

  it('Höchststand mit Dezimalkomma; getippt „7.5“ gilt wie „7,5“ (LLH-1146)', async () => {
    stelleBereit();
    const aufrufe = prognoseRouten([HMUE], 'ja');
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(1));
    await zeilenaktion('HANN. MÜNDEN', /Prognose erfassen/);

    const vorschlag = await waitFor(() => {
      const v = document.querySelector<HTMLElement>('[data-lfh="pegel-vorhersage"]');
      expect(v).not.toBeNull();
      return v!;
    });
    await userEvent.click(within(vorschlag).getByRole('button', { name: 'Übernehmen' }));
    const feld = screen.getByRole('spinbutton', { name: 'Erwarteter Höchststand (m)' });
    await waitFor(() => expect(feld).toHaveValue('7,23'));

    await userEvent.clear(feld);
    await userEvent.type(feld, '7.5');
    fireEvent.blur(feld);
    expect(feld).toHaveValue('7,50');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toMatchObject({ hoechststand_cm: 750 });
  });

  it('ohne Reihe und bei unerreichbarer Quelle bleibt der Dialog bedienbar, mit Hinweis', async () => {
    stelleBereit();
    prognoseRouten([HMUE], 'nein');
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(1));
    await zeilenaktion('HANN. MÜNDEN', /Prognose erfassen/);
    expect(
      await screen.findByText('Für diese Station liefert PEGELONLINE keine Vorhersage.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Erwarteter Höchststand (m)')).toBeEnabled();
  });

  it('bei unerreichbarer Quelle ein Warnhinweis statt eines Vorschlags', async () => {
    stelleBereit();
    prognoseRouten([HMUE], 'fehler');
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(1));
    await zeilenaktion('HANN. MÜNDEN', /Prognose erfassen/);
    expect(await screen.findByText('PEGELONLINE-Vorhersage nicht erreichbar')).toBeInTheDocument();
  });

  it('Löschen: DELETE, dann „Rückgängig" stellt den alten Wert per PUT wieder her', async () => {
    stelleBereit();
    const aufrufe = prognoseRouten([mitPrognose(ZUKUNFT)]);
    rendern();
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="pegel-prognose"]')).not.toBeNull(),
    );
    await zeilenaktion('HANN. MÜNDEN', /Prognose löschen/);
    await waitFor(() => expect(document.querySelector('[data-lfh="pegel-prognose"]')).toBeNull());
    expect(aufrufe).toEqual([{ methode: 'DELETE' }]);

    await userEvent.click(await screen.findByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1]).toEqual({
      methode: 'PUT',
      body: { hoechststand_cm: 710, zeitpunkt: ZUKUNFT },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="pegel-prognose"]')).not.toBeNull(),
    );
  });

  it('ohne Schreibrecht kein Menü, die Prognose ist trotzdem lesbar', async () => {
    stelleBereit({ rolle: 'beobachter' });
    prognoseRouten([mitPrognose(ZUKUNFT)]);
    rendern();
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="pegel-prognose"]')).not.toBeNull(),
    );
    expect(screen.queryByRole('button', { name: /Aktionen zu Pegel/ })).toBeNull();
  });

  /**
   * LFH-692 (Spec `zeiteingabe`): Browser auf UTC, Einsatz auf Europe/Berlin. Der übernommene
   * Vorschlag (06:00 Berliner Zeit) steht als 06:00 im Feld und geht als derselbe Zeitpunkt hinaus.
   */
  describe('in der Anzeigezone (LFH-692)', () => {
    mitProzessZone('UTC');

    it('Übernehmen zeigt 06:00 Berlin und sendet denselben Zeitpunkt', async () => {
      stelleBereit();
      const aufrufe = prognoseRouten([HMUE], 'ja');
      renderMitProviders(
        <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
          <Routes>
            <Route path="/einsaetze/:id/einstellungen/pegel" element={<EinsatzPegel />} />
          </Routes>
        </AnzeigeKonventionenProvider>,
        { route: '/einsaetze/1/einstellungen/pegel' },
      );
      await waitFor(() => expect(zeilentitel()).toHaveLength(1));
      await zeilenaktion('HANN. MÜNDEN', /Prognose erfassen/);
      const vorschlag = await waitFor(() => {
        const v = document.querySelector<HTMLElement>('[data-lfh="pegel-vorhersage"]');
        expect(v).not.toBeNull();
        return v!;
      });
      await userEvent.click(within(vorschlag).getByRole('button', { name: 'Übernehmen' }));
      expect(screen.getByRole('textbox', { name: 'Zeitpunkt' })).toHaveValue('230600sep99');
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      await waitFor(() => expect(aufrufe).toHaveLength(1));
      expect(aufrufe[0].body).toEqual({
        hoechststand_cm: 723,
        zeitpunkt: new Date('2099-09-23T06:00:00+02:00').toISOString(),
      });
    });
  });
});

describe('EinsatzPegel · Kontextmenü (LLH-1599)', () => {
  const eintragVon = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-lfh="pegel-eintrag"]')].find((e) =>
      e.textContent?.includes(name),
    )!;

  it('Rechtsklick auf den ersten Pegel zeigt die Einträge des ⋮, „Nach oben“ gesperrt', async () => {
    const aufrufe = stelleBereit();
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    const menue = await oeffneKontextmenue(eintragVon('HANN. MÜNDEN'));
    expect(menue).toHaveAttribute('aria-label', 'Aktionen zu Pegel HANN. MÜNDEN');
    expect(eintraegeVon(menue)).toEqual([
      'Nach oben (gesperrt)',
      'Nach unten',
      'Prognose erfassen …',
      'rot:Entfernen',
    ]);
    await userEvent.click(within(menue).getByRole('menuitem', { name: /Nach unten/ }));
    await waitFor(() => expect(aufrufe.some((a) => a.methode === 'PUT')).toBe(true));
  });

  it('ohne Schreibrecht bleibt das Browsermenü', async () => {
    stelleBereit({ rolle: 'beobachter' });
    rendern();
    await waitFor(() => expect(zeilentitel()).toHaveLength(2));
    erwarteBrowsermenue(eintragVon('HANN. MÜNDEN'));
  });
});

import { afterEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { neuerQueryClient } from '../../test/utils';
import { GLOBAL_KEYS, globalKeys } from '../../api/queryKeys';
import {
  ladeFachebene,
  loadDrohneFachebene,
  type FachebeneAntwort,
  type FachebeneQuelle,
  type FeatureCollection,
} from '../../api/fachebenen';
import { useFachebenen } from './useFachebenen';
import { FACHEBENEN } from './fachebenen';
import { defaultFachebenenSichtbar, type FachebenenSichtbar } from './fachebenenAuswahl';
import { hochwasserRadius } from './hochwasserStil';
import { luftqualitaetRadius } from './luftqualitaetStil';
import { odlRadius } from './odlStil';

// Fixtures via vi.hoisted, damit die vi.mock-Factory und die Assertions dieselben Sammlungen sehen.
const fx = vi.hoisted(() => {
  const fc = (coords: number[][]): FeatureCollection => ({
    type: 'FeatureCollection',
    features: coords.map((c) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: c },
      properties: {},
    })),
  });
  // Zwei Pegel mit verschiedener Meldeklasse — die Ebene muss sie unterscheidbar machen.
  const hochwasser: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [8, 50] },
        properties: { titel: 'Alarmpegel', klasse: 'gross' },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [9, 51] },
        properties: { titel: 'Ruhiger Pegel', klasse: 'kein_hochwasser' },
      },
    ],
  };
  // Vier Stationen: die Menge unterscheidet auch diese Ebene von jeder anderen Fixture.
  const luftqualitaet: FeatureCollection = {
    type: 'FeatureCollection',
    features: (
      [
        ['sehr_schlecht', [13.06, 52.39]],
        ['sehr_gut', [8.21, 53.14]],
        ['gut', [7.1, 50.7]],
        ['maessig', [11.5, 48.1]],
      ] as const
    ).map(([klasse, c]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...c] },
      properties: { titel: `Station ${klasse}`, klasse },
    })),
  };
  // Vier Sonden — ein vertauschter `combine`-Index fiele an der Menge auf. Eine stark erhöht, eine
  // ohne Messung.
  const odl: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      ['Chemnitz', 'stark_erhoeht', [12.87, 50.79]],
      ['Flensburg', 'normal', [9.43, 54.78]],
      ['Bechhofen', 'keine_messung', [10.63, 49.18]],
      ['Görlitz', 'erhoeht', [14.99, 51.15]],
    ].map(([titel, stufe, c]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: c },
      properties: { titel, stufe },
    })),
  };
  return {
    fc,
    luftqualitaet,
    // Umschaltbar je Test: der Status steuert, ob die Attribution erscheint.
    lqStatus: 'ok' as FachebeneAntwort['status'],
    odl,
    nina: fc([[9, 50]]),
    kritisA: fc([[10, 51]]),
    kritisB: fc([[11, 52]]),
    hochwasser,
    // Drei Punkte: die Menge unterscheidet die Autobahn-Ebene von jeder anderen Fixture.
    autobahn: fc([
      [6.86, 50.98],
      [7.67, 51.57],
      [6.96, 49.27],
    ]),
    // Energie: vier Punkte im ersten, ein weiterer im zweiten Ausschnitt — Mengen, die keine andere
    // Fixture hat.
    energieA: fc([
      [7.05, 51.6],
      [7.21, 51.53],
      [7.19, 51.54],
      [7.3, 51.5],
    ]),
    energieB: fc([[7.4, 51.45]]),
    // Quellennennung: ein Ausschnitt mit MaStR-Anteil, einer mit reinem OSM.
    energieMastr: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [7.6, 51.2] },
          properties: { herkunft: 'mastr', mastr_nummer: 'SEE1' },
        },
      ],
    } as FeatureCollection,
    energieOsm: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [8.6, 52.2] },
          properties: { herkunft: 'osm' },
        },
      ],
    } as FeatureCollection,
  };
});

vi.mock('../../api/fachebenen', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/fachebenen')>();
  return {
    ...actual,
    loadDrohneFachebene: vi.fn((einsatzId: number): Promise<FachebeneAntwort> =>
      Promise.resolve({
        quelle: 'drohne',
        status: 'ok',
        attribution: 'Drohnenbild',
        stand: null,
        abgerufen: '2026-11-25T08:00:00Z',
        features: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [8.4, 49.0] },
              properties: { kind: 'aircraft', label: `Drohne ${einsatzId}`, heading_deg: 90 },
            },
          ],
        },
      }),
    ),
    ladeFachebene: vi.fn((quelle: FachebeneQuelle, bbox?: string): Promise<FachebeneAntwort> => {
      if (quelle === 'nina')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: '© NINA',
          stand: null,
          features: fx.nina,
        });
      if (quelle === 'autobahn')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: 'Autobahn GmbH des Bundes',
          stand: null,
          abgerufen: '2026-09-30T12:30:00Z',
          features: fx.autobahn,
        });
      if (quelle === 'luftqualitaet')
        return Promise.resolve({
          quelle,
          status: fx.lqStatus,
          attribution: 'Umweltbundesamt',
          stand: '2026-09-21T09:00:00+01:00',
          features: fx.lqStatus === 'offline' ? fx.fc([]) : fx.luftqualitaet,
        });
      if (quelle === 'odl')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: 'Bundesamt für Strahlenschutz (BfS), dl-de/by-2-0',
          stand: null,
          features: fx.odl,
        });
      if (quelle === 'hochwasser')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: '© LHP',
          stand: null,
          features: fx.hochwasser,
        });
      if (quelle === 'energie' && bbox === 'bbox-mastr')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution:
            '© OpenStreetMap-Beitragende (ODbL) · Marktstammdatenregister, Bundesnetzagentur – dl-de/by-2-0',
          stand: null,
          features: fx.energieMastr,
        });
      if (quelle === 'energie' && (bbox === 'bbox-osm' || bbox === 'bbox-osm2'))
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: '© OpenStreetMap-Beitragende (ODbL)',
          stand: null,
          features: fx.energieOsm,
        });
      if (quelle === 'kritis')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: '© KRITIS',
          stand: null,
          features: bbox === 'bbox2' ? fx.kritisB : fx.kritisA,
        });
      if (quelle === 'energie')
        return Promise.resolve({
          quelle,
          status: 'ok',
          attribution: '© OpenStreetMap-Beitragende (ODbL)',
          stand: null,
          features: bbox === 'bbox2' ? fx.energieB : fx.energieA,
        });
      return Promise.resolve({
        quelle,
        status: 'leer',
        attribution: '',
        stand: null,
        features: fx.fc([]),
      });
    }),
  };
});

function wrapper(controlHeight?: number, client = neuerQueryClient()) {
  return ({ children }: { children: ReactNode }) => {
    const inhalt = <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return controlHeight === undefined ? (
      inhalt
    ) : (
      <ConfigProvider theme={{ token: { controlHeight } }}>{inhalt}</ConfigProvider>
    );
  };
}

// Die Sichtbarkeit ist externer State (useKartenAnsicht); im Test hält ihn ein kontrollierter
// useState, damit onFachebeneToggle den Hook re-rendert.
function rendere(
  controlHeight?: number,
  client?: QueryClient,
  start: FachebenenSichtbar = defaultFachebenenSichtbar(),
  // `null` heißt ohne Einsatz: ein übergebenes `undefined` nähme den Vorgabewert.
  einsatzId: number | null = 7,
) {
  return renderHook(
    () => {
      const [sichtbar, setSichtbar] = useState<FachebenenSichtbar>(start);
      return useFachebenen({
        einsatzId: einsatzId ?? undefined,
        fachebenenSichtbar: sichtbar,
        setFachebenenSichtbar: setSichtbar,
      });
    },
    { wrapper: wrapper(controlHeight, client) },
  );
}

/**
 * Liegezeit der Ausschnitts-Abfragen (LFH-945, D6): je besuchter Kartenzelle lag die Antwort 6 h
 * im Cache. Geprüft am echten Cache des Clients — `gcTime` setzen die Abfragen selbst, der
 * `gcTime: 0` des Test-Clients greift dort nicht.
 */
describe('useFachebenen: Liegezeit der Ausschnitte (LFH-945)', () => {
  const eintraege = (client: QueryClient, quelle: 'kritis' | 'energie') =>
    client
      .getQueryCache()
      .findAll({ queryKey: [GLOBAL_KEYS.fachebene, quelle] })
      .map((q) => q.queryKey[2]);

  it('nicht mehr gezeigte KRITIS- und Energie-Ausschnitte sind nach 5 min aus dem Cache', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const client = neuerQueryClient();
      const { result } = rendere(undefined, client);
      act(() => result.current.onFachebeneToggle('kritis', true));
      act(() => result.current.onFachebeneToggle('energie', true));
      act(() => result.current.setKartenZoom(10));
      for (const bbox of ['bbox1', 'bbox2', 'bbox3']) {
        act(() => result.current.setViewportBbox(bbox));
        await waitFor(() => {
          expect(eintraege(client, 'kritis')).toContain(bbox);
          expect(client.getQueryState(globalKeys.fachebeneKritis(bbox))?.status).toBe('success');
          expect(client.getQueryState(globalKeys.fachebeneEnergie(bbox))?.status).toBe('success');
        });
      }

      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000));
      expect(eintraege(client, 'kritis')).toEqual(['bbox3']);
      expect(eintraege(client, 'energie')).toEqual(['bbox3']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('eine Rückkehr innerhalb von 5 min ruft KRITIS nicht neu ab', async () => {
    const lade = vi.mocked(ladeFachebene);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const client = neuerQueryClient();
      const { result } = rendere(undefined, client);
      const rufe = (bbox: string) =>
        lade.mock.calls.filter(([q, b]) => q === 'kritis' && b === bbox).length;
      const vorher = rufe('bbox1');
      act(() => result.current.onFachebeneToggle('kritis', true));
      act(() => result.current.setViewportBbox('bbox1'));
      await waitFor(() => expect(rufe('bbox1')).toBe(vorher + 1));
      await waitFor(() =>
        expect(client.getQueryState(globalKeys.fachebeneKritis('bbox1'))?.status).toBe('success'),
      );
      act(() => result.current.setViewportBbox('bbox2'));
      await waitFor(() =>
        expect(client.getQueryState(globalKeys.fachebeneKritis('bbox2'))?.status).toBe('success'),
      );

      await act(() => vi.advanceTimersByTimeAsync(4 * 60_000));
      act(() => result.current.setViewportBbox('bbox1'));
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(rufe('bbox1')).toBe(vorher + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useFachebenen: Drohnenlage (LLH-2106)', () => {
  it('lädt erst mit dem Einschalten und über die Einsatzroute', async () => {
    const lade = vi.mocked(loadDrohneFachebene);
    lade.mockClear();
    const client = neuerQueryClient();
    const { result } = rendere(undefined, client);
    expect(lade).not.toHaveBeenCalled();
    act(() => result.current.onFachebeneToggle('drohne', true));
    await waitFor(() => expect(result.current.fachebenenStatus.drohne).toBe('ok'));
    expect(result.current.aktiveFachebenen.map((f) => f.def.key)).toEqual(['drohne']);
    expect(lade).toHaveBeenCalledWith(7);
    const f = result.current.aktiveFachebenen[0];
    expect(f.daten.features).toHaveLength(1);
    expect(result.current.fachebenenStatus.drohne).toBe('ok');
    expect(result.current.fachebenenAbgerufen.drohne).toBe('2026-11-25T08:00:00Z');
    expect(result.current.fachebenenAttribution).toEqual(['Drohnenbild']);
    // Nie über die Überlagerungsroute: die kennt weder Einsatz noch Rolle.
    expect(vi.mocked(ladeFachebene).mock.calls.some(([q]) => (q as string) === 'drohne')).toBe(
      false,
    );
    // Der Schlüssel trägt die Einsatz-ID: ein anderer Einsatz teilt den Stand nicht.
    expect(client.getQueryState(globalKeys.fachebeneDrohne(7))?.status).toBe('success');
    expect(client.getQueryState(globalKeys.fachebeneDrohne(8))).toBeUndefined();
  });

  it('lädt ohne Einsatz keine Drohnenlage, auch wenn sie sichtbar ist (LLH-2574)', async () => {
    const lade = vi.mocked(loadDrohneFachebene);
    lade.mockClear();
    const { result } = rendere(
      undefined,
      neuerQueryClient(),
      { ...defaultFachebenenSichtbar(), drohne: true },
      null,
    );
    // Eine andere Ebene lädt, damit der Hook sicher einmal abgefragt hat.
    act(() => result.current.onFachebeneToggle('nina', true));
    await waitFor(() => expect(result.current.fachebenenStatus.nina).toBe('ok'));
    // Ein Nachläufer des vorigen Tests darf mit seinem Einsatz rufen; ohne Einsatz ruft niemand.
    expect(lade.mock.calls.filter(([id]) => id == null)).toEqual([]);
    expect(result.current.fachebenenStatus.drohne).toBeUndefined();
    expect(result.current.aktiveFachebenen.map((f) => f.def.key)).not.toContain('drohne');
  });
});

describe('useFachebenen', () => {
  // Der Luftqualitäts-Status ist modulweit veränderlich; ein scheiternder Test darf `offline` nicht
  // weitergeben.
  afterEach(() => {
    fx.lqStatus = 'ok';
  });

  it('startet mit allen Ebenen aus (keine Queries, keine Attribution)', () => {
    const { result } = rendere();
    expect(result.current.aktiveFachebenen).toHaveLength(0);
    expect(result.current.fachebenenAttribution).toHaveLength(0);
  });

  it('gibt jeder aktiven Ebene den Staffelwert der Dichte als Trefferzone mit (LFH-600)', async () => {
    // 72 = Handschuh-Stufe; ein Wert, den der antd-Default (32) nicht hat.
    const { result } = rendere(72);
    act(() => result.current.onFachebeneToggle('pegelonline', true));
    await waitFor(() =>
      expect(result.current.aktiveFachebenen.map((f) => f.def.key)).toContain('pegelonline'),
    );
    for (const fe of result.current.aktiveFachebenen) expect(fe.treffer, fe.def.key).toBe(72);
  });

  it('aktiviert nina → Layer-Daten, Status und Attribution aus der Query', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('nina', true));
    // Auf die geladenen Daten warten, nicht bloß auf die Sichtbarkeit — der Layer erscheint erst
    // mit leerer FeatureCollection.
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'nina')?.daten.features,
      ).toHaveLength(1),
    );
    const nina = result.current.aktiveFachebenen.find((f) => f.def.key === 'nina');
    expect(nina?.daten.features).toHaveLength(1);
    expect(result.current.fachebenenStatus.nina).toBe('ok');
    expect(result.current.fachebenenAttribution).toContain('© NINA');
  });

  it('ersetzt KRITIS bei einem bbox-Wechsel, statt zu akkumulieren (LFH-83)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('kritis', true));
    act(() => result.current.setViewportBbox('bbox1'));
    const kritis = () => result.current.aktiveFachebenen.find((f) => f.def.key === 'kritis');
    await waitFor(() =>
      expect(kritis()?.daten.features[0]?.geometry?.coordinates).toEqual([10, 51]),
    );
    act(() => result.current.setViewportBbox('bbox2'));
    // Der Server liefert je Ausschnitt den vollständigen Bestand bzw. dessen Sammelpunkte.
    // Akkumulierte die Ebene, lägen nach dem Herauszoomen Einzelobjekte und Sammelpunkte derselben
    // Gegend übereinander und die Bündelzahl zählte doppelt.
    await waitFor(() =>
      expect(kritis()?.daten.features[0]?.geometry?.coordinates).toEqual([11, 52]),
    );
    expect(kritis()?.daten.features).toHaveLength(1);
  });

  it('hält beim bbox-Wechsel die bisherigen KRITIS-Daten, bis die neuen da sind (LFH-83)', async () => {
    const lade = vi.mocked(ladeFachebene);
    const original = lade.getMockImplementation()!;
    let freigeben: () => void = () => {};
    lade.mockImplementation((quelle, bbox) => {
      if (quelle !== 'kritis' || bbox !== 'bbox2') return original(quelle, bbox);
      return new Promise((ok) => {
        freigeben = () => void original(quelle, bbox).then(ok);
      });
    });
    try {
      const { result } = rendere();
      const kritis = () => result.current.aktiveFachebenen.find((f) => f.def.key === 'kritis');
      act(() => result.current.onFachebeneToggle('kritis', true));
      act(() => result.current.setViewportBbox('bbox1'));
      await waitFor(() => expect(kritis()?.daten.features).toHaveLength(1));
      act(() => result.current.setViewportBbox('bbox2'));
      await waitFor(() => expect(result.current.fachebenenLaedt.kritis).toBe(true));
      // Während die neue bbox lädt: kein Leer-Blinken, das alte Bild steht.
      expect(kritis()?.daten.features[0]?.geometry?.coordinates).toEqual([10, 51]);
      act(() => freigeben());
      await waitFor(() =>
        expect(kritis()?.daten.features[0]?.geometry?.coordinates).toEqual([11, 52]),
      );
    } finally {
      lade.mockImplementation(original);
    }
  });

  it('fragt KRITIS im Aufwärm-Takt nach, solange der Bestand offline ist (LFH-83)', async () => {
    const lade = vi.mocked(ladeFachebene);
    const original = lade.getMockImplementation()!;
    let rufe = 0;
    lade.mockImplementation((quelle, bbox) => {
      if (quelle !== 'kritis') return original(quelle, bbox);
      rufe += 1;
      return Promise.resolve({
        quelle,
        status: 'offline',
        attribution: '© OpenStreetMap-Beitragende (ODbL)',
        stand: null,
        features: fx.fc([]),
      });
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = rendere();
      act(() => result.current.onFachebeneToggle('kritis', true));
      act(() => result.current.setViewportBbox('bbox1'));
      await waitFor(() => expect(result.current.fachebenenStatus.kritis).toBe('offline'));
      const nachErstemRuf = rufe;
      // Ohne Kartenbewegung muss der erste Bestand trotzdem erscheinen.
      await act(() => vi.advanceTimersByTimeAsync(FACHEBENEN.kritis.aufwaermPollMs! + 1_000));
      expect(rufe).toBeGreaterThan(nachErstemRuf);
    } finally {
      vi.useRealTimers();
      lade.mockImplementation(original);
    }
  });

  it('pollt KRITIS nicht, sobald ein Bestand da ist (LFH-83)', async () => {
    const lade = vi.mocked(ladeFachebene);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = rendere();
      act(() => result.current.onFachebeneToggle('kritis', true));
      act(() => result.current.setViewportBbox('bbox1'));
      await waitFor(() => expect(result.current.fachebenenStatus.kritis).toBe('ok'));
      const kritisRufe = () => lade.mock.calls.filter(([q]) => q === 'kritis').length;
      const vorher = kritisRufe();
      // Gegenstück zur Aufwärmphase: mit Bestand ist die Ebene bbox-getrieben.
      await act(() => vi.advanceTimersByTimeAsync(FACHEBENEN.kritis.aufwaermPollMs! * 3));
      expect(kritisRufe()).toBe(vorher);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hält die aktiveFachebenen-Referenz über ein No-op-Re-Render stabil (combine-Memoisierung)', async () => {
    const { result, rerender } = rendere();
    act(() => result.current.onFachebeneToggle('nina', true));
    // Erst wenn die Daten geladen sind (kein Pending mehr), ist die combine-Ausgabe stabil.
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'nina')?.daten.features,
      ).toHaveLength(1),
    );
    const vorher = result.current.aktiveFachebenen;
    rerender();
    // replaceEqualDeep → identische Referenz bei unveränderten Daten, sonst feuerte der
    // Fachebenen-Effekt der Kartenflaeche pro Frame.
    expect(result.current.aktiveFachebenen).toBe(vorher);
  });

  it('färbt und staffelt die Hochwasserpegel nach ihrer Meldeklasse (LFH-77)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('hochwasser', true));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'hochwasser')?.daten.features,
      ).toHaveLength(2),
    );
    const features = result.current.aktiveFachebenen.find((f) => f.def.key === 'hochwasser')!.daten
      .features;
    const [alarm, ruhig] = features;
    // Ohne Einfärbung zeichnete die Karte gleich große Punkte in der Ebenenfarbe — die Meldeklasse
    // wäre unsichtbar.
    expect(alarm.properties.radius).toBe(hochwasserRadius('gross'));
    expect(ruhig.properties.radius).toBe(hochwasserRadius('kein_hochwasser'));
    expect(alarm.properties.farbe).not.toBe(ruhig.properties.farbe);
    // Die Bestandsproperties überleben die Einfärbung (der Inspector liest `titel`).
    expect(alarm.properties.titel).toBe('Alarmpegel');
  });

  it('färbt und staffelt die ODL-Sonden nach ihrer Stufe, mit BfS-Attribution (LFH-78)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('odl', true));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'odl')?.daten.features,
      ).toHaveLength(4),
    );
    const [stark, normal, ohne, erhoeht] = result.current.aktiveFachebenen.find(
      (f) => f.def.key === 'odl',
    )!.daten.features;
    // Positionsweise Zuordnung in `combine`: gegen die konkrete Koordinate prüfen.
    expect(stark.geometry?.coordinates).toEqual([12.87, 50.79]);
    expect(stark.properties.radius).toBe(odlRadius('stark_erhoeht'));
    expect(erhoeht.properties.radius).toBe(odlRadius('erhoeht'));
    expect(normal.properties.radius).toBe(odlRadius('normal'));
    expect(ohne.properties.radius).toBe(odlRadius('keine_messung'));
    expect(stark.properties.farbe).not.toBe(normal.properties.farbe);
    expect(stark.properties.titel).toBe('Chemnitz');
    expect(result.current.fachebenenStatus.odl).toBe('ok');
    // Das Ergebnis ist ein Array ganzer Attributionstexte — `toContain` prüfte Gleichheit eines
    // Elements, deshalb über den verbundenen Text.
    expect(result.current.fachebenenAttribution.join(' | ')).toContain(
      'Bundesamt für Strahlenschutz (BfS)',
    );
  });

  it('nennt die BfS-Quelle nicht, solange die ODL-Ebene offline ist (LFH-78)', async () => {
    vi.mocked(ladeFachebene).mockImplementationOnce((quelle) =>
      Promise.resolve({
        quelle,
        status: 'offline',
        attribution: 'Bundesamt für Strahlenschutz (BfS), dl-de/by-2-0',
        stand: null,
        features: fx.fc([]),
      }),
    );
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('odl', true));
    await waitFor(() => expect(result.current.fachebenenStatus.odl).toBe('offline'));
    // Über den verbundenen Text: auf dem Array wäre `not.toContain('Strahlenschutz')` immer grün.
    expect(result.current.fachebenenAttribution.join(' | ')).not.toContain('Strahlenschutz');
  });

  it('lässt die übrigen Ebenen unangetastet — nur Hochwasser wird eingefärbt', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('nina', true));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'nina')?.daten.features,
      ).toHaveLength(1),
    );
    const nina = result.current.aktiveFachebenen.find((f) => f.def.key === 'nina')!.daten
      .features[0];
    expect(nina.properties.farbe).toBeUndefined();
    expect(nina.properties.radius).toBeUndefined();
  });

  it('aktiviert autobahn → eigene Daten und Pflicht-Attribution (LFH-80)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('autobahn', true));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'autobahn')?.daten.features,
      ).toHaveLength(3),
    );
    // Die Zuordnung Query→Ebene läuft in `combine` über Positionen; ein verschobener Index wäre
    // eine stille Verwechslung. Deshalb gegen die Koordinate prüfen, nicht bloß gegen die Anzahl.
    const ab = result.current.aktiveFachebenen.find((f) => f.def.key === 'autobahn');
    expect(ab?.daten.features[0].geometry?.coordinates).toEqual([6.86, 50.98]);
    expect(result.current.fachebenenStatus.autobahn).toBe('ok');
    // AK „Quellennennung korrekt".
    expect(result.current.fachebenenAttribution).toContain('Autobahn GmbH des Bundes');
  });

  it('färbt und staffelt die Luftmessstationen nach ihrer Indexstufe (LFH-79)', async () => {
    fx.lqStatus = 'ok';
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('luftqualitaet', true));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'luftqualitaet')?.daten.features,
      ).toHaveLength(4),
    );
    const [schlecht, sehrGut, gut] = result.current.aktiveFachebenen.find(
      (f) => f.def.key === 'luftqualitaet',
    )!.daten.features;
    // Koordinate statt Anzahl: die Zuordnung Query→Ebene läuft über Positionen.
    expect(schlecht.geometry?.coordinates).toEqual([13.06, 52.39]);
    expect(schlecht.properties.radius).toBe(luftqualitaetRadius('sehr_schlecht'));
    expect(schlecht.properties.farbe).not.toBe(sehrGut.properties.farbe);
    // Zwei Stufen, eine Rolle: gleiche Farbe, verschiedene Größe — der zweite Kanal.
    expect(sehrGut.properties.farbe).toBe(gut.properties.farbe);
    expect(sehrGut.properties.radius).not.toBe(gut.properties.radius);
    expect(schlecht.properties.titel).toBe('Station sehr_schlecht');
  });

  it('verschiebt mit der siebten Query keine Bestandsebene (LFH-79)', async () => {
    // `combine` greift positionsweise ab: stünde die neue Query nicht am Ende des Tupels, trügen
    // Autobahn oder KRITIS still die Daten einer Nachbarebene.
    fx.lqStatus = 'ok';
    const { result } = rendere();
    act(() => {
      result.current.onFachebeneToggle('luftqualitaet', true);
      result.current.onFachebeneToggle('autobahn', true);
      result.current.onFachebeneToggle('kritis', true);
      result.current.setViewportBbox('bbox1');
    });
    const daten = (k: string) =>
      result.current.aktiveFachebenen.find((f) => f.def.key === k)?.daten.features;
    await waitFor(() => {
      expect(daten('luftqualitaet')).toHaveLength(4);
      expect(daten('autobahn')).toHaveLength(3);
      expect(daten('kritis')).toHaveLength(1);
    });
    expect(daten('autobahn')![0].geometry?.coordinates).toEqual([6.86, 50.98]);
    expect(daten('kritis')![0].geometry?.coordinates).toEqual([10, 51]);
    expect(daten('luftqualitaet')![0].geometry?.coordinates).toEqual([13.06, 52.39]);
  });

  it('nennt das Umweltbundesamt, solange die Ebene nicht offline ist (LFH-79)', async () => {
    fx.lqStatus = 'ok';
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('luftqualitaet', true));
    await waitFor(() => expect(result.current.fachebenenStatus.luftqualitaet).toBe('ok'));
    expect(result.current.fachebenenAttribution).toContain('Umweltbundesamt');
  });

  it('blendet die Attribution einer offline gemeldeten Luftqualitätsebene aus (LFH-79)', async () => {
    fx.lqStatus = 'offline';
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('luftqualitaet', true));
    await waitFor(() => expect(result.current.fachebenenStatus.luftqualitaet).toBe('offline'));
    expect(result.current.fachebenenAttribution).not.toContain('Umweltbundesamt');
  });

  it('autobahn braucht keine bbox — sie lädt schon durch das Einschalten (LFH-80)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('autobahn', true));
    // Gegenstück zu KRITIS: geriete die Autobahn-Ebene in den bbox-Zweig, stünde hier 0 statt 3.
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'autobahn')?.daten.features,
      ).toHaveLength(3),
    );
    expect(result.current.aktiveFachebenen.find((f) => f.def.key === 'kritis')).toBeUndefined();
  });

  it('fällt nach einem gescheiterten Refetch auf den Aufwärm-Takt zurück (LFH-80)', async () => {
    const lade = vi.mocked(ladeFachebene);
    const original = lade.getMockImplementation()!;
    let rufe = 0;
    lade.mockImplementation((quelle, bbox) => {
      if (quelle !== 'autobahn') return original(quelle, bbox);
      rufe += 1;
      // Erster Lauf trägt, jeder weitere scheitert — der Fall „Backend kurz weg".
      return rufe === 1 ? original(quelle, bbox) : Promise.reject(new Error('Netz weg'));
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = rendere();
      act(() => result.current.onFachebeneToggle('autobahn', true));
      await waitFor(() => expect(result.current.fachebenenStatus.autobahn).toBe('ok'));

      // Nach dem Erfolg läuft der reguläre Takt; der Lauf danach scheitert.
      await act(() => vi.advanceTimersByTimeAsync(FACHEBENEN.autobahn.pollMs + 1_000));
      await waitFor(() => expect(result.current.fachebenenStatus.autobahn).toBe('offline'));
      const nachFehlschlag = rufe;

      // Die tragende Aussage: react-query hält nach einem gescheiterten Refetch die vorigen `data`.
      // Ohne `isError` in der Takt-Ableitung bliebe die Ebene auf dem regulären Takt (120 s) und
      // zeigte zwei Minuten nichts, obwohl das Backend längst wieder da wäre.
      await act(() => vi.advanceTimersByTimeAsync(FACHEBENEN.autobahn.aufwaermPollMs! + 1_000));
      expect(rufe).toBeGreaterThan(nachFehlschlag);
    } finally {
      vi.useRealTimers();
      lade.mockImplementation(original);
    }
  });

  it('reicht den Abrufzeitpunkt je sichtbarer Ebene durch (LFH-591)', async () => {
    const { result } = rendere();
    expect(result.current.fachebenenAbgerufen).toEqual({});
    act(() => result.current.onFachebeneToggle('autobahn', true));
    await waitFor(() =>
      expect(result.current.fachebenenAbgerufen.autobahn).toBe('2026-09-30T12:30:00Z'),
    );
    // Eine Antwort ohne Zeitpunkt trägt keinen.
    act(() => result.current.onFachebeneToggle('nina', true));
    await waitFor(() => expect(result.current.fachebenenStatus.nina).toBe('ok'));
    expect(result.current.fachebenenAbgerufen.nina).toBeUndefined();
    // Ausgeschaltet: keine Angabe mehr.
    act(() => result.current.onFachebeneToggle('autobahn', false));
    expect(result.current.fachebenenAbgerufen.autobahn).toBeUndefined();
  });

  it('behält den Abrufzeitpunkt nach einem gescheiterten Refetch, solange die Daten stehen (LFH-591)', async () => {
    const lade = vi.mocked(ladeFachebene);
    const original = lade.getMockImplementation()!;
    let rufe = 0;
    lade.mockImplementation((quelle, bbox) => {
      if (quelle !== 'autobahn') return original(quelle, bbox);
      rufe += 1;
      return rufe === 1 ? original(quelle, bbox) : Promise.reject(new Error('Netz weg'));
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = rendere();
      act(() => result.current.onFachebeneToggle('autobahn', true));
      await waitFor(() => expect(result.current.fachebenenStatus.autobahn).toBe('ok'));
      await act(() => vi.advanceTimersByTimeAsync(FACHEBENEN.autobahn.pollMs + 1_000));
      await waitFor(() => expect(result.current.fachebenenStatus.autobahn).toBe('offline'));
      // Die Karte zeichnet die gehaltenen Daten weiter — also bleibt auch ihr Alter sichtbar.
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'autobahn')?.daten.features,
      ).toHaveLength(3);
      expect(result.current.fachebenenAbgerufen.autobahn).toBe('2026-09-30T12:30:00Z');
    } finally {
      vi.useRealTimers();
      lade.mockImplementation(original);
    }
  });

  it('filtert abgelaufene DWD-Warnungen im Minutentakt und markiert angekündigte (LFH-662)', async () => {
    const lade = vi.mocked(ladeFachebene);
    const original = lade.getMockImplementation()!;
    const warnung = (EVENT: string, p: Record<string, string>) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [] },
      properties: { EVENT, ...p },
    });
    lade.mockImplementation((quelle, bbox) =>
      quelle !== 'dwd'
        ? original(quelle, bbox)
        : Promise.resolve({
            quelle,
            status: 'ok',
            attribution: 'Datenbasis: Deutscher Wetterdienst',
            stand: null,
            abgerufen: '2026-09-23T14:55:00Z',
            features: {
              type: 'FeatureCollection',
              features: [
                warnung('FROST', {
                  ONSET: '2026-09-23T12:00:00Z',
                  EXPIRES: '2026-09-23T15:02:00Z',
                }),
                warnung('STURM', {
                  ONSET: '2026-09-23T18:00:00Z',
                  EXPIRES: '2026-09-23T21:00:00Z',
                }),
              ],
            },
          }),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-09-23T15:01:30Z'));
    try {
      const { result } = rendere();
      act(() => result.current.onFachebeneToggle('dwd', true));
      const dwd = () => result.current.aktiveFachebenen.find((f) => f.def.key === 'dwd')?.daten;
      await waitFor(() => expect(dwd()?.features).toHaveLength(2));
      expect(dwd()!.features.map((f) => [f.properties.EVENT, f.properties.angekuendigt])).toEqual([
        ['FROST', undefined],
        ['STURM', true],
      ]);
      // Kein neuer Abruf, nur der Minutentakt: um 15:02 ist FROST abgelaufen, der nächste Poll
      // käme erst nach dem Sprung (Vorbedingung, sonst bewiese der Test den Takt nicht).
      const sprung = 40_000;
      expect(FACHEBENEN.dwd.pollMs).toBeGreaterThan(sprung);
      const rufe = lade.mock.calls.filter(([q]) => q === 'dwd').length;
      await act(() => vi.advanceTimersByTimeAsync(sprung));
      await waitFor(() =>
        expect(dwd()!.features.map((f) => f.properties.EVENT)).toEqual(['STURM']),
      );
      expect(lade.mock.calls.filter(([q]) => q === 'dwd').length).toBe(rufe);
    } finally {
      vi.useRealTimers();
      lade.mockImplementation(original);
    }
  });

  it('meldet für KRITIS in keiner Zoomstufe einen Zoom-Hinweis (LFH-83)', () => {
    // KRITIS fragt in jeder Zoomstufe den Extrakt-Bestand (gebündelt ab 5000 Objekten); die
    // `BBOX_MIN_ZOOM`-Schwelle gilt nur für Ebenen mit eigenem `minZoom`, KRITIS trägt keinen.
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('kritis', true));
    act(() => result.current.setKartenZoom(5));
    expect(result.current.zoomZuKlein.kritis).toBeFalsy();
    act(() => result.current.setKartenZoom(12));
    expect(result.current.zoomZuKlein.kritis).toBeFalsy();
  });

  it('meldet den Zoom-Hinweis auch für die Energieanlagen, KRITIS bleibt aus (LFH-81)', () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(9));
    expect(result.current.zoomZuKlein.energie).toBe(true);
    // Der Hinweis hängt an der sichtbaren Ebene, nicht an KRITIS.
    expect(result.current.zoomZuKlein.kritis).toBeFalsy();
    act(() => result.current.setKartenZoom(10));
    expect(result.current.zoomZuKlein.energie).toBe(false);
  });

  it('eine Ebene ohne bbox bekommt keinen Zoom-Hinweis', () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('autobahn', true));
    act(() => result.current.setKartenZoom(5));
    expect(result.current.zoomZuKlein.autobahn).toBeFalsy();
  });

  it('fragt die Energieanlagen mit der bbox ab und akkumuliert sie (LFH-81)', async () => {
    const lade = vi.mocked(ladeFachebene);
    lade.mockClear();
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    // Ohne bbox keine Abfrage — die Ebene ist bbox-abhängig wie KRITIS.
    expect(lade.mock.calls.filter(([q]) => q === 'energie')).toHaveLength(0);
    act(() => result.current.setViewportBbox('bbox1'));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(4),
    );
    expect(lade).toHaveBeenCalledWith('energie', 'bbox1');
    // Gegen die konkrete Koordinate, nicht bloß die Anzahl (Index-Verwechslung in `combine`).
    const energie = result.current.aktiveFachebenen.find((f) => f.def.key === 'energie');
    expect(energie?.daten.features[0].geometry?.coordinates).toEqual([7.05, 51.6]);
    expect(result.current.fachebenenStatus.energie).toBe('ok');
    expect(result.current.fachebenenAttribution).toContain('© OpenStreetMap-Beitragende (ODbL)');

    act(() => result.current.setViewportBbox('bbox2'));
    // Der neue Ausschnitt kommt dazu, der alte bleibt stehen — Energie akkumuliert, anders als
    // KRITIS.
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(5),
    );
    // KRITIS ist aus und wurde nie abgefragt — der Ausschnitt gehört nicht KRITIS allein.
    expect(lade.mock.calls.filter(([q]) => q === 'kritis')).toHaveLength(0);
  });

  it('teilt den Ausschnitt zwischen KRITIS und Energie, die Sammlungen bleiben getrennt', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('kritis', true));
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    act(() => result.current.setViewportBbox('bbox1'));
    await waitFor(() => {
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(4);
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'kritis')?.daten.features,
      ).toHaveLength(1);
    });
    const kritis = result.current.aktiveFachebenen.find((f) => f.def.key === 'kritis');
    expect(kritis?.daten.features[0].geometry?.coordinates).toEqual([10, 51]);
  });

  it('fragt die Energieanlagen unter dem Mindest-Zoom nicht ab, auch mit bbox (LFH-81)', async () => {
    // Die Karte meldet den Ausschnitt in jeder Zoomstufe (KRITIS braucht ihn dort). Energie fragt
    // Overpass live und braucht ihren eigenen Mindest-Zoom — das Gate sitzt im Hook.
    const lade = vi.mocked(ladeFachebene);
    lade.mockClear();
    const { result } = rendere();
    const energieRufe = () => lade.mock.calls.filter(([q]) => q === 'energie');
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(9));
    act(() => result.current.setViewportBbox('7.01,51.51,7.12,51.58'));
    // Ein Zyklus Zeit, damit eine fälschlich aktivierte Query hier auch wirklich feuerte.
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(energieRufe()).toHaveLength(0);
    expect(result.current.zoomZuKlein.energie).toBe(true);
    // Gegenaussage: ab Zoom 10 geht dieselbe (einzige, geteilte) bbox unverändert raus.
    act(() => result.current.setKartenZoom(10));
    await waitFor(() => expect(energieRufe()).toHaveLength(1));
    expect(energieRufe()[0][1]).toBe('7.01,51.51,7.12,51.58');
  });

  it('fragt Energie auf breitem Schirm ab Zoom 10 ab, bremst aber einen zu großen Ausschnitt (LFH-81)', async () => {
    // Bei Zoom 10 ist ein Grad rund 1456 px breit — ab etwa 1920 px Bildschirm war der Ausschnitt
    // größer als eine 1°-Grenze, und die Ebene stand leer auf „offline".
    const lade = vi.mocked(ladeFachebene);
    lade.mockClear();
    const { result } = rendere();
    const energieRufe = () => lade.mock.calls.filter(([q]) => q === 'energie');
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    // 3,6° breit: über der Grenze → keine Abfrage, dafür der Hinweis.
    act(() => result.current.setViewportBbox('5.0,50.0,8.6,51.0'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(energieRufe()).toHaveLength(0);
    expect(result.current.zoomZuKlein.energie).toBe(true);
    // 1,6° breit (1920-px-Schirm bei Zoom 10): geht raus, kein Hinweis.
    act(() => result.current.setViewportBbox('6.2,51.2,7.8,51.8'));
    await waitFor(() => expect(energieRufe()).toHaveLength(1));
    expect(result.current.zoomZuKlein.energie).toBe(false);
  });

  it('ein Ausschnitt ohne gemeldeten Zoom schaltet die Energie-Abfrage nicht frei', async () => {
    const lade = vi.mocked(ladeFachebene);
    lade.mockClear();
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setViewportBbox('bbox1'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(lade.mock.calls.filter(([q]) => q === 'energie')).toHaveLength(0);
  });

  it('hält die aktiveFachebenen-Referenz auch mit aktiver Energie-Ebene stabil', async () => {
    const { result, rerender } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    act(() => result.current.setViewportBbox('bbox1'));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(4),
    );
    const vorher = result.current.aktiveFachebenen;
    rerender();
    expect(result.current.aktiveFachebenen).toBe(vorher);
  });
  it('behält die MaStR-Nennung nach dem Pannen in reines OSM-Gebiet (LFH-81)', async () => {
    const MASTR = 'Marktstammdatenregister, Bundesnetzagentur – dl-de/by-2-0';
    const OSM = '© OpenStreetMap-Beitragende (ODbL)';
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    act(() => result.current.setViewportBbox('bbox-mastr'));
    await waitFor(() => expect(result.current.fachebenenAttribution.join(' · ')).toContain(MASTR));

    // Die letzte Antwort nennt nur OSM — gezeichnet werden aber weiter die gesammelten
    // MaStR-Punkte, und die tragen die Lizenzpflicht mit.
    act(() => result.current.setViewportBbox('bbox-osm'));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(2),
    );
    const zeile = result.current.fachebenenAttribution.join(' · ');
    expect(zeile).toContain(MASTR);
    expect(zeile).toContain(OSM);
  });

  it('nennt MaStR nicht, solange kein MaStR-Punkt gesammelt ist (LFH-81)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('energie', true));
    act(() => result.current.setKartenZoom(10));
    act(() => result.current.setViewportBbox('bbox-osm'));
    await waitFor(() =>
      expect(
        result.current.aktiveFachebenen.find((f) => f.def.key === 'energie')?.daten.features,
      ).toHaveLength(1),
    );
    const zeile = result.current.fachebenenAttribution.join(' · ');
    expect(zeile).toContain('© OpenStreetMap-Beitragende (ODbL)');
    expect(zeile).not.toContain('Marktstammdatenregister');
  });

  it('die KRITIS-Nennung bleibt die der Antwort (LFH-81)', async () => {
    const { result } = rendere();
    act(() => result.current.onFachebeneToggle('kritis', true));
    act(() => result.current.setViewportBbox('bbox1'));
    await waitFor(() => expect(result.current.fachebenenAttribution).toEqual(['© KRITIS']));
  });
});

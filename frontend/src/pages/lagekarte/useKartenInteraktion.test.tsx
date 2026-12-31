import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { neuerQueryClient } from '../../test/utils';
import type { FreiesZeichen, FreiesZeichenUpdate, LageZone } from '../../api/types';
import type { GeoJsonGeometry, GeoJsonPolygon } from './geo';
import type { KarteMarker } from './marker';
import { useKartenInteraktion } from './useKartenInteraktion';
import { einsatzKeys } from '../../api/queryKeys';
import { leseZuletztVerwendet } from './zuletztVerwendet';
import { stempelName, stempelQuittung } from './stempelName';
import { useKartenFehler } from './useKartenFehler';
import { ApiError } from '../../api/client';

/** Ein freies Zeichen, wie der Picker es meldet: die Stelle als Zeichenbeschreibung (LFH-836). */
const STELLE = '{"v":1,"spec":{"kind":"circle-12"}}';

// API-Client der freien Zeichen mocken; hier nur die Aufrufe prüfen.
const freieZeichenApi = vi.hoisted(() => ({
  legeFreiesZeichenAn: vi.fn(() => Promise.resolve({ id: 42 })),
  aktualisiereFreiesZeichen: vi.fn(() => Promise.resolve({ id: 42 })),
  loescheFreiesZeichen: vi.fn(() => Promise.resolve()),
  verschiebeFreiesZeichen: vi.fn(() => Promise.resolve({ id: 42 })),
  listeFreieZeichen: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/freieZeichen', () => freieZeichenApi);

// Zonen-API mocken. Die Factory muss jeden vom Hook importierten Export tragen, sonst scheitert die
// Modul-Initialisierung der ganzen Datei.
const lagezonenApi = vi.hoisted(() => ({
  legeZoneAn: vi.fn(() => Promise.resolve({ id: 5 })),
  aktualisiereZone: vi.fn(() => Promise.resolve({ id: 5 })),
  loescheZone: vi.fn(() => Promise.resolve()),
  listeZonen: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/lagezonen', () => lagezonenApi);

const einsatzUhsApi = vi.hoisted(() => ({
  aktualisiereUhs: vi.fn(() => Promise.resolve({ id: 2 })),
  listeUhs: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/einsatzUhs', () => einsatzUhsApi);

// Einsatzort verorten: der Kopf geht als Teil-PATCH hinaus.
const einsaetzeApi = vi.hoisted(() => ({
  patcheEinsatz: vi.fn(() => Promise.resolve({ id: 1 })),
  ladeEinsatz: vi.fn(() => Promise.resolve({ id: 1 })),
}));
vi.mock('../../api/einsaetze', () => einsaetzeApi);

// Betroffene verorten: der Platzier-Auftrag `person` schreibt die Fundort-Koordinate, als ein Feld
// der Personendaten mit Altwert (LLH-2745).
const einsatzPersonApi = vi.hoisted(() => ({
  savePersonFeld: vi.fn(() => Promise.resolve({ id: 10 })),
}));
vi.mock('../../api/einsatzPerson', () => einsatzPersonApi);

// Betreuungsstelle verorten: der Platzier-Auftrag `betreuungsstelle` PATCHt die Stelle.
const betreuungApi = vi.hoisted(() => ({
  aendereStelle: vi.fn(() => Promise.resolve({ id: 4 })),
  ladeBetreuung: vi.fn(() => Promise.resolve({ stellen: [] })),
}));
vi.mock('../../api/betreuung', () => betreuungApi);

// Bereitstellungsraum verorten (LLH-1107): der Platzier-Auftrag PATCHt den Raum.
const brApi = vi.hoisted(() => ({
  aktualisiereBr: vi.fn(() => Promise.resolve({ id: 11 })),
}));
vi.mock('../../api/einsatzBereitstellungsraum', () => brApi);

// Tier verorten (LLH-1123): der Platzier-Auftrag PATCHt nur das Fundort-Paar.
const tierApi = vi.hoisted(() => ({
  aktualisiereTier: vi.fn(() => Promise.resolve({ id: 12 })),
}));
vi.mock('../../api/einsatzTier', () => tierApi);

// Die übrigen Zweige von `loescheVerortung`: je Objektart eine eigene API.
const einsatzSchadenApi = vi.hoisted(() => ({
  aktualisiereSchaden: vi.fn(() => Promise.resolve({ id: 3 })),
}));
vi.mock('../../api/einsatzSchaden', () => einsatzSchadenApi);
const einheitenApi = vi.hoisted(() => ({
  verorteEinheit: vi.fn(() => Promise.resolve({ id: 5 })),
  listeEinheiten: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/einheiten', () => einheitenApi);
const einsatzFahrzeugeApi = vi.hoisted(() => ({
  verorteFahrzeug: vi.fn(() => Promise.resolve({ id: 6 })),
  listeEinsatzFahrzeuge: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/einsatzFahrzeuge', () => einsatzFahrzeugeApi);
const einsatzPersonalApi = vi.hoisted(() => ({
  verortePerson: vi.fn(() => Promise.resolve({ id: 7 })),
  listeFuehrungskraefte: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/einsatzPersonal', () => einsatzPersonalApi);
const einsatzabschnitteApi = vi.hoisted(() => ({
  zeichneAbschnitt: vi.fn(() => Promise.resolve({ id: 8 })),
  listeAbschnitte: vi.fn(() => Promise.resolve([] as unknown[])),
}));
vi.mock('../../api/einsatzabschnitte', () => einsatzabschnitteApi);

function wrapper() {
  const client = neuerQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function rendere(fehler: (e: unknown) => void = vi.fn(), erfolg: (text: string) => void = vi.fn()) {
  return renderHook(
    () =>
      useKartenInteraktion({
        einsatzId: 1,
        darfSchreiben: true,
        waehlbarRef: { current: [] },
        // Jede Handlung meldet an dieselbe Sonde; Schlüssel prüft der Test mit `useKartenFehler`.
        beginneHandlung: () => fehler,
        verwirfHandlung: vi.fn(),
        erfolg,
      }),
    { wrapper: wrapper() },
  );
}

type HookResult = ReturnType<typeof rendere>['result'];

const POLYGON: GeoJsonGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};

// Jeder wechselseitig exklusive Interaktionsmodus samt Start-Sequenz. Während eines Modus darf ein
// Karten-Klick kein Auswahl-Panel öffnen (sonst Doppel-Panel neben der ZeichnenSteuerung).
// `familie` ist die Modus-Identität: zone-zeichnen und zone-bestaetigung sind zwei Phasen desselben
// Modus und dürfen koexistieren; zwei verschiedene Familien gleichzeitig sind ein Defekt.
const MODI: { name: string; familie: string; betreten: (r: HookResult) => void }[] = [
  {
    name: 'platzieren',
    familie: 'platzieren',
    betreten: (r) => act(() => r.current.onPlatzierenStart({ typ: 'uhs', id: 2 })),
  },
  {
    name: 'bild-platzieren',
    familie: 'bild',
    betreten: (r) => act(() => r.current.onBildPlatzieren(7)),
  },
  {
    name: 'abschnitt-zeichnen',
    familie: 'abschnitt',
    betreten: (r) => act(() => r.current.onAbschnittZeichnenStart(3)),
  },
  {
    name: 'zone-zeichnen',
    familie: 'zone',
    betreten: (r) =>
      act(() => r.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' })),
  },
  {
    name: 'zone-bestaetigung',
    familie: 'zone',
    betreten: (r) => {
      act(() => r.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
      act(() => r.current.onZoneGezeichnet(POLYGON));
    },
  },
  // Das Platzieren eines freien Zeichens ist exklusiv und muss das Selektions-Gate auslösen.
  {
    name: 'zeichen-platzieren',
    familie: 'zeichen',
    betreten: (r) => act(() => r.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE })),
  },
  // Messen zeichnet auf der Karte und ist damit exklusiv.
  {
    name: 'messen',
    familie: 'messen',
    betreten: (r) => act(() => r.current.onMessenStart('strecke')),
  },
];

/** Welche Modus-Familien sind gerade scharf? Mehr als eine = verletzte Exklusivität. */
function aktiveFamilien(r: HookResult): string[] {
  const f = new Set<string>();
  if (r.current.platzierungZiel != null) f.add('platzieren');
  if (r.current.bildPlatzierenId != null) f.add('bild');
  if (r.current.zeichneAbschnittId != null) f.add('abschnitt');
  if (r.current.zoneEntwurf != null || r.current.zoneBestaetigung != null) f.add('zone');
  if (r.current.zeichenPlatzieren != null) f.add('zeichen');
  if (r.current.messForm != null) f.add('messen');
  return [...f].sort();
}

// Das Kreuzprodukt prüft die Exklusivität der Modi erschöpfend statt stichprobenartig.
describe('useKartenInteraktion — Exklusivität der Interaktionsmodi (LFH-243)', () => {
  for (const zuerst of MODI) {
    for (const dann of MODI) {
      if (zuerst.familie === dann.familie) continue; // gleiche Familie: kein Wechsel
      it(`${zuerst.name} → ${dann.name}: nur ${dann.familie} bleibt scharf`, () => {
        const { result } = rendere();
        zuerst.betreten(result);
        expect(aktiveFamilien(result)).toEqual([zuerst.familie]);

        dann.betreten(result);
        expect(aktiveFamilien(result)).toEqual([dann.familie]);
      });
    }
  }

  // onEinsatzortPlatzieren ist ein eigener Start-Handler der Familie `platzieren`, den das
  // Kreuzprodukt überspringt.
  for (const zuerst of MODI.filter((m) => m.familie !== 'platzieren')) {
    it(`${zuerst.name} → einsatzort-platzieren: nur platzieren bleibt scharf`, () => {
      const { result } = rendere();
      zuerst.betreten(result);
      act(() => result.current.onEinsatzortPlatzieren());
      expect(aktiveFamilien(result)).toEqual(['platzieren']);
    });
  }

  // Phasen-Invariante der zone-Familie: der sichtbare Entwurf bleibt stehen, solange die
  // Bestätigung offen ist.
  it('onZoneGezeichnet öffnet die Bestätigung, OHNE den Entwurf zu verlieren', () => {
    const { result } = rendere();
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    expect(result.current.zoneEntwurf).not.toBeNull();
    expect(result.current.zoneBestaetigung).not.toBeNull();
  });
});

// Die drei Auswahl-States (`auswahl`, `zoneAuswahl`, `fachebeneAuswahl`) sind wechselseitig
// exklusiv: LagekartePage rendert jeden Inspektor unabhängig, zwei gleichzeitig wären zwei Panels.
const SELEKTIONEN: {
  name: string;
  feld: 'auswahl' | 'zoneAuswahl' | 'fachebeneAuswahl';
  waehlen: (r: HookResult) => void;
}[] = [
  {
    name: 'marker',
    feld: 'auswahl',
    waehlen: (r) => act(() => r.current.onMarkerWaehlen('uhs-1')),
  },
  { name: 'abschnitt', feld: 'auswahl', waehlen: (r) => act(() => r.current.onFlaecheKlick(3)) },
  { name: 'zone', feld: 'zoneAuswahl', waehlen: (r) => act(() => r.current.onZoneKlick(5)) },
  {
    name: 'fachebene',
    feld: 'fachebeneAuswahl',
    waehlen: (r) => act(() => r.current.onFachebeneKlick({ a: 1 }, 'nina')),
  },
];

function aktiveSelektionen(r: HookResult): string[] {
  const f: string[] = [];
  if (r.current.auswahl != null) f.push('auswahl');
  if (r.current.zoneAuswahl != null) f.push('zoneAuswahl');
  if (r.current.fachebeneAuswahl != null) f.push('fachebeneAuswahl');
  return f.sort();
}

describe('useKartenInteraktion — Exklusivität der Auswahl-Panels (LFH-243)', () => {
  for (const zuerst of SELEKTIONEN) {
    for (const dann of SELEKTIONEN) {
      if (zuerst.feld === dann.feld) continue;
      it(`${zuerst.name} → ${dann.name}: nur ${dann.feld} bleibt gesetzt`, () => {
        const { result } = rendere();
        zuerst.waehlen(result);
        expect(aktiveSelektionen(result)).toEqual([zuerst.feld]);

        dann.waehlen(result);
        expect(aktiveSelektionen(result)).toEqual([dann.feld]);
      });
    }
  }
});

describe('useKartenInteraktion — Verorten', () => {
  it('sendet bei zwei Klicks im selben Renderfenster nur eine Positionsänderung', async () => {
    let freigeben: (() => void) | undefined;
    einsatzUhsApi.aktualisiereUhs.mockReset();
    einsatzUhsApi.aktualisiereUhs.mockImplementation(
      () =>
        new Promise((resolve) => {
          freigeben = () => resolve({ id: 2 });
        }),
    );
    const { result } = rendere();

    act(() => result.current.onPlatzierenStart({ typ: 'uhs', id: 2 }));
    act(() => {
      result.current.onKarteKlick({ lng: 8.6, lat: 50.1 });
      result.current.onKarteKlick({ lng: 8.7, lat: 50.2 });
    });

    await waitFor(() => expect(einsatzUhsApi.aktualisiereUhs).toHaveBeenCalledTimes(1));
    expect(einsatzUhsApi.aktualisiereUhs).toHaveBeenCalledWith(1, 2, { lat: 50.1, lon: 8.6 });
    await act(async () => {
      freigeben?.();
    });
    einsatzUhsApi.aktualisiereUhs.mockReset();
    einsatzUhsApi.aktualisiereUhs.mockImplementation(() => Promise.resolve({ id: 2 }));
  });
});

describe('useKartenInteraktion — Einsatzort verorten (LFH-1006)', () => {
  it('PATCHt NUR das Koordinatenpaar, damit fremd geänderte Kopfzeilen erhalten bleiben', async () => {
    einsaetzeApi.patcheEinsatz.mockClear();
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);

    act(() => result.current.onEinsatzortPlatzieren());
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));

    await waitFor(() => expect(einsaetzeApi.patcheEinsatz).toHaveBeenCalledTimes(1));
    // Genau die zwei Schlüssel: jede weitere Zeile aus dem Cache (Leitstellen-Nr., Stichwort …)
    // überschriebe die Änderung einer anderen Person mit dem alten Stand.
    // Ohne Kopf im Cache kein Altwert (LLH-1945): geschrieben wird ohne Vergleich.
    expect(einsaetzeApi.patcheEinsatz).toHaveBeenCalledWith(
      1,
      { einsatzort_lat: 50.1, einsatzort_lon: 8.6 },
      undefined,
    );
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    // Ein Start aus der Leiste ist kein Auftrag von außen: keine Rückmeldung am Ort (LLH-1125).
    expect(result.current.verortetZiel).toBeNull();
    expect(result.current.platzierungZiel).toBeNull();
  });
});

describe('useKartenInteraktion — Betroffene verorten (LFH-613)', () => {
  it('Platzier-Auftrag person: Klick PATCHt NUR die Fundort-Koordinate und invalidiert die Personen', async () => {
    einsatzPersonApi.savePersonFeld.mockClear();
    const client = neuerQueryClient();
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const erfolg = vi.fn();
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );

    act(() => result.current.onPlatzierenStart({ typ: 'person', id: 10 }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));

    await waitFor(() => expect(einsatzPersonApi.savePersonFeld).toHaveBeenCalledTimes(1));
    // Genau das Feld Koordinate; ohne Stand im Cache ohne Altwert.
    expect(einsatzPersonApi.savePersonFeld).toHaveBeenCalledWith(
      1,
      10,
      'koordinate',
      { lat: 50.1, lon: 8.6 },
      undefined,
    );
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
    // Literale statt Factory, sonst prüfte der Test die Factory gegen sich selbst.
    expect(keys).toContainEqual(['einsatz-personen', 1]);
    expect(keys).toContainEqual(['einsatz-person', 1, 10]);
    expect(result.current.platzierungZiel).toBeNull();
  });
});

describe('useKartenInteraktion — Verortungsauftrag von außen (LLH-1125)', () => {
  it('ein Start aus der Leiste bleibt beim Toast und beendet den Modus wie bisher (LFH-765)', async () => {
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);
    act(() => result.current.onPlatzierenStart({ typ: 'schaden', id: 3 }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    expect(result.current.verortetZiel).toBeNull();
    expect(result.current.platzierungZiel).toBeNull();
    expect(result.current.auswahl).toBeNull();
    expect(result.current.flyToZiel).toBeNull();
  });

  it('der Start eines äußeren Auftrags setzt den Typ der Ebene, ein Start aus der Leiste nicht', () => {
    const { result } = rendere();
    act(() => result.current.onPlatzierenStart({ typ: 'schaden', id: 3 }));
    expect(result.current.verortungsTyp).toBeNull();
    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: true }));
    expect(result.current.verortungsTyp).toBe('person');
    expect(result.current.platzierungZiel).toEqual({ typ: 'person', id: 10 });
    expect(result.current.exklusiverModusAktiv).toBe(true);
  });

  it('Erfolg setzt „verortet“ mit Herkunft, wählt den Marker und fliegt hin — kein Toast', async () => {
    einsatzPersonApi.savePersonFeld.mockClear();
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);
    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: true }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));

    await waitFor(() =>
      expect(result.current.verortetZiel).toEqual({ typ: 'person', id: 10, zurueck: true }),
    );
    expect(erfolg).not.toHaveBeenCalled();
    expect(result.current.platzierungZiel).toBeNull();
    // Hervorgehoben über die vorhandene Auswahl; die Karte bleibt bedienbar.
    expect(result.current.auswahl).toBe('person-10');
    expect(result.current.flyToZiel).toEqual({ lng: 8.6, lat: 50.1 });
    expect(result.current.exklusiverModusAktiv).toBe(false);
    // Der Vorrang der Ebene bleibt nach dem Verorten stehen.
    expect(result.current.verortungsTyp).toBe('person');
  });

  it('Schaden: das Detail ist danach frisch, damit „Zurück zu S-…“ die Koordinate zeigt', async () => {
    einsatzSchadenApi.aktualisiereSchaden.mockClear();
    const client = neuerQueryClient();
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    act(() => result.current.onVerortungsauftragStart({ typ: 'schaden', id: 3, zurueck: true }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.verortetZiel?.typ).toBe('schaden'));
    const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(['einsatz-schaden', 1, 3]);
  });

  it('ohne Herkunft trägt die Rückmeldung keinen Rückweg', async () => {
    const { result } = rendere();
    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: false }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() =>
      expect(result.current.verortetZiel).toEqual({ typ: 'person', id: 10, zurueck: false }),
    );
  });

  it('„Auf der Karte bleiben“ räumt nur die Rückmeldung, der Vorrang der Ebene bleibt', async () => {
    const { result } = rendere();
    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: true }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.verortetZiel).not.toBeNull());

    act(() => result.current.onVerortetSchliessen());
    expect(result.current.verortetZiel).toBeNull();
    expect(result.current.verortungsTyp).toBe('person');
    expect(result.current.auswahl).toBe('person-10');
  });

  it('neu verorten läuft wie beim ersten Mal, ein anderer Modus verdrängt die Rückmeldung', async () => {
    const { result } = rendere();
    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: true }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.verortetZiel).not.toBeNull());

    act(() => result.current.onVerortungsauftragStart({ typ: 'person', id: 10, zurueck: true }));
    expect(result.current.verortetZiel).toBeNull();
    expect(result.current.platzierungZiel).toEqual({ typ: 'person', id: 10 });
    act(() => result.current.onKarteKlick({ lng: 8.7, lat: 50.2 }));
    await waitFor(() =>
      expect(result.current.verortetZiel).toEqual({ typ: 'person', id: 10, zurueck: true }),
    );
    expect(result.current.flyToZiel).toEqual({ lng: 8.7, lat: 50.2 });

    act(() => result.current.onMessenStart('strecke'));
    expect(result.current.verortetZiel).toBeNull();
  });
});

describe('useKartenInteraktion — Betroffene: Verortung löschen (LFH-648)', () => {
  it('leert NUR die Fundort-Koordinate und invalidiert Liste und Person', async () => {
    einsatzPersonApi.savePersonFeld.mockClear();
    const client = neuerQueryClient();
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );

    act(() =>
      result.current.loescheVerortung({
        schluessel: 'person-10',
        typ: 'person',
        id: 10,
        lat: 50.1,
        lon: 8.6,
        label: 'R-010 · SK II',
        farbe: '#000',
      }),
    );

    await waitFor(() => expect(einsatzPersonApi.savePersonFeld).toHaveBeenCalledTimes(1));
    // Genau das Feld Koordinate, geleert; ohne Stand im Cache ohne Altwert.
    expect(einsatzPersonApi.savePersonFeld).toHaveBeenCalledWith(
      1,
      10,
      'koordinate',
      null,
      undefined,
    );
    await waitFor(() => {
      const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
      expect(keys).toContainEqual(['einsatz-personen', 1]);
      expect(keys).toContainEqual(['einsatz-person', 1, 10]);
    });
  });
});

describe('useKartenInteraktion — Selektions-Gate während exklusiver Modi (LFH-208)', () => {
  describe('Baseline: ohne aktiven Modus selektiert der Klick normal', () => {
    it('onZoneKlick setzt zoneAuswahl', () => {
      const { result } = rendere();
      act(() => result.current.onZoneKlick(5));
      expect(result.current.zoneAuswahl).toBe(5);
    });
    it('onFachebeneKlick reicht die (un-geclippte) Geometrie an fachebeneAuswahl durch (LFH-146)', () => {
      const { result } = rendere();
      const geom = {
        type: 'Polygon',
        coordinates: [
          [
            [8, 50],
            [8.1, 50],
            [8.1, 50.1],
            [8, 50],
          ],
        ],
      };
      act(() => result.current.onFachebeneKlick({ a: 1 }, 'nina', geom));
      expect(result.current.fachebeneAuswahl?.geometrie).toBe(geom);
    });
    it('onFlaecheKlick setzt auswahl auf abschnitt-<id>', () => {
      const { result } = rendere();
      act(() => result.current.onFlaecheKlick(3));
      expect(result.current.auswahl).toBe('abschnitt-3');
    });
    it('onFachebeneKlick setzt fachebeneAuswahl', () => {
      const { result } = rendere();
      act(() => result.current.onFachebeneKlick({ a: 1 }, 'nina'));
      expect(result.current.fachebeneAuswahl).not.toBeNull();
    });
  });

  it('exklusiverModusAktiv ist ohne aktiven Modus false', () => {
    const { result } = rendere();
    expect(result.current.exklusiverModusAktiv).toBe(false);
  });

  describe.each(MODI)('Modus „$name"', ({ betreten }) => {
    it('setzt exklusiverModusAktiv=true', () => {
      const { result } = rendere();
      betreten(result);
      expect(result.current.exklusiverModusAktiv).toBe(true);
    });
    it('onZoneKlick öffnet kein Zonen-Panel (No-op)', () => {
      const { result } = rendere();
      betreten(result);
      act(() => result.current.onZoneKlick(5));
      expect(result.current.zoneAuswahl).toBeNull();
    });
    it('onFlaecheKlick öffnet kein Abschnitt-Panel (No-op)', () => {
      const { result } = rendere();
      betreten(result);
      act(() => result.current.onFlaecheKlick(3));
      expect(result.current.auswahl).toBeNull();
    });
    it('onFachebeneKlick öffnet kein Fachebenen-Panel (No-op)', () => {
      const { result } = rendere();
      betreten(result);
      act(() => result.current.onFachebeneKlick({ a: 1 }, 'nina'));
      expect(result.current.fachebeneAuswahl).toBeNull();
    });
  });
});

describe('useKartenInteraktion — freies Zeichen platzieren (LFH-170)', () => {
  it('onZeichenPlatzierenStart setzt zeichenPlatzieren und resettet andere Modi', () => {
    const { result } = rendere();
    act(() => result.current.onPlatzierenStart({ typ: 'uhs', id: 2 }));
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    expect(result.current.zeichenPlatzieren).toEqual({ zeichen_spec: STELLE });
    expect(result.current.platzierungZiel).toBeNull();
  });

  it('ein anderer Start-Modus resettet zeichenPlatzieren (Mutual-Exclusion, LFH-145)', () => {
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    expect(result.current.zeichenPlatzieren).toBeNull();
  });

  // Jeder weitere exklusive Start-Handler räumt einen offenen zeichenPlatzieren-Modus
  // (onZoneZeichnenStart ist oben geprüft).
  const RAEUMT_ZEICHEN_PLATZIEREN: { name: string; start: (r: HookResult) => void }[] = [
    {
      name: 'onAbschnittZeichnenStart',
      start: (r) => act(() => r.current.onAbschnittZeichnenStart(3)),
    },
    { name: 'onEinsatzortPlatzieren', start: (r) => act(() => r.current.onEinsatzortPlatzieren()) },
    { name: 'onBildPlatzieren', start: (r) => act(() => r.current.onBildPlatzieren(7)) },
  ];
  describe.each(RAEUMT_ZEICHEN_PLATZIEREN)('$name räumt zeichenPlatzieren', ({ start }) => {
    it('setzt einen offenen zeichenPlatzieren-Modus auf null', () => {
      const { result } = rendere();
      act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
      expect(result.current.zeichenPlatzieren).toEqual({ zeichen_spec: STELLE });
      start(result);
      expect(result.current.zeichenPlatzieren).toBeNull();
    });
  });

  it('onZeichenPlatzierenStart räumt eine offene zoneBestaetigung (Mutual-Exclusion)', () => {
    const { result } = rendere();
    // zoneBestaetigung aufbauen: Zone-Zeichnen starten, Geometrie abschließen (vgl. MODI
    // „zone-bestaetigung").
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    expect(result.current.zoneBestaetigung).not.toBeNull();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    expect(result.current.zoneBestaetigung).toBeNull();
  });

  it('onKarteKlick bei aktivem zeichenPlatzieren legt ein freies Zeichen an (POST mit Klick-Koordinate)', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE, label: 'X' }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() =>
      expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledWith(1, {
        lat: 50.1,
        lon: 8.6,
        zeichen_spec: STELLE,
        label: 'X',
        // Ohne aktive Ansicht wird auf „alle Ansichten" (null) gestempelt.
        ansicht_id: null,
      }),
    );
    // Der Platzier-Modus überlebt den POST (Serie ist Vorgabe); der Zähler zeigt, dass onSuccess
    // gelaufen ist.
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(1));
    expect(result.current.zeichenPlatzieren).toEqual({ zeichen_spec: STELLE, label: 'X' });
    // Ohne Rückgängig-Quittung meldet `erfolg`, mit dem Namen des Zeichens (LLH-2575).
    expect(erfolg).toHaveBeenCalledWith(expect.stringMatching(/ gesetzt$/));
  });

  // „Zuletzt verwendet" zählt nur, was wirklich angelegt wurde — als Paar, sonst wäre ein Merken
  // beim Start ebenso grün.
  it('merkt das Zeichen nach erfolgreichem Anlegen unter „zuletzt verwendet"', async () => {
    localStorage.clear();
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE, label: 'X' }));
    expect(leseZuletztVerwendet()).toEqual([]);
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(1));
    expect(leseZuletztVerwendet()).toEqual([STELLE]);
  });

  it('merkt das gesendete Zeichen auch, wenn der Modus vor der Antwort beendet wurde', async () => {
    // Gemerkt wird, was gesendet wurde, nicht, was beim Eintreffen der Antwort im Platzier-Modus
    // steht.
    localStorage.clear();
    let aufloesen: (v: { id: number }) => void = () => {};
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(
      () =>
        new Promise((r) => {
          aufloesen = r;
        }),
    );
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(1));
    act(() => result.current.onZeichenPlatzierenFertig());
    expect(result.current.zeichenPlatzieren).toBeNull();
    await act(async () => aufloesen({ id: 7 }));
    await waitFor(() => expect(leseZuletztVerwendet()).toEqual([STELLE]));
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.resolve({ id: 42 }));
  });

  it('merkt nichts, wenn das Anlegen scheitert', async () => {
    localStorage.clear();
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.reject(new Error('500')));
    const fehler = vi.fn();
    const { result } = rendere(fehler);
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(fehler).toHaveBeenCalled());
    expect(leseZuletztVerwendet()).toEqual([]);
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.resolve({ id: 42 }));
  });

  it('quittiert Zonenänderung und -löschung erst nach erfolgreicher API-Antwort', async () => {
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);

    await act(async () => {
      await result.current.zoneAendern(5, { label: 'Nord' });
    });
    expect(lagezonenApi.aktualisiereZone).toHaveBeenCalledWith(1, 5, { label: 'Nord' });
    expect(erfolg).toHaveBeenCalledWith('Zone gespeichert');

    await act(async () => {
      await result.current.zoneLoeschen(5);
    });
    expect(lagezonenApi.loescheZone).toHaveBeenCalledWith(1, 5);
    expect(erfolg).toHaveBeenCalledWith('Zone aufgehoben');
  });

  it('Doppelklick (dieselbe Stelle) legt nur EIN freies Zeichen an, kein Duplikat', async () => {
    // Mutation pending halten: auch dann bleibt der zweite Klick derselben Stelle ohne POST.
    // legeFreiesZeichenAn ist nicht idempotent, ein zweiter Aufruf legte ein Duplikat an.
    let aufloesen: (v: { id: number }) => void = () => {};
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(
      () =>
        new Promise((r) => {
          aufloesen = r;
        }),
    );
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(1));
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await new Promise((r) => setTimeout(r, 15));
    expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(1);
    // Ein Tipp an einer anderen Stelle setzt dagegen sofort, auch während der POST läuft
    // (Stempel, LLH-2575: schnelles Tippen ist der Normalfall, kein Tipp geht still verloren).
    act(() => result.current.onKarteKlick({ lng: 8.7, lat: 50.2 }));
    await waitFor(() => expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(2));
    aufloesen({ id: 1 });
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.resolve({ id: 42 }));
  });

  it('zeichenAendern(id, spec) ruft aktualisiereFreiesZeichen(einsatzId, id, spec)', async () => {
    freieZeichenApi.aktualisiereFreiesZeichen.mockClear();
    const { result } = rendere();
    const spec: FreiesZeichenUpdate = { zeichen_spec: STELLE, label: 'Neu' };
    act(() => {
      result.current.zeichenAendern(42, spec);
    });
    await waitFor(() =>
      expect(freieZeichenApi.aktualisiereFreiesZeichen).toHaveBeenCalledWith(1, 42, spec),
    );
  });

  it('zeichenLoeschen(id) ruft loescheFreiesZeichen(einsatzId, id) und setzt auswahl auf null', async () => {
    freieZeichenApi.loescheFreiesZeichen.mockClear();
    const { result } = rendere();
    // Erst das freie Zeichen selektieren → auswahl = 'freies_zeichen-42'.
    act(() => result.current.onMarkerWaehlen('freies_zeichen-42'));
    expect(result.current.auswahl).toBe('freies_zeichen-42');
    act(() => {
      result.current.zeichenLoeschen(42);
    });
    await waitFor(() => expect(freieZeichenApi.loescheFreiesZeichen).toHaveBeenCalledWith(1, 42));
    // setAuswahl(null) läuft im .then nach erfolgreichem DELETE.
    await waitFor(() => expect(result.current.auswahl).toBeNull());
  });
});

/**
 * Serienmodus: der Platzier-Modus bleibt nach dem Speichern stehen, damit gleichartige Zeichen ohne
 * Umweg folgen.
 */
describe('useKartenInteraktion — Serienmodus freies Zeichen (LFH-332)', () => {
  /**
   * Ein Karten-Klick + Warten auf genau den n-ten POST; `toHaveBeenCalled()` wäre beim zweiten
   * Klick schon durch den ersten erfüllt.
   */
  async function platziere(result: HookResult, lng: number, lat: number, malCount: number) {
    act(() => result.current.onKarteKlick({ lng, lat }));
    await waitFor(() =>
      expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(malCount),
    );
  }

  // Der Modus überlebt den erfolgreichen POST, erst „Fertig" beendet ihn.
  it('nach erfolgreichem Speichern bleibt der Platzier-Modus aktiv — erst „Fertig" beendet ihn', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));

    await platziere(result, 8.6, 50.1, 1);
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(1));
    // Kern der Sache: der Modus steht noch, samt unveränderter Spec.
    expect(result.current.zeichenPlatzieren).toEqual({ zeichen_spec: STELLE });

    // … und ein zweiter Karten-Klick legt deshalb ohne Umweg ein zweites Zeichen an.
    await platziere(result, 8.7, 50.2, 2);
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(2));
    expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(2);

    act(() => result.current.onZeichenPlatzierenFertig());
    expect(result.current.zeichenPlatzieren).toBeNull();
  });

  // Stempel (LLH-2575): jede Quittung nimmt genau ihr Zeichen zurück, im Einsatz des Anlegens.
  it('„Rückgängig“ der Quittung löscht das gesetzte Zeichen und zählt zurück', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    freieZeichenApi.loescheFreiesZeichen.mockClear();
    const rueckgaengig = vi.fn();
    const { result, rerender } = renderHook(
      ({ id }: { id: number }) =>
        useKartenInteraktion({
          einsatzId: id,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
          rueckgaengig,
        }),
      { wrapper: wrapper(), initialProps: { id: 1 } },
    );
    act(() =>
      result.current.onZeichenPlatzierenStart(
        { zeichen_spec: STELLE },
        { kuerzel: 'KTW', name: 'Krankentransportwagen' },
      ),
    );
    await platziere(result, 8.6, 50.1, 1);
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(1));
    // Die Quittung nennt den gewählten Eintrag, das Kürzel erklärt daneben.
    expect(rueckgaengig).toHaveBeenCalledWith(
      'Krankentransportwagen (KTW) gesetzt',
      expect.any(Function),
    );

    // Zwischen Setzen und Rücknahme wechselt der Einsatz: gelöscht wird im Einsatz des Anlegens.
    rerender({ id: 2 });
    act(() => rueckgaengig.mock.calls[0][1]());
    await waitFor(() =>
      expect(freieZeichenApi.loescheFreiesZeichen).toHaveBeenCalledExactlyOnceWith(1, 42),
    );
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(0));
    expect(result.current.zeichenPlatzieren).toEqual({ zeichen_spec: STELLE });
  });

  it('fällt das Schreibrecht weg, endet der Stempel', async () => {
    const { result, rerender } = renderHook(
      ({ darf }: { darf: boolean }) =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: darf,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      { wrapper: wrapper(), initialProps: { darf: true } },
    );
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    expect(result.current.zeichenPlatzieren).not.toBeNull();
    rerender({ darf: false });
    await waitFor(() => expect(result.current.zeichenPlatzieren).toBeNull());
  });

  it('ein neuer Platzier-Start setzt den Serien-Zähler zurück', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const { result } = rendere();
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    await platziere(result, 8.6, 50.1, 1);
    await waitFor(() => expect(result.current.zeichenSerieAnzahl).toBe(1));

    act(() =>
      result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE, label: 'zweite Serie' }),
    );
    expect(result.current.zeichenSerieAnzahl).toBe(0);
  });
});

describe('useKartenInteraktion — Serienmodus Zone (LFH-332)', () => {
  /** Zone-Modus starten, Geometrie abschließen → Phase „bestaetigen". */
  function bisZurBestaetigung(result: HookResult) {
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    act(() => result.current.onZoneGezeichnet(POLYGON));
  }

  it('ist Vorgabe AN', () => {
    const { result } = rendere();
    expect(result.current.zoneSerie).toBe(true);
  });

  // Das Anlegen einer `gefahrengebiet`-Zone legt serverseitig eine neue Gefahrengebiet-Gruppe an.
  // Invalidiert der Klick nur die Zonen, fehlt deren `gefahrengebiet_id` in der veralteten
  // Gebiets-Liste, und die Karte beschriftet „Stufe unbekannt", bis ein fremder Refetch kommt
  // (sichtbar nur bei hängendem Live-Strom).
  it('invalidiert nach dem Anlegen AUCH die Gefahrengebiete, nicht nur die Zonen', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const client = neuerQueryClient();
    const spion = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    bisZurBestaetigung(result);
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));

    const schluessel = () =>
      spion.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
    // Vorbedingung: der Spion sieht die Zonen-Invalidierung überhaupt, sonst bewiese die Aussage
    // unten nichts.
    await waitFor(() => expect(schluessel()).toContain(JSON.stringify(einsatzKeys.zonen(1))));
    // Die tragende Aussage.
    await waitFor(() =>
      expect(schluessel()).toContain(JSON.stringify(einsatzKeys.gefahrengebiete(1))),
    );
  });

  it('nach erfolgreichem Speichern ist derselbe Zonen-Typ erneut scharf UND der Nonce gestiegen', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const erfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);
    bisZurBestaetigung(result);
    const nonceVorher = result.current.zoneZeichnenNonce;

    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.zoneSerieAnzahl).toBe(1));
    expect(erfolg).toHaveBeenCalledWith('Zone angelegt');

    // Erste Hälfte: der Modus steht noch, mit demselben Entwurf und ohne alte Bestätigung.
    expect(result.current.zoneEntwurf).toEqual({
      typ: 'gefahrengebiet',
      modus: 'polygon',
      farbe: undefined,
    });
    expect(result.current.zoneBestaetigung).toBeNull();
    expect(result.current.zoneSpeichern).toBe(false);
    // Zweite Hälfte: der Zonen-Effekt in Kartenflaeche hängt an [zoneZeichnen, zoneZeichnenNonce].
    // Bei Zone→Zone bleibt der Modus gleich, nur der gestiegene Nonce startet ihn neu; sonst wäre
    // der Zeichenmodus tot und die gespeicherte Geometrie bliebe als zweite Kontur liegen.
    expect(result.current.zoneZeichnenNonce).toBeGreaterThan(nonceVorher);

    act(() => result.current.onZoneZeichnenFertig());
    expect(result.current.zoneEntwurf).toBeNull();
  });

  it('mit ausgeschalteter Serie endet der Zonen-Modus nach dem Speichern wie zuvor', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const { result } = rendere();
    bisZurBestaetigung(result);
    act(() => result.current.setZoneSerie(false));

    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.zoneEntwurf).toBeNull());
    expect(result.current.zoneBestaetigung).toBeNull();
  });

  // Ein gescheiterter POST setzt die Serie nicht fort: der Neustart verwürfe die ungespeicherte
  // Geometrie, als sei nichts passiert.
  it('scheitert das Speichern, endet der Modus und der Fehler wird gemeldet', async () => {
    const fehler = vi.fn();
    lagezonenApi.legeZoneAn.mockClear();
    lagezonenApi.legeZoneAn.mockImplementationOnce(() => Promise.reject(new Error('kaputt')));
    const { result } = rendere(fehler);
    bisZurBestaetigung(result);

    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(fehler).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.zoneEntwurf).toBeNull());
    expect(result.current.zoneSerieAnzahl).toBe(0);
  });

  it('was während des Speicherns gestartet wurde, überlebt die Auflösung', async () => {
    // Der Reducer-Fall 'zone' ist bedingungslos, anders als 'beenden' mit seiner `arten`-Prüfung.
    // Die Kette wartet auf POST und Invalidierung, die Sidebar bleibt bedienbar. Ohne Schutz
    // überschriebe die späte Auflösung den inzwischen gestarteten Modus mit dem alten Entwurf.
    lagezonenApi.legeZoneAn.mockClear();
    let loese: () => void = () => {};
    lagezonenApi.legeZoneAn.mockImplementationOnce(
      () =>
        new Promise<{ id: number }>((r) => {
          loese = () => r({ id: 9 });
        }),
    );
    const { result } = rendere();
    bisZurBestaetigung(result);

    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));

    // Mittendrin etwas anderes anfangen: ein taktisches Zeichen verlässt den Zonen-Modus ganz.
    act(() => result.current.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    expect(result.current.zeichenPlatzieren).not.toBeNull();

    await act(async () => {
      loese();
    });

    expect(result.current.zeichenPlatzieren).not.toBeNull();
    expect(result.current.zoneEntwurf ?? null).toBeNull();
    expect(result.current.zoneSerieAnzahl).toBe(0);
  });

  it('ein neuer Zonen-Start setzt den Serien-Zähler zurück', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const { result } = rendere();
    bisZurBestaetigung(result);
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(result.current.zoneSerieAnzahl).toBe(1));

    act(() => result.current.onZoneZeichnenStart({ typ: 'absperrgrenze', modus: 'linie' }));
    expect(result.current.zoneSerieAnzahl).toBe(0);
  });
});

/**
 * Zeichnen mit Bezirk (LLH-1069): die Zone entsteht in EINEM POST mit Bezeichnung und Zuordnung,
 * danach steht die Rückmeldung „Gebiet … gespeichert“ statt einer Serie.
 */
describe('useKartenInteraktion — Gebiet eines Bezirks zeichnen (LLH-1069)', () => {
  const UFER = { id: 5, bezeichnung: 'Uferstraße 12–40' };
  const ENTWURF = { typ: 'evakuierungsbezirk' as const, modus: 'polygon' as const, bezirk: UFER };

  it('ein POST mit label und evakuierungsbezirk_id, danach die Rückmeldung — keine Serie', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const erfolg = vi.fn();
    const client = neuerQueryClient();
    const spion = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          aktiveAnsichtId: 2,
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    act(() => result.current.onZoneZeichnenStart(ENTWURF));
    // Serie an (Vorgabe) — mit Bezug zählt sie nicht.
    expect(result.current.zoneSerie).toBe(true);
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.bestaetigungSpeichern());

    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));
    expect(lagezonenApi.legeZoneAn).toHaveBeenCalledWith(1, {
      typ: 'evakuierungsbezirk',
      geometrie_typ: 'Polygon',
      geometrie: JSON.stringify(POLYGON),
      label: 'Uferstraße 12–40',
      farbe: null,
      ansicht_id: 2,
      evakuierungsbezirk_id: 5,
    });
    await waitFor(() => expect(result.current.gebietGezeichnet).toEqual(UFER));
    expect(erfolg).toHaveBeenCalledWith('Zone angelegt');
    expect(result.current.zoneEntwurf).toBeNull();
    expect(result.current.zoneSerieAnzahl).toBe(0);
    // Die Rückmeldung ist kein exklusiver Modus: die Karte ist wieder frei bedienbar.
    expect(result.current.exklusiverModusAktiv).toBe(false);
    // Die Flächenzahl am Bezirk: der eigene Abruf wirkt auch bei gestörtem Strom.
    const schluessel = spion.mock.calls.map((c) =>
      JSON.stringify((c[0] as { queryKey: unknown }).queryKey),
    );
    expect(schluessel).toContain(JSON.stringify(einsatzKeys.evakuierung(1)));

    act(() => result.current.onGebietGezeichnetSchliessen());
    expect(result.current.gebietGezeichnet).toBeNull();
  });

  it('ohne Bezug geht keine Zuordnung und keine Bezeichnung hinaus', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const { result } = rendere();
    act(() => result.current.onZoneZeichnenStart({ typ: 'evakuierungsbezirk', modus: 'polygon' }));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(lagezonenApi.legeZoneAn).toHaveBeenCalledTimes(1));
    const body = (lagezonenApi.legeZoneAn.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('evakuierungsbezirk_id');
    expect(body).not.toHaveProperty('label');
    await waitFor(() => expect(result.current.zoneSerieAnzahl).toBe(1));
    expect(result.current.gebietGezeichnet).toBeNull();
  });

  it('scheitert das Anlegen, gibt es keine Rückmeldung „gespeichert“', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    lagezonenApi.legeZoneAn.mockImplementationOnce(() => Promise.reject(new Error('409')));
    const fehler = vi.fn();
    const { result } = rendere(fehler);
    act(() => result.current.onZoneZeichnenStart(ENTWURF));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(fehler).toHaveBeenCalled());
    await waitFor(() => expect(result.current.zoneEntwurf).toBeNull());
    expect(result.current.gebietGezeichnet).toBeNull();
  });

  it('ein anderer Modus verdrängt die Rückmeldung', async () => {
    lagezonenApi.legeZoneAn.mockClear();
    const { result } = rendere();
    act(() => result.current.onZoneZeichnenStart(ENTWURF));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(result.current.gebietGezeichnet).toEqual(UFER));
    act(() => result.current.onMessenStart('strecke'));
    expect(result.current.gebietGezeichnet).toBeNull();
  });
});

describe('useKartenInteraktion — Messen (LFH-616)', () => {
  it('wechselt die Form ohne Umweg über idle und endet nur auf eigenes Beenden', () => {
    const { result } = rendere();
    act(() => result.current.onMessenStart('strecke'));
    act(() => result.current.onMessenStart('flaeche'));
    expect(result.current.messForm).toBe('flaeche');
    // Ein fremdes Beenden (Zeichnen abbrechen) lässt das Messen stehen …
    act(() => result.current.onZeichnenAbbrechen());
    expect(result.current.messForm).toBe('flaeche');
    // … das eigene nicht.
    act(() => result.current.onMessenBeenden());
    expect(result.current.messForm).toBeNull();
    expect(result.current.exklusiverModusAktiv).toBe(false);
  });
});

describe('useKartenInteraktion — Betreuungsstelle (LFH-673)', () => {
  function mitClient() {
    const client = neuerQueryClient();
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const erfolg = vi.fn();
    const r = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    return { ...r, invalidiert, erfolg };
  }

  it('Platzier-Auftrag: Klick PATCHt NUR das Koordinatenpaar und invalidiert die Betreuung', async () => {
    betreuungApi.aendereStelle.mockClear();
    const { result, invalidiert, erfolg } = mitClient();
    act(() => result.current.onPlatzierenStart({ typ: 'betreuungsstelle', id: 4 }));
    act(() => result.current.onKarteKlick({ lng: 8.87, lat: 51.93 }));
    await waitFor(() => expect(betreuungApi.aendereStelle).toHaveBeenCalledTimes(1));
    expect(betreuungApi.aendereStelle).toHaveBeenCalledWith(
      1,
      4,
      { lat: 51.93, lon: 8.87 },
      undefined,
    );
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(['einsatz-betreuung', 1]);
  });

  it('Verortung löschen schickt null/null und invalidiert die Betreuung', async () => {
    betreuungApi.aendereStelle.mockClear();
    const { result, invalidiert } = mitClient();
    act(() =>
      result.current.loescheVerortung({
        schluessel: 'betreuungsstelle-4',
        typ: 'betreuungsstelle',
        id: 4,
        lat: 51.93,
        lon: 8.87,
        label: 'NU Turnhalle Nord',
        farbe: '#000',
      }),
    );
    await waitFor(() => expect(betreuungApi.aendereStelle).toHaveBeenCalledTimes(1));
    // Ohne Stand im Cache ohne Altwert (LLH-2745).
    expect(betreuungApi.aendereStelle).toHaveBeenCalledWith(
      1,
      4,
      { lat: null, lon: null },
      undefined,
    );
    await waitFor(() => {
      const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
      expect(keys).toContainEqual(['einsatz-betreuung', 1]);
    });
  });

  it('Bereitstellungsraum (LLH-1107): Klick PATCHt NUR das Paar und invalidiert Liste und Detail', async () => {
    brApi.aktualisiereBr.mockClear();
    const { result, invalidiert, erfolg } = mitClient();
    act(() => result.current.onPlatzierenStart({ typ: 'bereitstellungsraum', id: 11 }));
    act(() => result.current.onKarteKlick({ lng: 8.87, lat: 51.93 }));
    await waitFor(() => expect(brApi.aktualisiereBr).toHaveBeenCalledTimes(1));
    expect(brApi.aktualisiereBr).toHaveBeenCalledWith(1, 11, { lat: 51.93, lon: 8.87 });
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(einsatzKeys.br(1));
    expect(keys).toContainEqual(einsatzKeys.brDetail(1, 11));
  });

  it('Bereitstellungsraum (LLH-1107): Verortung löschen schickt null/null', async () => {
    brApi.aktualisiereBr.mockClear();
    const { result, invalidiert } = mitClient();
    act(() =>
      result.current.loescheVerortung({
        schluessel: 'bereitstellungsraum-11',
        typ: 'bereitstellungsraum',
        id: 11,
        lat: 51.93,
        lon: 8.87,
        label: 'BR Sportplatz',
        farbe: '#000',
      }),
    );
    await waitFor(() => expect(brApi.aktualisiereBr).toHaveBeenCalledTimes(1));
    expect(brApi.aktualisiereBr).toHaveBeenCalledWith(1, 11, { lat: null, lon: null });
    await waitFor(() => {
      const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
      expect(keys).toContainEqual(einsatzKeys.br(1));
    });
  });

  it('Tier (LLH-1123): Klick PATCHt NUR das Fundort-Paar und invalidiert Liste und Detail', async () => {
    tierApi.aktualisiereTier.mockClear();
    const { result, invalidiert, erfolg } = mitClient();
    act(() => result.current.onPlatzierenStart({ typ: 'tier', id: 12 }));
    act(() => result.current.onKarteKlick({ lng: 8.87, lat: 51.93 }));
    await waitFor(() => expect(tierApi.aktualisiereTier).toHaveBeenCalledTimes(1));
    // Ohne `basis_geaendert_at`: der Punkt auf der Karte ist die neueste Aussage.
    expect(tierApi.aktualisiereTier).toHaveBeenCalledWith(1, 12, {
      antreff_lat: 51.93,
      antreff_lon: 8.87,
    });
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(einsatzKeys.tiere(1));
    expect(keys).toContainEqual(einsatzKeys.tierMarker(1));
    expect(keys).toContainEqual(einsatzKeys.tier(1, 12));
  });

  it('Tier (LLH-1123): Verortung löschen schickt null/null', async () => {
    tierApi.aktualisiereTier.mockClear();
    const { result, invalidiert } = mitClient();
    act(() =>
      result.current.loescheVerortung({
        schluessel: 'tier-12',
        typ: 'tier',
        id: 12,
        lat: 51.93,
        lon: 8.87,
        label: 'T-012 (Hund)',
        farbe: '#000',
      }),
    );
    await waitFor(() => expect(tierApi.aktualisiereTier).toHaveBeenCalledTimes(1));
    expect(tierApi.aktualisiereTier).toHaveBeenCalledWith(1, 12, {
      antreff_lat: null,
      antreff_lon: null,
    });
    await waitFor(() => {
      const keys = invalidiert.mock.calls.map((c) => c[0]?.queryKey);
      expect(keys).toContainEqual(einsatzKeys.tiere(1));
      expect(keys).toContainEqual(einsatzKeys.tierMarker(1));
    });
  });
});

/**
 * Erste Esc-Stufe in der Bestätigungsphase (LFH-712): die ungespeicherte Figur geht weg, der
 * Zeichenmodus bleibt — anders als „Verwerfen", das ihn beendet.
 */
describe('useKartenInteraktion — Rückweg aus der Bestätigung (LFH-712)', () => {
  it('führt zurück in die Zeichenphase desselben Entwurfs, ohne zu speichern', () => {
    lagezonenApi.legeZoneAn.mockClear();
    const { result } = rendere();
    const entwurf = { typ: 'gefahrengebiet' as const, modus: 'polygon' as const };
    act(() => result.current.onZoneZeichnenStart(entwurf));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    const nonceVorher = result.current.zoneZeichnenNonce;

    act(() => result.current.onBestaetigungZurueck());

    expect(result.current.zoneBestaetigung).toBeNull();
    expect(result.current.zoneEntwurf).toEqual(entwurf);
    // Die Nonce erzwingt `starten()` an der Karte — sonst bliebe die fertige Figur stehen.
    expect(result.current.zoneZeichnenNonce).toBe(nonceVorher + 1);
    expect(lagezonenApi.legeZoneAn).not.toHaveBeenCalled();
  });

  it('ist ohne offene Bestätigung wirkungslos', () => {
    const { result } = rendere();
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    const nonceVorher = result.current.zoneZeichnenNonce;
    act(() => result.current.onBestaetigungZurueck());
    expect(result.current.zoneZeichnenNonce).toBe(nonceVorher);
    expect(result.current.zoneEntwurf).not.toBeNull();
  });

  it('behält den Serienzähler (die gespeicherten Zonen bleiben gezählt)', async () => {
    const { result } = rendere();
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'polygon' }));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.bestaetigungSpeichern());
    await waitFor(() => expect(result.current.zoneSerieAnzahl).toBe(1));
    act(() => result.current.onZoneGezeichnet(POLYGON));
    act(() => result.current.onBestaetigungZurueck());
    expect(result.current.zoneSerieAnzahl).toBe(1);
  });
});

/**
 * Quittungen (LFH-710): jede Karten-Mutation meldet erst nach der erfolgreichen Antwort. Je
 * Mutation das Paar: Erfolg → Quittung, Fehlschlag → Fehler und keine Erfolgsquittung.
 */
describe('useKartenInteraktion — Quittungen der Karten-Mutationen (LFH-710)', () => {
  type Ruf = ReturnType<typeof vi.fn>;
  const markerVon = (typ: KarteMarker['typ'], id: number): KarteMarker => ({
    schluessel: `${typ}-${id}`,
    typ,
    id,
    lat: 50.1,
    lon: 8.6,
    label: 'Objekt',
    farbe: '#000',
  });

  // Alle acht Zweige von `loescheVerortung`, je mit der API, die er ruft.
  const ZWEIGE: [KarteMarker['typ'], Ruf][] = [
    ['uhs', einsatzUhsApi.aktualisiereUhs],
    ['schaden', einsatzSchadenApi.aktualisiereSchaden],
    ['einheit', einheitenApi.verorteEinheit],
    ['fahrzeug', einsatzFahrzeugeApi.verorteFahrzeug],
    ['fuehrung', einsatzPersonalApi.verortePerson],
    ['abschnitt', einsatzabschnitteApi.zeichneAbschnitt],
    ['betreuungsstelle', betreuungApi.aendereStelle],
    ['bereitstellungsraum', brApi.aktualisiereBr],
    ['tier', tierApi.aktualisiereTier],
    ['person', einsatzPersonApi.savePersonFeld],
  ];

  it.each(ZWEIGE)('Verortung löschen (%s): Erfolg → Quittung', async (typ, api) => {
    api.mockClear();
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.loescheVerortung(markerVon(typ, 9)));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Verortung gelöscht'));
    expect(api).toHaveBeenCalledTimes(1);
    expect(fehler).not.toHaveBeenCalled();
  });

  it.each(ZWEIGE)('Verortung löschen (%s): Fehlschlag → keine Quittung', async (typ, api) => {
    api.mockRejectedValueOnce(new Error('abgelehnt'));
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.loescheVerortung(markerVon(typ, 9)));
    await waitFor(() => expect(fehler).toHaveBeenCalledTimes(1));
    expect(erfolg).not.toHaveBeenCalled();
  });

  // Ändern, Verschieben und Löschen eines freien Zeichens.
  const ZEICHEN: [string, Ruf, (r: HookResult) => Promise<unknown>, string][] = [
    [
      'zeichenAendern',
      freieZeichenApi.aktualisiereFreiesZeichen,
      (r) => r.current.zeichenAendern(42, { zeichen_spec: STELLE }),
      'Taktisches Zeichen gespeichert',
    ],
    [
      'zeichenVerschieben',
      freieZeichenApi.verschiebeFreiesZeichen,
      (r) => r.current.zeichenVerschieben(42, 3),
      'Taktisches Zeichen verschoben',
    ],
    [
      'zeichenLoeschen',
      freieZeichenApi.loescheFreiesZeichen,
      (r) => r.current.zeichenLoeschen(42),
      'Taktisches Zeichen gelöscht',
    ],
  ];

  it.each(ZEICHEN)('%s: Erfolg → Quittung', async (_name, api, ausloesen, quittung) => {
    api.mockClear();
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    await act(async () => {
      await ausloesen(result);
    });
    expect(api).toHaveBeenCalledTimes(1);
    expect(erfolg).toHaveBeenCalledWith(quittung);
    expect(fehler).not.toHaveBeenCalled();
  });

  it.each(ZEICHEN)('%s: Fehlschlag → keine Quittung', async (_name, api, ausloesen) => {
    api.mockRejectedValueOnce(new Error('abgelehnt'));
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    await act(async () => {
      await ausloesen(result);
    });
    expect(fehler).toHaveBeenCalledTimes(1);
    expect(erfolg).not.toHaveBeenCalled();
  });

  // Symbol-Override an allen vier taktischen Markerarten.
  const SYMBOL: [KarteMarker['typ'], Ruf][] = [
    ['einheit', einheitenApi.verorteEinheit],
    ['fahrzeug', einsatzFahrzeugeApi.verorteFahrzeug],
    ['fuehrung', einsatzPersonalApi.verortePerson],
    ['abschnitt', einsatzabschnitteApi.zeichneAbschnitt],
  ];

  it.each(SYMBOL)('Symbol ändern (%s): Erfolg → Quittung', async (typ, api) => {
    api.mockClear();
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.aendereSymbol(markerVon(typ, 9), { tz_fachaufgabe: 'betreuung' }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Symbol gespeichert'));
    expect(api).toHaveBeenCalledWith(1, 9, { tz_fachaufgabe: 'betreuung' }, undefined);
    expect(fehler).not.toHaveBeenCalled();
  });

  it.each(SYMBOL)('Symbol ändern (%s): Fehlschlag → keine Quittung', async (typ, api) => {
    api.mockRejectedValueOnce(new Error('abgelehnt'));
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.aendereSymbol(markerVon(typ, 9), { tz_organisation: null }));
    await waitFor(() => expect(fehler).toHaveBeenCalledTimes(1));
    expect(erfolg).not.toHaveBeenCalled();
  });

  const POLY: GeoJsonPolygon = {
    type: 'Polygon',
    coordinates: [
      [
        [8, 50],
        [8.1, 50],
        [8.1, 50.1],
        [8, 50],
      ],
    ],
  };

  it('Abschnittsfläche speichern: Erfolg → Quittung, der Zeichenmodus endet', async () => {
    einsatzabschnitteApi.zeichneAbschnitt.mockClear();
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.onAbschnittZeichnenStart(8));
    act(() => result.current.onFlaecheGezeichnet(POLY));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Fläche gespeichert'));
    expect(einsatzabschnitteApi.zeichneAbschnitt).toHaveBeenCalledWith(
      1,
      8,
      { flaeche_geojson: JSON.stringify(POLY) },
      undefined,
    );
    expect(fehler).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.zeichneAbschnittId).toBeNull());
  });

  it('Abschnittsfläche speichern: Fehlschlag → keine Quittung, der Zeichenmodus endet', async () => {
    einsatzabschnitteApi.zeichneAbschnitt.mockRejectedValueOnce(new Error('abgelehnt'));
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    act(() => result.current.onAbschnittZeichnenStart(8));
    act(() => result.current.onFlaecheGezeichnet(POLY));
    await waitFor(() => expect(fehler).toHaveBeenCalledTimes(1));
    expect(erfolg).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.zeichneAbschnittId).toBeNull());
  });

  it('LFH-937: eine Abschnittsfläche über 5 000 Stützpunkten wird nicht gespeichert, sondern gemeldet', async () => {
    einsatzabschnitteApi.zeichneAbschnitt.mockClear();
    const warnung = vi.fn();
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
          warnung,
        }),
      { wrapper: wrapper() },
    );
    act(() => result.current.onAbschnittZeichnenStart(8));
    const ring = Array.from({ length: 5_001 }, (_, i) => [i / 10_000, 0] as [number, number]);
    act(() => result.current.onFlaecheGezeichnet({ type: 'Polygon', coordinates: [ring] }));
    expect(warnung).toHaveBeenCalledWith(expect.stringContaining('höchstens 5.000'));
    expect(einsatzabschnitteApi.zeichneAbschnitt).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.zeichneAbschnittId).toBeNull());
  });

  it('LFH-937: eine Zone über 5 000 Stützpunkten wird in der Bestätigung nicht gespeichert', () => {
    lagezonenApi.legeZoneAn.mockClear();
    const warnung = vi.fn();
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
          warnung,
        }),
      { wrapper: wrapper() },
    );
    act(() => result.current.onZoneZeichnenStart({ typ: 'gefahrengebiet', modus: 'linie' }));
    const linie = Array.from({ length: 5_001 }, (_, i) => [i / 10_000, 0] as [number, number]);
    act(() => result.current.onZoneGezeichnet({ type: 'LineString', coordinates: linie }));
    act(() => result.current.bestaetigungSpeichern());
    expect(warnung).toHaveBeenCalledWith(expect.stringContaining('höchstens 5.000'));
    expect(lagezonenApi.legeZoneAn).not.toHaveBeenCalled();
    expect(result.current.zoneBestaetigung).not.toBeNull();
  });

  it('zoneLoeschen: Fehlschlag → keine Quittung', async () => {
    lagezonenApi.loescheZone.mockRejectedValueOnce(new Error('abgelehnt'));
    const fehler = vi.fn();
    const erfolg = vi.fn();
    const { result } = rendere(fehler, erfolg);
    await act(async () => {
      await result.current.zoneLoeschen(5);
    });
    expect(fehler).toHaveBeenCalledTimes(1);
    expect(erfolg).not.toHaveBeenCalled();
  });
});

describe('useKartenInteraktion — Kontextmenü (LFH-776)', () => {
  it('„Messen ab hier“ startet eine Strecke mit Startpunkt; ein Start über die Steuerung hat keinen', () => {
    const { result } = rendere();
    act(() => result.current.onMessenAb({ lng: 8.6, lat: 50.1 }));
    expect(result.current.messForm).toBe('strecke');
    expect(result.current.messStart).toMatchObject({ lng: 8.6, lat: 50.1 });
    const erster = result.current.messStart!.nr;
    // Ein zweites „ab hier“ ist ein neuer Startpunkt, auch an derselben Stelle.
    act(() => result.current.onMessenBeenden());
    expect(result.current.messStart).toBeNull();
    act(() => result.current.onMessenAb({ lng: 8.6, lat: 50.1 }));
    expect(result.current.messStart!.nr).not.toBe(erster);
    act(() => result.current.onMessenBeenden());
    act(() => result.current.onMessenStart('strecke'));
    expect(result.current.messStart).toBeNull();
  });

  it('Zeichen am Punkt legt an der Stelle an, quittiert und merkt das Zeichen, ohne Platzier-Modus (LLH-2576)', async () => {
    localStorage.clear();
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const erfolg = vi.fn();
    const nachErfolg = vi.fn();
    const { result } = rendere(vi.fn(), erfolg);
    act(() =>
      result.current.legeZeichenAnPunkt(
        { zeichen_spec: STELLE, label: 'Y' },
        { lng: 8.6, lat: 50.1 },
        { nachErfolg },
      ),
    );
    await waitFor(() => expect(nachErfolg).toHaveBeenCalledOnce());
    expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledExactlyOnceWith(1, {
      lat: 50.1,
      lon: 8.6,
      zeichen_spec: STELLE,
      label: 'Y',
      ansicht_id: null,
    });
    // Wie der Stempel: Name des Zeichens statt „Taktisches Zeichen angelegt“.
    expect(erfolg).toHaveBeenCalledWith(stempelQuittung(stempelName(STELLE)));
    expect(leseZuletztVerwendet()).toEqual([STELLE]);
    expect(result.current.zeichenPlatzieren).toBeNull();
    expect(result.current.exklusiverModusAktiv).toBe(false);
  });

  it('Zeichen am Punkt: die Quittung nennt den gewählten Eintrag und nimmt genau dieses Zeichen zurück (LLH-2576)', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    freieZeichenApi.loescheFreiesZeichen.mockClear();
    const rueckgaengig = vi.fn();
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
          rueckgaengig,
        }),
      { wrapper: wrapper() },
    );
    act(() =>
      result.current.legeZeichenAnPunkt(
        { zeichen_spec: STELLE },
        { lng: 8.6, lat: 50.1 },
        { benennung: { kuerzel: 'RTW', name: 'Rettungswagen' } },
      ),
    );
    await waitFor(() => expect(rueckgaengig).toHaveBeenCalledOnce());
    const [text, zurueck] = rueckgaengig.mock.calls[0] as [string, () => void];
    expect(text).toBe('Rettungswagen (RTW) gesetzt');
    act(() => zurueck());
    await waitFor(() =>
      expect(freieZeichenApi.loescheFreiesZeichen).toHaveBeenCalledExactlyOnceWith(1, 42),
    );
  });

  it('eine Ablehnung nach dem Baukasten steht am Kartenrand, aus der Schnellwahl nicht (LLH-2576)', async () => {
    const melde = vi.fn();
    const beginneHandlung = vi.fn(() => melde);
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockRejectedValue(new ApiError(422, 'abgelehnt'));
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung,
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      { wrapper: wrapper() },
    );
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, { lng: 1, lat: 2 }));
    await waitFor(() => expect(result.current.zeichenAnPunktSpeicherung.error).not.toBeNull());
    expect(beginneHandlung).not.toHaveBeenCalledWith(
      'zeichen-setzen',
      expect.anything(),
      expect.anything(),
    );
    act(() =>
      result.current.legeZeichenAnPunkt(
        { zeichen_spec: STELLE },
        { lng: 1, lat: 2 },
        { fehlerAmRand: true },
      ),
    );
    await waitFor(() => expect(melde).toHaveBeenCalledOnce());
    expect(beginneHandlung).toHaveBeenCalledWith(
      'zeichen-setzen',
      'Zeichen nicht angelegt',
      'Anlegen fehlgeschlagen',
    );
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.resolve({ id: 42 }));
  });

  it('ein zweites „Setzen“ während des Speicherns legt nichts an', async () => {
    let aufloesen: (v: { id: number }) => void = () => {};
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(
      () =>
        new Promise((r) => {
          aufloesen = r;
        }),
    );
    const { result } = rendere();
    const punkt = { lng: 8.6, lat: 50.1 };
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, punkt));
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, punkt));
    await waitFor(() => expect(result.current.zeichenAnPunktLaeuft).toBe(true));
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, punkt));
    await new Promise((r) => setTimeout(r, 15));
    expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(1);
    aufloesen({ id: 1 });
    await waitFor(() => expect(result.current.zeichenAnPunktLaeuft).toBe(false));
    freieZeichenApi.legeFreiesZeichenAn.mockReset();
    freieZeichenApi.legeFreiesZeichenAn.mockImplementation(() => Promise.resolve({ id: 42 }));
  });

  it('ohne Schreibrecht legt ein Zeichen am Punkt nichts an', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const { result } = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: false,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      { wrapper: wrapper() },
    );
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, { lng: 1, lat: 2 }));
    await new Promise((r) => setTimeout(r, 15));
    expect(freieZeichenApi.legeFreiesZeichenAn).not.toHaveBeenCalled();
  });
});

/**
 * Gründe je Objekt (LFH-1077): zwei Handlungen an zwei Zeichen scheitern nebenläufig, in
 * umgekehrter Folge — beide Gründe stehen im Kartenhinweis. Ein gemeinsamer Schlüssel für alle
 * Handlungen verlöre den ersten.
 */
describe('useKartenInteraktion · Gründe je Objekt (LFH-1077)', () => {
  it('zwei Zeichen scheitern nebenläufig: beide Gründe stehen, ein neuer Versuch räumt nur seinen', async () => {
    const ablehnungen: ((e: unknown) => void)[] = [];
    const haengt = () => new Promise<{ id: number }>((_, rej) => ablehnungen.push(rej));
    freieZeichenApi.verschiebeFreiesZeichen
      .mockImplementationOnce(haengt)
      .mockImplementationOnce(haengt);
    const { result } = renderHook(
      () => {
        const fehler = useKartenFehler(1);
        const karte = useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: fehler.beginne,
          verwirfHandlung: fehler.verwirf,
          erfolg: vi.fn(),
        });
        return { fehler, karte };
      },
      { wrapper: wrapper() },
    );
    act(() => {
      void result.current.karte.zeichenVerschieben(1, 3);
      void result.current.karte.zeichenVerschieben(2, 3);
    });
    expect(ablehnungen).toHaveLength(2);
    await act(async () => {
      ablehnungen[1](new ApiError(422, 'Zeichen 2 gesperrt'));
      ablehnungen[0](new ApiError(422, 'Zeichen 1 gesperrt'));
    });
    await waitFor(() => expect(result.current.fehler.gruende).toHaveLength(2));
    expect(result.current.fehler.gruende.map((g) => (g.fehler as Error).message).sort()).toEqual([
      'Zeichen 1 gesperrt',
      'Zeichen 2 gesperrt',
    ]);
    expect(result.current.fehler.gruende[0].titel).toBe('Zeichen nicht verschoben');

    // Erneuter Versuch an Zeichen 1, Antwort zurückgehalten: nur dessen Grund ist weg.
    act(() => void result.current.karte.zeichenLoeschen(1));
    expect(result.current.fehler.gruende.map((g) => (g.fehler as Error).message)).toEqual([
      'Zeichen 2 gesperrt',
    ]);
  });
});

describe('useKartenInteraktion · Zeichen am Punkt nach Einsatzwechsel (LFH-1077)', () => {
  it('eine Ablehnung aus dem alten Einsatz erscheint nicht in der Schnellwahl des neuen', async () => {
    let ablehnen: (e: unknown) => void = () => {};
    freieZeichenApi.legeFreiesZeichenAn.mockImplementationOnce(
      () => new Promise<{ id: number }>((_, rej) => (ablehnen = rej)),
    );
    const { result, rerender } = renderHook(
      ({ id }: { id: number }) =>
        useKartenInteraktion({
          einsatzId: id,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      { wrapper: wrapper(), initialProps: { id: 1 } },
    );
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, { lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.zeichenAnPunktSpeicherung.isPending).toBe(true));
    rerender({ id: 2 });
    expect(result.current.zeichenAnPunktSpeicherung.isPending).toBe(false);
    await act(async () => ablehnen(new ApiError(422, 'Ansicht gelöscht')));
    expect(result.current.zeichenAnPunktSpeicherung.error).toBeNull();
    // Im eigenen Einsatz stünde derselbe Fehler in der Schnellwahl.
    rerender({ id: 1 });
    expect(result.current.zeichenAnPunktSpeicherung.error).toBeInstanceOf(ApiError);
  });
});

/**
 * Ein Vorgang ohne Objekt (Verorten, Zeichen setzen, Zone anlegen) hat keinen Ort, an dem ein
 * nächster Versuch ihn sicher räumt: wer den Modus selbst beendet, gibt ihn auf, und der Grund
 * geht mit (LFH-1077).
 */
describe('useKartenInteraktion · Beenden räumt den Grund des Modus (LFH-1077)', () => {
  function mitFehlern() {
    return renderHook(
      () => {
        const fehler = useKartenFehler(1);
        const karte = useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: fehler.beginne,
          verwirfHandlung: fehler.verwirf,
          erfolg: vi.fn(),
        });
        return { fehler, karte };
      },
      { wrapper: wrapper() },
    );
  }
  const schluessel = (r: { current: { fehler: { gruende: readonly { schluessel: string }[] } } }) =>
    r.current.fehler.gruende.map((g) => g.schluessel);

  it('Verorten abgelehnt, Platzieren abgebrochen: der Grund geht', async () => {
    einsatzUhsApi.aktualisiereUhs.mockRejectedValueOnce(new ApiError(422, 'UHS geschlossen'));
    const { result } = mitFehlern();
    act(() => result.current.karte.onPlatzierenStart({ typ: 'uhs', id: 2 }));
    act(() => result.current.karte.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(schluessel(result)).toEqual(['verorten']));
    act(() => result.current.karte.onPlatzierenAbbrechen());
    expect(schluessel(result)).toEqual([]);
  });

  it.each([
    ['Abbrechen', 'onZeichenPlatzierenAbbrechen'],
    ['Fertig', 'onZeichenPlatzierenFertig'],
  ] as const)('Zeichen setzen abgelehnt, %s: der Grund geht', async (_name, beenden) => {
    freieZeichenApi.legeFreiesZeichenAn.mockRejectedValueOnce(new ApiError(422, 'Ansicht weg'));
    const { result } = mitFehlern();
    act(() => result.current.karte.onZeichenPlatzierenStart({ zeichen_spec: STELLE }));
    act(() => result.current.karte.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(schluessel(result)).toEqual(['zeichen-setzen']));
    act(() => result.current.karte[beenden]());
    expect(schluessel(result)).toEqual([]);
  });

  it.each([
    ['Abbrechen', 'onZeichnenAbbrechen'],
    ['Fertig', 'onZoneZeichnenFertig'],
    ['Verwerfen', 'bestaetigungVerwerfen'],
  ] as const)(
    'Zone abgelehnt, nächstes Zeichnen per %s beendet: der Grund geht',
    async (_n, beenden) => {
      lagezonenApi.legeZoneAn.mockRejectedValueOnce(new ApiError(422, 'Geometrie ungültig'));
      const { result } = mitFehlern();
      act(() =>
        result.current.karte.onZoneZeichnenStart({ typ: 'freie_skizze', modus: 'polygon' }),
      );
      act(() => result.current.karte.onZoneGezeichnet(POLYGON));
      act(() => result.current.karte.bestaetigungSpeichern());
      await waitFor(() => expect(schluessel(result)).toEqual(['zone-anlegen']));
      // Die Ablehnung beendet den Modus; erst wer neu ansetzt und aufgibt, räumt.
      await waitFor(() => expect(result.current.karte.zoneEntwurf).toBeNull());
      act(() =>
        result.current.karte.onZoneZeichnenStart({ typ: 'freie_skizze', modus: 'polygon' }),
      );
      act(() => result.current.karte.onZoneGezeichnet(POLYGON));
      expect(schluessel(result)).toEqual(['zone-anlegen']);
      act(() => result.current.karte[beenden]());
      expect(schluessel(result)).toEqual([]);
    },
  );

  it('Abschnitt-Zeichnen abbrechen lässt den Grund einer Zone stehen', async () => {
    lagezonenApi.legeZoneAn.mockRejectedValueOnce(new ApiError(422, 'Geometrie ungültig'));
    const { result } = mitFehlern();
    act(() => result.current.karte.onZoneZeichnenStart({ typ: 'freie_skizze', modus: 'polygon' }));
    act(() => result.current.karte.onZoneGezeichnet(POLYGON));
    act(() => result.current.karte.bestaetigungSpeichern());
    await waitFor(() => expect(schluessel(result)).toEqual(['zone-anlegen']));
    act(() => result.current.karte.onAbschnittZeichnenStart(3));
    act(() => result.current.karte.onZeichnenAbbrechen());
    expect(schluessel(result)).toEqual(['zone-anlegen']);
  });
});

/**
 * Ein Zeichen am Punkt gehört dem Einsatz und der Ansicht, in denen es abgeschickt wurde: ein
 * Wechsel vor der Antwort darf weder Laufanzeige noch Invalidierung noch Ansicht verschieben.
 */
describe('useKartenInteraktion · Zeichen am Punkt hält Einsatz und Ansicht (LFH-1077)', () => {
  function aufbau() {
    const client = neuerQueryClient();
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const hook = renderHook(
      ({ id, ansicht }: { id: number; ansicht?: number }) =>
        useKartenInteraktion({
          einsatzId: id,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          aktiveAnsichtId: ansicht,
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
        initialProps: { id: 1, ansicht: 5 } as { id: number; ansicht?: number },
      },
    );
    return { ...hook, invalidiert };
  }

  it('nach dem Einsatzwechsel läuft im neuen Einsatz nichts; der Erfolg frischt den alten auf', async () => {
    let aufloesen: (v: { id: number }) => void = () => {};
    freieZeichenApi.legeFreiesZeichenAn.mockImplementationOnce(
      () => new Promise<{ id: number }>((r) => (aufloesen = r)),
    );
    const { result, rerender, invalidiert } = aufbau();
    act(() => result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, { lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(result.current.zeichenAnPunktLaeuft).toBe(true));
    rerender({ id: 2, ansicht: 5 });
    expect(result.current.zeichenAnPunktLaeuft).toBe(false);
    await act(async () => aufloesen({ id: 9 }));
    await waitFor(() =>
      expect(invalidiert).toHaveBeenCalledWith({ queryKey: einsatzKeys.freieZeichen(1) }),
    );
    expect(invalidiert).not.toHaveBeenCalledWith({ queryKey: einsatzKeys.freieZeichen(2) });
  });

  it('die Ansicht kommt aus dem Aufruf, nicht aus einem späteren Render', async () => {
    freieZeichenApi.legeFreiesZeichenAn.mockClear();
    const { result, rerender } = aufbau();
    act(() => {
      result.current.legeZeichenAnPunkt({ zeichen_spec: STELLE }, { lng: 8.6, lat: 50.1 });
      // Der Wechsel fällt vor die Ausführung der Mutation (sie wartet erst auf `onMutate`).
      rerender({ id: 1, ansicht: 6 });
    });
    await waitFor(() => expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledTimes(1));
    expect(freieZeichenApi.legeFreiesZeichenAn).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ ansicht_id: 5 }),
    );
  });
});

describe('useKartenInteraktion — Auswahl mit oder ohne Anflug (LLH-1751, D4)', () => {
  const UHS = {
    schluessel: 'uhs-1',
    typ: 'uhs',
    id: 1,
    lat: 53.1,
    lon: 8.8,
    label: 'UHS',
    farbe: '#000',
  };
  function rendereMitMarker() {
    return renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [UHS as never] },
          beginneHandlung: () => vi.fn(),
          verwirfHandlung: vi.fn(),
          erfolg: vi.fn(),
        }),
      { wrapper: wrapper() },
    );
  }

  it('ein Tipp auf den Marker wählt aus, setzt kein Anflugziel, nur ein Sichtziel', () => {
    const { result } = rendereMitMarker();
    act(() => result.current.onMarkerWaehlen('uhs-1'));
    expect(result.current.auswahl).toBe('uhs-1');
    expect(result.current.flyToZiel).toBeNull();
    // Sichtziel: die Karte hält den Marker nach dem Öffnen der Leiste im Bild (Review).
    expect(result.current.sichtZiel).toEqual({ lng: 8.8, lat: 53.1 });
  });

  it('ein Treffer der Objektliste wählt aus und fliegt hin', () => {
    const { result } = rendereMitMarker();
    act(() => result.current.onMarkerWaehlen('uhs-1', { anfliegen: true }));
    expect(result.current.auswahl).toBe('uhs-1');
    expect(result.current.flyToZiel).toEqual({ lng: 8.8, lat: 53.1 });
  });
});

describe('useKartenInteraktion — Feld-CAS der Lagewege (LLH-1945)', () => {
  /** Hook mit eigenem Client (Cache vorbelegbar) und antd-`App` für die Rückfrage. */
  function mitCache(vorbelegen: (client: ReturnType<typeof neuerQueryClient>) => void) {
    const client = neuerQueryClient();
    vorbelegen(client);
    const erfolg = vi.fn();
    const fehler = vi.fn();
    const r = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => fehler,
          verwirfHandlung: vi.fn(),
          erfolg,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>
            <App>{children}</App>
          </QueryClientProvider>
        ),
      },
    );
    return { ...r, client, erfolg, fehler };
  }
  const veraltet = () => new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.');
  const einheit = (werte: Record<string, unknown>) => [{ id: 5, ...werte }];

  it('Platzieren schickt den Ort beim Start als erwartet, auch wenn der Cache inzwischen wechselt', async () => {
    einheitenApi.verorteEinheit.mockClear();
    const { result, client, erfolg } = mitCache((c) =>
      c.setQueryData(einsatzKeys.einheiten(1), einheit({ lat: 50, lon: 8 })),
    );
    act(() => result.current.onPlatzierenStart({ typ: 'einheit', id: 5 }));
    // Ein anderer Arbeitsplatz verschiebt währenddessen; der Altwert bleibt der Stand beim Start.
    act(() => client.setQueryData(einsatzKeys.einheiten(1), einheit({ lat: 51, lon: 9 })));
    act(() => result.current.onKarteKlick({ lng: 10, lat: 52 }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    expect(einheitenApi.verorteEinheit).toHaveBeenCalledWith(
      1,
      5,
      { lat: 52, lon: 10 },
      { lat: 50, lon: 8 },
    );
  });

  it('Einsatzort und Betreuungsstelle tragen ihr Koordinatenpaar als erwartet', async () => {
    einsaetzeApi.patcheEinsatz.mockClear();
    betreuungApi.aendereStelle.mockClear();
    const { result, client, erfolg } = mitCache((c) =>
      c.setQueryData(einsatzKeys.einsatz(1), { id: 1, einsatzort_lat: null, einsatzort_lon: null }),
    );
    act(() => result.current.onEinsatzortPlatzieren());
    act(() => result.current.onKarteKlick({ lng: 8.6, lat: 50.1 }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledTimes(1));
    expect(einsaetzeApi.patcheEinsatz).toHaveBeenCalledWith(
      1,
      { einsatzort_lat: 50.1, einsatzort_lon: 8.6 },
      { einsatzort_lat: null, einsatzort_lon: null },
    );
    // Ohne Beobachter räumt der Test-Client den Cache sofort; die Stelle kommt deshalb erst jetzt.
    act(() => {
      client.setQueryData(einsatzKeys.betreuung(1), { stellen: [{ id: 4, lat: 51.9, lon: 8.8 }] });
      result.current.onVerortungsauftragStart({ typ: 'betreuungsstelle', id: 4, zurueck: true });
    });
    act(() => result.current.onKarteKlick({ lng: 8.87, lat: 51.93 }));
    await waitFor(() => expect(betreuungApi.aendereStelle).toHaveBeenCalledTimes(1));
    expect(betreuungApi.aendereStelle).toHaveBeenCalledWith(
      1,
      4,
      { lat: 51.93, lon: 8.87 },
      { lat: 51.9, lon: 8.8 },
    );
  });

  it('409 beim Platzieren: „Verwerfen und neu laden“ lässt die Handlung verfallen, ohne Erfolg', async () => {
    einheitenApi.verorteEinheit.mockClear();
    einheitenApi.verorteEinheit.mockRejectedValueOnce(veraltet());
    einheitenApi.listeEinheiten.mockResolvedValueOnce(einheit({ lat: 51, lon: 9 }));
    const { result, erfolg, fehler } = mitCache((c) =>
      c.setQueryData(einsatzKeys.einheiten(1), einheit({ lat: 50, lon: 8 })),
    );
    act(() => result.current.onPlatzierenStart({ typ: 'einheit', id: 5 }));
    act(() => result.current.onKarteKlick({ lng: 10, lat: 52 }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(result.current.platzierungZiel).toBeNull());
    expect(einheitenApi.verorteEinheit).toHaveBeenCalledTimes(1);
    expect(erfolg).not.toHaveBeenCalled();
    expect(fehler).not.toHaveBeenCalled();
    expect(result.current.verortetZiel).toBeNull();
  });

  it('409 beim Platzieren: „Meine Änderung übernehmen“ schreibt ohne Altwert', async () => {
    einsatzFahrzeugeApi.verorteFahrzeug.mockClear();
    einsatzFahrzeugeApi.verorteFahrzeug.mockRejectedValueOnce(veraltet());
    einsatzFahrzeugeApi.listeEinsatzFahrzeuge.mockResolvedValueOnce([{ id: 6, lat: 51, lon: 9 }]);
    const { result, erfolg } = mitCache((c) =>
      c.setQueryData(einsatzKeys.fahrzeuge(1), [{ id: 6, lat: null, lon: null }]),
    );
    act(() => result.current.onPlatzierenStart({ typ: 'fahrzeug', id: 6 }));
    act(() => result.current.onKarteKlick({ lng: 10, lat: 52 }));
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    expect(einsatzFahrzeugeApi.verorteFahrzeug).toHaveBeenNthCalledWith(
      1,
      1,
      6,
      { lat: 52, lon: 10 },
      { lat: null, lon: null },
    );
    expect(einsatzFahrzeugeApi.verorteFahrzeug).toHaveBeenNthCalledWith(
      2,
      1,
      6,
      { lat: 52, lon: 10 },
      undefined,
    );
  });

  it('Symbol: das gespeicherte Zeichen ist der Altwert, ein verworfener 409 quittiert nichts', async () => {
    einsatzPersonalApi.verortePerson.mockClear();
    einsatzPersonalApi.verortePerson.mockRejectedValueOnce(veraltet());
    einsatzPersonalApi.listeFuehrungskraefte.mockResolvedValueOnce([
      { id: 7, tz_fachaufgabe: 'fuehrung' },
    ]);
    let invalidiert: ReturnType<typeof vi.fn> | undefined;
    const { result, erfolg, fehler } = mitCache((c) => {
      c.setQueryData(einsatzKeys.fuehrungskraefte(1), [{ id: 7, tz_fachaufgabe: null }]);
      invalidiert = vi.spyOn(c, 'invalidateQueries') as unknown as ReturnType<typeof vi.fn>;
    });
    const marker: KarteMarker = {
      schluessel: 'fuehrung-7',
      typ: 'fuehrung',
      id: 7,
      lat: 50,
      lon: 8,
      label: 'Kraft',
      farbe: '#000',
    };
    act(() => result.current.aendereSymbol(marker, { tz_fachaufgabe: 'betreuung' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Fachaufgabe von „Kraft“');
    expect(einsatzPersonalApi.verortePerson).toHaveBeenCalledWith(
      1,
      7,
      { tz_fachaufgabe: 'betreuung' },
      { tz_fachaufgabe: null },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    // Die Kette endet mit dem Neuladen des Fachs, ohne Quittung.
    await waitFor(() =>
      expect(invalidiert).toHaveBeenCalledWith({ queryKey: einsatzKeys.fuehrungskraefte(1) }),
    );
    expect(einsatzPersonalApi.verortePerson).toHaveBeenCalledTimes(1);
    expect(erfolg).not.toHaveBeenCalled();
    expect(fehler).not.toHaveBeenCalled();
  });

  it('Abschnittsfläche: Altwert ist die Fläche beim Start des Zeichnens', async () => {
    const POLY: GeoJsonPolygon = {
      type: 'Polygon',
      coordinates: [
        [
          [8, 50],
          [8, 51],
          [9, 51],
          [8, 50],
        ],
      ],
    };
    einsatzabschnitteApi.zeichneAbschnitt.mockClear();
    const { result, client, erfolg } = mitCache((c) =>
      c.setQueryData(einsatzKeys.abschnitte(1), [{ id: 8, flaeche_geojson: 'ALT' }]),
    );
    act(() => result.current.onAbschnittZeichnenStart(8));
    act(() => client.setQueryData(einsatzKeys.abschnitte(1), [{ id: 8, flaeche_geojson: 'NEU' }]));
    act(() => result.current.onFlaecheGezeichnet(POLY));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Fläche gespeichert'));
    expect(einsatzabschnitteApi.zeichneAbschnitt).toHaveBeenCalledWith(
      1,
      8,
      { flaeche_geojson: JSON.stringify(POLY) },
      { flaeche_geojson: 'ALT' },
    );
  });
});

describe('useKartenInteraktion — Feld-CAS an Flächen, Zeichen und Orten (LLH-2745)', () => {
  function mitCache(vorbelegen: (client: ReturnType<typeof neuerQueryClient>) => void = () => {}) {
    const client = neuerQueryClient();
    vorbelegen(client);
    const erfolg = vi.fn();
    const fehler = vi.fn();
    const r = renderHook(
      () =>
        useKartenInteraktion({
          einsatzId: 1,
          darfSchreiben: true,
          waehlbarRef: { current: [] },
          beginneHandlung: () => fehler,
          verwirfHandlung: vi.fn(),
          erfolg,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>
            <App>{children}</App>
          </QueryClientProvider>
        ),
      },
    );
    return { ...r, client, erfolg, fehler };
  }
  const veraltet = () => new ApiError(409, 'Das Feld wurde zwischenzeitlich geändert.');
  const ZONE = {
    id: 7,
    einsatz_id: 1,
    typ: 'absperrbereich',
    geometrie_typ: 'Polygon',
    geometrie: '{"type":"Polygon","coordinates":[]}',
    label: 'Nord',
    farbe: null,
    notiz: null,
    gefahrengebiet_id: null,
    ansicht_id: null,
    evakuierungsbezirk_id: null,
    kreis_mitte_lat: null,
    kreis_mitte_lon: null,
    kreis_radius_m: null,
    erstellt_at: '',
    erstellt_von: 1,
    geaendert_at: '',
  } as LageZone;

  it('UHS verorten trägt den Ort beim Start als erwartet', async () => {
    einsatzUhsApi.aktualisiereUhs.mockClear();
    const { result, client, erfolg } = mitCache();
    act(() => {
      client.setQueryData(einsatzKeys.uhs(1), [{ id: 2, lat: 50, lon: 8 }]);
      result.current.onPlatzierenStart({ typ: 'uhs', id: 2 });
    });
    act(() => result.current.onKarteKlick({ lng: 9, lat: 51 }));
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Objekt verortet'));
    expect(einsatzUhsApi.aktualisiereUhs).toHaveBeenCalledWith(1, 2, {
      lat: 51,
      lon: 9,
      erwartet: { lat: 50, lon: 8 },
    });
  });

  it('Fläche im Inspector: der gesehene Stand geht als erwartet, ein verworfener 409 quittiert nichts', async () => {
    lagezonenApi.aktualisiereZone.mockClear();
    lagezonenApi.aktualisiereZone.mockRejectedValueOnce(veraltet());
    lagezonenApi.listeZonen.mockResolvedValueOnce([{ ...ZONE, label: 'Fremd' }]);
    const { result, erfolg, fehler } = mitCache();
    let ergebnis: Promise<unknown> | undefined;
    act(() => {
      ergebnis = result.current.zoneAendern(7, { label: 'Süd' }, ZONE);
    });
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Bezeichnung von „Nord“ inzwischen: „Fremd“');
    expect(lagezonenApi.aktualisiereZone).toHaveBeenCalledWith(1, 7, {
      label: 'Süd',
      erwartet: { label: 'Nord' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await expect(ergebnis).resolves.toBe('verworfen');
    expect(lagezonenApi.aktualisiereZone).toHaveBeenCalledTimes(1);
    expect(erfolg).not.toHaveBeenCalled();
    expect(fehler).not.toHaveBeenCalled();
  });

  it('Fläche: „Meine Änderung übernehmen“ schreibt ohne Altwert und quittiert', async () => {
    lagezonenApi.aktualisiereZone.mockClear();
    lagezonenApi.aktualisiereZone.mockRejectedValueOnce(veraltet());
    lagezonenApi.listeZonen.mockResolvedValueOnce([{ ...ZONE, notiz: 'fremd' }]);
    const { result, erfolg } = mitCache();
    let ergebnis: Promise<unknown> | undefined;
    act(() => {
      ergebnis = result.current.zoneAendern(7, { notiz: 'meins' }, ZONE);
    });
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await expect(ergebnis).resolves.toBe('gespeichert');
    expect(lagezonenApi.aktualisiereZone).toHaveBeenNthCalledWith(2, 1, 7, { notiz: 'meins' });
    expect(erfolg).toHaveBeenCalledWith('Zone gespeichert');
  });

  it('Zeichen: die gesehene Bezeichnung geht als erwartet', async () => {
    freieZeichenApi.aktualisiereFreiesZeichen.mockClear();
    const { result, erfolg } = mitCache();
    const zeichen = { id: 42, label: 'Alt', zeichen_spec: '{"v":1}' } as FreiesZeichen;
    await act(() => result.current.zeichenAendern(42, { label: 'Neu' }, zeichen));
    expect(freieZeichenApi.aktualisiereFreiesZeichen).toHaveBeenCalledWith(1, 42, {
      label: 'Neu',
      erwartet: { label: 'Alt' },
    });
    expect(erfolg).toHaveBeenCalledWith('Taktisches Zeichen gespeichert');
  });

  it('Verortung löschen (Schaden) trägt den Ort im Cache als erwartet', async () => {
    einsatzSchadenApi.aktualisiereSchaden.mockClear();
    const { result, client, erfolg } = mitCache();
    act(() => {
      client.setQueryData(einsatzKeys.schadenMarker(1), [{ id: 3, lat: 50.5, lon: 8.5 }]);
      result.current.loescheVerortung({
        schluessel: 'schaden-3',
        typ: 'schaden',
        id: 3,
        lat: 50.5,
        lon: 8.5,
        label: 'S-3',
        farbe: '#000',
      });
    });
    await waitFor(() => expect(erfolg).toHaveBeenCalledWith('Verortung gelöscht'));
    expect(einsatzSchadenApi.aktualisiereSchaden).toHaveBeenCalledWith(1, 3, {
      lat: null,
      lon: null,
      erwartet: { lat: 50.5, lon: 8.5 },
    });
  });
});

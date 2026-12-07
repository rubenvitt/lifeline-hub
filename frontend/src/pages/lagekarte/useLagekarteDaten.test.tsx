import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { theme } from 'antd';
import { http, HttpResponse } from 'msw';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, dehydrate, hydrate } from '@tanstack/react-query';
import { PALETTE } from '@einsatzzeichen/schema';
import type { ReactNode } from 'react';
import { server } from '../../test/server';
import { neuerQueryClient, setzeOnline } from '../../test/utils';
import { einsatzKeys } from '../../api/queryKeys';
import { gefahrengebietStil } from './zonenStil';
import { freigabenFixture } from '../../test/fixtures';
import type { ModulFreigabe } from '../../api/types';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { baueZeichenRegistry, markerIconKey } from './markerIcons';

// darfSchreiben wird im Snapshot-Modus hart auf false gefahren → benutzer egal.
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    benutzer: null,
    laedt: false,
    login: vi.fn(),
    logout: vi.fn(),
    aktualisiere: vi.fn(),
  }),
}));

const ladeLageSnapshot = vi.fn();
vi.mock('../../api/lageSnapshot', () => ({
  ladeLageSnapshot: (...a: unknown[]) => ladeLageSnapshot(...a),
}));

import { useLagekarteDaten } from './useLagekarteDaten';

// Ebene „Betroffene": der MSW-Default meldet jedes Modul frei (`test/server.ts`), die
// Personen-Query läuft also in jedem Live-Test. Vorgaben hier; ein Test kann sie per `server.use`
// überlagern.
beforeEach(() => {
  server.use(
    http.get('/api/incidents/5/persons', () => HttpResponse.json([])),
    // Ebene „Betreuungsstellen": dieselbe Lage, ohne Benutzer ist das Modul frei.
    http.get('/api/incidents/5/care', () => HttpResponse.json({ stellen: [] })),
    // Bezirke für die Bezirksflächen: Modul Evakuierung (LLH-1034).
    http.get('/api/incidents/5/evacuation', () => HttpResponse.json({ bezirke: [] })),
  );
});

function wrapper() {
  const client = neuerQueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

/**
 * Minimal-Snapshot-Dokument: eine Gefahrengebiet-Zone (eingefrorene Warnstufe) + eine verortete
 * Einheit ohne eigene Org → prüft den org_default-Freeze. `stand_at` im echten naiven
 * UTC-Wire-Format (ohne 'T'/'Z').
 */
function dokument(warnstufe: string, ohneGebiete = false) {
  const stand = '2026-07-24 08:00:00';
  return {
    id: 9,
    einsatz_id: 5,
    stand_at: stand,
    schema_version: 1,
    erstellt_von: 1,
    erstellt_at: stand,
    daten: {
      version: 1,
      stand_at: stand,
      org_default: 'thw',
      einsatz: { id: 5 },
      ansichten: [],
      uhs: [],
      schaeden: [],
      einheiten: [
        {
          id: 1,
          name: 'Zug 1',
          typ_label: 'Zug',
          lat: 50.1,
          lon: 8.6,
          tz_fachaufgabe: null,
          tz_organisation: null,
        },
      ],
      fahrzeuge: [],
      fuehrungskraefte: [],
      abschnitte: [],
      freie_zeichen: [],
      lagemeldungen: [],
      bilder: [],
      zonen: [
        {
          id: 1,
          typ: 'gefahrengebiet',
          gefahrengebiet_id: 7,
          geometrie: JSON.stringify({
            type: 'Polygon',
            coordinates: [
              [
                [8.6, 50.1],
                [8.7, 50.1],
                [8.7, 50.2],
                [8.6, 50.1],
              ],
            ],
          }),
          farbe: null,
          label: null,
          ansicht_id: null,
        },
      ],
      gefahrengebiete: ohneGebiete ? [] : [{ id: 7, hoechste_warnstufe: warnstufe }],
    },
  };
}

describe('useLagekarteDaten Standquelle', () => {
  beforeEach(() => ladeLageSnapshot.mockReset());

  it('Historien-Modus sperrt Schreiben und ladt trägt die Snapshot-Query (pending → false)', async () => {
    // Deferred Promise: die Pending-Phase festnageln, sonst griffe waitFor(false) sofort und die
    // `istSnapshot ? snapQuery.isLoading`-Regel bliebe ungetestet.
    let aufloesen!: (v: unknown) => void;
    ladeLageSnapshot.mockReturnValue(
      new Promise((r) => {
        aufloesen = r;
      }),
    );
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    // Solange das Dokument fehlt, muss ladt true sein: die abgeschalteten Live-Queries melden
    // isLoading=false, nur die Snapshot-Query darf das Gate tragen.
    expect(result.current.ladt).toBe(true);
    expect(result.current.darfSchreiben).toBe(false);

    aufloesen(dokument('akut'));
    await waitFor(() => expect(result.current.ladt).toBe(false));
    expect(result.current.darfSchreiben).toBe(false);
    expect(ladeLageSnapshot).toHaveBeenCalledWith(5, 9);
  });

  it('speist die Gefahrengebiet-Warnstufe aus dem eingefrorenen Dokument, nicht aus Live', async () => {
    ladeLageSnapshot.mockResolvedValue(dokument('mittel'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.zonenFeatures.length).toBe(1));
    // Der Token kommt aus demselben Render-Pfad wie im Hook, nicht aus `theme.getDesignToken()` —
    // das wäre eine ungeprüfte Gleichheitsannahme.
    const { result: tk } = renderHook(() => theme.useToken(), { wrapper: wrapper() });
    const token = tk.current.token;
    // Die Zonenfarbe stammt aus der eingefrorenen Warnstufe 'mittel'; läse der Hook live (im
    // Snapshot-Modus undefined → 'keine'), wäre sie eine andere. Nicht auf 'niedrig' vs. 'mittel'
    // umschreiben: beide fallen auf die Rolle `achtung`, die Gegenprobe würde leer.
    expect(result.current.zonenFeatures[0].stil).toEqual(gefahrengebietStil('mittel', token));
    expect(result.current.zonenFeatures[0].stil).not.toEqual(gefahrengebietStil('keine', token));
  });

  // Die Stufe muss auf der Kartenfläche ankommen (LFH-357). `stil` kann sie nicht tragen (je
  // mehrere Stufen auf derselben Rolle); der Text ist der zweite Kanal, geprüft wird die
  // Verdrahtung.
  it('trägt die Warnstufe in die Zonenbeschriftung, nicht nur in die Farbe', async () => {
    ladeLageSnapshot.mockResolvedValue(dokument('mittel'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.zonenFeatures.length).toBe(1));
    // Die Zone hat keinen eigenen Namen (`label: null`), übrig bleibt die Stufe. Erwartung als
    // Literal, nicht über `zonenBeschriftung`, sonst stünden beide Seiten auf derselben Quelle.
    expect(result.current.zonenFeatures[0].label).toBe('mittel');
    // Gegenprobe gegen die Nachbarin auf derselben Farbe — sie muss am Text auseinandergehen.
    expect(result.current.zonenFeatures[0].label).not.toBe('niedrig');
  });

  // Das Ladegate (`ladt`) hängt nicht an der Gefahrengebiete-Query: die Zone wird gezeichnet,
  // während der Nachschlag leer ist oder bleibt. Der Farb-Fallback auf `keine` ist dort richtig;
  // der Text darf die Stufe nicht behaupten.
  it('sagt `unbekannt`, wenn der Gebiets-Nachschlag ins Leere geht — die Farbe bleibt Alarm', async () => {
    ladeLageSnapshot.mockResolvedValue(dokument('mittel', true));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.zonenFeatures.length).toBe(1));
    expect(result.current.zonenFeatures[0].label).toBe('Stufe unbekannt');
    // Zweite Hälfte: der vorsichtshalber rote Fallback ist nicht mitgewandert.
    const { result: tk } = renderHook(() => theme.useToken(), { wrapper: wrapper() });
    expect(result.current.zonenFeatures[0].stil).toEqual(
      gefahrengebietStil('keine', tk.current.token),
    );
  });

  it('speist den org_default aus dem Dokument in die Marker-TZ, nicht aus Live (Review-Fix #4)', async () => {
    ladeLageSnapshot.mockResolvedValue(dokument('mittel'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.alleVerortet.length).toBeGreaterThan(0));
    // Die Einheit hat kein eigenes tz_organisation → ihre TZ nutzt den eingefrorenen org_default
    // 'thw'. Läse der Hook die Live-Org-Query, wäre organisation nicht 'thw'.
    const einheit = result.current.alleVerortet.find((m) => m.schluessel === 'einheit-1');
    expect(einheit?.tz?.organisation).toBe('thw');
  });
});

/**
 * Der benannte Quellenkatalog (LFH-331). Geprüft werden die Zuordnung Query → Name und die
 * Trennlinie Lagebild/Render-Kontext.
 */
/** Eine Rückmeldung (LFH-610) — Form von `GET …/meldungen/rueckmeldungen`. */
const RUECKMELDUNGEN = {
  frist_min: 60,
  einheiten: [
    {
      bezug_id: 1,
      meldung_id: 3,
      lfd_nr: 3,
      ereigniszeit: '2026-09-21 12:11:00',
      inhalt: 'Verbau hält',
      meldeweg: 'funk',
      faellig_at: '2026-09-21 13:11:00',
    },
  ],
  abschnitte: [],
};

describe('useLagekarteDaten fehlerhafteQuellen', () => {
  it('nennt die gescheiterten Lagebild-Quellen — und KEINEN Render-Kontext', async () => {
    // Zwei Lagebild-Quellen scheitern (uhs, zonen) und alle drei Render-Kontext-Quellen
    // (Organisation, Karten-Config, Einstellungen). Nur die zwei stehen in der Meldung; wäre der
    // Render-Kontext im Katalog, käme die Liste auf fünf.
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/incidents/5/uhs', () => new HttpResponse(null, { status: 500 })),
      http.get('/api/incidents/5/zones', () => new HttpResponse(null, { status: 500 })),
      http.get('/api/organization', () => new HttpResponse(null, { status: 500 })),
      http.get('/api/map/config', () => new HttpResponse(null, { status: 500 })),
      http.get('/api/incidents/5/settings', () => new HttpResponse(null, { status: 500 })),
      // 403 auf die Rückmeldungen ist für Rollen ohne „Meldungen" der Normalfall und gehört nicht
      // in den Katalog.
      http.get('/api/incidents/5/reports/check-ins', () => new HttpResponse(null, { status: 403 })),
      ...[
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/units',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
    );
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toHaveLength(2));
    expect(result.current.fehlerhafteQuellen).toEqual(['Unfallhilfsstellen', 'Zonen']);
    // Und das Paneel bekommt keine Rückmeldungen — kein Block statt eines erfundenen.
    expect(result.current.rohdaten.rueckmeldungen).toBeUndefined();
  });

  it('ist bei vollständigem Abruf leer', async () => {
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/organization', () =>
        HttpResponse.json({ id: 1, name: 'Org', tz_organisation: null }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/units',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
    );
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.ladt).toBe(false));
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    // Live: die Rückmeldungen reichen bis ins Paneel „Ausgewählt" durch.
    await waitFor(() => expect(result.current.rohdaten.rueckmeldungen).toEqual(RUECKMELDUNGEN));
  });

  it('spiegelt im Historien-Modus die EINE aktive Quelle, nicht die abgeschalteten Live-Quellen', async () => {
    // Dieselbe Weiche wie bei `ladt`: im Snapshot-Modus sind die Live-Queries abgeschaltet und
    // melden nie einen Fehler; die Aussage kann nur das Dokument treffen.
    ladeLageSnapshot.mockRejectedValue(new Error('weg'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Gesicherter Stand']));
  });
});

describe('useLagekarteDaten ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  /** Kaltstart ohne Netz: vorbelegt ist nur, was das vorgehaltene Lagebild mitbringt. */
  function ohneNetz(vorbelegt: [readonly unknown[], unknown][]) {
    const client = neuerQueryClient();
    for (const [key, daten] of vorbelegt) {
      client.setQueryDefaults(key, { staleTime: Infinity });
      client.setQueryData(key, daten);
    }
    setzeOnline(false);
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
  }

  it('nennt angehaltene Quellen ohne Stand im Ausfall, vorgehaltene nicht', async () => {
    const { result } = ohneNetz([
      [einsatzKeys.einsatz(5), { id: 5, bezeichnung: 'T', status: 'aktiv' }],
      [einsatzKeys.modulFreigaben(5), freigabenFixture()],
      [einsatzKeys.uhs(5), []],
    ]);
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toContain('Einheiten'));
    expect(result.current.fehlerhafteQuellen).toEqual(
      expect.arrayContaining(['Schäden', 'Zonen', 'Betroffene', 'Betreuungsstellen']),
    );
    expect(result.current.fehlerhafteQuellen).not.toContain('Unfallhilfsstellen');
    expect(result.current.fehlerhafteQuellen).not.toContain('Einsatzdaten');
    expect(result.current.fehlerhafteQuellen).not.toContain('Berechtigungen');
    // Die Karte wartet nicht endlos: angehalten zählt wie gescheitert.
    expect(result.current.markerLaden).toBe(false);
  });

  it('ohne Freigaben stehen die „Berechtigungen“ im Ausfall', async () => {
    const { result } = ohneNetz([
      [einsatzKeys.einsatz(5), { id: 5, bezeichnung: 'T', status: 'aktiv' }],
    ]);
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toContain('Berechtigungen'));
    expect(result.current.fehlerhafteQuellen).not.toContain('Einsatzdaten');
    // Wie gescheiterte Freigaben: die Startansicht wartet nicht auf ein Netz.
    expect(result.current.markerLaden).toBe(false);
  });
});

/**
 * `markerLaden`: die Startansicht entscheidet erst über das vollständige Markerbild. `ladt` hängt
 * nur an Einsatz und Config und wäre dafür zu früh.
 */
describe('useLagekarteDaten markerLaden', () => {
  it('bleibt wahr, solange eine Marker-Quelle lädt — auch wenn `ladt` schon fertig ist', async () => {
    let freigeben: () => void = () => {};
    const gesperrt = new Promise<void>((r) => {
      freigeben = r;
    });
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/units', async () => {
        await gesperrt;
        return HttpResponse.json([]);
      }),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
    );
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.ladt).toBe(false));
    expect(result.current.markerLaden).toBe(true);
    freigeben();
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
  });
});

/**
 * Ebene „Betroffene": die Zugriffsgrenze sitzt an der Personen-Query. Die Tests zählen deshalb die
 * Requests an `…/personen` mit — „nichts gezeichnet" allein belegte nicht, dass auch nichts geladen
 * wurde.
 */
describe('useLagekarteDaten Betroffene (LFH-648)', () => {
  const PERSON = {
    id: 11,
    einsatz_id: 5,
    registrier_nr: 42,
    status: 'betroffen',
    name: 'Kowalski',
    vorname: 'Anna',
    aktuelle_sichtung: 'sk2',
    antreff_lat: 50.05,
    antreff_lon: 8.55,
    storniert_at: null,
    versorgung: 'offen',
  };

  /** Alle Live-Quellen gesund; Freigaben und Personen je Fall. Liefert den Personen-Zähler. */
  function handler(freigaben: Record<string, Partial<ModulFreigabe>>, personen: () => Response) {
    const zaehler = { personen: 0, freigaben: 0 };
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/organization', () =>
        HttpResponse.json({ id: 1, name: 'Org', tz_organisation: null }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/units',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
      http.get('/api/incidents/5/module-access', () => {
        zaehler.freigaben += 1;
        return HttpResponse.json(freigabenFixture(freigaben));
      }),
      http.get('/api/incidents/5/persons', () => {
        zaehler.personen += 1;
        return personen();
      }),
    );
    return zaehler;
  }

  function render() {
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
  }

  it('frei: Personen kommen als eigene Liste — NICHT in `alleVerortet`', async () => {
    const z = handler({}, () => HttpResponse.json([PERSON]));
    const { result } = render();
    await waitFor(() => expect(result.current.personenVerortet).toHaveLength(1));
    expect(result.current.personenZugriff).toBe('frei');
    expect(result.current.personenVerortet[0]).toMatchObject({
      schluessel: 'person-11',
      typ: 'person',
      label: 'R-042 · SK II',
    });
    // Startausschnitt und Kopfzahl hängen an `alleVerortet` — Personen dürfen dort nie landen.
    expect(result.current.alleVerortet.some((m) => m.typ === 'person')).toBe(false);
    expect(z.personen).toBe(1);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('abgeschlossene Patienten stehen nicht auf der Karte (LLH-1332)', async () => {
    handler({}, () =>
      HttpResponse.json([
        PERSON,
        { ...PERSON, id: 12, registrier_nr: 43, versorgung: 'unterwegs' },
        { ...PERSON, id: 13, registrier_nr: 44, versorgung: 'abgeschlossen' },
      ]),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.personenVerortet).toHaveLength(2));
    expect(result.current.personenVerortet.map((m) => m.schluessel)).toEqual([
      'person-11',
      'person-12',
    ]);
  });

  it('Modul im Einsatz ausgeblendet: „ausgeblendet" und KEIN Request an …/personen', async () => {
    const z = handler({ personen: { sichtbar: false, zugriff: false } }, () =>
      HttpResponse.json([PERSON]),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.ladt).toBe(false));
    await waitFor(() => expect(result.current.personenZugriff).toBe('ausgeblendet'));
    expect(result.current.personenVerortet).toEqual([]);
    expect(z.personen).toBe(0);
  });

  it('Server verweigert das Modul (etwa per Org-Vorgabe): „gesperrt" und KEIN Request', async () => {
    const z = handler({ personen: { zugriff: false } }, () => HttpResponse.json([PERSON]));
    const { result } = render();
    await waitFor(() => expect(result.current.personenZugriff).toBe('gesperrt'));
    expect(result.current.personenVerortet).toEqual([]);
    expect(z.personen).toBe(0);
  });

  it('Liste kommt trotz Freigabe mit 403 (veraltete Freigabe): „gesperrt", keine Marker, KEIN Ausfall', async () => {
    const z = handler({}, () => new HttpResponse(null, { status: 403 }));
    const { result } = render();
    await waitFor(() => expect(result.current.personenZugriff).toBe('gesperrt'));
    expect(result.current.personenVerortet).toEqual([]);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    expect(z.personen).toBe(1);
  });

  it('echter Ausfall (500) bei freiem Modul: „Betroffene" steht im Ausfall, keine Altdaten', async () => {
    handler({}, () => new HttpResponse(null, { status: 500 }));
    const { result } = render();
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Betroffene']));
    expect(result.current.personenZugriff).toBe('frei');
    expect(result.current.personenVerortet).toEqual([]);
  });

  it('Historien-Modus: „rueckblick", keine Personen, kein Request', async () => {
    const z = handler({}, () => HttpResponse.json([PERSON]));
    ladeLageSnapshot.mockResolvedValue(dokument('keine'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.personenZugriff).toBe('rueckblick'));
    expect(result.current.personenVerortet).toEqual([]);
    expect(z.personen).toBe(0);
  });

  it('Historien-Modus mit ausgeblendetem Modul: keine Zeile, nicht „rueckblick"', async () => {
    // Die Freigaben sind Render-Kontext und laden auch im Rückblick; ohne sie wäre „ausgeblendet"
    // hier der triviale Ladezustand.
    const z = handler({ personen: { sichtbar: false, zugriff: false } }, () =>
      HttpResponse.json([PERSON]),
    );
    ladeLageSnapshot.mockResolvedValue(dokument('keine'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(z.freigaben).toBe(1));
    await waitFor(() => expect(result.current.ladt).toBe(false));
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.personenZugriff).toBe('ausgeblendet');
  });
});

describe('useLagekarteDaten Betreuungsstellen (LFH-673)', () => {
  const STELLE = {
    id: 21,
    einsatz_id: 5,
    bezeichnung: 'NU Turnhalle Nord',
    art: 'notunterkunft',
    status: 'in_betrieb',
    lat: 50.02,
    lon: 8.51,
    angelegt_at: '2026-09-24 08:00:00',
  };
  const UNVERORTET = {
    ...STELLE,
    id: 22,
    bezeichnung: 'AS Rathaus',
    lat: undefined,
    lon: undefined,
  };

  /** Alle Live-Quellen gesund; Overrides und Betreuung je Fall. Liefert den Abrufzähler. */
  function handler(freigaben: Record<string, Partial<ModulFreigabe>>, betreuung: () => Response) {
    const zaehler = { betreuung: 0, evakuierung: 0 };
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/organization', () =>
        HttpResponse.json({ id: 1, name: 'Org', tz_organisation: null }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/units',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
      http.get('/api/incidents/5/module-access', () =>
        HttpResponse.json(freigabenFixture(freigaben)),
      ),
      http.get('/api/incidents/5/care', () => {
        zaehler.betreuung += 1;
        return betreuung();
      }),
      // Dieselbe Antwort trägt die Bezirke; seit LLH-1034 liest die Karte sie aus dem Modul
      // Evakuierung. Ein Feld zu viel stört keine der beiden Abfragen.
      http.get('/api/incidents/5/evacuation', () => {
        zaehler.evakuierung += 1;
        return betreuung();
      }),
    );
    return zaehler;
  }

  function render() {
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
  }

  it('frei: verortete Stelle in `alleVerortet`, unverortete in „Nicht verortet", Rohdaten fürs Raster', async () => {
    handler({}, () => HttpResponse.json({ stellen: [STELLE, UNVERORTET] }));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(true),
    );
    expect(result.current.betreuungZugriff).toBe('frei');
    expect(result.current.alleVerortet.find((m) => m.typ === 'betreuungsstelle')).toMatchObject({
      schluessel: 'betreuungsstelle-21',
      label: 'NU Turnhalle Nord',
    });
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'betreuungsstelle',
      id: 22,
      label: 'AS Rathaus',
    });
    expect(result.current.rohdaten.betreuungsstellen).toHaveLength(2);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('Server verweigert das Modul: „gesperrt" und KEIN Request an …/betreuung', async () => {
    const z = handler({ betreuung: { zugriff: false } }, () =>
      HttpResponse.json({ stellen: [STELLE] }),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.betreuungZugriff).toBe('gesperrt'));
    await waitFor(() => expect(result.current.ladt).toBe(false));
    expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
    expect(z.betreuung).toBe(0);
  });

  it('Server lehnt mit 403 ab: „gesperrt", keine Marker, KEIN Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 403 }));
    const { result } = render();
    await waitFor(() => expect(result.current.betreuungZugriff).toBe('gesperrt'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('echter Ausfall (500) bei freiem Modul: „Betreuungsstellen" und „Evakuierungsbezirke" stehen im Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 500 }));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.fehlerhafteQuellen).toEqual([
        'Betreuungsstellen',
        'Evakuierungsbezirke',
      ]),
    );
    expect(result.current.betreuungZugriff).toBe('frei');
    expect(result.current.nichtVerortetAlle.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
  });

  it('Historien-Modus: Stellen kommen aus dem Dokument, kein Live-Request', async () => {
    const z = handler({}, () => HttpResponse.json({ bezirke: [], stellen: [] }));
    const doc = dokument('keine');
    ladeLageSnapshot.mockResolvedValue({
      ...doc,
      daten: { ...doc.daten, betreuungsstellen: [STELLE] },
    });
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.schluessel === 'betreuungsstelle-21')).toBe(
        true,
      ),
    );
    expect(z.betreuung).toBe(0);
  });

  it('Historien-Modus mit altem Dokument ohne Feld: keine Stellen, kein Fehler', async () => {
    handler({}, () => HttpResponse.json({ bezirke: [], stellen: [] }));
    ladeLageSnapshot.mockResolvedValue(dokument('keine'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.ladt).toBe(false));
    await waitFor(() => expect(result.current.betreuungZugriff).toBe('frei'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('Bezirksfläche: beschriftet mit Bezirk und Räumung — live wie im Rückblick', async () => {
    const BEZIRK = {
      id: 31,
      einsatz_id: 5,
      bezeichnung: 'Uferstraße 12–40',
      plan_personen: 640,
      plan_erhebung: 'geschaetzt',
      raeumung: 'laeuft',
      flaechen: 1,
      angelegt_at: '',
    };
    const ZONE = {
      id: 41,
      einsatz_id: 5,
      typ: 'evakuierungsbezirk',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: null,
      evakuierungsbezirk_id: 31,
    };
    handler({}, () => HttpResponse.json({ bezirke: [BEZIRK], stellen: [] }));
    server.use(http.get('/api/incidents/5/zones', () => HttpResponse.json([ZONE])));
    const live = render();
    await waitFor(() =>
      expect(live.result.current.zonenFeatures[0]?.label).toBe('Uferstraße 12–40 · Räumung: läuft'),
    );
    expect(live.result.current.bezirke).toHaveLength(1);

    const doc = dokument('keine');
    ladeLageSnapshot.mockResolvedValue({
      ...doc,
      daten: {
        ...doc.daten,
        zonen: [ZONE],
        evakuierungsbezirke: [{ ...BEZIRK, raeumung: 'geraeumt' }],
      },
    });
    const rueck = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(rueck.result.current.zonenFeatures[0]?.label).toBe(
        'Uferstraße 12–40 · Räumung: geräumt',
      ),
    );
  });

  it('Rechteverlust bei gefülltem Cache: Stellen und Bezirke verschwinden trotz Altstand', async () => {
    const BEZIRK = {
      id: 31,
      einsatz_id: 5,
      bezeichnung: 'Uferstraße 12–40',
      plan_personen: 640,
      plan_erhebung: 'geschaetzt',
      raeumung: 'laeuft',
      flaechen: 0,
      angelegt_at: '',
    };
    handler({}, () => HttpResponse.json({ bezirke: [BEZIRK], stellen: [STELLE] }));
    const client = neuerQueryClient();
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(true),
    );
    expect(result.current.bezirke).toHaveLength(1);
    // Die Leitung sperrt die Betreuung; die Freigaben laden neu, der Betreuungs-Cache bleibt stehen.
    server.use(
      http.get('/api/incidents/5/module-access', () =>
        HttpResponse.json(freigabenFixture({ betreuung: { zugriff: false } })),
      ),
    );
    await client.invalidateQueries({ queryKey: ['einsatz-modul-freigaben', 5] });
    await waitFor(() => expect(result.current.betreuungZugriff).toBe('gesperrt'));
    expect(client.getQueryData(['einsatz-betreuung', 5])).toBeTruthy(); // Vorbedingung: Altstand
    expect(result.current.alleVerortet.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
    expect(result.current.nichtVerortetAlle.some((m) => m.typ === 'betreuungsstelle')).toBe(false);
    expect(result.current.rohdaten.betreuungsstellen).toEqual([]);
    // Zwei Module (LLH-1034): die Bezirke hängen an der Evakuierung und bleiben.
    expect(result.current.bezirke).toHaveLength(1);

    // Erst die gesperrte Evakuierung nimmt sie, trotz Altstand im Cache.
    server.use(
      http.get('/api/incidents/5/module-access', () =>
        HttpResponse.json(
          freigabenFixture({ betreuung: { zugriff: false }, evakuierung: { zugriff: false } }),
        ),
      ),
    );
    await client.invalidateQueries({ queryKey: ['einsatz-modul-freigaben', 5] });
    await waitFor(() => expect(result.current.evakuierungZugriff).toBe('gesperrt'));
    expect(client.getQueryData(['einsatz-evakuierung', 5])).toBeTruthy(); // Vorbedingung
    expect(result.current.bezirke).toEqual([]);
  });

  it('wiederhergestellter Stand ohne Server (LLH-1516): Stellen und Bezirke bleiben, beide Quellen stehen im Ausfall', async () => {
    const BEZIRK = {
      id: 31,
      einsatz_id: 5,
      bezeichnung: 'Uferstraße 12–40',
      plan_personen: 640,
      plan_erhebung: 'geschaetzt',
      raeumung: 'laeuft',
      flaechen: 0,
      angelegt_at: '',
    };
    handler({}, () => HttpResponse.error());
    // Der wiederhergestellte Stand (LFH-723): ein eigener Client, sonst räumt `gcTime: 0` ihn ab.
    const quelle = new QueryClient();
    quelle.setQueryData(['einsatz-betreuung', 5], { stellen: [STELLE, UNVERORTET] });
    quelle.setQueryData(['einsatz-evakuierung', 5], { bezirke: [BEZIRK] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    hydrate(client, dehydrate(quelle));
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(result.current.fehlerhafteQuellen).toEqual([
        'Betreuungsstellen',
        'Evakuierungsbezirke',
      ]),
    );
    // „Ein Fehler mit Daten ist ein Stand“ (`offline/AGENTS.md`): der letzte Stand bleibt sichtbar.
    expect(result.current.alleVerortet.find((m) => m.typ === 'betreuungsstelle')).toMatchObject({
      schluessel: 'betreuungsstelle-21',
    });
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'betreuungsstelle',
      id: 22,
      label: 'AS Rathaus',
    });
    expect(result.current.rohdaten.betreuungsstellen).toHaveLength(2);
    expect(result.current.bezirke).toEqual([expect.objectContaining({ id: 31 })]);
    expect(result.current.rohdaten.bezirke).toHaveLength(1);
  });

  it('Bezirksfläche ohne Modulrecht: nur das Typwort, keine Bezirksangaben', async () => {
    handler({}, () => new HttpResponse(null, { status: 403 }));
    server.use(
      http.get('/api/incidents/5/zones', () =>
        HttpResponse.json([
          {
            id: 41,
            einsatz_id: 5,
            typ: 'evakuierungsbezirk',
            geometrie_typ: 'Polygon',
            geometrie:
              '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
            label: null,
            evakuierungsbezirk_id: 31,
          },
        ]),
      ),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.evakuierungZugriff).toBe('gesperrt'));
    await waitFor(() => expect(result.current.zonenFeatures[0]?.label).toBe('Evakuierungsbezirk'));
    expect(result.current.bezirke).toEqual([]);
  });
});

/**
 * Ebene „Bereitstellungsräume" (LLH-1107): Grenze an der Datenquelle wie bei den
 * Betreuungsstellen. Die Tests zählen die Requests an `…/bereitstellungsraeume` mit.
 */
describe('useLagekarteDaten Bereitstellungsräume (LLH-1107)', () => {
  const RAUM = {
    id: 31,
    einsatz_id: 5,
    bezeichnung: 'BR Sportplatz',
    status: 'aktiv',
    lat: 50.03,
    lon: 8.52,
    erfasst_at: '2026-10-16 08:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-10-16 08:00:00',
    geaendert_von: 1,
    belegung: { einheiten: 1, fahrzeuge: 3 },
    einheit_ids: [41],
  };
  const UNVERORTET = {
    ...RAUM,
    id: 32,
    bezeichnung: 'BR Nord',
    status: 'geplant',
    lat: undefined,
    lon: undefined,
    belegung: { einheiten: 0, fahrzeuge: 0 },
    einheit_ids: [],
  };
  const EINHEIT = {
    id: 41,
    name: 'Zug 1',
    typ_label: 'Zug',
    ist: { fuehrer: 0, unterfuehrer: 2, mannschaft: 9 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 2, mannschaft: 9 },
  };

  /** Alle Live-Quellen gesund; Freigaben und Räume je Fall. Liefert den Abrufzähler. */
  function handler(freigaben: Record<string, Partial<ModulFreigabe>>, raeume: () => Response) {
    const zaehler = { raeume: 0 };
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/units', () => HttpResponse.json([EINHEIT])),
      http.get('/api/incidents/5/reports/check-ins', () => HttpResponse.json(RUECKMELDUNGEN)),
      http.get('/api/incidents/5/module-access', () =>
        HttpResponse.json(freigabenFixture(freigaben)),
      ),
      http.get('/api/incidents/5/staging-areas', () => {
        zaehler.raeume += 1;
        return raeume();
      }),
    );
    return zaehler;
  }

  function render() {
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
  }

  it('frei: verorteter Raum mit Belegung in `alleVerortet`, unverorteter in „Nicht verortet"', async () => {
    handler({}, () => HttpResponse.json([RAUM, UNVERORTET]));
    const { result } = render();
    await waitFor(() =>
      expect(
        result.current.alleVerortet.find((m) => m.typ === 'bereitstellungsraum')
          ?.beschriftungZusatz,
      ).toBe('0/2/9//11 · 3 Fz'),
    );
    expect(result.current.brZugriff).toBe('frei');
    expect(result.current.alleVerortet.find((m) => m.typ === 'bereitstellungsraum')).toMatchObject({
      schluessel: 'bereitstellungsraum-31',
      label: 'BR Sportplatz',
    });
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'bereitstellungsraum',
      id: 32,
      label: 'BR Nord',
    });
    expect(result.current.rohdaten.bereitstellungsraeume).toHaveLength(2);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('Server verweigert das Modul: „gesperrt", KEIN Request und KEIN Ausfallhinweis', async () => {
    const z = handler({ bereitstellungsraeume: { zugriff: false } }, () =>
      HttpResponse.json([RAUM]),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.brZugriff).toBe('gesperrt'));
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(result.current.alleVerortet.some((m) => m.typ === 'bereitstellungsraum')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    expect(z.raeume).toBe(0);
  });

  it('Modul im Einsatz ausgeblendet: „ausgeblendet" und KEIN Request', async () => {
    const z = handler({ bereitstellungsraeume: { sichtbar: false, zugriff: false } }, () =>
      HttpResponse.json([RAUM]),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(result.current.brZugriff).toBe('ausgeblendet');
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    expect(z.raeume).toBe(0);
  });

  it('Server lehnt mit 403 ab: „gesperrt", keine Marker, KEIN Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 403 }));
    const { result } = render();
    await waitFor(() => expect(result.current.brZugriff).toBe('gesperrt'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'bereitstellungsraum')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('echter Ausfall (500) bei freiem Modul: „Bereitstellungsräume" steht im Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 500 }));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.fehlerhafteQuellen).toEqual(['Bereitstellungsräume']),
    );
    expect(result.current.nichtVerortetAlle.some((m) => m.typ === 'bereitstellungsraum')).toBe(
      false,
    );
  });

  it('wiederhergestellter Stand ohne Server (LLH-1318): Räume bleiben, die Quelle steht im Ausfall', async () => {
    handler({}, () => HttpResponse.error());
    // Der wiederhergestellte Stand (LFH-723): ein eigener Client, sonst räumt `gcTime: 0` ihn ab.
    const quelle = new QueryClient();
    quelle.setQueryData(['einsatz-br', 5], [RAUM, UNVERORTET]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    hydrate(client, dehydrate(quelle));
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(result.current.fehlerhafteQuellen).toEqual(['Bereitstellungsräume']),
    );
    // „Ein Fehler mit Daten ist ein Stand“ (`offline/AGENTS.md`): der letzte Stand bleibt sichtbar.
    expect(result.current.alleVerortet.find((m) => m.typ === 'bereitstellungsraum')).toMatchObject({
      schluessel: 'bereitstellungsraum-31',
    });
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'bereitstellungsraum',
      id: 32,
      label: 'BR Nord',
    });
  });

  it('Historien-Modus: Räume kommen aus dem Dokument, kein Live-Request', async () => {
    const z = handler({}, () => HttpResponse.json([]));
    const doc = dokument('keine');
    ladeLageSnapshot.mockResolvedValue({
      ...doc,
      daten: { ...doc.daten, bereitstellungsraeume: [{ ...RAUM, status: 'geplant' }] },
    });
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(
        result.current.alleVerortet.find((m) => m.schluessel === 'bereitstellungsraum-31'),
      ).toMatchObject({ isGeplant: true, beschriftungZusatz: 'geplant' }),
    );
    expect(z.raeume).toBe(0);
  });

  it('Historien-Modus mit altem Dokument ohne Feld: keine Räume, kein Fehler', async () => {
    handler({}, () => HttpResponse.json([]));
    ladeLageSnapshot.mockResolvedValue(dokument('keine'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.ladt).toBe(false));
    await waitFor(() => expect(result.current.brZugriff).toBe('frei'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'bereitstellungsraum')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });
});

/**
 * Ebene „Tiere" (LLH-1123): dieselbe Grenze wie bei den Bereitstellungsräumen. Die Tests zählen die
 * Requests an `…/tiere` mit.
 */
describe('useLagekarteDaten Tiere (LLH-1123)', () => {
  const VERORTET = {
    id: 21,
    einsatz_id: 5,
    registrier_nr: 3,
    status: 'vermisst',
    spezies: 'katze',
    rufname: 'Minka',
    antreff_lat: 50.03,
    antreff_lon: 8.52,
  };
  const UNVERORTET = { ...VERORTET, id: 22, registrier_nr: 4, status: 'aktiv', spezies: 'hund' };
  delete (UNVERORTET as Partial<typeof VERORTET>).antreff_lat;
  delete (UNVERORTET as Partial<typeof VERORTET>).antreff_lon;
  const ABGESCHLOSSEN = { ...VERORTET, id: 23, registrier_nr: 5, status: 'abgeschlossen' };

  /** Alle Live-Quellen gesund; Freigaben und Tiere je Fall. Liefert den Abrufzähler. */
  function handler(freigaben: Record<string, Partial<ModulFreigabe>>, tiere: () => Response) {
    const zaehler = { tiere: 0, liste: 0 };
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/uhs',
        '/api/incidents/5/damages/marker',
        '/api/incidents/5/units',
        '/api/incidents/5/vehicles',
        '/api/incidents/5/sectors',
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/hazard-areas',
        '/api/incidents/5/situation/reports',
        '/api/incidents/5/map/commanders',
        '/api/incidents/5/reports/check-ins',
      ].map((pfad) => http.get(pfad, () => HttpResponse.json([]))),
      http.get('/api/incidents/5/module-access', () =>
        HttpResponse.json(freigabenFixture(freigaben)),
      ),
      // Die Ebene liest die schmale Marker-Route (LLH-2492), nicht die Tierliste.
      http.get('/api/incidents/5/animals/marker', () => {
        zaehler.tiere += 1;
        return tiere();
      }),
      http.get('/api/incidents/5/animals', () => {
        zaehler.liste += 1;
        return HttpResponse.json([]);
      }),
    );
    return zaehler;
  }

  function render() {
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
  }

  it('frei: verortetes Tier in `alleVerortet`, unverortetes in „Nicht verortet", abgeschlossenes nirgends', async () => {
    handler({}, () => HttpResponse.json([VERORTET, UNVERORTET, ABGESCHLOSSEN]));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.alleVerortet.find((m) => m.typ === 'tier')).toMatchObject({
        schluessel: 'tier-21',
        label: 'T-003 (Katze)',
        beschriftungZusatz: 'vermisst',
      }),
    );
    // Das Zeichen „Tier ohne Zustand“ statt eines Kreises mit „T“ (LLH-1343).
    expect(result.current.alleVerortet.find((m) => m.typ === 'tier')?.kurzzeichen).toBeUndefined();
    expect(result.current.tierZugriff).toBe('frei');
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'tier',
      id: 22,
      label: 'T-004 (Hund)',
    });
    expect(result.current.alleVerortet.some((m) => m.schluessel === 'tier-23')).toBe(false);
    expect(result.current.nichtVerortetAlle.some((m) => m.typ === 'tier' && m.id === 23)).toBe(
      false,
    );
    expect(result.current.rohdaten.tiere).toHaveLength(3);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('liest die Marker-Route und nie die Tierliste (LLH-2492)', async () => {
    const z = handler({}, () => HttpResponse.json([VERORTET]));
    const { result } = render();
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.schluessel === 'tier-21')).toBe(true),
    );
    expect(z.tiere).toBe(1);
    expect(z.liste).toBe(0);
  });

  it('Server verweigert das Modul: „gesperrt", KEIN Request und KEIN Ausfallhinweis', async () => {
    const z = handler({ tiere: { zugriff: false } }, () => HttpResponse.json([VERORTET]));
    const { result } = render();
    await waitFor(() => expect(result.current.tierZugriff).toBe('gesperrt'));
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(result.current.alleVerortet.some((m) => m.typ === 'tier')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    expect(z.tiere).toBe(0);
  });

  it('Modul im Einsatz ausgeblendet: „ausgeblendet" und KEIN Request', async () => {
    const z = handler({ tiere: { sichtbar: false, zugriff: false } }, () =>
      HttpResponse.json([VERORTET]),
    );
    const { result } = render();
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(result.current.tierZugriff).toBe('ausgeblendet');
    expect(result.current.fehlerhafteQuellen).toEqual([]);
    expect(z.tiere).toBe(0);
  });

  it('Server lehnt mit 403 ab: „gesperrt", keine Marker, KEIN Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 403 }));
    const { result } = render();
    await waitFor(() => expect(result.current.tierZugriff).toBe('gesperrt'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'tier')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('echter Ausfall (500) bei freiem Modul: „Tiere" steht im Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 500 }));
    const { result } = render();
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Tiere']));
    expect(result.current.nichtVerortetAlle.some((m) => m.typ === 'tier')).toBe(false);
  });

  it('Neuabruf scheitert mitten in der Sitzung (LLH-1516): die Tiere bleiben, „Tiere“ steht im Ausfall', async () => {
    handler({}, () => HttpResponse.json([VERORTET, UNVERORTET]));
    const client = neuerQueryClient();
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.schluessel === 'tier-21')).toBe(true),
    );
    // Die Leitung bricht weg; der nächste Abruf scheitert, react-query lässt `data` stehen.
    server.use(http.get('/api/incidents/5/animals/marker', () => HttpResponse.error()));
    await client.invalidateQueries({ queryKey: ['einsatz-tier-marker', 5] });
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Tiere']));
    expect(result.current.alleVerortet.some((m) => m.schluessel === 'tier-21')).toBe(true);
    expect(result.current.nichtVerortetAlle).toContainEqual({
      typ: 'tier',
      id: 22,
      label: 'T-004 (Hund)',
    });
    expect(result.current.rohdaten.tiere).toHaveLength(2);
  });

  it('Historien-Modus: Tiere kommen aus dem Dokument, kein Live-Request', async () => {
    const z = handler({}, () => HttpResponse.json([]));
    const doc = dokument('keine');
    ladeLageSnapshot.mockResolvedValue({
      ...doc,
      daten: { ...doc.daten, tiere: [VERORTET] },
    });
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(result.current.alleVerortet.find((m) => m.schluessel === 'tier-21')).toMatchObject({
        lat: 50.03,
        lon: 8.52,
      }),
    );
    expect(z.tiere).toBe(0);
  });

  it('Historien-Modus mit altem Dokument ohne Feld: keine Tiere, kein Fehler', async () => {
    handler({}, () => HttpResponse.json([]));
    ladeLageSnapshot.mockResolvedValue(dokument('keine'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.ladt).toBe(false));
    await waitFor(() => expect(result.current.tierZugriff).toBe('frei'));
    expect(result.current.alleVerortet.some((m) => m.typ === 'tier')).toBe(false);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });
});

/**
 * Modulgrenze der Kartenquellen (LFH-669, Spec `modul-freigabe`): eine Quelle eines fremden Moduls
 * wird nur bei Freigabe des Servers angefragt. Gesperrt ist kein Ausfall. Die Tests zählen die
 * Requests mit — „nichts gezeichnet" allein belegte nicht, dass nichts geladen wurde.
 */
describe('useLagekarteDaten Modulgrenze der Kartenquellen (LFH-669)', () => {
  const GEBUNDEN = [
    '/api/incidents/5/uhs',
    '/api/incidents/5/damages/marker',
    '/api/incidents/5/units',
    '/api/incidents/5/vehicles',
    '/api/incidents/5/sectors',
    '/api/incidents/5/hazard-areas',
    '/api/incidents/5/situation/reports',
    '/api/incidents/5/reports/check-ins',
  ];

  /** Alle Quellen gesund; `freigaben` je Fall (`'fehler'` = 500, `'haengt'` = antwortet nie). */
  function handler(
    freigaben: Record<string, Partial<ModulFreigabe>> | 'fehler' | 'haengt',
    schaeden: () => Response = () => HttpResponse.json([]),
  ) {
    const aufrufe: Record<string, number> = {};
    const zaehle = (pfad: string) => {
      aufrufe[pfad] = (aufrufe[pfad] ?? 0) + 1;
    };
    server.use(
      http.get('/api/incidents/5', () =>
        HttpResponse.json({ id: 5, bezeichnung: 'T', status: 'aktiv' }),
      ),
      http.get('/api/organization', () =>
        HttpResponse.json({ id: 1, name: 'Org', tz_organisation: null }),
      ),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/5/settings', () =>
        HttpResponse.json({ einsatz_id: 5, org_defaults: { org_id: 1 } }),
      ),
      ...[
        '/api/incidents/5/zones',
        '/api/incidents/5/free-symbols',
        '/api/incidents/5/map/commanders',
        ...GEBUNDEN.filter((p) => !p.endsWith('/damages/marker')),
      ].map((pfad) =>
        http.get(pfad, () => {
          zaehle(pfad);
          return HttpResponse.json([]);
        }),
      ),
      http.get('/api/incidents/5/damages/marker', () => {
        zaehle('/api/incidents/5/damages/marker');
        return schaeden();
      }),
      http.get('/api/incidents/5/module-access', async () => {
        if (freigaben === 'fehler') return new HttpResponse(null, { status: 500 });
        if (freigaben === 'haengt') return new Promise<Response>(() => {});
        return HttpResponse.json(freigabenFixture(freigaben));
      }),
    );
    return aufrufe;
  }

  function render() {
    return renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: wrapper(),
    });
  }

  it('Org-Vorgabe sperrt „Schäden": kein Request, keine Schäden, KEIN Ausfall', async () => {
    const aufrufe = handler({ schaeden: { zugriff: false } });
    const { result } = render();
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    // Vorbedingung: die freien Quellen liefen — sonst wäre „kein Request" trivial.
    expect(aufrufe['/api/incidents/5/uhs']).toBe(1);
    expect(aufrufe['/api/incidents/5/damages/marker']).toBeUndefined();
    expect(result.current.rohdaten.schaeden).toEqual([]);
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('ausgeblendete Module werden ebenso wenig angefragt', async () => {
    const aufrufe = handler({
      unfallhilfsstellen: { sichtbar: false, zugriff: false },
      meldungen: { zugriff: false },
    });
    const { result } = render();
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(aufrufe['/api/incidents/5/damages/marker']).toBe(1);
    expect(aufrufe['/api/incidents/5/uhs']).toBeUndefined();
    // Rückmeldungen hängen am Modul „Meldungen": ohne Recht keine Anfrage, keine Daten.
    expect(aufrufe['/api/incidents/5/reports/check-ins']).toBeUndefined();
    expect(result.current.rohdaten.rueckmeldungen).toBeUndefined();
    expect(result.current.fehlerhafteQuellen).toEqual([]);
  });

  it('solange die Freigaben laden, geht keine modulgebundene Liste raus', async () => {
    const aufrufe = handler('haengt');
    const { result } = render();
    await waitFor(() => expect(result.current.ladt).toBe(false));
    // Die Quellen der Seite selbst laufen; die gebundenen warten.
    await waitFor(() => expect(aufrufe['/api/incidents/5/zones']).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    for (const pfad of GEBUNDEN) expect(aufrufe[pfad], pfad).toBeUndefined();
    // Das Markerbild steht noch nicht fest: die Startansicht wartet.
    expect(result.current.markerLaden).toBe(true);
  });

  it('scheitern die Freigaben, nennt der Ausfallhinweis „Berechtigungen" — und lädt nichts Gebundenes', async () => {
    const aufrufe = handler('fehler');
    const { result } = render();
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Berechtigungen']));
    for (const pfad of GEBUNDEN) expect(aufrufe[pfad], pfad).toBeUndefined();
  });

  it('gesperrtes Modul mit Altstand im Cache: keine Daten und KEIN alter Datenstand', async () => {
    handler({ schaeden: { zugriff: false } });
    // `new QueryClient()`-Verhalten über eigenen Client: der Altstand muss den ersten await
    // überleben. Literaler Key, nicht die Factory.
    const client = new QueryClient();
    client.setQueryData(['einsatz-schaeden-marker', 5], [{ id: 1 }], { updatedAt: 1_000 });
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.markerLaden).toBe(false));
    expect(result.current.rohdaten.schaeden).toEqual([]);
    // Der Datenstand nennt nur, was die Karte zeigt — nicht den Zeitstempel der verdeckten Liste.
    expect(result.current.datenstand).toBeGreaterThan(1_000);
  });

  it('freies Modul mit echtem Ausfall bleibt ein Ausfall', async () => {
    handler({}, () => new HttpResponse(null, { status: 500 }));
    const { result } = render();
    await waitFor(() => expect(result.current.fehlerhafteQuellen).toEqual(['Schäden']));
  });
});

/**
 * LFH-836, Aufgabe 3.4 (design.md D5): Lage-Snapshots und Offline-Stände behalten freie Zeichen im
 * Altformat. Beide zeichnen über den Leseadapter nach der neuen Darstellung (`ez|`), nicht über
 * das Altpaket.
 */
describe('useLagekarteDaten freie Zeichen im Altformat (LFH-836)', () => {
  const ALTZEICHEN = {
    id: 3,
    einsatz_id: 5,
    lat: 50.1,
    lon: 8.6,
    grundzeichen: 'gefahr',
    organisation: null,
    fachaufgabe: null,
    symbol: 'abc',
    einheit: null,
    funktion: null,
    farbe: '#cc0000',
    label: 'Leck',
    ansicht_id: null,
    erstellt_von: 1,
    erstellt_at: '2026-07-24 08:00:00',
    geaendert_at: '2026-07-24 08:00:00',
  };
  const erwartet = freiesZeichen(ALTZEICHEN);

  it('ein eingefrorener Snapshot mit Altfeldern zeichnet nach neuer Darstellung', async () => {
    const dok = dokument('keine');
    ladeLageSnapshot.mockResolvedValue({
      ...dok,
      daten: { ...dok.daten, freie_zeichen: [ALTZEICHEN] },
    });
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.typ === 'freies_zeichen')).toBe(true),
    );
    const marker = result.current.alleVerortet.find((m) => m.schluessel === 'freies_zeichen-3')!;
    expect(erwartet.schluessel.startsWith('ez|')).toBe(true);
    expect(markerIconKey(marker)).toBe(erwartet.schluessel);
    // Rote Gefahr aus dem Altbestand: Palettenrot (D6), nicht die alte Hexfarbe.
    expect(marker.farbe).toBe(PALETTE.rot);
    expect(baueZeichenRegistry([marker]).get(erwartet.schluessel)).toBe(erwartet.drawing);
  });

  it('ein Offline-Stand mit Altfeldern zeichnet ebenso', async () => {
    server.use(http.get('/api/incidents/5/free-symbols', () => HttpResponse.error()));
    // Der wiederhergestellte Stand (LFH-723): ein eigener Client, sonst räumt `gcTime: 0` ihn ab.
    const quelle = new QueryClient();
    quelle.setQueryData(['einsatz-freie-zeichen', 5], [ALTZEICHEN]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    hydrate(client, dehydrate(quelle));
    const { result } = renderHook(() => useLagekarteDaten({ einsatzId: 5, zeigeZonen: true }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() =>
      expect(result.current.alleVerortet.some((m) => m.typ === 'freies_zeichen')).toBe(true),
    );
    const marker = result.current.alleVerortet.find((m) => m.schluessel === 'freies_zeichen-3')!;
    expect(markerIconKey(marker)).toBe(erwartet.schluessel);
    expect(baueZeichenRegistry([marker]).get(erwartet.schluessel)).toBe(erwartet.drawing);
  });
});

describe('useLagekarteDaten Alter der Einwurf-Position im Lagestand (LLH-2091)', () => {
  function stand(aktualisiert: string) {
    const d = dokument('akut');
    (d.daten as unknown as { fahrzeuge: unknown[] }).fahrzeuge = [
      {
        id: 3,
        funkrufname: 'Florian 1',
        lat: 50.2,
        lon: 8.7,
        tz_fachaufgabe: null,
        tz_organisation: null,
        status_farbe: '#123456',
        position_quelle: 'einwurf',
        position_aktualisiert_at: aktualisiert,
      },
    ];
    return d;
  }
  const marke = (r: {
    current: {
      alleVerortet: Array<{ schluessel: string; untertitel?: string; deckkraft?: number }>;
    };
  }) => r.current.alleVerortet.find((m) => m.schluessel === 'fahrzeug-3');

  it('altert die Position gegen den Zeitpunkt des Lagestands, nicht gegen die Uhr', async () => {
    // Stand 08:00, Messung 07:58: damals frisch, obwohl heute lange her.
    ladeLageSnapshot.mockResolvedValue(stand('2026-07-24 07:58:00'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(marke(result)?.untertitel).toBeDefined());
    expect(marke(result)?.untertitel).toBe('Ortung · vor 2 min');
    expect(marke(result)?.deckkraft).toBeUndefined();
  });

  it('zeigt im Lagestand blass, wenn die Messung schon beim Sichern 5 Minuten alt war', async () => {
    ladeLageSnapshot.mockResolvedValue(stand('2026-07-24 07:55:00'));
    const { result } = renderHook(
      () =>
        useLagekarteDaten({ einsatzId: 5, zeigeZonen: true, quelle: { typ: 'snapshot', id: 9 } }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(marke(result)?.untertitel).toBeDefined());
    expect(marke(result)?.untertitel).toBe('Ortung · vor 5 min');
    expect(marke(result)?.deckkraft).toBe(0.5);
  });
});

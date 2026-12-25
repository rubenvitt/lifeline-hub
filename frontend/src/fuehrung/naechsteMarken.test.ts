import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { Abloesung, Auftrag, Erinnerung, PegelAnzeige } from '../api/types';
import { lagebesprechungZustand } from '../lagebesprechung/lagebesprechungZustand';
import {
  markenBewertung,
  markenPfad,
  naechsteMarken,
  zeitpunkt,
  type Marke,
} from './naechsteMarken';

dayjs.extend(utc);

/** Feste Uhr: 14:00 UTC. Wire-Strings sind UTC ohne Zone. */
const JETZT = dayjs.utc('2026-09-21 14:00:00');
const vor = (min: number) => JETZT.subtract(min, 'minute').format('YYYY-MM-DD HH:mm:ss');
const nach = (min: number) => JETZT.add(min, 'minute').format('YYYY-MM-DD HH:mm:ss');

let naechsteId = 1;
const auftrag = (over: Partial<Auftrag> = {}): Auftrag =>
  ({
    id: naechsteId++,
    auftrag_text: 'Deich sichern',
    bearbeitungsstatus: 'offen',
    ist_ueberfaellig: false,
    frist_at: null,
    ...over,
  }) as unknown as Auftrag;

describe('zeitpunkt', () => {
  it('liest Wire-Zeit als UTC, nicht als Ortszeit', () => {
    expect(zeitpunkt('2026-09-21 14:00:00')!.toISOString()).toBe('2026-09-21T14:00:00.000Z');
    expect(zeitpunkt(null)).toBeNull();
    expect(zeitpunkt('kaputt')).toBeNull();
  });
});

describe('Nächste Marken', () => {
  it('bewertet Zeit: überfällig alarm, unter 30 min achtung, sonst neutral — mit Wort', () => {
    expect(markenBewertung(JETZT.subtract(1, 'minute'), JETZT)).toEqual({
      ton: 'alarm',
      wort: 'überfällig',
    });
    expect(markenBewertung(JETZT, JETZT).ton).toBe('alarm');
    expect(markenBewertung(JETZT.add(29, 'minute'), JETZT)).toEqual({
      ton: 'achtung',
      wort: 'in 29 min',
    });
    expect(markenBewertung(JETZT.add(30, 'minute'), JETZT)).toEqual({
      ton: 'neutral',
      wort: 'in 30 min',
    });
    expect(markenBewertung(JETZT.add(20, 'second'), JETZT).wort).toBe('in < 1 min');
  });

  it('eine verstrichene Erinnerung heißt „fällig“ in Achtung wie im Abschnitt Erinnerungen (LLH-1749)', () => {
    expect(markenBewertung(JETZT.subtract(5, 'minute'), JETZT, 'erinnerung')).toEqual({
      ton: 'achtung',
      wort: 'fällig',
    });
    expect(markenBewertung(JETZT, JETZT, 'erinnerung')).toEqual({ ton: 'achtung', wort: 'fällig' });
    // Meldet der Server sie fällig, gilt das auch, wenn die Uhr des Geräts nachgeht (Review).
    expect(markenBewertung(JETZT.add(1, 'minute'), JETZT, 'erinnerung', true)).toEqual({
      ton: 'achtung',
      wort: 'fällig',
    });
    // Ein Auftrag mit verpasster Frist bleibt „überfällig“ in Alarm.
    expect(markenBewertung(JETZT.subtract(5, 'minute'), JETZT, 'auftrag')).toEqual({
      ton: 'alarm',
      wort: 'überfällig',
    });
    // Vor der Fälligkeit wie jede Frist.
    expect(markenBewertung(JETZT.add(10, 'minute'), JETZT, 'erinnerung')).toEqual({
      ton: 'achtung',
      wort: 'in 10 min',
    });
  });

  /**
   * LFH-859: derselbe überfällige Termin trägt auf der Stab-Seite und in der Fristenliste denselben
   * Ton und dasselbe Wort. Verglichen werden die beiden Ergebnisse MITEINANDER, nicht mit
   * Literalen — rot wird nur eine Abweichung, nicht eine gemeinsame Änderung.
   */
  it.each([0, 30, 5 * 60 + 30, 125 * 60])(
    'überfällige Lagebesprechung (seit %i s): Marke ≡ Stab-Seite',
    (sekunden) => {
      const termin = JETZT.subtract(sekunden, 'second').format('YYYY-MM-DD HH:mm:ss');
      const stab = lagebesprechungZustand(termin, JETZT);
      const marke = naechsteMarken([], [], termin, JETZT).marken.find(
        (m) => m.art === 'lagebesprechung',
      );
      expect(marke).toBeDefined();
      expect({ ton: marke!.ton, wort: marke!.wort }).toEqual({ ton: stab.rolle, wort: stab.label });
      expect(marke!.ton).toBe('achtung');
    },
  );

  it('LFH-859 ändert nur die Lagebesprechung: Auftrag überfällig bleibt alarm, knapp bleibt achtung', () => {
    const ueberfaellig = naechsteMarken(
      [auftrag({ id: 201, auftrag_text: 'gerissen', frist_at: vor(10), ist_ueberfaellig: true })],
      [],
      vor(10),
      JETZT,
    );
    expect(ueberfaellig.marken.map((m) => [m.art, m.ton, m.wort])).toEqual([
      ['auftrag', 'alarm', 'überfällig'],
      ['lagebesprechung', 'achtung', 'seit 10 min überfällig'],
    ]);
    const knapp = naechsteMarken([], [], nach(20), JETZT).marken[0];
    expect([knapp.ton, knapp.wort]).toEqual(['achtung', 'in 20 min']);
  });

  it('eine Erinnerung, die der Server fällig meldet, heißt auch in der Marke „fällig“ (Review)', () => {
    const r = naechsteMarken(
      [],
      [
        {
          id: 7,
          faellig_at: nach(1),
          ist_faellig: true,
          status: 'offen',
          titel: 'Rückruf Leitstelle',
        } as unknown as Erinnerung,
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.text, m.ton, m.wort])).toEqual([
      ['Rückruf Leitstelle', 'achtung', 'fällig'],
    ]);
  });

  it('mischt Auftragsfristen, offene Erinnerungen und Lagebesprechung, aufsteigend', () => {
    const erinnerung = (id: number, faellig_at: string, status = 'offen') =>
      ({ id, faellig_at, status, titel: `Erinnerung ${id}` }) as unknown as Erinnerung;
    const r = naechsteMarken(
      [
        auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) }),
        auftrag({
          id: 102,
          auftrag_text: 'erledigt',
          frist_at: nach(5),
          bearbeitungsstatus: 'vollzogen',
        }),
        auftrag({ id: 103, auftrag_text: 'gerissen', frist_at: vor(10), ist_ueberfaellig: true }),
        auftrag({ id: 104, auftrag_text: 'fristlos' }),
      ],
      [erinnerung(1, nach(15)), erinnerung(2, nach(20), 'erledigt')],
      nach(120),
      JETZT,
    );
    expect(r.weitere).toBe(0);
    expect(r.marken.map((m) => [m.text, m.ton])).toEqual([
      ['gerissen', 'alarm'],
      ['Erinnerung 1', 'achtung'],
      ['Frist', 'neutral'],
      ['Lagebesprechung', 'neutral'],
    ]);
    expect(r.marken[0]).toMatchObject({ art: 'auftrag', id: 103 });
    expect(r.marken[3]).toMatchObject({ art: 'lagebesprechung', id: null });
  });

  it('Pegel-Prognose (LFH-628): offen als Marke, verstrichen gar nicht — nie „überfällig"', () => {
    const pegel = (id: number, zeitpunkt: string | null, gewaesser: string | null = 'WESER') =>
      ({
        id,
        station_uuid: `u-${id}`,
        name: `STATION ${id}`,
        gewaesser,
        reihenfolge: id,
        prognose: zeitpunkt
          ? { hoechststand_cm: 710, zeitpunkt, gesetzt_at: '2026-09-21 12:00:00' }
          : undefined,
      }) as PegelAnzeige;
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [
        pegel(1, nach(20)),
        pegel(2, vor(5)),
        pegel(3, null),
        pegel(4, nach(90), null),
        pegel(5, nach(100)),
      ],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton])).toEqual([
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 1 (WESER): 7,10 m', 'achtung'],
      ['auftrag', 'Frist', 'neutral'],
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 4: 7,10 m', 'neutral'],
      // Zwei Pegel am selben Gewässer bleiben unterscheidbar.
      ['pegelprognose', 'Erwarteter Höchststand Pegel STATION 5 (WESER): 7,10 m', 'neutral'],
    ]);
    expect(r.marken[0]).toMatchObject({ id: 1, wort: 'in 20 min' });
    expect(r.marken.some((m) => m.ton === 'alarm')).toBe(false);
  });

  it('ohne Pegel-Argument dieselben Marken wie vorher', () => {
    const auftraege = [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })];
    expect(naechsteMarken(auftraege, [], nach(120), JETZT)).toEqual(
      naechsteMarken(auftraege, [], nach(120), JETZT, []),
    );
  });

  it('führt Ablösungen als eigene Quelle und überspringt deren Auto-Fristen (LFH-635)', () => {
    const schicht = (id: number, abschnitt_id: number | null, faellig_at: string) =>
      ({
        id,
        einheit_name: `Florian ${id}`,
        abschnitt_id,
        abschnitt_name: abschnitt_id != null ? 'Deichwache Nord' : undefined,
        faellig_at,
        status: 'laufend',
      }) as unknown as Abloesung;
    const frist = (id: number, bezug_typ: string, faellig_at: string) =>
      ({
        id,
        faellig_at,
        status: 'offen',
        titel: `Frist ${id}`,
        bezug_typ,
      }) as unknown as Erinnerung;
    const r = naechsteMarken(
      [],
      [
        frist(1, 'abloesung', nach(10)),
        frist(2, 'abloesung_vorwarnung', vor(20)),
        // Planungshinweis (LLH-1131): auch die dritte Frist steht nur als Ablösungsmarke.
        frist(3, 'abloesung_planung', nach(5)),
      ],
      null,
      JETZT,
      [],
      [schicht(1, 7, nach(10)), schicht(2, 7, nach(10)), schicht(3, null, nach(40))],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton])).toEqual([
      ['abloesung', 'Ablösung Deichwache Nord, 2 Einheiten', 'achtung'],
      ['abloesung', 'Ablösung Florian 3', 'neutral'],
    ]);
    // Zu welchen Schichten sie gehört: Ein Alarm meint eine davon.
    expect(r.marken.map((m) => m.bezugIds)).toEqual([[1, 2], [3]]);
  });

  it('führt angekündigte Unwetterwarnungen als Marke bis zu ihrem Beginn (LFH-663)', () => {
    const iso = (min: number) => JETZT.add(min, 'minute').toISOString();
    const w = (stufe: 'maessig' | 'schwer' | 'extrem', ereignis: string, beginnMin: number) => ({
      stufe,
      ereignis,
      ueberschrift: ereignis,
      beginn: iso(beginnMin),
      ende: iso(beginnMin + 180),
    });
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [],
      [],
      [
        w('schwer', 'ORKANBÖEN', 120),
        // Dieselbe Warnung zweimal (zwei Ausgaben) → eine Marke.
        w('schwer', 'ORKANBÖEN', 120),
        w('extrem', 'EXTREMES GEWITTER', 20),
        w('schwer', 'DAUERREGEN', -10),
        w('maessig', 'STURMBÖEN', 60),
      ],
    );
    expect(r.marken.map((m) => [m.art, m.text, m.ton, m.wort])).toEqual([
      ['unwetter', 'Extremes Unwetter: Extremes Gewitter', 'achtung', 'in 20 min'],
      ['auftrag', 'Frist', 'neutral', 'in 45 min'],
      ['unwetter', 'Unwetterwarnung: Orkanböen', 'neutral', 'in 2 h'],
    ]);
    expect(r.marken.some((m) => m.ton === 'alarm')).toBe(false);
  });

  it('führt Programmpunkte neutral bis zu ihrem Zeitpunkt, nie überfällig (LLH-1570)', () => {
    const r = naechsteMarken(
      [auftrag({ id: 101, auftrag_text: 'Frist', frist_at: nach(45) })],
      [],
      null,
      JETZT,
      [],
      [],
      [],
      [
        { id: 1, bezeichnung: 'Feuerwerk', zeitpunkt_at: nach(10) },
        { id: 2, bezeichnung: 'Ende', zeitpunkt_at: nach(90) },
        // Verstrichen: fällt heraus, statt „überfällig“ zu stehen.
        { id: 3, bezeichnung: 'Einlass', zeitpunkt_at: nach(-5) },
      ],
    );
    expect(r.marken.map((m) => [m.art, m.id, m.text, m.ton, m.wort])).toEqual([
      ['programmpunkt', 1, 'Feuerwerk', 'neutral', 'in 10 min'],
      ['auftrag', 101, 'Frist', 'neutral', 'in 45 min'],
      ['programmpunkt', 2, 'Ende', 'neutral', 'in 1 h 30 min'],
    ]);
  });

  it('deckelt auf sechs und zählt den Rest', () => {
    const viele = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => auftrag({ frist_at: nach(i * 10) }));
    const r = naechsteMarken(viele, [], null, JETZT);
    expect(r.marken).toHaveLength(6);
    expect(r.weitere).toBe(2);
    const alle = naechsteMarken(viele, [], null, JETZT, [], [], [], [], { max: Infinity });
    expect(alle.marken).toHaveLength(8);
    expect(alle.weitere).toBe(0);
  });
});

describe('naechsteMarken: automatische Frist steht am Bezug (LLH-1908)', () => {
  const autoFrist = (over: Partial<Erinnerung>) =>
    ({
      id: 50,
      status: 'offen',
      quelle: 'auto_frist',
      ist_faellig: false,
      ...over,
    }) as unknown as Erinnerung;
  const zeile = (m: {
    art: string;
    id: number | null;
    text: string;
    ton: string;
    wort: string;
  }) => [m.art, m.id, m.text, m.ton, m.wort];

  it('Auftrag mit Frist steht einmal', () => {
    const r = naechsteMarken(
      [auftrag({ id: 7, auftrag_text: 'Sandsäcke', frist_at: nach(30) })],
      [
        autoFrist({
          bezug_typ: 'auftrag',
          bezug_id: 7,
          titel: 'Auftrag #7 Quittierfrist',
          faellig_at: nach(30),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.art, m.id])).toEqual([['auftrag', 7]]);
  });

  it('Quittierfrist ohne Auftragsmarke bleibt eine Erinnerung', () => {
    const r = naechsteMarken(
      [],
      [
        autoFrist({
          bezug_typ: 'auftrag',
          bezug_id: 7,
          titel: 'Auftrag #7 Quittierfrist',
          faellig_at: nach(30),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map((m) => [m.art, m.id])).toEqual([['erinnerung', 50]]);
  });

  it('Bestätigungsfrist wird die Marke der Meldung, verstrichen „überfällig“', () => {
    const frist = (over: Partial<Erinnerung>) => [
      autoFrist({
        bezug_typ: 'meldung',
        bezug_id: 3,
        titel: 'Sofortmeldung #3 unbestätigt',
        ...over,
      }),
    ];
    const marke = (liste: Erinnerung[]) =>
      naechsteMarken([], liste, null, JETZT, [], [], [], [], { meldungenFrei: true }).marken.map(
        zeile,
      );
    expect(marke(frist({ faellig_at: vor(5) }))).toEqual([
      ['bestaetigung', 3, 'Sofortmeldung #3 unbestätigt', 'alarm', 'überfällig'],
    ]);
    // Der Server meldet sie fällig, die Uhr des Geräts geht nach.
    expect(marke(frist({ faellig_at: nach(1), ist_faellig: true }))).toEqual([
      ['bestaetigung', 3, 'Sofortmeldung #3 unbestätigt', 'alarm', 'überfällig'],
    ]);
    // Kommend: wie jede Frist, kein Wecker-Wort „fällig“.
    expect(marke(frist({ faellig_at: nach(20) }))[0]?.[4]).not.toBe('fällig');
  });

  it('Bestätigungsfrist ohne Modul Meldungen bleibt eine Erinnerung', () => {
    const r = naechsteMarken(
      [],
      [
        autoFrist({
          bezug_typ: 'meldung',
          bezug_id: 3,
          titel: 'Sofortmeldung #3 unbestätigt',
          faellig_at: vor(5),
        }),
      ],
      null,
      JETZT,
    );
    expect(r.marken.map(zeile)).toEqual([
      ['erinnerung', 50, 'Sofortmeldung #3 unbestätigt', 'achtung', 'fällig'],
    ]);
  });
});

describe('markenPfad', () => {
  const pfad = (art: Marke['art'], id: number | null, isFrei = true) =>
    markenPfad(1, { art, id } as Marke, {
      wetterPegelFrei: isFrei,
      lagebesprechungGesperrt: !isFrei,
    });
  it('führt an die Sache, in ein gesperrtes Modul nie', () => {
    expect(pfad('auftrag', 7)).toBe('/einsaetze/1/auftraege?auftrag=7');
    expect(pfad('bestaetigung', 3)).toBe('/einsaetze/1/meldungen?meldung=3');
    expect(pfad('erinnerung', 5)).toBe('/einsaetze/1/erinnerungen?erinnerung=5');
    expect(pfad('abloesung', null)).toMatch(/^\/einsaetze\/1\/abloesung/);
    expect(pfad('lagebesprechung', null)).toBe('/einsaetze/1/lagebesprechung');
    expect(pfad('lagebesprechung', null, false)).toBeUndefined();
    expect(pfad('pegelprognose', 1)).toContain('wetter-pegel');
    expect(pfad('pegelprognose', 1, false)).not.toContain('wetter-pegel');
  });
});

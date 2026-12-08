import { describe, expect, it } from 'vitest';
import {
  abbruchStrecke,
  phasenAblesung,
  phasenAusStempeln,
  phasenNachStand,
  stundenSchritt,
  wasserfallFenster,
  zeilenDauerMs,
  zeilenStand,
  zeilenWert,
  type Vorgangszeile,
} from './wasserfallKern';

const MIN = 60_000;
type Ton = 'a' | 'b' | 'c';
const REIHE = ['a', 'b', 'c'] as const;
const WORT: Record<Ton, string> = { a: 'bis A', b: 'bis B', c: 'bis C' };
const uhr = (ms: number) => String(ms / MIN);

describe('phasenNachStand', () => {
  const stufen = (a: number | null, b: number | null, c: number | null) => [
    { ton: 'a' as const, bis: a },
    { ton: 'b' as const, bis: b },
    { ton: 'c' as const, bis: c },
  ];

  it('ein Zeitstempel über dem Stand gilt nicht', () => {
    expect(phasenNachStand(0, stufen(10 * MIN, null, 50 * MIN), 1)).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: null, ton: 'b' },
    ]);
  });

  it('erreicht ohne Zeitstempel: die offene Phase ist die nach dem Stand', () => {
    expect(phasenNachStand(0, stufen(10 * MIN, null, null), 2)).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: null, ton: 'c' },
    ]);
    // Jede Stufe erreicht, die letzte ohne Zeitstempel: nichts ist offen.
    expect(phasenNachStand(0, stufen(10 * MIN, 20 * MIN, null), 3)).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: 20 * MIN, ton: 'b' },
    ]);
  });

  it('abgebrochen zählen alle vorhandenen Zeitstempel, nichts ist offen', () => {
    expect(phasenNachStand(0, stufen(10 * MIN, null, null), 0, true)).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
    ]);
  });
});

describe('phasenAusStempeln', () => {
  it('je bekanntem Zeitstempel eine Phase, die offene Stufe reicht bis jetzt', () => {
    expect(
      phasenAusStempeln(0, [
        { ton: 'a', bis: 10 * MIN },
        { ton: 'b', bis: null },
        { ton: 'c', bis: null },
      ]),
    ).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: null, ton: 'b' },
    ]);
  });

  it('ein fehlender Zwischenschritt geht in der nächsten Phase auf (keine Lücke)', () => {
    expect(
      phasenAusStempeln(0, [
        { ton: 'a', bis: 10 * MIN },
        { ton: 'b', bis: null },
        { ton: 'c', bis: 40 * MIN },
      ]),
    ).toEqual([
      { von: 0, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: 40 * MIN, ton: 'c' },
    ]);
  });

  it('alle Stufen erreicht: keine offene Phase', () => {
    const p = phasenAusStempeln(0, [
      { ton: 'a', bis: 5 * MIN },
      { ton: 'b', bis: 6 * MIN },
      { ton: 'c', bis: 9 * MIN },
    ]);
    expect(p.map((x) => x.bis)).toEqual([5 * MIN, 6 * MIN, 9 * MIN]);
  });

  it('abgebrochen: keine offene Phase', () => {
    expect(
      phasenAusStempeln(
        0,
        [
          { ton: 'a', bis: null },
          { ton: 'b', bis: null },
        ],
        true,
      ),
    ).toEqual([]);
  });

  it('ein Zeitstempel vor dem vorigen (Uhrabweichung) wird an den vorigen gehalten', () => {
    expect(
      phasenAusStempeln(10 * MIN, [
        { ton: 'a', bis: 8 * MIN },
        { ton: 'b', bis: null },
      ]),
    ).toEqual([
      { von: 10 * MIN, bis: 10 * MIN, ton: 'a' },
      { von: 10 * MIN, bis: null, ton: 'b' },
    ]);
  });
});

const offen: Vorgangszeile<Ton> = {
  beginn: 60 * MIN,
  phasen: [
    { von: 60 * MIN, bis: 70 * MIN, ton: 'a' },
    { von: 70 * MIN, bis: null, ton: 'b' },
  ],
};
const fertig: Vorgangszeile<Ton> = {
  beginn: 30 * MIN,
  phasen: [
    { von: 30 * MIN, bis: 40 * MIN, ton: 'a' },
    { von: 40 * MIN, bis: 50 * MIN, ton: 'b' },
    { von: 50 * MIN, bis: 100 * MIN, ton: 'c' },
  ],
};
const abgebrochen: Vorgangszeile<Ton> = {
  beginn: 90 * MIN,
  phasen: [],
  abbruch: { zeit: 120 * MIN, wort: 'abgelehnt' },
};
const JETZT = 200 * MIN;

describe('Stand und Dauer einer Zeile', () => {
  it('offen, fertig oder abgebrochen', () => {
    expect(zeilenStand(offen)).toBe('offen');
    expect(zeilenStand(fertig)).toBe('fertig');
    expect(zeilenStand(abgebrochen)).toBe('abbruch');
    expect(zeilenStand({ beginn: 0, phasen: [] })).toBe('fertig');
  });

  it('Dauer vom Beginn bis zum Ende, offen bis jetzt, abgebrochen bis zum Abbruch', () => {
    expect(zeilenDauerMs(offen, JETZT)).toBe(140 * MIN);
    expect(zeilenDauerMs(fertig, JETZT)).toBe(70 * MIN);
    expect(zeilenDauerMs(abgebrochen, JETZT)).toBe(30 * MIN);
  });

  it('Wert rechts: Dauer, „offen“ mit Dauer, oder das Wort des Abbruchs', () => {
    expect(zeilenWert(fertig, JETZT)).toEqual({ text: '1 h 10 min', offen: false });
    expect(zeilenWert(offen, JETZT)).toEqual({ text: '2 h 20 min', offen: true });
    expect(zeilenWert(abgebrochen, JETZT)).toEqual({ text: 'abgelehnt', offen: false });
  });

  it('Abbruchstrecke vom letzten erreichten Stand bis zum Abbruch', () => {
    expect(abbruchStrecke(abgebrochen)).toEqual({ von: 90 * MIN, bis: 120 * MIN });
    expect(
      abbruchStrecke({
        beginn: 0,
        phasen: [{ von: 0, bis: 10 * MIN, ton: 'a' }],
        abbruch: { zeit: 25 * MIN, wort: 'aufgehoben' },
      }),
    ).toEqual({ von: 10 * MIN, bis: 25 * MIN });
    expect(abbruchStrecke(offen)).toBeNull();
  });
});

describe('wasserfallFenster', () => {
  it('vom frühesten Beginn bis jetzt, mit kleinem Rand rechts für die Jetzt-Linie', () => {
    const f = wasserfallFenster([offen, fertig, abgebrochen], JETZT)!;
    expect(f.von).toBe(30 * MIN);
    expect(f.bis).toBeGreaterThan(JETZT);
    expect(f.bis - JETZT).toBeLessThanOrEqual(0.05 * (JETZT - 30 * MIN));
  });

  it('mindestens eine Stunde, damit ein junger Vorgang nicht die ganze Breite füllt', () => {
    const jung: Vorgangszeile<Ton> = { beginn: JETZT - 5 * MIN, phasen: [] };
    const f = wasserfallFenster([jung], JETZT)!;
    expect(f.bis - f.von).toBeGreaterThanOrEqual(60 * MIN);
    expect(f.von).toBeLessThanOrEqual(JETZT - 60 * MIN);
  });

  it('ohne Zeilen kein Fenster', () => {
    expect(wasserfallFenster([], JETZT)).toBeNull();
  });
});

describe('phasenAblesung', () => {
  it('je Stufe der Reihe: Beginn–Ende und Dauer, offen „seit“, nicht erreicht „—“', () => {
    expect(phasenAblesung(offen, REIHE, WORT, JETZT, uhr)).toEqual([
      { ton: 'a', wort: 'bis A', wert: '60–70 · 10 min' },
      { ton: 'b', wort: 'bis B', wert: 'seit 70 · offen 2 h 10 min' },
      { ton: 'c', wort: 'bis C', wert: '—' },
    ]);
  });

  it('eine übersprungene Stufe heißt „ohne“, ein Abbruch steht als letzte Zeile', () => {
    const z: Vorgangszeile<Ton> = {
      beginn: 0,
      phasen: [{ von: 0, bis: 20 * MIN, ton: 'b' }],
      abbruch: { zeit: 30 * MIN, wort: 'aufgehoben' },
    };
    expect(phasenAblesung(z, REIHE, WORT, JETZT, uhr)).toEqual([
      { ton: 'a', wort: 'bis A', wert: 'ohne' },
      { ton: 'b', wort: 'bis B', wert: '0–20 · 20 min' },
      { ton: 'c', wort: 'bis C', wert: '—' },
      { wort: 'aufgehoben', wert: '30' },
    ]);
  });
});

describe('stundenSchritt', () => {
  const H = 3_600_000;
  it('höchstens acht Beschriftungen bei genug Breite', () => {
    expect(stundenSchritt(5 * H, 800)).toBe(1);
    expect(stundenSchritt(12 * H, 800)).toBe(2);
  });

  it('schmal nur so viele, wie nebeneinander Platz haben', () => {
    // 130 px tragen zwei Beschriftungen: fünf Stunden brauchen den Dreistundenschritt.
    expect(stundenSchritt(5 * H, 130)).toBe(3);
  });
});

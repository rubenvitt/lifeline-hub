import { describe, expect, it } from 'vitest';
import type { PegelAnzeige } from '../api/types';
import { uhrzeit } from '../anzeige/zeitDarstellung';
import {
  messEpoche,
  PEGEL_NOTIZ_RESERVE,
  pegelKennzahl,
  pegelNotizKurz,
  pegelZeile,
  prognoseOffen,
  prognoseText,
  standZeit,
  trendRichtung,
  trendText,
  wasserstandMeter,
} from './pegelKennzahl';

/** Feste Zone, damit die Erwartungen nicht von der Maschine abhängen. */
const BERLIN = { zeitzone: 'Europe/Berlin' };

/** 2026-09-22 12:30:00 UTC = 14:30 Sommerzeit Berlin — der „Jetzt"-Punkt. */
const JETZT = Date.UTC(2026, 8, 22, 12, 30, 0);

const pegel = (over: Partial<PegelAnzeige> = {}): PegelAnzeige => ({
  id: 1,
  station_uuid: '47174d8f-1b8e-4599-8a59-b580dd55bc87',
  name: 'HANN. MÜNDEN',
  gewaesser: 'WESER',
  reihenfolge: 0,
  messung: {
    wasserstand_cm: 684,
    // 14:05 Berliner Ortszeit, mit Versatz — wie PEGELONLINE ihn liefert.
    zeitpunkt: '2026-09-22T14:05:00+02:00',
    trend_cm_pro_h: 9.2,
  },
  ...over,
});

describe('Zeit mit Versatz (die Falle der Wirestring-Formatierer)', () => {
  it('uhrzeit liest den Versatz und rechnet in die Anzeigezone', () => {
    expect(uhrzeit('2026-09-22T14:05:00+02:00', BERLIN)).toBe('1405');
    // Derselbe Zeitpunkt in UTC geschrieben ergibt dieselbe Ortszeit.
    expect(uhrzeit('2026-09-22T12:05:00Z', BERLIN)).toBe('1405');
    // Anders gezont: New York liegt sechs Stunden hinter Berlin.
    expect(uhrzeit('2026-09-22T14:05:00+02:00', { zeitzone: 'America/New_York' })).toBe('0805');
  });

  it('hält beide Sommerzeit-Grenzen: der Versatz der Quelle wechselt mit', () => {
    // Letzte Messung vor dem Rückstellen (25.10.2026, 03:00 MESZ → 02:00 MEZ) …
    expect(uhrzeit('2026-10-25T02:45:00+02:00', BERLIN)).toBe('0245');
    // … und eine danach, jetzt mit +01:00 (01:15 UTC = 02:15 MEZ).
    expect(uhrzeit('2026-10-25T02:15:00+01:00', BERLIN)).toBe('0215');
    // Vorstellen (29.03.2026, 02:00 MEZ → 03:00 MESZ).
    expect(uhrzeit('2026-03-29T01:45:00+01:00', BERLIN)).toBe('0145');
    expect(uhrzeit('2026-03-29T03:15:00+02:00', BERLIN)).toBe('0315');
  });

  it('das Alter kommt aus Date.parse und ist absolut, nicht ortszeitlich', () => {
    expect(messEpoche('2026-09-22T14:05:00+02:00')).toBe(Date.UTC(2026, 8, 22, 12, 5, 0));
    expect(messEpoche('kaputt')).toBeNaN();
  });
});

describe('standZeit', () => {
  it('am selben Tag wie „jetzt“ nur die Uhrzeit, gegen jetzt statt gegen die Maschinenuhr', () => {
    expect(standZeit('2026-09-22T14:05:00+02:00', JETZT, BERLIN)).toBe('1405');
  });

  it('ein Stand vom Vortag trägt das Tag-Präfix', () => {
    expect(standZeit('2026-09-21T23:50:00+02:00', JETZT, BERLIN)).toBe('212350');
  });

  it('die Tagesgrenze liegt in der Anzeigezone, nicht in UTC', () => {
    // 22.09. 00:10 Berlin ist 21.09. 22:10 UTC — in Berlin derselbe Tag wie JETZT.
    expect(standZeit('2026-09-21T22:10:00Z', JETZT, BERLIN)).toBe('0010');
    // In New York ist JETZT (12:30 UTC) der 22., der Stand (18:10 am 21.) der Vortag.
    expect(standZeit('2026-09-21T22:10:00Z', JETZT, { zeitzone: 'America/New_York' })).toBe(
      '211810',
    );
  });
});

describe('wasserstandMeter', () => {
  it('rechnet cm in m mit zwei Nachkommastellen und deutschem Komma', () => {
    expect(wasserstandMeter(684)).toBe('6,84');
    expect(wasserstandMeter(63)).toBe('0,63');
    expect(wasserstandMeter(1250)).toBe('12,50');
    // Keine Tausendergruppierung — ein Pegel über 10 m ist keine „1.000".
    expect(wasserstandMeter(123456)).toBe('1234,56');
  });

  it('trägt bei negativem Stand das echte Minuszeichen und kennt kein „-0,00"', () => {
    expect(wasserstandMeter(-12)).toBe('−0,12');
    expect(wasserstandMeter(-0.2)).toBe('0,00');
  });
});

describe('Trend', () => {
  it('Richtung: |t| < 1 ist gleichbleibend, sonst nach Vorzeichen; ohne Trend null', () => {
    expect(trendRichtung(9.2)).toBe('steigend');
    expect(trendRichtung(-3)).toBe('fallend');
    expect(trendRichtung(0.9)).toBe('gleichbleibend');
    expect(trendRichtung(-0.99)).toBe('gleichbleibend');
    expect(trendRichtung(1)).toBe('steigend');
    expect(trendRichtung(null)).toBeNull();
    expect(trendRichtung(undefined)).toBeNull();
  });

  it('Text: Wort plus ganze cm/h, fallend mit echtem Minus', () => {
    expect(trendText(9.2)).toBe('steigend +9 cm/h');
    expect(trendText(-3.4)).toBe('fallend −3 cm/h');
    expect(trendText(-2.6)).toBe('fallend −3 cm/h');
    expect(trendText(0.4)).toBe('gleichbleibend');
    expect(trendText(null)).toBe('Trend unbekannt');
    // Kein Bindestrich als Minus.
    expect(trendText(-5)).not.toContain('-');
  });
});

/**
 * Die Tabelle IST die Festlegung: jeder Fall mit Wert, Einheit, Notiz und Ton.
 * `zeitKurz` setzt den Tag voran, wenn der Messtag nicht „heute" auf der echten
 * Uhr ist — deshalb die Erwartung mit optionalem Tag.
 */
describe('pegelKennzahl', () => {
  it('Messung frisch: Meter, Einheit, Gewässer · Trend · Stand, neutral', () => {
    const k = pegelKennzahl([pegel()], JETZT, BERLIN);
    expect(k).toMatchObject({ fall: 'messung', wert: '6,84', einheit: 'm', ton: 'neutral' });
    expect(k.veraltet).toBe(false);
    expect(k.notiz).toBe('WESER · steigend +9 cm/h · Stand 1405');
  });

  it('ohne Gewässer steht der Stationsname', () => {
    const k = pegelKennzahl([pegel({ gewaesser: null })], JETZT, BERLIN);
    expect(k.notiz).toMatch(/^HANN\. MÜNDEN · /);
    const leer = pegelKennzahl([pegel({ gewaesser: '  ' })], JETZT, BERLIN);
    expect(leer.notiz).toMatch(/^HANN\. MÜNDEN · /);
  });

  it('ohne Trend: „Trend unbekannt"', () => {
    const k = pegelKennzahl(
      [pegel({ messung: { wasserstand_cm: 684, zeitpunkt: '2026-09-22T14:05:00+02:00' } })],
      JETZT,
      BERLIN,
    );
    expect(k.notiz).toContain('Trend unbekannt');
  });

  it('genau 60 min ist noch frisch, darüber „veraltet" mit Ton achtung', () => {
    const grenze = messEpoche('2026-09-22T14:05:00+02:00') + 60 * 60_000;
    expect(pegelKennzahl([pegel()], grenze, BERLIN)).toMatchObject({
      ton: 'neutral',
      veraltet: false,
    });
    const k = pegelKennzahl([pegel()], grenze + 1000, BERLIN);
    expect(k).toMatchObject({ fall: 'messung', wert: '6,84', ton: 'achtung', veraltet: true });
    expect(k.notiz).toBe('WESER · steigend +9 cm/h · Stand 1405 · veraltet');
  });

  it('ein Stand vom Vortag nennt den Tag in der Notiz', () => {
    const k = pegelKennzahl(
      [pegel({ messung: { ...pegel().messung!, zeitpunkt: '2026-09-21T23:50:00+02:00' } })],
      JETZT,
      BERLIN,
    );
    expect(k.notiz).toBe('WESER · steigend +9 cm/h · Stand 212350 · veraltet');
  });

  it('Ausfall: festgelegt, keine Messung → „—", „Stand unbekannt", achtung', () => {
    const k = pegelKennzahl([pegel({ messung: null })], JETZT, BERLIN);
    expect(k).toEqual({
      fall: 'ausfall',
      wert: '—',
      notiz: 'WESER · Stand unbekannt',
      ton: 'achtung',
      veraltet: false,
    });
    expect(k.einheit).toBeUndefined();
  });

  it('ein unlesbarer Zeitpunkt ist ein Ausfall, kein erfundener Stand', () => {
    const k = pegelKennzahl(
      [pegel({ messung: { wasserstand_cm: 684, zeitpunkt: 'kaputt' } })],
      JETZT,
      BERLIN,
    );
    expect(k.fall).toBe('ausfall');
    expect(k.notiz).not.toContain('Invalid');
  });

  it('keiner festgelegt: „—", „kein Pegel festgelegt", neutral', () => {
    expect(pegelKennzahl([], JETZT, BERLIN)).toEqual({
      fall: 'keiner',
      wert: '—',
      notiz: 'kein Pegel festgelegt',
      ton: 'neutral',
      veraltet: false,
    });
  });

  it('mehrere: der erste ist Leitpegel, die übrigen als „+n weitere"', () => {
    const k = pegelKennzahl(
      [
        pegel(),
        pegel({ id: 2, reihenfolge: 1, gewaesser: 'FULDA', messung: null }),
        pegel({ id: 3, reihenfolge: 2, gewaesser: 'WERRA' }),
      ],
      JETZT,
      BERLIN,
    );
    expect(k.wert).toBe('6,84');
    expect(k.notiz).toMatch(/^WESER · .* · \+2 weitere$/);
    const ausfall = pegelKennzahl([pegel({ messung: null }), pegel({ id: 2 })], JETZT, BERLIN);
    expect(ausfall.notiz).toBe('WESER · Stand unbekannt · +1 weitere');
  });

  it('ohne Internet: kein Wert, ruhig, „Auf diesem Server abgeschaltet“ (LLH-2680)', () => {
    const k = pegelKennzahl([pegel({ messung: null, abgeschaltet: true })], JETZT, BERLIN);
    expect(k).toMatchObject({
      fall: 'ausfall',
      wert: '—',
      ton: 'neutral',
      notiz: 'WESER · Auf diesem Server abgeschaltet',
    });
    expect(pegelNotizKurz([pegel({ messung: null, abgeschaltet: true })], JETZT)).toBe(
      'Pegel: abgeschaltet',
    );
  });
});

describe('pegelNotizKurz (Überblick)', () => {
  it('„Pegel 6,84 m steigend" aus derselben Rechnung', () => {
    expect(pegelNotizKurz([pegel()], JETZT)).toBe('Pegel 6,84 m steigend');
    expect(
      pegelNotizKurz([pegel({ messung: { ...pegel().messung!, trend_cm_pro_h: -4 } })], JETZT),
    ).toBe('Pegel 6,84 m fallend');
    expect(
      pegelNotizKurz([pegel({ messung: { ...pegel().messung!, trend_cm_pro_h: null } })], JETZT),
    ).toBe('Pegel 6,84 m');
  });

  it('ohne Pegel keine Notiz, bei Ausfall „Pegel: Stand unbekannt", veraltet mit Wort', () => {
    expect(pegelNotizKurz([], JETZT)).toBeNull();
    expect(pegelNotizKurz([pegel({ messung: null })], JETZT)).toBe('Pegel: Stand unbekannt');
  });

  // LLH-2102: „veraltet“ tritt an die Stelle des Trends. Der Trend einer Messung von vor über
  // einer Stunde sagt nichts über jetzt, und die Notiz wird nie breiter als der Platzhalter.
  it('veraltet ersetzt das Trendwort, in jeder Richtung und ohne Trend', () => {
    const spaet = JETZT + 2 * 3_600_000;
    for (const trend_cm_pro_h of [9, -4, 0, null]) {
      expect(
        pegelNotizKurz([pegel({ messung: { ...pegel().messung!, trend_cm_pro_h } })], spaet),
      ).toBe('Pegel 6,84 m veraltet');
    }
  });

  // LLH-2684: Der Kopf hält den Platz der breitesten Form; keine Form darf länger sein.
  it('keine Form der Notiz ist länger als die Reserve, die der Kopf hält', () => {
    const formen = [
      ...[9, -4, 0, null].flatMap((trend_cm_pro_h) =>
        [684, 1234, -42, 0].map((wasserstand_cm) =>
          pegelNotizKurz(
            [pegel({ messung: { ...pegel().messung!, wasserstand_cm, trend_cm_pro_h } })],
            JETZT,
          ),
        ),
      ),
      pegelNotizKurz(
        [pegel({ messung: { ...pegel().messung!, wasserstand_cm: 1234 } })],
        JETZT + 2 * 3_600_000,
      ),
      pegelNotizKurz([pegel({ messung: null })], JETZT),
    ];
    expect(formen).toContain('Pegel 12,34 m gleichbleibend');
    for (const notiz of formen) {
      expect(notiz!.length, notiz!).toBeLessThanOrEqual(PEGEL_NOTIZ_RESERVE.length);
    }
  });
});

describe('Prognose am Leitpegel (LFH-628)', () => {
  /** 18:00 Berlin = 16:00 UTC, im Wire-Format ohne Zone. */
  const prognose = (zeitpunkt = '2026-09-22 16:00:00') => ({
    hoechststand_cm: 710,
    zeitpunkt,
    gesetzt_at: '2026-09-22 10:00:00',
  });

  it('offen: eigener Teil hinter dem Datenstand, vor „+n weitere"', () => {
    const k = pegelKennzahl(
      [pegel({ prognose: prognose() }), pegel({ id: 2, reihenfolge: 1 })],
      JETZT,
      BERLIN,
    );
    expect(k.notiz).toBe(
      'WESER · steigend +9 cm/h · Stand 1405 · Prognose 7,10 m bis 1800 · +1 weitere',
    );
  });

  it('ohne Prognose und mit abgelaufener ist die Notiz byte-gleich zur Fassung ohne', () => {
    const ohne = pegelKennzahl([pegel()], JETZT, BERLIN);
    expect(ohne.notiz).toBe('WESER · steigend +9 cm/h · Stand 1405');
    // 12:00 UTC liegt vor JETZT (12:30 UTC): vorbei.
    expect(
      pegelKennzahl([pegel({ prognose: prognose('2026-09-22 12:00:00') })], JETZT, BERLIN),
    ).toEqual(ohne);
    // Genau jetzt zählt als verstrichen.
    expect(
      pegelKennzahl([pegel({ prognose: prognose('2026-09-22 12:30:00') })], JETZT, BERLIN),
    ).toEqual(ohne);
  });

  it('auch bei Ausfall der Messung steht die Prognose', () => {
    const k = pegelKennzahl([pegel({ messung: undefined, prognose: prognose() })], JETZT, BERLIN);
    expect(k.fall).toBe('ausfall');
    expect(k.notiz).toBe('WESER · Stand unbekannt · Prognose 7,10 m bis 1800');
  });

  it('nur der Leitpegel zählt — die Prognose eines weiteren Pegels steht nicht in der Kennzahl', () => {
    const k = pegelKennzahl(
      [pegel(), pegel({ id: 2, reihenfolge: 1, prognose: prognose() })],
      JETZT,
      BERLIN,
    );
    expect(k.notiz).not.toContain('Prognose');
  });

  it('am anderen Tag mit Tag davor; unlesbarer Zeitpunkt gilt als abgelaufen', () => {
    expect(prognoseText(prognose('2026-09-23 04:00:00'), JETZT, BERLIN)).toBe(
      'Prognose 7,10 m bis 230600',
    );
    expect(prognoseOffen(prognose('kaputt'), JETZT)).toBe(false);
    expect(prognoseOffen(prognose(), JETZT)).toBe(true);
  });
});

describe('pegelZeile (eine Station, Modulseite LFH-633)', () => {
  it('frische Messung: Meter, Einheit, Trendtext, Stand, neutral, nicht veraltet', () => {
    const z = pegelZeile(pegel(), JETZT, BERLIN);
    expect(z).toEqual({
      fall: 'messung',
      name: 'HANN. MÜNDEN',
      gewaesser: 'WESER',
      wert: '6,84',
      einheit: 'm',
      trend: 'steigend +9 cm/h',
      richtung: 'steigend',
      stand: 'Stand 1405',
      veraltet: false,
      ton: 'neutral',
      prognose: null,
    });
  });

  it('älter als 60 min: veraltet mit Ton achtung, der Wert bleibt mit seinem Stand stehen', () => {
    const z = pegelZeile(
      pegel({
        messung: { wasserstand_cm: 684, zeitpunkt: '2026-09-22T13:29:00+02:00', trend_cm_pro_h: 1 },
      }),
      JETZT,
      BERLIN,
    );
    expect(z.fall).toBe('messung');
    expect(z.wert).toBe('6,84');
    expect(z.stand).toBe('Stand 1329');
    expect(z.veraltet).toBe(true);
    expect(z.ton).toBe('achtung');
  });

  it('ohne Messung: „—", „Stand unbekannt", kein Trend, Ton achtung — die Prognose bleibt', () => {
    const z = pegelZeile(
      pegel({
        messung: undefined,
        prognose: {
          hoechststand_cm: 710,
          zeitpunkt: '2026-09-22 16:00:00',
          gesetzt_at: '2026-09-22 10:00:00',
        },
      }),
      JETZT,
      BERLIN,
    );
    expect(z).toMatchObject({
      fall: 'ausfall',
      wert: '—',
      stand: 'Stand unbekannt',
      trend: null,
      richtung: null,
      ton: 'achtung',
      veraltet: false,
      prognose: 'Prognose 7,10 m bis 1800',
    });
    expect(z.einheit).toBeUndefined();
  });

  it('eine abgelaufene Prognose fällt weg; ohne Gewässer ist es null', () => {
    const z = pegelZeile(
      pegel({
        gewaesser: undefined,
        prognose: {
          hoechststand_cm: 710,
          zeitpunkt: '2026-09-22 12:00:00',
          gesetzt_at: '2026-09-22 10:00:00',
        },
      }),
      JETZT,
      BERLIN,
    );
    expect(z.prognose).toBeNull();
    expect(z.gewaesser).toBeNull();
  });
});

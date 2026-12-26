import { describe, expect, it } from 'vitest';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import type { TakeoverReference } from '../../api/types';
import type { Marke } from '../../fuehrung/naechsteMarken';
import {
  MASSE,
  UNVOLLSTAENDIG,
  baueZeitlinie,
  computeFenster,
  describeFehlt,
  describeZeitlinie,
  hasZeitlinie,
  linienMarken,
  minHoehe,
  type LinienMarke,
  type ZeitlinieEingabe,
} from './zeitlinieKern';

const BERLIN: AnzeigeKonventionen = { zeitzone: 'Europe/Berlin' };
/** Wire-Zeit → Millisekunden. */
const utc = (wire: string) => Date.parse(`${wire.replace(' ', 'T')}Z`);
/** 21.09.2026, 1858 in Berlin (Sommerzeit). */
const JETZT = utc('2026-09-21 16:58:00');
const MIN = 60_000;
const H = 60 * MIN;

const marke = (zeit: number, over: Partial<LinienMarke> = {}): LinienMarke => ({
  key: `m-${zeit}`,
  zeit,
  wort: 'Auftrag',
  ton: 'neutral',
  lage: 'in 1 h',
  isOffen: false,
  isAlarm: false,
  pfad: '/ziel',
  ...over,
});
/** Eine Marke, die auf der Linie in der Vergangenheit liegt. */
const ueberfaellig = (zeit: number) =>
  marke(zeit, { ton: 'alarm', lage: 'überfällig', isOffen: true });

const VON = utc('2026-09-21 13:00:00');
/** Zehn Stunden auf 1200 px: eine Minute ist 2 px breit. */
const linie = (over: Partial<ZeitlinieEingabe> = {}) =>
  baueZeitlinie({
    von: VON,
    bis: VON + 10 * H,
    marken: [],
    jetzt: JETZT,
    breite: 1200,
    ...MASSE.maus,
    konventionen: BERLIN,
    ...over,
  });

describe('computeFenster', () => {
  const fenster = (jetzt: number, naechste?: number) =>
    computeFenster({ jetzt, naechste, konventionen: BERLIN });

  it('reicht 3 h zurück und mindestens 6 h voraus', () => {
    expect(fenster(JETZT)).toEqual({
      von: utc('2026-09-21 13:00:00'),
      bis: utc('2026-09-21 23:00:00'),
      gezaehltVon: utc('2026-09-20 17:00:00'),
      gezaehltBis: utc('2026-09-21 17:00:00'),
    });
  });

  it('steht eine Stunde lang still, damit weder Marken noch Abfrage dauernd wandern', () => {
    expect(fenster(utc('2026-09-21 16:00:00'))).toEqual(fenster(utc('2026-09-21 16:59:59')));
    expect(fenster(utc('2026-09-21 17:00:00'))).not.toEqual(fenster(JETZT));
  });

  it('reicht für eine spätere nächste Marke bis Mitternacht ihres Tages, höchstens bis morgen', () => {
    // Morgen 0800 in Berlin: bis Mitternacht danach.
    expect(fenster(JETZT, utc('2026-09-22 06:00:00')).bis).toBe(utc('2026-09-22 22:00:00'));
    // Übermorgen: Strecken hülfe nicht, sie steht am Ende.
    expect(fenster(JETZT, utc('2026-09-23 06:00:00'))).toEqual(fenster(JETZT));
  });

  it('zählt immer die 24 h, die der Server hergibt, wo auch die nächste Marke liegt', () => {
    const frueh = utc('2026-09-21 22:05:00');
    const weit = fenster(frueh, utc('2026-09-23 20:00:00'));
    expect(weit.gezaehltBis - weit.gezaehltVon).toBe(24 * H);
    expect(weit.von).toBeGreaterThanOrEqual(weit.gezaehltVon);
    expect(fenster(frueh)).toMatchObject({
      gezaehltVon: weit.gezaehltVon,
      gezaehltBis: weit.gezaehltBis,
    });
  });

  it('Mitternacht stimmt auch in der Nacht der Zeitumstellung', () => {
    // 25.10.2026: Der Tag hat 25 h, Mitternacht danach ist 2300 UTC statt 2200.
    expect(fenster(utc('2026-10-24 20:30:00'), utc('2026-10-25 12:00:00')).bis).toBe(
      utc('2026-10-25 23:00:00'),
    );
    // 28.03.2027: Der Tag hat 23 h.
    expect(fenster(utc('2027-03-27 20:30:00'), utc('2027-03-28 12:00:00')).bis).toBe(
      utc('2027-03-28 22:00:00'),
    );
  });

  it('endet nach dem Abschluss dort, nicht heute', () => {
    const ende = utc('2026-09-20 11:24:00');
    expect(computeFenster({ jetzt: JETZT, ende, konventionen: BERLIN })).toEqual({
      von: utc('2026-09-20 02:00:00'),
      bis: ende,
      gezaehltVon: utc('2026-09-19 12:00:00'),
      gezaehltBis: utc('2026-09-20 12:00:00'),
    });
  });
});

describe('baueZeitlinie: was war', () => {
  it('jeder Schritt mit Einträgen wird ein Balken, einer ohne keiner', () => {
    const counts = Array<number>(48).fill(0);
    counts[0] = 1;
    counts[2] = 3;
    counts[3] = 50;
    const { balken } = linie({ from: '2026-09-21 13:00:00', counts });
    expect(balken).toEqual([
      { x: 0, breite: 9, hoehe: 3 },
      { x: 20, breite: 9, hoehe: 9 },
      // Gedeckelt: Die Leiste ist 48 px hoch.
      { x: 30, breite: 9, hoehe: 14 },
    ]);
  });

  it('nennt den Beginn des letzten Schritts mit einem Eintrag, nie einen nach jetzt', () => {
    const counts = Array<number>(60).fill(0);
    counts[47] = 2; // 1655 UTC
    counts[48] = 1; // 1700 UTC, noch nicht gewesen
    const { zuletzt, balken } = linie({ from: '2026-09-21 13:00:00', counts });
    expect(zuletzt).toBe(utc('2026-09-21 16:55:00'));
    expect(balken).toHaveLength(1);
  });

  it('ohne Zählung gibt es keinen Balken und kein „zuletzt“, jetzt steht trotzdem', () => {
    const { balken, zuletzt, jetztX } = linie();
    expect(balken).toEqual([]);
    expect(zuletzt).toBeUndefined();
    expect(jetztX).toBe(476);
  });
});

describe('baueZeitlinie: Marken', () => {
  it('an der Maus werden Marken unter 36 px Abstand eine mit Zahl, ab 36 px bleiben es zwei', () => {
    const a = utc('2026-09-21 19:00:00');
    const zahlen = (minuten: number) =>
      linie({ marken: [marke(a), marke(a + minuten * MIN)] }).striche.map((s) => s.marken.length);
    expect(zahlen(17)).toEqual([2]);
    expect(zahlen(18)).toEqual([1, 1]);
  });

  it('mehrere Enge verketten sich nicht: Gemessen wird ab der ersten', () => {
    const a = utc('2026-09-21 19:00:00');
    const marken = [0, 10, 20, 30].map((m) => marke(a + m * MIN));
    expect(linie({ marken }).striche.map((s) => s.marken.length)).toEqual([2, 2]);
  });

  it('drei Aufträge im Abstand von 4 min sind an der Maus eine Marke, breit genug zum Treffen', () => {
    const a = utc('2026-09-21 19:00:00');
    const { striche } = linie({ breite: 1405, marken: [0, 4, 8].map((m) => marke(a + m * MIN)) });
    expect(striche.map((s) => [s.marken.length, s.ziel.breite])).toEqual([[3, 36]]);
  });

  it.each(['maus', 'hand', 'handschuh'] as const)(
    'jedes Ziel ist so breit, wie die Hand es braucht, und keines liegt im nächsten: %s',
    (hand) => {
      const marken = [
        -900, -300, -120, -110, -60, 5, 9, 13, 20, 50, 57, 64, 130, 200, 340, 900,
      ].map((m) => (m < 0 ? ueberfaellig(JETZT + m * MIN) : marke(JETZT + m * MIN)));
      const { ziel } = MASSE[hand];
      const { striche } = linie({ ...MASSE[hand], marken });
      expect(striche.flatMap((s) => s.marken)).toHaveLength(marken.length);
      striche.forEach((s, i) => {
        expect(s.ziel.breite).toBeGreaterThanOrEqual(ziel);
        expect(s.ziel.x).toBeGreaterThanOrEqual(0);
        const ende = s.ziel.x + s.ziel.breite;
        expect(ende).toBeLessThanOrEqual(striche[i + 1]?.ziel.x ?? 1200);
      });
    },
  );

  it('mit Hand liegen keine zwei Ziele übereinander, auch nicht am Rand', () => {
    const marken = [
      ...[14, 13, 12].map((h) => ueberfaellig(utc(`2026-09-21 ${h}:10:00`))),
      ...[0, 20, 40, 60, 90, 170, 180, 900].map((m) => marke(utc('2026-09-21 17:18:00') + m * MIN)),
    ];
    const { striche } = linie({ marken, ...MASSE.hand });
    expect(striche.flatMap((s) => s.marken)).toHaveLength(marken.length);
    for (const [i, s] of striche.entries()) {
      expect(s.ziel.breite).toBeGreaterThanOrEqual(48);
      expect(s.ziel.x).toBeGreaterThanOrEqual(0);
      expect(s.ziel.x + s.ziel.breite).toBeLessThanOrEqual(1200);
      const next = striche[i + 1];
      if (next) expect(s.ziel.x + s.ziel.breite).toBeLessThanOrEqual(next.ziel.x);
      // Auch kein Wort liegt über einem fremden Ziel: Ein Druck darauf träfe das falsche.
      for (const fremd of striche)
        if (s.wort && fremd !== s)
          expect(
            s.wort.x >= fremd.ziel.x + fremd.ziel.breite ||
              s.wort.x + s.wort.breite <= fremd.ziel.x,
          ).toBe(true);
    }
  });

  it('die dringendste Farbe gewinnt in einer Sammelmarke', () => {
    const a = JETZT + 5 * MIN;
    const { striche } = linie({ marken: [marke(a), marke(a + MIN, { ton: 'achtung' })] });
    expect(striche[0].ton).toBe('achtung');
  });

  it('Überfälliges ist rot und steht links von jetzt, Künftiges ist offen gezeichnet', () => {
    const { striche, jetztX } = linie({
      marken: [ueberfaellig(JETZT - 60 * MIN), marke(JETZT + 60 * MIN)],
    });
    expect(striche.map((s) => [s.ton, s.isKuenftig, s.x < jetztX])).toEqual([
      ['alarm', false, true],
      ['neutral', true, false],
    ]);
  });

  it('was außerhalb liegt, steht am Rand und fehlt nicht', () => {
    const { striche } = linie({
      marken: [ueberfaellig(JETZT - 30 * H), marke(JETZT + 50 * H)],
    });
    expect(striche.map((s) => s.x)).toEqual([0, 1200]);
  });

  it('am nächsten Termin und an Überfälligem steht das Wort, an jedem anderen nicht', () => {
    const { striche, naechste } = linie({
      marken: [
        ueberfaellig(utc('2026-09-21 14:40:00')),
        marke(utc('2026-09-21 17:18:00'), { wort: 'Lagebesprechung' }),
        marke(utc('2026-09-21 21:00:00')),
      ],
    });
    expect(naechste?.wort).toBe('Lagebesprechung');
    expect(striche.map((s) => s.wort?.text)).toEqual([
      '1640 Auftrag',
      '1918 Lagebesprechung',
      undefined,
    ]);
  });

  it('kein Wort liegt über dem anderen oder über „jetzt“, das am Ende steht nach links', () => {
    const marken = [
      ...[0, 5, 10, 60, 120].map((m) => ueberfaellig(utc('2026-09-21 14:00:00') + m * MIN)),
      marke(utc('2026-09-21 22:50:00'), { wort: 'Lagebesprechung' }),
    ];
    const { striche, jetzt, hinweise, stand } = linie({
      marken,
      stand: JETZT - 20 * MIN,
      hinweise: { links: 'Einträge nicht aktuell', rechts: 'Unvollständig' },
    });
    const worte = striche.flatMap((s) => s.wort ?? []);
    expect(worte.length).toBeGreaterThan(1);
    expect(hinweise.links?.text).toBe('Einträge nicht aktuell');
    const kaesten = [...worte, hinweise.links!, hinweise.rechts!, jetzt, stand!]
      .map((w) => [w.x, w.x + w.breite])
      .sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < kaesten.length; i++)
      expect(kaesten[i][0]).toBeGreaterThanOrEqual(kaesten[i - 1][1]);
    const letztes = worte[worte.length - 1];
    expect(letztes.text).toContain('Lagebesprechung');
    expect(letztes.x + letztes.breite).toBeLessThanOrEqual(1200);
  });

  it('liegt der nächste Termin in einer Sammelmarke, nennt sie ihn und die Zahl der übrigen', () => {
    const a = utc('2026-09-21 17:18:00');
    const { striche } = linie({ marken: [marke(a, { wort: 'Lagebesprechung' }), marke(a)] });
    expect(striche[0].wort?.text).toBe('1918 Lagebesprechung +1');
  });

  describe('Wort und Farbe einer Sammelmarke meinen dieselbe Sache', () => {
    const termin = marke(JETZT + 5 * MIN, { wort: 'Lagebesprechung' });
    const alt = ueberfaellig(JETZT - 3 * MIN);
    const alarm = marke(JETZT - 6 * MIN, { ton: 'alarm', wort: 'Alarm', isAlarm: true });
    const faellig = marke(JETZT - 2 * MIN, {
      wort: 'Erinnerung',
      ton: 'achtung',
      lage: 'fällig',
      isOffen: true,
    });
    it.each([
      ['Überfälliges geht vor dem nächsten Termin', [alt, termin], '1855 Auftrag +1', 'alarm'],
      [
        'von mehrerem Überfälligen steht die Zahl',
        [{ ...alt, key: 'x' }, alt, termin],
        '2 überfällig +1',
        'alarm',
      ],
      ['auch ein offener Alarm', [alarm, termin], '1852 Alarm +1', 'alarm'],
      ['Rotes geht vor Gelbem', [alarm, faellig, termin], '1852 Alarm +2', 'alarm'],
      ['eine fällige Erinnerung', [faellig, termin], '1856 Erinnerung +1', 'achtung'],
    ] as const)('%s', (_, marken, text, ton) => {
      const { striche } = linie({ marken });
      expect(striche).toHaveLength(1);
      expect(striche[0]).toMatchObject({ ton, wort: { text } });
    });
  });

  it('ein gesehener Alarm ist rot, aber nie der nächste Termin und ohne Wort', () => {
    const alarm = marke(JETZT - 20 * MIN, { ton: 'alarm', wort: 'Alarm', isAlarm: true });
    const { striche, naechste } = linie({ marken: [alarm] });
    expect(naechste).toBeUndefined();
    expect(striche[0]).toMatchObject({ ton: 'alarm', wort: undefined });
  });
});

/** Alles, was oben in der Zeile steht, ohne Überlappung und in der Linie. */
const pruefe = (over: Partial<ZeitlinieEingabe>) => {
  const { striche, hinweise, jetzt, stand } = linie(over);
  const kaesten = [
    ...striche.flatMap((s) => s.wort ?? []),
    hinweise.links,
    hinweise.rechts,
    jetzt,
    stand,
  ]
    .filter((w) => !!w)
    .sort((a, b) => a.x - b.x);
  kaesten.forEach((k, i) => {
    expect(k.x).toBeGreaterThanOrEqual(0);
    expect(k.x + k.breite).toBeLessThanOrEqual((kaesten[i + 1]?.x ?? over.breite!) + 0.001);
  });
  return { hinweis: hinweise.rechts?.text, striche, stand };
};

/** Breite der Linie: Fenster ohne ihren Rand. */
const SCHIRME = [
  ['1440 px, Maus', 1405, MASSE.maus],
  ['1366 px, Hand', 1326, MASSE.hand],
  ['1280 px, Hand', 1240, MASSE.hand],
  ['1024 px, Maus', 989, MASSE.maus],
  ['1024 px, Hand', 984, MASSE.hand],
  ['768 px, Hand', 728, MASSE.hand],
  ['1366 px, Handschuh', 1322, MASSE.handschuh],
] as const;

describe('baueZeitlinie: alter Stand und Ränder', () => {
  it('endet bei „Stand 1432“, dahinter bleibt es bis jetzt leer', () => {
    const { stand, bekanntX, jetztX } = linie({ stand: utc('2026-09-21 15:32:00') });
    expect(stand?.text).toBe('Stand 1732');
    expect(bekanntX).toBe(304);
    expect(stand!.x + stand!.breite).toBeCloseTo(bekanntX);
    expect(bekanntX).toBeLessThan(jetztX);
  });

  it.each(SCHIRME)(
    '%s: „Stand“ und „nichts eingetragen“ überdecken sich nie',
    (_, breite, masse) => {
      const voll = utc('2026-09-21 16:00:00');
      for (const jetzt of [voll, voll + 30 * MIN, voll + 59 * MIN])
        for (const alter of [0, 20 * MIN, H, 3 * H, 5 * H, 20 * H])
          for (const links of ['Noch nichts eingetragen', 'Seit 1900 nichts eingetragen']) {
            const fenster = computeFenster({ jetzt, konventionen: BERLIN });
            const over = { ...fenster, ...masse, breite, jetzt, hinweise: { links } };
            const { stand } = pruefe({ ...over, stand: jetzt - alter });
            // Von wann der Stand ist, steht immer da.
            expect(stand?.text).toMatch(/^Stand /);
          }
    },
  );

  it('ist Platz, stehen beide da, „Stand“ rückt hinter den Satz', () => {
    const { stand, hinweise } = linie({
      stand: JETZT - 5 * H,
      hinweise: { links: 'Noch nichts eingetragen' },
    });
    expect(hinweise.links).toMatchObject({ x: 0, text: 'Noch nichts eingetragen' });
    expect(stand).toMatchObject({ text: 'Stand 1358' });
    expect(stand!.x).toBeGreaterThanOrEqual(hinweise.links!.breite);
  });

  it('ohne alten Stand reicht das Bekannte bis jetzt', () => {
    const { stand, bekanntX, jetztX } = linie();
    expect([stand, bekanntX]).toEqual([undefined, jetztX]);
  });

  it('steht jetzt am Ende, bleibt sein Wort in der Linie', () => {
    const { jetzt } = linie({ bis: JETZT, jetztText: 'Abgeschlossen 1858' });
    expect(jetzt.x + jetzt.breite).toBeCloseTo(1200);
  });
});

describe('baueZeitlinie: was rechts fehlt, steht immer da', () => {
  const VOLL = describeFehlt([{ name: 'Aufträge', grund: 'nichtAbrufbar' }]);
  const BREIT = describeFehlt([
    { name: 'Aufträge', grund: 'nichtFrei' },
    { name: 'Erinnerungen', grund: 'nichtFrei' },
  ]);
  const TERMINE = [
    ['in 5 min', 5 * MIN],
    ['in 1 h', H],
    ['in 3 h', 3 * H],
    ['in 5 h', 5 * H],
    ['in 6 h', 6 * H],
    ['morgen', 15 * H],
    ['übermorgen', 40 * H],
  ] as const;

  for (const [schirm, breite, masse] of SCHIRME)
    it.each(TERMINE)(`${schirm}, nächster Termin %s`, (_name, abstand) => {
      for (const minute of [0, 29, 58])
        for (const rechts of [VOLL, BREIT])
          for (const wort of ['Auftrag', 'Meldung bestätigen']) {
            const jetzt = JETZT - (58 - minute) * MIN;
            const termin = marke(jetzt + abstand, { wort });
            const { hinweis, striche } = pruefe({
              ...computeFenster({ jetzt, naechste: termin.zeit, konventionen: BERLIN }),
              ...masse,
              breite,
              jetzt,
              marken: [ueberfaellig(jetzt - 90 * MIN), termin],
              hinweise: { rechts },
            });
            expect([rechts, UNVOLLSTAENDIG]).toContain(hinweis);
            // Der nächste Termin verliert sein Wort nicht an ihn.
            expect(striche.some((s) => s.wort?.text.endsWith(wort))).toBe(true);
          }
    });

  it('der ganze Satz steht da, wo er passt, die kurze Form nur sonst', () => {
    const mit = (over: Partial<ZeitlinieEingabe>) =>
      pruefe({ breite: 1405, hinweise: { rechts: VOLL }, ...over }).hinweis;
    expect(mit({})).toBe(VOLL);
    expect(mit({ marken: [marke(JETZT + H)] })).toBe(VOLL);
    // Der Termin steht am rechten Ende, davor ist Platz.
    expect(mit({ marken: [marke(JETZT + 40 * H)] })).toBe(VOLL);
    const lang = `${VOLL} ${BREIT} ${VOLL} ${BREIT}`;
    expect(mit({ hinweise: { rechts: lang } })).toBe(UNVOLLSTAENDIG);
  });

  it('Überfälliges und viele Termine nehmen ihm den Platz nicht', () => {
    const marken = [20, 80, 140, 200, 260, 320].map((m) =>
      marke(JETZT + m * MIN, { isOffen: m > 200, ton: 'alarm', wort: 'Meldung bestätigen' }),
    );
    for (const masse of Object.values(MASSE))
      expect(
        pruefe({ ...masse, breite: 984, marken, hinweise: { rechts: BREIT } }).hinweis,
      ).toBeDefined();
  });
});

describe('baueZeitlinie: Stunden', () => {
  it('Striche an den vollen Stunden der Anzeigezone, auch über Mitternacht', () => {
    const { stunden } = linie({ von: utc('2026-09-21 20:00:00'), bis: utc('2026-09-22 01:00:00') });
    expect(stunden.map((s) => s.text)).toEqual(['2200', '2300', '0000', '0100', '0200', '0300']);
  });

  it('beim Zurückstellen steht 0200 zweimal, beim Vorstellen fehlt es', () => {
    const texte = (von: string, bis: string) =>
      linie({ von: utc(von), bis: utc(bis) }).stunden.map((s) => s.text);
    expect(texte('2026-10-24 23:00:00', '2026-10-25 02:00:00')).toEqual([
      '0100',
      '0200',
      '0200',
      '0300',
    ]);
    expect(texte('2027-03-28 00:00:00', '2027-03-28 02:00:00')).toEqual(['0100', '0300', '0400']);
  });

  it('beschriftet nur so viele, wie nebeneinander passen', () => {
    const { stunden } = linie({ von: VON - 20 * H, bis: VON + 20 * H, breite: 700 });
    const mitText = stunden.filter((s) => s.text);
    expect(stunden).toHaveLength(41);
    for (let i = 1; i < mitText.length; i++)
      expect(mitText[i].x - mitText[i - 1].x).toBeGreaterThanOrEqual(40);
  });
});

describe('describeZeitlinie', () => {
  const satz = (over: Partial<Parameters<typeof describeZeitlinie>[0]> = {}) =>
    describeZeitlinie({
      eintraege: 'da',
      zuletzt: utc('2026-09-21 16:55:00'),
      von: VON,
      jetzt: JETZT,
      marken: [marke(utc('2026-09-21 17:18:00'), { wort: 'Lagebesprechung' })],
      konventionen: BERLIN,
      ...over,
    });

  it('der ganze Satz', () => {
    expect(satz()).toBe('Zuletzt 1855. Jetzt 1858. Als Nächstes 1918 Lagebesprechung.');
  });

  it('nennt Überfälliges vor dem Nächsten', () => {
    const a = ueberfaellig(utc('2026-09-21 14:40:00'));
    const n = marke(utc('2026-09-21 17:18:00'), { wort: 'Lagebesprechung' });
    expect(satz({ marken: [a, n] })).toBe(
      'Zuletzt 1855. Jetzt 1858. Überfällig 1640 Auftrag. Als Nächstes 1918 Lagebesprechung.',
    );
    expect(satz({ marken: [a, { ...a, key: 'b' }] })).toContain(
      '2 überfällig, zuerst 1640 Auftrag.',
    );
  });

  it('nennt auch gesehene Alarme: Gezeichnet sind sie, aber niemand liest die Zeichnung vor', () => {
    const alarm = (zeit: number) =>
      marke(zeit, { ton: 'alarm', wort: 'Alarm', lage: 'offen', isAlarm: true });
    const n = marke(utc('2026-09-21 17:18:00'), { wort: 'Lagebesprechung' });
    const a = alarm(utc('2026-09-21 14:40:00'));
    expect(satz({ marken: [a, n] })).toBe(
      'Zuletzt 1855. Jetzt 1858. Alarm 1640 offen. Als Nächstes 1918 Lagebesprechung.',
    );
    expect(satz({ marken: [a, alarm(utc('2026-09-21 15:40:00')), n] })).toContain(
      'Jetzt 1858. 2 Alarme offen, zuerst 1640. Als Nächstes',
    );
  });

  it('eine Erinnerung ist fällig, nie überfällig', () => {
    const e = marke(utc('2026-09-21 14:50:00'), {
      wort: 'Erinnerung',
      ton: 'achtung',
      lage: 'fällig',
      isOffen: true,
    });
    expect(satz({ marken: [e] })).toContain('Jetzt 1858. Fällig 1650 Erinnerung.');
    const a = ueberfaellig(utc('2026-09-21 14:40:00'));
    expect(satz({ marken: [a, e] })).toContain('2 fällig, zuerst 1640 Auftrag.');
  });

  it('ein anderer Tag steht dabei', () => {
    expect(satz({ marken: [marke(utc('2026-09-22 06:00:00'))] })).toContain(
      'Als Nächstes 220800 Auftrag.',
    );
  });

  it.each([
    ['laedt', 'Einträge werden geladen.'],
    ['nichtAbrufbar', 'Einträge nicht abrufbar.'],
    ['nichtFrei', 'Einträge nicht freigegeben.'],
  ] as const)('unbekannt ist nicht leer: %s', (eintraege, text) => {
    const s = satz({ eintraege, zuletzt: undefined });
    expect(s).toContain(text);
    expect(s).not.toContain('nichts eingetragen');
  });

  it('leer ist erst, was vom Beginn an gezählt und leer ist', () => {
    expect(satz({ zuletzt: undefined, begonnen: VON + H })).toMatch(/^Noch nichts eingetragen\./);
    expect(satz({ zuletzt: undefined, begonnen: VON - H })).toMatch(
      /^Seit 1500 nichts eingetragen\./,
    );
  });

  it('ein alter Stand steht vor jetzt', () => {
    expect(satz({ stand: utc('2026-09-21 12:32:00') })).toMatch(
      /^Zuletzt 1855\. Stand 1432\. Jetzt/,
    );
  });

  it('nennt, was in „Als Nächstes“ fehlt, und behauptet dann keine Ruhe', () => {
    const fehlt = [
      { name: 'Aufträge', grund: 'nichtFrei' },
      { name: 'Pegel', grund: 'nichtAbrufbar' },
      { name: 'Erinnerungen', grund: 'nichtFrei' },
    ] as const;
    expect(satz({ marken: [], fehlt })).toBe(
      'Zuletzt 1855. Jetzt 1858. Nicht abrufbar: Pegel. Nicht freigegeben: Aufträge, Erinnerungen.',
    );
    expect(satz({ marken: [] })).toMatch(/Nichts Weiteres vorgemerkt\.$/);
    expect(satz({ marken: [], isMarkenLaden: true })).toMatch(/Termine werden geladen\.$/);
  });

  it('nach dem Abschluss gibt es weder jetzt noch Nächstes', () => {
    expect(satz({ ende: utc('2026-09-21 16:57:00') })).toBe('Zuletzt 1855. Abgeschlossen 1857.');
  });
});

describe('linienMarken', () => {
  const m = (over: Partial<Marke>): Marke => ({
    key: 'x',
    art: 'erinnerung',
    id: 1,
    zeit: '2026-09-21 17:18:00',
    text: 'Rückruf bei Erika Mustermann',
    ton: 'neutral',
    wort: 'in 20 min',
    ...over,
  });
  const bauen = (marken: Marke[], alarme: Parameters<typeof linienMarken>[1] = []) =>
    linienMarken(marken, alarme, JETZT, () => '/ziel');

  it('nie ein freier Text: Er kann einen Personennamen tragen', () => {
    const arten = [
      'auftrag',
      'erinnerung',
      'bestaetigung',
      'lagebesprechung',
      'pegelprognose',
      'abloesung',
      'unwetter',
      'programmpunkt',
    ] as const;
    const gebaut = arten.flatMap((art) => bauen([m({ art })]));
    expect(gebaut.map((g) => g.wort)).toEqual([
      'Auftrag',
      'Erinnerung',
      'Meldung bestätigen',
      'Lagebesprechung',
      'Höchststand Pegel',
      'Ablösung',
      'Unwetter',
      'Programmpunkt',
    ]);
    expect(JSON.stringify(gebaut)).not.toContain('Mustermann');
  });

  it('zur selben Zeit steht der Termin vor der Erinnerung an ihn', () => {
    const termin = m({ key: 'z', art: 'lagebesprechung' });
    expect(bauen([m({ key: 'a' }), termin]).map((g) => g.wort)).toEqual([
      'Lagebesprechung',
      'Erinnerung',
    ]);
  });

  it('offen ist, was verstrichen ist oder der Server fällig nennt', () => {
    expect(bauen([m({})])[0].isOffen).toBe(false);
    expect(bauen([m({ zeit: '2026-09-21 16:00:00' })])[0].isOffen).toBe(true);
    expect(bauen([m({ wort: 'fällig', ton: 'achtung' })])[0].isOffen).toBe(true);
  });

  it('ein gesehener Alarm steht an seiner Zeit, ein ungesehener nur in der Alarmzeile', () => {
    const alarm = (id: string, isGesehen: boolean) => ({
      id,
      isGesehen,
      seit: '2026-09-21 15:00:00',
      pfad: `/a/${id}`,
      bezuege: [],
    });
    const gebaut = bauen([], [alarm('person-4', true), alarm('meldung-9', false)]);
    expect(gebaut).toEqual([
      expect.objectContaining({
        wort: 'Alarm',
        zeit: utc('2026-09-21 15:00:00'),
        ton: 'alarm',
        isAlarm: true,
        pfad: '/a/person-4',
      }),
    ]);
  });

  /** Ein gesehener Alarm zu diesen Sachen. */
  const alarm = (id: string, typ: TakeoverReference['reference_type'], sachen: number[]) => ({
    id,
    isGesehen: true,
    seit: '2026-09-21 15:00:00',
    pfad: '/a',
    bezuege: sachen.map((reference_id) => ({ reference_type: typ, reference_id })),
  });

  it.each([
    ['auftrag', 'auftrag'],
    ['bestaetigung', 'meldung'],
  ] as const)('dieselbe Sache steht nicht als Frist und als Alarm: %s', (art, typ) => {
    const frist = m({ art, id: 1, zeit: '2026-09-21 15:00:00' });
    expect(bauen([frist], [alarm(`${typ}-1`, typ, [1])])).toHaveLength(1);
    expect(bauen([{ ...frist, id: 2 }], [alarm(`${typ}-1`, typ, [1])])).toHaveLength(2);
    // Dieselbe Nummer, eine andere Sache.
    expect(bauen([frist], [alarm('person-1', 'person', [1])])).toHaveLength(2);
  });

  it('auch eine Ablösung nicht, einzeln, je Abschnitt und gebündelt zum Schichtwechsel', () => {
    const zeit = '2026-09-21 15:00:00';
    const abloesung = m({ art: 'abloesung', id: null, bezugIds: [4, 5], zeit, ton: 'alarm' });
    const worte = (id: string, sachen: number[]) =>
      bauen([abloesung], [alarm(id, 'abloesung', sachen)]).map((g) => g.wort);
    expect(worte('abloesung-4', [4])).toEqual(['Ablösung']);
    expect(worte('abloesung-5', [5])).toEqual(['Ablösung']);
    expect(worte('abloesung-6', [6])).toEqual(['Alarm', 'Ablösung']);
    const minute = utc(zeit) / MIN;
    expect(worte(`schichtplan_wechsel-${minute}`, [4, 5])).toEqual(['Ablösung']);
    // Der Server nennt das Ende des Vorblocks, fällig ist die Schicht erst zum Beginn des nächsten.
    expect(worte(`schichtplan_wechsel-${minute - 10}`, [4, 5])).toEqual(['Ablösung']);
    // Zur selben Minute, aber eine andere Schicht.
    expect(worte(`schichtplan_wechsel-${minute}`, [8])).toEqual(['Alarm', 'Ablösung']);
  });
});

describe('hasZeitlinie', () => {
  const app = Object.values(
    import.meta.glob('/src/App.tsx', { query: '?raw', import: 'default', eager: true }),
  )[0] as string;
  /** Jede Route des Einsatzes, die eine Druckvorschau zeigt. */
  const druck = [...app.matchAll(/path="([^"]+)"\s+element=\{\s*<DruckVorschau>/g)].map(([, p]) =>
    p.replace(/:\w+/g, '4'),
  );

  it('keine Druckansicht hat eine Zeitlinie', () => {
    expect(druck.length).toBeGreaterThan(10);
    expect(druck.filter((p) => hasZeitlinie(`/einsaetze/7/${p}`))).toEqual([]);
  });

  it.each([
    ['/einsaetze/7/ueberblick', true],
    ['/einsaetze/7/etb', true],
    ['/einsaetze/7/personen/4', true],
    ['/einsaetze/7/einsatzdaten', true],
    ['/einsaetze/7/verpflegung/aus-vorlage', true],
    ['/einsaetze/7/einstellungen', false],
    ['/einsaetze/7/einstellungen/zugriff', false],
    ['/einsaetze/7/verpflegung/3/ausgabe', false],
  ])('%s: %s', (pfad, erwartet) => {
    expect(hasZeitlinie(pfad)).toBe(erwartet);
  });
});

describe('minHoehe', () => {
  it.each([
    ['maus', 1440, 500],
    // Mit Alarm nimmt Festes hier 178 px, bei 500 px mehr als ein Drittel.
    ['hand', 1366, 540],
    ['handschuh', 1920, 720],
    ['maus', 1280, 720],
    ['hand', 1280, 720],
    ['handschuh', 1280, null],
    ['hand', 390, 760],
    ['handschuh', 390, null],
  ] as const)('%s bei %i px Breite: %s', (hand, breite, erwartet) => {
    expect(minHoehe({ hand, istSchmal: breite < 768, istRechner: breite >= 1366 })).toBe(erwartet);
  });
});

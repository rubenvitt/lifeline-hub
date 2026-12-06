import { describe, expect, it } from 'vitest';
import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { deuteZeit, type Deutung, type DeutungsOptionen } from './zeitParser';
import { mitProzessZone } from '../test/prozessZone';

dayjs.extend(utc);

const BERLIN = 'Europe/Berlin';
/** 2026-10-17 15:00 Berliner Zeit (Sommerzeit, UTC+2). */
const JETZT = dayjs.utc('2026-10-17 13:00:00');

function deute(text: string, optionen: Partial<DeutungsOptionen> = {}): Deutung {
  return deuteZeit(text, { zone: BERLIN, jetzt: JETZT, ...optionen });
}

/** Der gedeutete Zeitpunkt als Wire-Wert (UTC), sonst der Grund. */
function utcVon(text: string, optionen: Partial<DeutungsOptionen> = {}): string {
  const d = deute(text, optionen);
  if (!d.ok) return `✗ ${d.grund}`;
  return d.zeitpunkt ? d.zeitpunkt.utc().format('YYYY-MM-DD HH:mm:ss') : '∅';
}

function hinweis(text: string, optionen: Partial<DeutungsOptionen> = {}) {
  const d = deute(text, optionen);
  return d.ok ? d.hinweis : undefined;
}

function knapp(text: string, optionen: Partial<DeutungsOptionen> = {}) {
  const d = deute(text, optionen);
  return d.ok ? d.knappVorbei : undefined;
}

describe('deuteZeit (Spec zeiteingabe, Eingabe als Text)', () => {
  // Browser auf UTC, Anzeigezone Berlin: sonst fiele eine Verwechslung der Zonen nicht auf.
  mitProzessZone('UTC');

  describe('Uhrzeit allein', () => {
    it.each(['1430', '14:30', '14.30', ' 1430 '])(
      '„%s“ gilt heute 14:30 in der Anzeigezone',
      (t) => {
        expect(utcVon(t)).toBe('2026-10-17 12:30:00');
      },
    );

    it('liest drei Ziffern als HMM', () => {
      expect(utcVon('630')).toBe('2026-10-17 04:30:00');
      expect(utcVon('6:30')).toBe('2026-10-17 04:30:00');
    });

    it('lehnt zwei und fünf Ziffern ab, statt zu raten', () => {
      expect(utcVon('14')).toBe('✗ nicht lesbar');
      expect(utcVon('14305')).toBe('✗ nicht lesbar');
    });

    it('nennt eine Uhrzeit, die es nicht gibt', () => {
      expect(utcVon('2460')).toBe('✗ Uhrzeit gibt es nicht');
      expect(utcVon('1260')).toBe('✗ Uhrzeit gibt es nicht');
      expect(utcVon('2400')).toBe('✗ Uhrzeit gibt es nicht');
    });
  });

  describe('Tag und Uhrzeit (TTHHMM)', () => {
    it('liegt ohne Feldart im laufenden Monat', () => {
      expect(utcVon('101430')).toBe('2026-10-10 12:30:00');
    });

    it('nennt einen Tag, den es im Monat nicht gibt', () => {
      const november = dayjs.utc('2026-11-15 10:00:00');
      expect(utcVon('311430', { jetzt: november })).toBe('✗ Tag gibt es nicht');
      expect(utcVon('001430')).toBe('✗ Tag gibt es nicht');
    });
  });

  describe('volle Datum-Zeit-Gruppe', () => {
    it.each(['101430okt26', '101430okt26', '101430Okt26', '101430 okt 26', '101430okt'])(
      '„%s“ gilt 10.10.2026 14:30',
      (t) => {
        expect(utcVon(t)).toBe('2026-10-10 12:30:00');
      },
    );

    it.each(['mrz', 'mär', 'maer', 'mar'])('kennt „%s“ für März', (m) => {
      // 16.03.2026 ist Winterzeit (UTC+1).
      expect(utcVon(`161430${m}26`)).toBe('2026-03-16 13:30:00');
    });

    it.each([
      ['jan', '01'],
      ['feb', '02'],
      ['apr', '04'],
      ['mai', '05'],
      ['jun', '06'],
      ['jul', '07'],
      ['aug', '08'],
      ['sep', '09'],
      ['nov', '11'],
      ['dez', '12'],
    ])('kennt „%s“', (m, nummer) => {
      expect(utcVon(`051200${m}26`).slice(0, 10)).toBe(`2026-${nummer}-05`);
    });

    it('nennt ein unbekanntes Monatskürzel', () => {
      expect(utcVon('101430xyz26')).toBe('✗ Monat unbekannt');
    });

    it('nennt den 31. November', () => {
      expect(utcVon('311430nov26')).toBe('✗ Tag gibt es nicht');
    });
  });

  describe('deutsche und ISO-Schreibweise', () => {
    it.each(['10.10.26 1430', '10.10.2026 14:30', '10.10.2026, 14.30', '10.10. 1430'])(
      '„%s“ gilt 10.10.2026 14:30',
      (t) => {
        expect(utcVon(t)).toBe('2026-10-10 12:30:00');
      },
    );

    it('liest ISO mit und ohne Sekunden', () => {
      expect(utcVon('2026-10-10 14:30')).toBe('2026-10-10 12:30:00');
      expect(utcVon('2026-10-10 14:30:15')).toBe('2026-10-10 12:30:15');
      expect(utcVon('2026-10-10T14:30')).toBe('2026-10-10 12:30:00');
    });

    it('nennt einen Monat, den es nicht gibt', () => {
      expect(utcVon('10.13.2026 14:30')).toBe('✗ Monat gibt es nicht');
    });
  });

  describe('relativ und jetzt (nach der hineingereichten Uhr)', () => {
    it.each(['j', 'J', 'jetzt', 'Jetzt'])('„%s“ ist jetzt', (t) => {
      expect(utcVon(t)).toBe('2026-10-17 13:00:00');
    });

    it.each([
      ['-5', '2026-10-17 12:55:00'],
      ['−5', '2026-10-17 12:55:00'],
      ['-5m', '2026-10-17 12:55:00'],
      ['-5 min', '2026-10-17 12:55:00'],
      ['-1h', '2026-10-17 12:00:00'],
      ['+90', '2026-10-17 14:30:00'],
      ['+2h', '2026-10-17 15:00:00'],
      ['+2 std', '2026-10-17 15:00:00'],
    ])('„%s“', (t, erwartet) => {
      expect(utcVon(t)).toBe(erwartet);
    });
  });

  describe('Richtung nach Feldart (Spec „Richtung nach Feldart“)', () => {
    /** 2026-10-17 00:20 Berliner Zeit. */
    const nachMitternacht = dayjs.utc('2026-10-16 22:20:00');
    /** 2026-10-17 22:00 Berliner Zeit. */
    const abends = dayjs.utc('2026-10-17 20:00:00');

    it('Ereignis kurz nach Mitternacht fällt auf gestern', () => {
      const o = { jetzt: nachMitternacht, art: 'ereignis' as const };
      expect(utcVon('2350', o)).toBe('2026-10-16 21:50:00');
      expect(hinweis('2350', o)).toBe('gestern');
    });

    it('Ereignis bis 60 min voraus bleibt heute, darüber fällt es auf gestern (LLH-2426)', () => {
      const o = { art: 'ereignis' as const };
      // Bis 5 min: Uhren gehen nie gleich. Bis 60 min: knapp voraus, vermutlich heute gemeint.
      expect(utcVon('1504', o)).toBe('2026-10-17 13:04:00');
      expect(utcVon('1506', o)).toBe('2026-10-17 13:06:00');
      expect(hinweis('1506', o)).toBeUndefined();
      expect(utcVon('1600', o)).toBe('2026-10-17 14:00:00');
      expect(utcVon('1601', o)).toBe('2026-10-16 14:01:00');
      expect(hinweis('1601', o)).toBe('gestern');
    });

    it('Tag mit Uhrzeit knapp voraus gilt wie getippt, nicht im Vormonat oder Vorjahr', () => {
      const o = { art: 'ereignis' as const };
      expect(utcVon('171530', o)).toBe('2026-10-17 13:30:00');
      expect(utcVon('171530okt', o)).toBe('2026-10-17 13:30:00');
      expect(utcVon('17.10. 1530', o)).toBe('2026-10-17 13:30:00');
      expect(utcVon('171601', o)).toBe('2026-09-17 14:01:00');
    });

    it('harte Grenze: mehr als 5 min voraus wird nicht übernommen', () => {
      const o = { art: 'ereignis' as const, keineZukunftstage: true };
      expect(utcVon('1530', o)).toBe('✗ liegt in der Zukunft');
      expect(utcVon('171530', o)).toBe('✗ liegt in der Zukunft');
      expect(utcVon('+6', o)).toBe('✗ liegt in der Zukunft');
      expect(utcVon('+5', o)).toBe('2026-10-17 13:05:00');
      expect(utcVon('1601', o)).toBe('2026-10-16 14:01:00');
      expect(utcVon('1530', { keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
    });

    it('Frist und Feld ohne Art bleiben: knapp vorbei fällt die Frist auf morgen', () => {
      expect(utcVon('1450', { art: 'frist' })).toBe('2026-10-18 12:50:00');
      expect(utcVon('1530')).toBe('2026-10-17 13:30:00');
    });

    it('kurz vor Mitternacht: „0010“ bleibt heute, „180010“ gilt wie getippt', () => {
      const jetzt = dayjs.utc('2026-10-17 21:40:00'); // 23:40 Berlin
      expect(utcVon('0010', { jetzt, art: 'ereignis' })).toBe('2026-10-16 22:10:00');
      expect(utcVon('180010', { jetzt, art: 'ereignis' })).toBe('2026-10-17 22:10:00');
      expect(utcVon('180010', { jetzt, keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
    });

    it('Frist am Abend fällt auf morgen', () => {
      const o = { jetzt: abends, art: 'frist' as const };
      expect(utcVon('0800', o)).toBe('2026-10-18 06:00:00');
      expect(hinweis('0800', o)).toBe('morgen');
    });

    it('ohne Feldart gilt heute, auch wenn die Uhrzeit vorbei ist', () => {
      expect(utcVon('0800', { jetzt: abends })).toBe('2026-10-17 06:00:00');
      expect(hinweis('0800', { jetzt: abends })).toBeUndefined();
    });

    it('Monatswechsel: am 1.11. ist „311430“ im Ereignisfeld der 31.10.', () => {
      const o = { jetzt: dayjs.utc('2026-11-01 08:00:00'), art: 'ereignis' as const };
      expect(utcVon('311430', o)).toBe('2026-10-31 13:30:00');
      expect(hinweis('311430', o)).toBe('gestern');
    });

    it('Frist: ein vergangener Tag im Monat fällt in den Folgemonat', () => {
      expect(utcVon('101430', { art: 'frist' })).toBe('2026-11-10 13:30:00');
      expect(knapp('101430', { art: 'frist' })).toBeUndefined();
    });

    it('Frist bis 60 min vorbei fällt auf morgen und ist knapp vorbei (LLH-2469)', () => {
      const o = { art: 'frist' as const };
      expect(utcVon('1450', o)).toBe('2026-10-18 12:50:00');
      expect(hinweis('1450', o)).toBe('morgen');
      expect(knapp('1450', o)).toBe(true);
      expect(knapp('1400', o)).toBe(true);
      expect(utcVon('1359', o)).toBe('2026-10-18 11:59:00');
      expect(knapp('1359', o)).toBeUndefined();
      // Bis 5 min zurück: Uhren gehen nie gleich, die Frist bleibt heute.
      expect(utcVon('1456', o)).toBe('2026-10-17 12:56:00');
      expect(knapp('1456', o)).toBeUndefined();
      expect(knapp('1600', o)).toBeUndefined();
    });

    it('Frist Tag ohne Monat oder Jahr knapp vorbei springt weiter und ist knapp vorbei', () => {
      const o = { art: 'frist' as const };
      expect(utcVon('171450', o)).toBe('2026-11-17 13:50:00');
      expect(knapp('171450', o)).toBe(true);
      expect(utcVon('171450okt', o)).toBe('2027-10-17 12:50:00');
      expect(knapp('171450okt', o)).toBe(true);
      expect(knapp('171359', o)).toBeUndefined();
      // Am 31. springt „311450“ über den November in den Dezember.
      const am31 = { art: 'frist' as const, jetzt: dayjs.utc('2026-10-31 14:00:00') };
      expect(utcVon('311450', am31)).toBe('2026-12-31 13:50:00');
      expect(knapp('311450', am31)).toBe(true);
    });

    it('Ereignis, Feld ohne Art, Bezug und volles Datum tragen nie knappVorbei', () => {
      expect(knapp('1450', { art: 'ereignis' })).toBeUndefined();
      expect(knapp('1450')).toBeUndefined();
      expect(knapp('1450', { art: 'frist', bezug: JETZT })).toBeUndefined();
      expect(knapp('171450okt26', { art: 'frist' })).toBeUndefined();
      expect(knapp('-10', { art: 'frist' })).toBeUndefined();
    });

    it('DTG ohne Jahr im Ereignisfeld fällt ins Vorjahr, wenn sie sonst in der Zukunft läge', () => {
      expect(utcVon('101430dez', { art: 'ereignis' })).toBe('2025-12-10 13:30:00');
    });

    it('keine Zukunftstage ohne Feldart gilt als Ereignisfeld', () => {
      const o = { jetzt: nachMitternacht, keineZukunftstage: true };
      expect(utcVon('2350', o)).toBe('2026-10-16 21:50:00');
    });

    it('keine Zukunftstage lehnt einen ausdrücklichen Tag nach heute ab', () => {
      expect(utcVon('181430okt26', { keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
      // Auch eine Zeit später am selben Tag ist Zukunft (LLH-2426), nicht nur ein späterer Tag.
      expect(utcVon('+2h', { keineZukunftstage: true })).toBe('✗ liegt in der Zukunft');
    });
  });

  describe('Bezug (Ende eines Zeitraums)', () => {
    const beginn = dayjs.utc('2026-10-24 10:00:00'); // 24.10. 12:00 Berlin

    it('eine Uhrzeit liegt am Tag des Bezugs', () => {
      expect(utcVon('1330', { bezug: beginn })).toBe('2026-10-24 11:30:00');
    });

    it('liegt sie dort nicht nach dem Bezug, am Folgetag', () => {
      const spaet = dayjs.utc('2026-10-17 20:00:00'); // 22:00 Berlin
      expect(utcVon('0600', { bezug: spaet })).toBe('2026-10-18 04:00:00');
      expect(utcVon('2200', { bezug: spaet })).toBe('2026-10-18 20:00:00');
    });

    it('ein ausdrücklicher Tag bleibt, wie er ist', () => {
      expect(utcVon('231330okt26', { bezug: beginn })).toBe('2026-10-23 11:30:00');
    });
  });

  describe('Sommerzeitgrenzen der Anzeigezone', () => {
    it('25.10.2026 02:30 ist die erste 02:30', () => {
      expect(utcVon('250230okt26')).toBe('2026-10-25 00:30:00');
    });

    it('25.10.2026 01:30 liegt vor der Umstellung', () => {
      expect(utcVon('25.10.2026 01:30')).toBe('2026-10-24 23:30:00');
    });

    it('29.03.2026 02:30 gibt es nicht und rückt um die Lücke nach vorn', () => {
      expect(utcVon('290230mrz26')).toBe('2026-03-29 01:30:00');
    });
  });

  /**
   * In der Nacht auf den 25.10.2026 läuft 02:00–02:59 zweimal: erst Sommerzeit (00:00–00:59 UTC),
   * dann Winterzeit (01:00–01:59 UTC). Nach Feldart gilt das Mal, das dem Jetzt am nächsten liegt
   * (LLH-1471), ohne Feldart das erste.
   */
  describe('doppelte Stunde nach Feldart', () => {
    /** 02:48 Winterzeit, das zweite Mal. */
    const zweitesMal = dayjs.utc('2026-10-25 01:48:00');
    /** 02:40 Sommerzeit, das erste Mal. */
    const erstesMal = dayjs.utc('2026-10-25 00:40:00');

    it('Ereigniszeit im zweiten Mal: die eben vergangene, nicht eine Stunde früher', () => {
      expect(utcVon('0230', { jetzt: zweitesMal, art: 'ereignis' })).toBe('2026-10-25 01:30:00');
      expect(utcVon('250230', { jetzt: zweitesMal, art: 'ereignis' })).toBe('2026-10-25 01:30:00');
      expect(utcVon('0230', { jetzt: zweitesMal, keineZukunftstage: true })).toBe(
        '2026-10-25 01:30:00',
      );
    });

    it('Ereigniszeit, deren zweites Mal noch kommt: das erste', () => {
      expect(utcVon('0255', { jetzt: zweitesMal, art: 'ereignis' })).toBe('2026-10-25 00:55:00');
      expect(utcVon('0230', { jetzt: erstesMal, art: 'ereignis' })).toBe('2026-10-25 00:30:00');
    });

    it('Ereigniszeit knapp voraus im ersten Mal: das erste, nicht gestern (LLH-2426)', () => {
      expect(utcVon('0250', { jetzt: erstesMal, art: 'ereignis' })).toBe('2026-10-25 00:50:00');
      expect(hinweis('0250', { jetzt: erstesMal, art: 'ereignis' })).toBeUndefined();
    });

    it('Ereigniszeit später am Tag: die jüngere der beiden', () => {
      const morgens = dayjs.utc('2026-10-25 09:00:00');
      expect(utcVon('0230', { jetzt: morgens, art: 'ereignis' })).toBe('2026-10-25 01:30:00');
    });

    it('Frist im zweiten Mal: die kommende heute, nicht morgen', () => {
      const jetzt = dayjs.utc('2026-10-25 01:40:00');
      expect(utcVon('0250', { jetzt, art: 'frist' })).toBe('2026-10-25 01:50:00');
      expect(hinweis('0250', { jetzt, art: 'frist' })).toBeUndefined();
    });

    it('Frist im ersten Mal: die erste, ist sie vorbei, die zweite', () => {
      expect(utcVon('0250', { jetzt: erstesMal, art: 'frist' })).toBe('2026-10-25 00:50:00');
      expect(utcVon('0230', { jetzt: erstesMal, art: 'frist' })).toBe('2026-10-25 01:30:00');
    });

    it('ohne Feldart bleibt es beim ersten Mal', () => {
      expect(utcVon('0230', { jetzt: zweitesMal })).toBe('2026-10-25 00:30:00');
      expect(utcVon('25.10.2026 02:30', { jetzt: zweitesMal })).toBe('2026-10-25 00:30:00');
    });

    it('Ende eines Zeitraums: das erste Mal nach dem Beginn', () => {
      const imZweiten = dayjs.utc('2026-10-25 01:10:00');
      const imErsten = dayjs.utc('2026-10-25 00:10:00');
      expect(utcVon('0230', { bezug: imZweiten })).toBe('2026-10-25 01:30:00');
      expect(utcVon('0230', { bezug: imErsten })).toBe('2026-10-25 00:30:00');
      expect(utcVon('0205', { bezug: imZweiten })).toBe('2026-10-26 01:05:00');
    });
  });

  describe('Lücke der Vorstellung nach Feldart (LLH-1472)', () => {
    // 29.03.2026: um 01:00 UTC springt die Uhr von 02:00 Winterzeit auf 03:00 Sommerzeit vor.
    /** 01:50 Winterzeit. */
    const davor = dayjs.utc('2026-03-29 00:50:00');
    /** 03:20 Sommerzeit. */
    const danach = dayjs.utc('2026-03-29 01:20:00');
    const ereignis = 'ereignis' as const;
    const frist = 'frist' as const;

    it('Ereignis: eine Uhrzeit vor der Lücke ist eindeutig', () => {
      expect(utcVon('0150', { jetzt: danach, art: ereignis })).toBe('2026-03-29 00:50:00');
    });

    it('Ereignis: „0230“ stünde nach vorn gerückt noch bevor, es gilt um die Lücke früher', () => {
      expect(utcVon('0230', { jetzt: danach, art: ereignis })).toBe('2026-03-29 00:30:00');
      expect(hinweis('0230', { jetzt: danach, art: ereignis })).toBeUndefined();
    });

    it('Ereignis: liegt „0230“ nach vorn gerückt schon zurück, gilt das', () => {
      const jetzt = dayjs.utc('2026-03-29 02:00:00'); // 04:00 Sommerzeit
      expect(utcVon('0230', { jetzt, art: ereignis })).toBe('2026-03-29 01:30:00');
    });

    it('Ereignis: liegt auch die frühere Lesart noch voraus, gilt gestern', () => {
      const jetzt = dayjs.utc('2026-03-29 00:20:00'); // 01:20 Winterzeit
      expect(utcVon('0230', { jetzt, art: ereignis })).toBe('2026-03-28 01:30:00');
      expect(hinweis('0230', { jetzt, art: ereignis })).toBe('gestern');
    });

    it('Frist: „0230“ rückt um die Lücke nach vorn, nie früher', () => {
      expect(utcVon('0230', { jetzt: davor, art: frist })).toBe('2026-03-29 01:30:00');
      expect(utcVon('0230', { jetzt: danach, art: frist })).toBe('2026-03-29 01:30:00');
    });

    it('Frist: ist auch die nach vorn gerückte Zeit vorbei, gilt morgen', () => {
      const jetzt = dayjs.utc('2026-03-29 01:40:00'); // 03:40 Sommerzeit
      expect(utcVon('0230', { jetzt, art: frist })).toBe('2026-03-30 00:30:00');
    });

    it('ohne Feldart rückt „0230“ weiter nach vorn', () => {
      expect(utcVon('0230', { jetzt: danach })).toBe('2026-03-29 01:30:00');
    });
  });

  describe('leer und Unlesbares', () => {
    it('leer ist kein Zeitpunkt', () => {
      expect(utcVon('')).toBe('∅');
      expect(utcVon('   ')).toBe('∅');
    });

    it.each(['abc', '14:3x', '1430 uhr', '--5', '10.10.'])('„%s“ ist nicht lesbar', (t) => {
      expect(utcVon(t)).toBe('✗ nicht lesbar');
    });
  });

  describe('nur Tag', () => {
    const o = { nurTag: true };
    it.each(['24.10.2026', '24.10.26', '24.10.', '2026-10-24', '24okt26', '24 okt 2026', '24okt'])(
      '„%s“ ist 24.10.2026 00:00',
      (t) => {
        expect(utcVon(t, o)).toBe('2026-10-23 22:00:00');
      },
    );

    it('nimmt keine Uhrzeit', () => {
      expect(utcVon('1430', o)).toBe('✗ nicht lesbar');
    });

    it('nennt ein unbekanntes Monatskürzel', () => {
      expect(utcVon('24xyz26', o)).toBe('✗ Monat unbekannt');
    });
  });

  it('ohne gültige Zone gilt die Browserzone', () => {
    const d: Dayjs | null = (() => {
      const r = deute('1430', { zone: 'Mars/Olympus' });
      return r.ok ? r.zeitpunkt : null;
    })();
    expect(d?.utc().format('HH:mm')).toBe('14:30');
  });
});

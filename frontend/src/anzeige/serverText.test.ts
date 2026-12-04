import { describe, expect, it } from 'vitest';
import { mitProzessZone } from '../test/prozessZone';
import type { Zeitstelle } from '../api/types';
import type { AnzeigeKonventionen } from './format';
import { serverText } from './serverText';

const BERLIN = 'Europe/Berlin';
const taktisch: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'taktisch' };
const datumUhrzeit: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'datum_uhrzeit' };

/** Wie der Server ihn schreibt: Schreibweise des Einsatzes (taktisch), 03.12.2026 15:11 Berlin. */
const TEXT = 'Nachforderung eingetroffen (Frist 031511dez26).';
const STELLE: Zeitstelle = {
  anfang: 34,
  laenge: 11,
  rolle: 'zeitpunkt',
  wert: '2026-12-03 14:11:00',
};

describe('serverText (LLH-2434)', () => {
  mitProzessZone('UTC');

  it('schreibt eine Zeit in der Wahl am Gerät neu', () => {
    expect(TEXT.slice(STELLE.anfang, STELLE.anfang + STELLE.laenge)).toBe('031511dez26');
    expect(serverText(TEXT, [STELLE], datumUhrzeit)).toBe(
      'Nachforderung eingetroffen (Frist 03.12.26 15:11).',
    );
  });

  it('lässt den Text in der Schreibweise des Einsatzes, wie er ist', () => {
    expect(serverText(TEXT, [STELLE], taktisch)).toBe(TEXT);
  });

  it('ohne Beilage bleibt der Text unberührt (Eintrag von Hand, Alteintrag)', () => {
    expect(serverText(TEXT, null, datumUhrzeit)).toBe(TEXT);
    expect(serverText(TEXT, undefined, datumUhrzeit)).toBe(TEXT);
    expect(serverText(TEXT, [], datumUhrzeit)).toBe(TEXT);
  });

  it('schreibt einen Zeitraum mit zwei Stellen in beliebiger Reihenfolge', () => {
    const text = 'Schicht 031400dez26 – 032200dez26';
    const stellen: Zeitstelle[] = [
      { anfang: 22, laenge: 11, rolle: 'zeitpunkt', wert: '2026-12-03 21:00:00' },
      { anfang: 8, laenge: 11, rolle: 'zeitpunkt', wert: '2026-12-03 13:00:00' },
    ];
    expect(serverText(text, stellen, datumUhrzeit)).toBe('Schicht 03.12.26 14:00 – 03.12.26 22:00');
  });

  it('schreibt Uhrzeit und Wanduhr in ihrer Rolle', () => {
    const text = 'um 1511 · Wechsel 0600';
    const stellen: Zeitstelle[] = [
      { anfang: 3, laenge: 4, rolle: 'uhrzeit', wert: '2026-12-03 14:11:00' },
      { anfang: 18, laenge: 4, rolle: 'wanduhr', wert: '06:00' },
    ];
    expect(serverText(text, stellen, datumUhrzeit)).toBe('um 15:11 · Wechsel 06:00');
  });

  it('zählt in UTF-16 wie der Server: Emoji und Umlaute davor verschieben nichts', () => {
    const text = 'Ⓜ️ 🚑 Übergabe 031511dez26';
    const anfang = text.indexOf('03');
    expect(
      serverText(
        text,
        [{ anfang, laenge: 11, rolle: 'zeitpunkt', wert: '2026-12-03 14:11:00' }],
        datumUhrzeit,
      ),
    ).toBe('Ⓜ️ 🚑 Übergabe 03.12.26 15:11');
  });

  it('eine Stelle, die nicht passt, bleibt unberührt; der Text bricht nie', () => {
    const ueberlappend: Zeitstelle[] = [
      STELLE,
      { anfang: 36, laenge: 4, rolle: 'uhrzeit', wert: '2026-12-03 14:11:00' },
    ];
    expect(serverText(TEXT, ueberlappend, datumUhrzeit)).toBe(
      'Nachforderung eingetroffen (Frist 03.12.26 15:11).',
    );
    const ausserhalb: Zeitstelle[] = [
      { anfang: 40, laenge: 20, rolle: 'zeitpunkt', wert: '2026-12-03 14:11:00' },
    ];
    expect(serverText(TEXT, ausserhalb, datumUhrzeit)).toBe(TEXT);
  });

  it('ein unlesbarer Wert lässt die Stelle stehen', () => {
    const kaputt: Zeitstelle[] = [{ ...STELLE, wert: 'kein Zeitpunkt' }];
    expect(serverText(TEXT, kaputt, datumUhrzeit)).toBe(TEXT);
  });
});

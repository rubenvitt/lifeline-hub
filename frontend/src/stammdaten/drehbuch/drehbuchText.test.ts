import { describe, expect, it } from 'vitest';
import { leseUebungszeit, zeitFeld } from './drehbuchText';

describe('Übungszeit im Drehbuch', () => {
  it('liest Minuten und Stunden, mit und ohne „T+“', () => {
    expect(leseUebungszeit('05:00')).toBe(300_000);
    expect(leseUebungszeit('T+1:12:00')).toBe(4_320_000);
    expect(leseUebungszeit(' 0:30 ')).toBe(30_000);
  });

  it('weist alles andere ab', () => {
    expect(leseUebungszeit('')).toBeNull();
    expect(leseUebungszeit('5')).toBeNull();
    expect(leseUebungszeit('05:75')).toBeNull();
    expect(leseUebungszeit('a:00')).toBeNull();
  });

  it('schreibt, was es liest', () => {
    for (const ms of [0, 59_000, 300_000, 4_320_000]) {
      expect(leseUebungszeit(zeitFeld(ms))).toBe(ms);
    }
  });
});

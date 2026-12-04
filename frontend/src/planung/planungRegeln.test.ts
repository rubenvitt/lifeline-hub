import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import type { Zeitraum } from '../anzeige/ZeitpunktEingabe';
import { PLANUNG_ZEITRAUM_UEBLICH_TAGE, zeitraumUngewoehnlich } from './planungRegeln';

const VON = dayjs('2027-06-01T08:00:00Z');
const nach = (tage: number, stunden = 0): Zeitraum => [
  VON,
  VON.add(tage, 'day').add(stunden, 'hour'),
];

describe('zeitraumUngewoehnlich (LLH-2425)', () => {
  it('üblich sind höchstens 14 Tage', () => {
    expect(PLANUNG_ZEITRAUM_UEBLICH_TAGE).toBe(14);
  });

  it('genau 14 Tage sind üblich', () => {
    expect(zeitraumUngewoehnlich(nach(14))).toBeNull();
  });

  it('14 Tage und eine Stunde zählen als angefangener 15. Tag', () => {
    expect(zeitraumUngewoehnlich(nach(14, 1))).toBe('umfasst 15 Tage, üblich sind höchstens 14');
  });

  it('nennt die Zahl der Tage', () => {
    expect(zeitraumUngewoehnlich(nach(18))).toBe('umfasst 18 Tage, üblich sind höchstens 14');
  });

  it('ein unvollständiger oder verkehrter Zeitraum ist nicht ungewöhnlich (die Regel sperrt ihn)', () => {
    expect(zeitraumUngewoehnlich(null)).toBeNull();
    expect(zeitraumUngewoehnlich(undefined)).toBeNull();
    expect(zeitraumUngewoehnlich([VON, null])).toBeNull();
    expect(zeitraumUngewoehnlich([VON, VON.subtract(20, 'day')])).toBeNull();
  });
});

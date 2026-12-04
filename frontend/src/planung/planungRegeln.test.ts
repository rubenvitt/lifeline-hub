import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import type { Zeitraum } from '../anzeige/ZeitpunktEingabe';
import {
  PLANUNG_ZEITRAUM_UEBLICH_TAGE,
  zeitraumRegel,
  zeitraumUngewoehnlich,
} from './planungRegeln';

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

  it('14 Tage und zwei Stunden zählen als angefangener 15. Tag', () => {
    expect(zeitraumUngewoehnlich(nach(14, 2))).toBe('umfasst 15 Tage, üblich sind höchstens 14');
  });

  it('14 Kalendertage über das Ende der Sommerzeit sind üblich (eine Stunde Spiel)', () => {
    // 18.10.2026 10:00 MESZ bis 01.11.2026 10:00 MEZ: 14 Tage und eine Stunde.
    const z: Zeitraum = [dayjs('2026-10-18T08:00:00Z'), dayjs('2026-11-01T09:00:00Z')];
    expect(zeitraumUngewoehnlich(z)).toBeNull();
  });

  it('18 Kalendertage über das Ende der Sommerzeit zählen 18 Tage, nicht 19', () => {
    const z: Zeitraum = [dayjs('2026-10-18T08:00:00Z'), dayjs('2026-11-05T09:00:00Z')];
    expect(zeitraumUngewoehnlich(z)).toBe('umfasst 18 Tage, üblich sind höchstens 14');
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

  it('über der Sperre (366 Tage) ist nichts ungewöhnlich: dort sperrt die Regel', () => {
    expect(zeitraumUngewoehnlich(nach(366))).toBe('umfasst 366 Tage, üblich sind höchstens 14');
    expect(zeitraumUngewoehnlich(nach(366, 1))).toBeNull();
  });
});

describe('zeitraumRegel (LLH-2425)', () => {
  const pruefe = (z: Zeitraum) =>
    (zeitraumRegel as { validator: (regel: unknown, wert: unknown) => Promise<void> }).validator(
      {},
      z,
    );

  it('nimmt 18 Tage und genau 366 Tage an', async () => {
    await expect(pruefe(nach(18))).resolves.toBeUndefined();
    await expect(pruefe(nach(366))).resolves.toBeUndefined();
  });

  it('sperrt über 366 Tagen und nennt die Grenze', async () => {
    await expect(pruefe(nach(366, 1))).rejects.toThrow('Höchstens 366 Tage');
    await expect(pruefe(nach(367))).rejects.toThrow('Höchstens 366 Tage');
  });
});

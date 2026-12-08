import { afterEach, describe, expect, it } from 'vitest';
import {
  BALD_MS,
  GLEICH_MS,
  anmeldungEndetStufe,
  erneuernSchliessen,
  leseErneuernOffen,
  oeffneErneuern,
} from './anmeldungEndet';

/** Zeitpunkt im Wire-Format (UTC, `zeit::FORMAT`), `ms` nach `jetzt`. */
function utcIn(jetzt: number, ms: number): string {
  return new Date(jetzt + ms).toISOString().slice(0, 19).replace('T', ' ');
}

const JETZT = Date.UTC(2026, 11, 7, 12, 0, 0);
const MINUTE = 60_000;

describe('anmeldungEndetStufe', () => {
  it('mehr als 24 h vor der Höchstdauer: keine Vorwarnung', () => {
    expect(anmeldungEndetStufe(utcIn(JETZT, BALD_MS + MINUTE), JETZT)).toBe('keine');
  });

  it('ab 24 h vorher: bald', () => {
    expect(anmeldungEndetStufe(utcIn(JETZT, BALD_MS), JETZT)).toBe('bald');
    expect(anmeldungEndetStufe(utcIn(JETZT, GLEICH_MS + MINUTE), JETZT)).toBe('bald');
  });

  it('ab 1 h vorher: gleich', () => {
    expect(anmeldungEndetStufe(utcIn(JETZT, GLEICH_MS), JETZT)).toBe('gleich');
    expect(anmeldungEndetStufe(utcIn(JETZT, MINUTE), JETZT)).toBe('gleich');
  });

  it('schon vorbei oder ohne Angabe: keine (das Ende meldet die Sitzungswache)', () => {
    expect(anmeldungEndetStufe(utcIn(JETZT, -MINUTE), JETZT)).toBe('keine');
    expect(anmeldungEndetStufe(undefined, JETZT)).toBe('keine');
    expect(anmeldungEndetStufe(null, JETZT)).toBe('keine');
    expect(anmeldungEndetStufe('kein Zeitpunkt', JETZT)).toBe('keine');
  });

  it('die Schwellen sind 24 h und 1 h', () => {
    expect(BALD_MS).toBe(24 * 3_600_000);
    expect(GLEICH_MS).toBe(3_600_000);
  });
});

describe('Erneuern-Store', () => {
  afterEach(() => erneuernSchliessen());

  it('öffnet und schließt den Erneuern-Dialog', () => {
    expect(leseErneuernOffen()).toBe(false);
    oeffneErneuern();
    expect(leseErneuernOffen()).toBe(true);
    erneuernSchliessen();
    expect(leseErneuernOffen()).toBe(false);
  });
});

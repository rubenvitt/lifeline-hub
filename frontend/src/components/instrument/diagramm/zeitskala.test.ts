import { describe, expect, it } from 'vitest';
import {
  bandVon,
  fensterBisJuengstem,
  fensterUeber,
  jetztX,
  stundenFenster,
  stundenTicks,
  zeitX,
} from './zeitskala';

const BERLIN = { zeitzone: 'Europe/Berlin' };
const STUNDE = 3_600_000;
/** 2026-06-11 12:20:00 UTC = 14:20 in Berlin (Sommerzeit). */
const JETZT = Date.UTC(2026, 5, 11, 12, 20, 0);

describe('Zeitfenster', () => {
  it('festes Fenster endet am jüngsten Zeitpunkt; eine junge Reihe steht rechts', () => {
    const f = fensterBisJuengstem(JETZT, 24 * STUNDE);
    expect(f.bis).toBe(JETZT);
    expect(zeitX(f, JETZT, 240)).toBe(240);
    // Drei Stunden alt: 210 von 240, nicht über die Breite gedehnt.
    expect(zeitX(f, JETZT - 3 * STUNDE, 240)).toBeCloseTo(210);
  });

  it('Spanne erste bis letzte Meldung; ohne Spanne kein Fenster', () => {
    expect(fensterUeber(0, 100)).toEqual({ von: 0, bis: 100 });
    expect(fensterUeber(100, 100)).toBeNull();
    expect(fensterUeber(Number.NaN, 100)).toBeNull();
  });

  it('Jetzt-Linie nur, wenn jetzt im Fenster liegt', () => {
    const f = { von: 0, bis: 100 };
    expect(jetztX(f, 25, 400)).toBe(100);
    expect(jetztX(f, 101, 400)).toBeNull();
    expect(jetztX(f, -1, 400)).toBeNull();
  });
});

describe('stundenFenster', () => {
  it('n volle Stunden der Anzeigezone, die letzte läuft und das Fenster reicht bis zu ihrem Ende', () => {
    const { fenster, baender } = stundenFenster(JETZT, 12, BERLIN);
    expect(baender.map((b) => b.stunde)).toEqual([
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
      '09',
      '10',
      '11',
      '12',
      '13',
      '14',
    ]);
    expect(baender.map((b) => b.laufend)).toEqual([...Array(11).fill(false), true]);
    expect(fenster.von).toBe(Date.UTC(2026, 5, 11, 1, 0, 0));
    expect(fenster.bis).toBe(Date.UTC(2026, 5, 11, 13, 0, 0));
  });

  it('halber Versatz: die Stunden der Zone, nicht die von UTC', () => {
    const { baender } = stundenFenster(JETZT, 2, { zeitzone: 'Asia/Kolkata' });
    // 12:20 UTC = 17:50 in Kolkata; die laufende Stunde beginnt 17:00 Ortszeit = 11:30 UTC.
    expect(baender.map((b) => b.stunde)).toEqual(['16', '17']);
    expect(baender[1].beginn).toBe(Date.UTC(2026, 5, 11, 11, 30, 0));
  });

  it('bandVon ordnet Zeitpunkte den Stunden zu, Ränder eingeschlossen links', () => {
    const { fenster } = stundenFenster(JETZT, 12, BERLIN);
    expect(bandVon(fenster, 12, fenster.von)).toBe(0);
    expect(bandVon(fenster, 12, JETZT)).toBe(11);
    expect(bandVon(fenster, 12, fenster.von - 1)).toBeNull();
    expect(bandVon(fenster, 12, fenster.bis)).toBeNull();
    expect(bandVon(fenster, 12, Number.NaN)).toBeNull();
  });
});

describe('stundenTicks', () => {
  it('volle Stunden im Fenster, Ränder eingeschlossen', () => {
    const f = { von: Date.UTC(2026, 5, 11, 6, 30), bis: Date.UTC(2026, 5, 11, 9, 0) };
    expect(stundenTicks(f, BERLIN).map((t) => t.stunde)).toEqual(['09', '10', '11']);
  });

  it('Schritt nach der Uhr der Zone, nicht ab Fensterbeginn', () => {
    const f = { von: Date.UTC(2026, 5, 11, 5, 0), bis: Date.UTC(2026, 5, 11, 12, 0) };
    // 07 bis 14 Berliner Zeit: gerade Stunden.
    expect(stundenTicks(f, BERLIN, 2).map((t) => t.stunde)).toEqual(['08', '10', '12', '14']);
  });
});

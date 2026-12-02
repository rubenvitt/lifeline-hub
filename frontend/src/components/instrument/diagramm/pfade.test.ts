import { describe, expect, it } from 'vitest';
import { linienPfad, obenRundRechteck, stufenPfad } from './pfade';

describe('linienPfad', () => {
  it('gerade Stücke zwischen den Punkten, gerundet auf zwei Stellen', () => {
    expect(
      linienPfad([
        { x: 0, y: 10 },
        { x: 120.123, y: 5 },
        { x: 240, y: 0 },
      ]),
    ).toBe('M0 10 L120.12 5 L240 0');
  });

  it('ein Punkt ist ein Pfad ohne Linie', () => {
    expect(linienPfad([{ x: 240, y: 30 }])).toBe('M240 30');
  });
});

describe('stufenPfad', () => {
  it('nur waagerecht und senkrecht: die ältere Meldung gilt bis zur nächsten, endet an der jüngsten', () => {
    expect(
      stufenPfad([
        { x: 0, y: 60 },
        { x: 300, y: 20 },
        { x: 600, y: 40 },
      ]),
    ).toBe('M 0 60 H 300 V 20 H 600 V 40');
  });
});

describe('obenRundRechteck', () => {
  it('oben rund, unten eckig auf der Grundlinie', () => {
    const d = obenRundRechteck(0, 10, 20, 30, 3);
    expect(d.startsWith('M0 40 V13 Q0 10 3 10')).toBe(true);
    expect(d.endsWith('V40 Z')).toBe(true);
  });

  it('der Radius passt sich einem schmalen oder flachen Teil an', () => {
    expect(obenRundRechteck(0, 0, 4, 2, 3)).toContain('V2 Q0 0 2 0');
    expect(obenRundRechteck(0, 0, 10, 5, 0)).toBe('M0 0 H10 V5 H0 Z');
  });
});

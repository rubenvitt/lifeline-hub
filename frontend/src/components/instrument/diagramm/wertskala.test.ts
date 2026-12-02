import { describe, expect, it } from 'vitest';
import { wertskala } from './wertskala';

describe('wertskala', () => {
  it('ohne Regeln: unterster Wert unten, oberster oben', () => {
    const s = wertskala([10, 30], 100);
    expect(s.y(10)).toBe(100);
    expect(s.y(30)).toBe(0);
  });

  it('Mindestspanne: kleine Schwankung wird nicht zur vollen Höhe, die Werte stehen mittig', () => {
    const s = wertskala([500, 501], 60, { mindestSpanne: 20 });
    // Literal: 60 px / 20 cm × 1 cm.
    expect(Math.abs(s.y(500) - s.y(501))).toBeCloseTo(3);
    expect((s.y(500) + s.y(501)) / 2).toBeCloseTo(30);
  });

  it('Luft über und unter der Spanne, als Anteil', () => {
    const s = wertskala([0, 100], 100, { luft: 0.1 });
    expect(s.unten).toBeCloseTo(-10);
    expect(s.oben).toBeCloseTo(110);
  });

  it('ab null: die Achse beginnt bei 0, Luft nur oben', () => {
    const s = wertskala([40, 115], 96, { abNull: true, luft: 0.1 });
    expect(s.unten).toBe(0);
    expect(s.oben).toBeCloseTo(126.5);
    expect(s.y(0)).toBe(96);
  });

  it('Zusatzwerte liegen im Bild, ohne die Reihe zu sein; null zählt nicht', () => {
    const s = wertskala([40, 115], 96, { abNull: true, luft: 0.1, zusatz: [150, null] });
    expect(s.oben).toBeCloseTo(165);
  });

  it('kleinster oberer Rand: drei Kontakte sind keine Spitzenlast', () => {
    expect(wertskala([3], 88, { abNull: true, mindestOben: 4 }).oben).toBe(4);
    expect(wertskala([9], 88, { abNull: true, mindestOben: 4 }).oben).toBe(9);
  });

  it('eine waagerechte Reihe oder keine Werte teilen nicht durch 0', () => {
    for (const s of [
      wertskala([500, 500], 60),
      wertskala([], 60),
      wertskala([0], 60, { abNull: true }),
    ]) {
      expect(Number.isFinite(s.y(500))).toBe(true);
      expect(s.oben).toBeGreaterThan(s.unten);
    }
  });
});

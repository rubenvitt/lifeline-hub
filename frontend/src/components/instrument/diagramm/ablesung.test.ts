import { describe, expect, it } from 'vitest';
import { bandAn, naechsterPunkt, tastenSchritt, zeileAn } from './ablesung';

describe('Zeiger', () => {
  it('nächster Punkt in x; leer → null', () => {
    expect(naechsterPunkt([0, 120, 240], 125)).toBe(1);
    expect(naechsterPunkt([0, 120, 240], 239)).toBe(2);
    expect(naechsterPunkt([], 10)).toBeNull();
  });

  it('Band unter dem Zeiger; außerhalb null', () => {
    expect(bandAn(0, 120, 12)).toBe(0);
    expect(bandAn(119.9, 120, 12)).toBe(11);
    expect(bandAn(120, 120, 12)).toBe(11);
    expect(bandAn(-1, 120, 12)).toBeNull();
    expect(bandAn(121, 120, 12)).toBeNull();
  });

  it('Zeile unter dem Zeiger; außerhalb null', () => {
    expect(zeileAn(30, 22, 28, 5)).toBe(0);
    expect(zeileAn(22 + 28 * 4 + 1, 22, 28, 5)).toBe(4);
    expect(zeileAn(10, 22, 28, 5)).toBeNull();
    expect(zeileAn(22 + 28 * 5, 22, 28, 5)).toBeNull();
  });
});

describe('tastenSchritt', () => {
  it('waagerecht: ← aus der Ruhe zum Jüngsten, → zum Ersten, an den Rändern bleibt es stehen', () => {
    expect(tastenSchritt(null, 12, 'ArrowLeft', 'waagerecht')).toBe(11);
    expect(tastenSchritt(null, 12, 'ArrowRight', 'waagerecht')).toBe(0);
    expect(tastenSchritt(0, 12, 'ArrowLeft', 'waagerecht')).toBe(0);
    expect(tastenSchritt(11, 12, 'ArrowRight', 'waagerecht')).toBe(11);
    expect(tastenSchritt(4, 12, 'ArrowRight', 'waagerecht')).toBe(5);
  });

  it('senkrecht über Zeilen; die Pfeile der anderen Achse gehören dem Browser', () => {
    expect(tastenSchritt(null, 5, 'ArrowDown', 'senkrecht')).toBe(0);
    expect(tastenSchritt(2, 5, 'ArrowUp', 'senkrecht')).toBe(1);
    expect(tastenSchritt(2, 5, 'ArrowRight', 'senkrecht')).toBeUndefined();
    expect(tastenSchritt(2, 5, 'ArrowDown', 'waagerecht')).toBeUndefined();
  });

  it('Pos1/Ende springen, Esc beendet die Ablesung; andere Tasten bleiben frei', () => {
    expect(tastenSchritt(4, 12, 'Home', 'waagerecht')).toBe(0);
    expect(tastenSchritt(4, 12, 'End', 'waagerecht')).toBe(11);
    expect(tastenSchritt(4, 12, 'Escape', 'waagerecht')).toBeNull();
    expect(tastenSchritt(null, 12, 'Escape', 'waagerecht')).toBeUndefined();
    expect(tastenSchritt(4, 12, 'Tab', 'waagerecht')).toBeUndefined();
    expect(tastenSchritt(null, 0, 'ArrowLeft', 'waagerecht')).toBeUndefined();
  });
});

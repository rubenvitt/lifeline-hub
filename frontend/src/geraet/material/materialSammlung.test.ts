import { describe, expect, it } from 'vitest';
import { HOECHSTDAUER_MS, MaterialSammlung, RUHE_MS } from './materialSammlung';

describe('MaterialSammlung (LLH-2536, Sammelregel der Verpflegung)', () => {
  it('zählt nur ganze Mengen ab 1 und höchstens bis zum Platz', () => {
    const s = new MaterialSammlung();
    expect(s.tippe(0, 0, 10)).toBe(false);
    expect(s.tippe(1.5, 0, 10)).toBe(false);
    expect(s.tippe(5, 0, 10)).toBe(true);
    expect(s.tippe(10, 0, 10)).toBe(false);
    expect(s.tippe(5, 0, 10)).toBe(true);
    expect(s.menge).toBe(10);
    expect(s.tippe(1, 0, 10)).toBe(false);
  });

  it('schließt nach Ruhe ab, spätestens nach der Höchstdauer', () => {
    const s = new MaterialSammlung();
    s.tippe(1, 0, 50);
    expect(s.naechsterAbschluss()).toBe(RUHE_MS);
    expect(s.mussAbschliessen(RUHE_MS - 1)).toBe(false);
    // Jeder Tipp schiebt die Ruhe, die Höchstdauer gilt ab dem ersten.
    for (let t = 2000; t < HOECHSTDAUER_MS; t += 2000) s.tippe(1, t, 50);
    expect(s.naechsterAbschluss()).toBe(HOECHSTDAUER_MS);
    expect(s.mussAbschliessen(HOECHSTDAUER_MS)).toBe(true);
  });

  it('gibt die Menge genau einmal heraus und ist dann leer', () => {
    const s = new MaterialSammlung();
    s.tippe(3, 0, 50);
    expect(s.abschluss()).toBe(3);
    expect(s.abschluss()).toBeNull();
    expect(s.naechsterAbschluss()).toBeNull();
  });

  it('„−1“ nimmt zurück; leer ist die Zählung verworfen', () => {
    const s = new MaterialSammlung();
    s.tippe(1, 0, 50);
    s.nimmZurueck();
    expect(s.istLeer).toBe(true);
    expect(s.naechsterAbschluss()).toBeNull();
    expect(s.abschluss()).toBeNull();
  });
});

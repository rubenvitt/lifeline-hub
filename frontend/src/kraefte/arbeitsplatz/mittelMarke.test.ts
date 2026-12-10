import { describe, expect, it } from 'vitest';
import { parseMittelMarke, reiterDesMittels } from './mittelMarke';

const params = (mittel: string) => new URLSearchParams({ mittel });

describe('Markiertes Mittel im Arbeitsplatz (LLH-2559)', () => {
  it('nimmt nur Fahrzeug, Person und Material mit positiver Kennung', () => {
    expect(parseMittelMarke(params('ef-12'))).toBe('ef-12');
    expect(parseMittelMarke(params('ep-3'))).toBe('ep-3');
    expect(parseMittelMarke(params('em-7'))).toBe('em-7');
    for (const falsch of ['eh-1', 'ef-0', 'ef-', 'ef-1x', '"]', 'em-1 ']) {
      expect(parseMittelMarke(params(falsch))).toBeUndefined();
    }
    expect(parseMittelMarke(new URLSearchParams())).toBeUndefined();
  });

  it('wählt den Reiter der Zeile: Besatzung, eigenes Material, sonst keinen', () => {
    expect(reiterDesMittels('ef-12', [])).toBe('besatzung');
    expect(reiterDesMittels('ep-3', [])).toBe('besatzung');
    expect(reiterDesMittels('em-7', [7])).toBe('material');
    // Material auf einem Fahrzeug hat im Arbeitsplatz keine eigene Zeile.
    expect(reiterDesMittels('em-7', [8])).toBeNull();
  });
});

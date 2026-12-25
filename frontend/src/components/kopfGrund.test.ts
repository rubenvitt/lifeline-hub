import { describe, expect, it } from 'vitest';
import { kontrast } from '../test/farbmass';
import { farbenDunkel, rahmenFarben } from '../theme/tokens';
import { kopfFarbeAuf } from './kopfGrund';

/** Der helle Kopf der Lebenslinie (`--ll-rahmen` und `--ll-hoch` am Tag, `grund.css`). */
const HELLE_GRUENDE = ['#eaecee', '#e3e6e9'];

describe('Kopffarben auf hellem Grund', () => {
  it.each([
    rahmenFarben.text,
    rahmenFarben.gedaempft,
    rahmenFarben.alarm,
    farbenDunkel.gedaempft,
    farbenDunkel.text2,
    farbenDunkel.normal,
    farbenDunkel.achtung,
  ])('%s wird am Tag lesbar (≥ 7 : 1) und bleibt im dunklen Kopf, wie sie ist', (farbe) => {
    for (const grund of HELLE_GRUENDE)
      expect(kontrast(kopfFarbeAuf('hell', farbe), grund)).toBeGreaterThanOrEqual(7);
    expect(kopfFarbeAuf('dunkel', farbe)).toBe(farbe);
  });

  it('der Rand des Suchfelds hält 3 : 1', () => {
    const rand = kopfFarbeAuf('hell', farbenDunkel.linieStark);
    expect(kontrast(rand, HELLE_GRUENDE[0])).toBeGreaterThanOrEqual(3);
  });
});

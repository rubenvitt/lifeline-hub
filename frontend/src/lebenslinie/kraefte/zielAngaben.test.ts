import { describe, expect, it } from 'vitest';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { baueTafel } from '../../kraefte/tafel/tafelKern';
import { buildZielAngaben } from './zielAngaben';

const eh = (id: number, teil: Partial<RasterZeile> = {}) =>
  ({
    key: `e-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: `Trupp ${id}`,
    staerke: { fuehrer: 0, unterfuehrer: 1, mannschaft: 2, gesamt: 3 },
    einheitStatus: null,
    ...teil,
  }) as RasterZeile;
const tafel = baueTafel(
  [eh(1, { children: [eh(4)] }), eh(2), eh(3, { staerke: null })],
  [
    { id: 10, name: 'Nord', sortier: 1, lagezustand: 'kritisch' },
    { id: 11, name: 'Süd', sortier: 2 },
    { id: 12, name: 'Leer', sortier: 3 },
  ],
  (id) => (id === 1 ? 10 : id === 2 ? 11 : null),
);

describe('Was an einem Ziel steht', () => {
  it('am Abschnitt: seine Stärke, seine Einheiten samt Untereinheiten und seine Lage', () => {
    const { abschnitte } = buildZielAngaben(tafel, true);
    expect(abschnitte.get(10)).toBe('Stärke\u00a00/1/2//3, 2 Einheiten, kritisch');
    expect(abschnitte.get(11)).toBe('Stärke\u00a00/1/2//3, 1 Einheit');
    expect(abschnitte.get(12)).toBe('noch keine Einheit');
    expect(abschnitte.get(null)).toBe('1 Einheit');
  });

  it('an der Einheit: ihr Abschnitt, ihre Stärke und ihr Stand', () => {
    const { einheiten } = buildZielAngaben(tafel, true);
    expect(einheiten.get(1)).toMatch(/^Nord, Stärke\u00a00\/1\/2\/\/3, ./);
    expect(einheiten.get(4)).toMatch(/^Nord, /);
    expect(einheiten.get(3)).toMatch(/^ohne Abschnitt, /);
  });

  it('ohne Leserecht am Personal keine Stärke', () => {
    const { abschnitte, einheiten } = buildZielAngaben(tafel, false);
    expect(abschnitte.get(10)).toBe('2 Einheiten, kritisch');
    expect(einheiten.get(1)).not.toContain('Stärke');
  });
});

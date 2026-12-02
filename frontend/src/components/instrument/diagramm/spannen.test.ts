import { describe, expect, it } from 'vitest';
import { spannenGeometrie } from './spannen';

const MIN = 60_000;
const FENSTER = { von: 0, bis: 360 * MIN };
const JETZT = 320 * MIN;
const MASS = { zeilenHoehe: 28, balkenHoehe: 16 };

describe('spannenGeometrie', () => {
  it('je Phase ein Balken; eine offene Phase reicht bis jetzt und ist als offen markiert', () => {
    const [z] = spannenGeometrie(
      [
        [
          { von: 60 * MIN, bis: 120 * MIN, ton: 'zusage' },
          { von: 120 * MIN, bis: null, ton: 'eintreffen' },
        ],
      ],
      FENSTER,
      JETZT,
      360,
      MASS,
    );
    expect(z.balken).toEqual([
      {
        x0: 60,
        x1: 120,
        ton: 'zusage',
        offen: false,
        abgeschnittenLinks: false,
        abgeschnittenRechts: false,
      },
      {
        x0: 120,
        x1: 320,
        ton: 'eintreffen',
        offen: true,
        abgeschnittenLinks: false,
        abgeschnittenRechts: false,
      },
    ]);
    expect(z.offen).toBe(true);
    expect(z.dauerMs).toBe(260 * MIN);
  });

  it('Zeilen untereinander, der Balken mittig', () => {
    const zeilen = spannenGeometrie([[], []], FENSTER, JETZT, 360, MASS);
    expect(zeilen.map((z) => [z.y, z.balkenY, z.balkenHoehe])).toEqual([
      [0, 6, 16],
      [28, 34, 16],
    ]);
    expect(zeilen[0].dauerMs).toBeNull();
  });

  it('am Fensterrand abgeschnitten und markiert; ganz außerhalb entfällt', () => {
    const [z] = spannenGeometrie(
      [
        [
          { von: -60 * MIN, bis: 30 * MIN, ton: 'a' },
          { von: -120 * MIN, bis: -60 * MIN, ton: 'b' },
        ],
      ],
      FENSTER,
      JETZT,
      360,
      MASS,
    );
    expect(z.balken).toHaveLength(1);
    expect(z.balken[0]).toMatchObject({ x0: 0, x1: 30, abgeschnittenLinks: true });
  });

  it('eine sehr kurze Phase bleibt 1 px breit', () => {
    const [z] = spannenGeometrie(
      [[{ von: 60 * MIN, bis: 60 * MIN, ton: 'a' }]],
      FENSTER,
      JETZT,
      360,
      MASS,
    );
    expect(z.balken[0].x1 - z.balken[0].x0).toBe(1);
  });
});

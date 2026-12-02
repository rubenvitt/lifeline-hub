import { describe, expect, it } from 'vitest';
import { MINDEST_TEIL, saeulenGeometrie } from './saeulen';
import { wertskala } from './wertskala';

type K = 'a' | 'b';
const FOLGE: K[] = ['a', 'b'];

describe('saeulenGeometrie', () => {
  it('Bänder über die volle Breite mit Lücke dazwischen', () => {
    const s = saeulenGeometrie<K>(
      [
        { a: 1, b: 0 },
        { a: 0, b: 0 },
        { a: 2, b: 1 },
      ],
      FOLGE,
      304,
      100,
      wertskala([3], 100, { abNull: true }),
    );
    // (304 − 2 × 2) / 3 = 100.
    expect(s.map((x) => [x.x, x.breite])).toEqual([
      [0, 100],
      [102, 100],
      [204, 100],
    ]);
  });

  it('stapelt von unten in der Folge des Aufrufers, mit Fuge, leere Teile entfallen', () => {
    const [s] = saeulenGeometrie<K>(
      [{ a: 2, b: 1 }],
      FOLGE,
      10,
      88,
      wertskala([4], 88, { abNull: true }),
    );
    expect(s.teile.map((t) => t.schluessel)).toEqual(['a', 'b']);
    // a: 2/4 × 88 = 44 von der Grundlinie, b: 22 darüber nach 2 px Fuge.
    expect(s.teile[0]).toMatchObject({ y: 44, hoehe: 44 });
    expect(s.teile[1]).toMatchObject({ y: 20, hoehe: 22 });
    expect(s.oben).toBe(20);
  });

  it('nur der oberste Teil ist oben rund', () => {
    const [s] = saeulenGeometrie<K>(
      [{ a: 2, b: 1 }],
      FOLGE,
      10,
      88,
      wertskala([4], 88, { abNull: true }),
    );
    expect(s.teile[0].d).not.toContain('Q');
    expect(s.teile[1].d).toContain('Q');
  });

  it('ein kleiner Teil bleibt sichtbar (Mindesthöhe)', () => {
    const [s] = saeulenGeometrie<K>(
      [{ a: 1, b: 0 }],
      FOLGE,
      10,
      88,
      wertskala([400], 88, { abNull: true }),
    );
    expect(s.teile[0].hoehe).toBe(MINDEST_TEIL);
  });

  it('eine leere Säule hat keine Teile und steht auf der Grundlinie', () => {
    const [s] = saeulenGeometrie<K>(
      [{ a: 0, b: 0 }],
      FOLGE,
      10,
      88,
      wertskala([4], 88, { abNull: true }),
    );
    expect(s.teile).toEqual([]);
    expect(s.oben).toBe(88);
  });
});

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

  it('mit Sockel schwebt der Stapel über dem Sockelwert (Bilanz, LLH-2361)', () => {
    const [ohne, mit, leer] = saeulenGeometrie<K>(
      [
        { a: 1, b: 0 },
        { a: 1, b: 0 },
        { a: 0, b: 0 },
      ],
      FOLGE,
      34,
      88,
      wertskala([4], 88, { abNull: true }),
      { sockel: [0, 2, 3] },
    );
    // Sockel 0: auf der Grundlinie. Sockel 2: Unterkante bei 2/4 × 88 = 44, Höhe 22.
    expect(ohne.teile[0]).toMatchObject({ y: 66, hoehe: 22 });
    expect(mit.teile[0]).toMatchObject({ y: 22, hoehe: 22 });
    // Ohne Teile steht die Säule auf ihrem Sockel (3/4 × 88 = 66 über der Grundlinie).
    expect(leer.oben).toBe(22);
  });

  it('mit Höchstbreite steht die Säule schmal in der Mitte ihres Felds', () => {
    const [a, b] = saeulenGeometrie<K>(
      [
        { a: 1, b: 0 },
        { a: 1, b: 0 },
      ],
      FOLGE,
      210,
      88,
      wertskala([4], 88, { abNull: true }),
      { luecke: 10, hoechstBreite: 40 },
    );
    // Felder je 100 breit: Säule 40, um 30 eingerückt.
    expect([a.x, a.breite, b.x, b.breite]).toEqual([30, 40, 140, 40]);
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

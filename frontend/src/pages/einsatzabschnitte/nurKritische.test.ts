import { describe, expect, it } from 'vitest';
import type { Einsatzabschnitt } from '../../api/types';
import { buildGliederungKnoten, type GliederungKnoten } from './gliederungDragKern';
import { nurKritische, isKritisch } from './nurKritische';

function abschnitt(id: number, ueber: number | null): Einsatzabschnitt {
  return { id, ueber_abschnitt_id: ueber, name: `A${id}`, sortier: id } as Einsatzabschnitt;
}

/** 1 ─ 2 ─ 3, 1 ─ 4, 5, 6 ─ 7 */
const BAUM = buildGliederungKnoten([
  abschnitt(1, null),
  abschnitt(2, 1),
  abschnitt(3, 2),
  abschnitt(4, 1),
  abschnitt(5, null),
  abschnitt(6, null),
  abschnitt(7, 6),
]);

const form = (knoten: readonly GliederungKnoten[]): unknown[] =>
  knoten.map((k) => [k.abschnitt.id, form(k.kinder)]);

describe('nurKritische (LLH-2428)', () => {
  it('behält kritische Abschnitte mit ihren Vorfahren, in Gliederungsfolge', () => {
    expect(form(nurKritische(BAUM, new Set([3, 6])))).toEqual([
      [1, [[2, [[3, []]]]]],
      [6, []],
    ]);
  });

  it('lässt Geschwister und Kinder ohne kritischen Nachfahren weg', () => {
    expect(form(nurKritische(BAUM, new Set([2])))).toEqual([[1, [[2, []]]]]);
  });

  it('ohne kritischen Abschnitt bleibt nichts', () => {
    expect(nurKritische(BAUM, new Set())).toEqual([]);
  });

  it('lässt den übergebenen Baum unverändert', () => {
    nurKritische(BAUM, new Set([3]));
    expect(BAUM[0].kinder).toHaveLength(2);
  });
});

describe('isKritisch: die Regel hinter „kritisch: …“ der Alarmzeile (LLH-2428)', () => {
  it('trifft nur den Lagezustand „kritisch“', () => {
    expect(isKritisch({ lagezustand: 'kritisch' })).toBe(true);
    expect(isKritisch({ lagezustand: 'angespannt' })).toBe(false);
    expect(isKritisch({ lagezustand: 'planmaessig' })).toBe(false);
    expect(isKritisch({ lagezustand: null })).toBe(false);
  });
});

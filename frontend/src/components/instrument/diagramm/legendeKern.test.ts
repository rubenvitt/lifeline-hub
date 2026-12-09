import { describe, expect, it } from 'vitest';
import { ausgeblendetSatz, istAusblendbar, schalteReihe, sichtbareReihen } from './legendeKern';

const FOLGE = ['a', 'b', 'c'] as const;
const WORT = (k: string) => k.toUpperCase();

describe('legendeKern', () => {
  it('sichtbare Reihen folgen der Folge des Aufrufers', () => {
    expect(sichtbareReihen(FOLGE, new Set(['b']))).toEqual(['a', 'c']);
    expect(sichtbareReihen(FOLGE, new Set())).toEqual(['a', 'b', 'c']);
  });

  it('ein Klick blendet aus und wieder ein', () => {
    const aus = schalteReihe(FOLGE, new Set(), 'b');
    expect([...aus]).toEqual(['b']);
    expect([...schalteReihe(FOLGE, aus, 'b')]).toEqual([]);
  });

  it('die letzte sichtbare Reihe bleibt an', () => {
    const aus = new Set(['a', 'b']);
    expect(istAusblendbar(FOLGE, aus, 'c')).toBe(false);
    expect([...schalteReihe(FOLGE, aus, 'c')].sort()).toEqual(['a', 'b']);
    expect(istAusblendbar(FOLGE, aus, 'a')).toBe(true);
  });

  it('eine ausgeblendete Reihe lässt sich immer wieder einblenden', () => {
    expect([...schalteReihe(FOLGE, new Set(['a', 'b']), 'a')]).toEqual(['b']);
  });

  it('unbekannte Schlüssel fallen aus der Auswahl', () => {
    expect([...schalteReihe(FOLGE, new Set(['x']), 'a')]).toEqual(['a']);
  });

  it('der Nachsatz nennt die ausgeblendeten Reihen in der Folge, ohne Auswahl nichts', () => {
    expect(ausgeblendetSatz(FOLGE, new Set(), WORT)).toBe('');
    expect(ausgeblendetSatz(FOLGE, new Set(['c', 'a']), WORT)).toBe('; ausgeblendet: A, C');
  });
});

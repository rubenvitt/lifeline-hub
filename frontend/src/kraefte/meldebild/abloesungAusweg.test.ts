import { describe, expect, it } from 'vitest';
import type { Abloesung } from '../../api/types';
import { abloesungZiel } from './abloesungAusweg';

/** Eine laufende Schicht mit dem Nötigen für das Ziel. */
const schicht = (id: number, einheitId: number, erben: number[] = []): Abloesung =>
  ({
    id,
    einheit_id: einheitId,
    erbende_einheiten: erben.map((e) => ({ einheit_id: e, einheit_name: `E${e}` })),
  }) as unknown as Abloesung;

describe('abloesungZiel (LLH-2501)', () => {
  it('eigene laufende Schicht: Sprung auf sie', () => {
    expect(abloesungZiel(1, 20, [schicht(4, 10), schicht(5, 20)])).toBe(
      '/einsaetze/1/abloesung?schicht=5',
    );
  });

  it('Untereinheit ohne eigene Schicht: die Schicht, die sie erbt', () => {
    expect(abloesungZiel(1, 21, [schicht(5, 20, [21, 22])])).toBe(
      '/einsaetze/1/abloesung?schicht=5',
    );
  });

  it('keine Schicht: die Ansicht „Ohne Schicht“', () => {
    expect(abloesungZiel(1, 30, [schicht(5, 20)])).toBe(
      '/einsaetze/1/abloesung?ansicht=ohne-schicht',
    );
  });
});

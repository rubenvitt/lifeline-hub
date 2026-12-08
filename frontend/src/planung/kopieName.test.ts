import { describe, expect, it } from 'vitest';
import { PLANUNG_BEZEICHNUNG_MAX } from '../api/eingabegrenzen';
import { kopieName } from './kopieName';

describe('kopieName (LLH-2299)', () => {
  it('hängt „(Kopie)“ an, belegt zählt hoch, ohne Groß- und Kleinschreibung', () => {
    expect(kopieName('Stadtfest', [])).toBe('Stadtfest (Kopie)');
    expect(kopieName('Stadtfest', ['STADTFEST (KOPIE)'])).toBe('Stadtfest (Kopie 2)');
    expect(kopieName('Stadtfest', ['Stadtfest (Kopie)', 'Stadtfest (Kopie 2)'])).toBe(
      'Stadtfest (Kopie 3)',
    );
  });

  it('kürzt einen langen Namen, damit der Zusatz in die Grenze passt', () => {
    const lang = 'x'.repeat(PLANUNG_BEZEICHNUNG_MAX);
    const v = kopieName(lang, []);
    expect(v).toHaveLength(PLANUNG_BEZEICHNUNG_MAX);
    expect(v.endsWith(' (Kopie)')).toBe(true);
  });
});

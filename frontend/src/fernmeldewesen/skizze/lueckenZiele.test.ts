import { describe, expect, it } from 'vitest';
import { baueFernmeldenetz, lueckenAmBild } from '../fernmeldeskizze';
import { abschnitt, daten, einheit, fs, quellen, sg } from '../../test/fernmeldenetz';
import { fokusfolge } from './bedienung';
import { skizzenLueckenZiele } from './lueckenZiele';

const BOS = sg(1, 'TMO', 'BOS');

function netz() {
  return baueFernmeldenetz(
    quellen({
      fuehrungsstelle: fs({ sprechgruppen: [BOS] }),
      abschnitte: daten([
        abschnitt(1, { name: 'EA 1', sprechgruppen: [BOS] }),
        abschnitt(2, { name: 'EA 2' }),
      ]),
      einheiten: daten([einheit(10, { name: '1. Zug', abschnitt_id: 1, sprechgruppen: [BOS] })]),
    }),
  );
}

describe('skizzenLueckenZiele (LLH-2603)', () => {
  it('jede Lücke am Bild genau einmal, in Fokusfolge, je Element in der Folge seiner Zeile', () => {
    const n = netz();
    const ziele = skizzenLueckenZiele(n);
    expect(ziele).toHaveLength(lueckenAmBild(n).length);
    expect(new Set(ziele.map((z) => z.schluessel)).size).toBe(ziele.length);
    const rang = fokusfolge(n);
    const raenge = ziele.map((z) => rang.indexOf(z.element));
    expect(raenge).toEqual([...raenge].sort((a, b) => a - b));
    expect(ziele.filter((z) => z.element === 'eh-10').map((z) => z.schluessel)).toEqual([
      'eh-10:ohne-funkrufname',
      'eh-10:ohne-telefon',
    ]);
    expect(ziele.find((z) => z.element === 'ab-2')?.name).toBe('EA 2, keine Sprechgruppe');
    // Ohne Leitstelle hängt die Lücke an der Einsatzleitung.
    expect(ziele.some((z) => z.schluessel === 'fs:leitstelle')).toBe(true);
  });

  it('mit Ausschnitt nur die Lücken seiner Elemente', () => {
    const ziele = skizzenLueckenZiele(netz(), (k) => k !== 'ab-2');
    expect(ziele.some((z) => z.element === 'ab-2')).toBe(false);
    expect(ziele.some((z) => z.element === 'eh-10')).toBe(true);
  });
});

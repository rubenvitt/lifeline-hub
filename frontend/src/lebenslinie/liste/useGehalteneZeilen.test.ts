import { describe, expect, it } from 'vitest';
import { holdGruppen, readHalt, type HalteGruppe } from './useGehalteneZeilen';

type Gruppen = HalteGruppe<string>[];
/** „neu: a b*“: `*` ist ein geänderter Stand. */
const lies = (...zeilen: string[]): Gruppen =>
  zeilen.map((z) => {
    const [key, keys] = z.split(':');
    const namen = keys.trim().split(' ').filter(Boolean);
    return {
      key,
      titel: key,
      zahl: namen.length,
      zeilen: namen.map((n) => ({ key: n.replace('*', ''), inhalt: n })),
    };
  });
const zeige = (gruppen: readonly HalteGruppe<string>[]) =>
  gruppen.map((g) => `${g.key} ${g.zahl}: ${g.zeilen.map((z) => z.inhalt as string).join(' ')}`);
const hold = (davor: Gruppen, danach: Gruppen, griff: string | null = null) =>
  holdGruppen(danach, readHalt(davor), { sofort: 'zuerst', griff });

describe('holdGruppen', () => {
  it('lässt Neues warten und zählt es', () => {
    const { gruppen, wartend } = hold(lies('neu: a b'), lies('neu: x a b', 'gelesen: y'));
    expect(zeige(gruppen)).toEqual(['neu 3: a b']);
    expect(wartend).toEqual(['x', 'y']);
  });

  it('lässt „Zuerst“ sofort wachsen, auch wo es die Gruppe noch nicht gab', () => {
    expect(zeige(hold(lies('neu: a'), lies('zuerst: x', 'neu: a')).gruppen)).toEqual([
      'zuerst 1: x',
      'neu 1: a',
    ]);
    expect(zeige(hold(lies('zuerst: b', 'neu: a'), lies('zuerst: x b', 'neu: a')).gruppen)).toEqual(
      ['zuerst 2: x b', 'neu 1: a'],
    );
  });

  it('holt eine wartende Zeile nach „Zuerst“, nur nicht die unter dem Finger', () => {
    const danach = lies('zuerst: a', 'neu: b');
    expect(zeige(hold(lies('neu: a b'), danach).gruppen)).toEqual(['zuerst 1: a', 'neu 1: b']);
    expect(zeige(hold(lies('neu: a b'), danach, 'a').gruppen)).toEqual(['neu 1: a b']);
  });

  it('behält, was wegfiel oder die Gruppe wechselte, an seiner Stelle mit frischem Stand', () => {
    const { gruppen, wartend } = hold(lies('neu: a b c'), lies('neu: c*', 'gelesen: a*'));
    expect(zeige(gruppen)).toEqual(['neu 1: a* b c*']);
    expect(wartend).toEqual([]);
  });

  it('behält eine Gruppe, die es nicht mehr gibt, mit ihrer Zahl von jetzt', () => {
    expect(zeige(hold(lies('zuerst: a', 'neu: b'), lies('neu: b')).gruppen)).toEqual([
      'zuerst 0: a',
      'neu 1: b',
    ]);
  });

  it('behält die Folge, wenn sich eine Zeile von „Zuerst“ löst und eine neue dazukommt', () => {
    expect(zeige(hold(lies('zuerst: a b c'), lies('zuerst: x a c', 'neu: b*')).gruppen)).toEqual([
      'zuerst 3: x a b* c',
    ]);
  });

  it('behält, was unter den Zeilen stand', () => {
    const davor = lies('neu: a');
    davor[0].unten = 'Alle verwerfen';
    expect(hold(davor, lies('gelesen: a')).gruppen[0].unten).toBe('Alle verwerfen');
  });

  it('sagt in einer weggefallenen, was aus ihr wurde, und bietet dort nichts mehr an', () => {
    const davor = lies('neu: a');
    const zeilen = [{ ...davor[0].zeilen[0], danach: 'erledigt', neben: 'Empfang bestätigen' }];
    const { gruppen } = hold([{ ...davor[0], zeilen }], []);
    expect(gruppen[0].zeilen).toEqual([
      { key: 'a', inhalt: 'erledigt', danach: 'erledigt', neben: undefined },
    ]);
  });

  it('zeigt eine, die der Filter nicht mehr trifft, mit ihrem Stand von jetzt', () => {
    const { gruppen } = holdGruppen([], readHalt(lies('neu: a')), {
      sofort: 'zuerst',
      griff: null,
      uebrige: [{ key: 'a', inhalt: 'gelesen' }],
    });
    expect(gruppen[0].zeilen[0].inhalt).toBe('gelesen');
  });
});

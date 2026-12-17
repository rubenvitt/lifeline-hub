import { describe, expect, it } from 'vitest';
import { beschriftungsLagen, bezuegeAus, bezugsLage } from './kennwerte';

describe('bezuegeAus', () => {
  it('nimmt die geführten Kennwerte ausgeschrieben und aufsteigend', () => {
    expect(bezuegeAus({ mhw_cm: 725, mnw_cm: 114, mw_cm: 297 })).toEqual([
      { wort: 'Mittleres Niedrigwasser', cm: 114 },
      { wort: 'Mittelwasser', cm: 297 },
      { wort: 'Mittleres Hochwasser', cm: 725 },
    ]);
  });

  it('lässt fehlende Werte weg, ohne Felder gibt es keine Bezüge', () => {
    expect(bezuegeAus({ mhw_cm: 725 })).toEqual([{ wort: 'Mittleres Hochwasser', cm: 725 }]);
    expect(bezuegeAus({ mw_cm: null, mnw_cm: Number.NaN })).toEqual([]);
    expect(bezuegeAus(undefined)).toEqual([]);
  });

  it('kein Kennwert heißt Meldestufe (LFH-881)', () => {
    for (const b of bezuegeAus({ mnw_cm: 1, mw_cm: 2, mhw_cm: 3 })) {
      expect(b.wort).not.toMatch(/meldestufe/i);
    }
  });
});

describe('bezugsLage', () => {
  const b = (cm: number) => ({ wort: `w${cm}`, cm });

  it('teilt nach der Skala, je Rand der nächstgelegene', () => {
    const lage = bezugsLage([b(900), b(100), b(500), b(700), b(300)], 450, 550);
    expect(lage.imBild).toEqual([b(500)]);
    expect(lage.darueber).toEqual(b(700));
    expect(lage.darunter).toEqual(b(300));
  });

  it('ohne Bezüge außerhalb gibt es keinen Randvermerk; die Ränder zählen zum Bild', () => {
    const lage = bezugsLage([b(450), b(550)], 450, 550);
    expect(lage.imBild).toEqual([b(450), b(550)]);
    expect(lage.darueber).toBeNull();
    expect(lage.darunter).toBeNull();
  });
});

describe('beschriftungsLagen', () => {
  it('eine Zeile über der Linie, am oberen Rand darunter', () => {
    expect(beschriftungsLagen([50, 5])).toEqual([47, 17]);
  });

  it('zwei nahe Beschriftungen rücken auseinander, die tiefere nach unten', () => {
    expect(beschriftungsLagen([60, 55])).toEqual([64, 52]);
  });
});

import { describe, expect, it } from 'vitest';
import { abschnitt, daten, einheit, fs, quellen, sg, stelle } from '../test/fernmeldenetz';
import {
  ausschnittAbschnittId,
  ausschnittKennung,
  ausschnittOptionen,
  bildeAusschnitt,
  imAusschnitt,
  lueckenImAusschnitt,
} from './ausschnitt';
import { baueFernmeldenetz } from './fernmeldeskizze';
import { funkplanLuecken } from './funkplan';
import { countLuecken } from './luecken';

/**
 * Ausschnitt der Pläne (LLH-2603): ein Abschnitt mit Unterabschnitten, Einheiten, Führungsstelle,
 * externen Stellen und den Sprechgruppen dieser Stellen. Der Zähler zählt nur im Ausschnitt.
 */

const BOS = sg(1, 'TMO', 'BOS');
const NORD = sg(2, 'DMO', 'NORD');
const SUED = sg(3, 'DMO', 'SUED');
const LOKAL = sg(9, 'DMO', 'LOKAL', true);

function gliederung() {
  return quellen({
    fuehrungsstelle: fs({ sprechgruppen: [BOS] }),
    sprechgruppen: daten([BOS, NORD, SUED, LOKAL]),
    abschnitte: daten([
      abschnitt(1, { name: 'Nord', kurzbezeichnung: 'EA N', sprechgruppen: [BOS] }),
      abschnitt(2, { name: 'Süd', sprechgruppen: [BOS], sortier: 0 }),
      abschnitt(3, { name: 'Nord-West', ueber_abschnitt_id: 1, sprechgruppen: [NORD] }),
      abschnitt(4, { name: 'Nord-West-Spitze', ueber_abschnitt_id: 3 }),
    ]),
    einheiten: daten([
      // Ohne gemeinsame Sprechgruppe mit EA 3, ohne Rufname, ohne Telefon.
      einheit(10, { abschnitt_id: 3, sprechgruppen: [SUED] }),
      einheit(11, { abschnitt_id: 2, sprechgruppen: [SUED] }),
      einheit(12, { abschnitt_id: null }),
    ]),
    stellen: daten([
      stelle(5, 'leitstelle', { kanaele: [[BOS, 'bestehend']] }),
      stelle(6, 'funktion'),
    ]),
    skizze: {
      komponenten: [
        { id: 1, art: 'repeater', bezeichnung: null, sprechgruppen: [NORD] },
        { id: 2, art: 'repeater', bezeichnung: null, sprechgruppen: [LOKAL] },
      ],
    },
  });
}

describe('Ausschnitt · Kennung', () => {
  it('ab-<id> ist ein Abschnitt, alles andere Gesamt', () => {
    expect(ausschnittAbschnittId('ab-12')).toBe(12);
    expect(ausschnittAbschnittId(null)).toBeNull();
    expect(ausschnittAbschnittId('')).toBeNull();
    expect(ausschnittAbschnittId('eh-12')).toBeNull();
    expect(ausschnittAbschnittId('ab-12x')).toBeNull();
    expect(ausschnittKennung(12)).toBe('ab-12');
  });
});

describe('bildeAusschnitt', () => {
  it('umfasst Unterabschnitte jeder Tiefe, ihre Einheiten, Führungsstelle und externe Stellen', () => {
    const a = bildeAusschnitt(gliederung(), 'ab-1')!;
    expect([...a.abschnitte].sort()).toEqual([1, 3, 4]);
    expect([...a.einheiten]).toEqual([10]);
    expect([...a.sprechgruppen].sort()).toEqual([1, 2, 3]);
    expect(a.elemente).toEqual(
      new Set(['fs', 'ab-1', 'ab-3', 'ab-4', 'eh-10', 'sg-1', 'sg-2', 'sg-3', 'ks-5', 'ko-1']),
    );
    // Funktionen stehen nie als Element in der Skizze; die Komponente mit „LOKAL“ gehört nicht dazu.
    expect(imAusschnitt(a, 'ks-6')).toBe(false);
    expect(imAusschnitt(a, 'ko-2')).toBe(false);
    expect(imAusschnitt(a, 'ab-2')).toBe(false);
    expect(imAusschnitt(null, 'ab-2')).toBe(true);
  });

  it('Gesamt, wenn die Kennung fehlt, der Abschnitt weg ist oder die Abschnitte nicht geladen sind', () => {
    expect(bildeAusschnitt(gliederung(), null)).toBeNull();
    expect(bildeAusschnitt(gliederung(), 'ab-99')).toBeNull();
    expect(
      bildeAusschnitt({ ...gliederung(), abschnitte: { zustand: 'fehler', daten: [] } }, 'ab-1'),
    ).toBeNull();
  });

  it('ein Ring in der Gliederung beendet die Suche', () => {
    const q = quellen({
      abschnitte: daten([
        abschnitt(1, { ueber_abschnitt_id: 2 }),
        abschnitt(2, { ueber_abschnitt_id: 1 }),
      ]),
    });
    expect([...bildeAusschnitt(q, 'ab-1')!.abschnitte].sort()).toEqual([1, 2]);
  });
});

describe('lueckenImAusschnitt', () => {
  it('der Zähler zählt nur die Lücken im Ausschnitt; Leitstelle zählt immer mit', () => {
    const q = gliederung();
    const netz = baueFernmeldenetz(q);
    const luecken = funkplanLuecken(q);
    const zaehle = (kennung: string | null) => {
      const imA = lueckenImAusschnitt(luecken, netz.luecken, bildeAusschnitt(q, kennung));
      return countLuecken(imA.luecken, imA.netz).anzahl;
    };
    const gesamt = countLuecken(luecken, netz.luecken).anzahl!;
    expect(zaehle(null)).toBe(gesamt);

    // Nord: EA 4 ohne Sprechgruppe; EA 3 (NORD) ohne gemeinsame mit EA 1 (BOS); eh-10 ohne
    // Rufname, ohne Telefon und ohne gemeinsame mit EA 3. Süd (eh-11) zählt nicht mit.
    const nord = lueckenImAusschnitt(luecken, netz.luecken, bildeAusschnitt(q, 'ab-1'));
    expect(nord.luecken.abschnitteOhneSprechgruppe.treffer.map((a) => a.id)).toEqual([4]);
    expect(nord.luecken.einheitenOhneFunkrufname.treffer.map((e) => e.id)).toEqual([10]);
    expect(nord.luecken.einheitenOhneTelefon.treffer.map((e) => e.id)).toEqual([10]);
    expect(
      nord.luecken.verbindungenOhneGemeinsameSprechgruppe.treffer.map((v) => v.unten.id),
    ).toEqual([3, 10]);
    // Einsatzlokale Sprechgruppen ohne Zuordnung gehören keinem Abschnitt.
    expect(nord.luecken.lokaleSprechgruppenOhneZuordnung.treffer).toEqual([]);
    expect(nord.netz.leitstelle).toEqual(netz.luecken.leitstelle);
    expect(zaehle('ab-1')).toBeLessThan(gesamt);
  });

  it('ohne Daten bleibt der Zustand der Quelle, damit der Zähler „—“ zeigt', () => {
    const q = { ...gliederung(), einheiten: { zustand: 'fehler' as const, daten: [] } };
    const netz = baueFernmeldenetz(q);
    const imA = lueckenImAusschnitt(funkplanLuecken(q), netz.luecken, bildeAusschnitt(q, 'ab-1'));
    expect(countLuecken(imA.luecken, imA.netz)).toEqual({ zustand: 'fehler', anzahl: null });
  });
});

describe('ausschnittOptionen', () => {
  it('Gesamt zuerst, dann der Baum nach Sortierung; Kurzbezeichnung vor dem Namen', () => {
    const q = gliederung();
    if (q.abschnitte.zustand !== 'daten') throw new Error('Abschnitte fehlen');
    expect(ausschnittOptionen(q.abschnitte.daten)).toEqual([
      { wert: null, label: 'Gesamt', tiefe: 0 },
      { wert: 'ab-2', label: 'Süd', tiefe: 0 },
      { wert: 'ab-1', label: 'EA N · Nord', tiefe: 0 },
      { wert: 'ab-3', label: 'Nord-West', tiefe: 1 },
      { wert: 'ab-4', label: 'Nord-West-Spitze', tiefe: 2 },
    ]);
  });

  it('Waisen (Oberabschnitt fehlt) stehen oben; ohne Abschnitte nur Gesamt', () => {
    expect(ausschnittOptionen([abschnitt(5, { name: 'Waise', ueber_abschnitt_id: 99 })])).toEqual([
      { wert: null, label: 'Gesamt', tiefe: 0 },
      { wert: 'ab-5', label: 'Waise', tiefe: 0 },
    ]);
    expect(ausschnittOptionen([])).toEqual([{ wert: null, label: 'Gesamt', tiefe: 0 }]);
  });
});

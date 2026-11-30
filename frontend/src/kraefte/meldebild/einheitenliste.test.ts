import { describe, expect, it } from 'vitest';
import type { RasterZeile } from '../meldebildRaster';
import { testZeile } from './testZeile';
import type { Hinweis } from './hinweise';
import {
  fahrzeugChips,
  funkrufKurz,
  gesuchteListenZeilen,
  istFrei,
  listenZeilen,
  sichtTreffer,
  sichtZahlen,
  type SichtQuellen,
} from './einheitenliste';

const zeile = testZeile;

const fahrzeug = (id: number, kategorie: RasterZeile['kategorie'] = 'gebunden') =>
  zeile({
    key: `ef-${id}`,
    art: 'fahrzeug',
    bezeichnung: `Rotkreuz Musterstadt 83-${id}`,
    status: { ton: 'normal', wort: 'Am Einsatzort', code: 'S4' },
    kategorie,
  });
const person = (id: number) => zeile({ key: `ep-${id}`, art: 'person' });
const einheit = (id: number, kinder: RasterZeile[] = [], teil: Partial<RasterZeile> = {}) =>
  zeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, children: kinder, ...teil });
const ohneEinheit = zeile({ key: 'eh-ohne', art: 'einheit', children: [fahrzeug(9)] });

const hinweis: Hinweis = {
  art: 'rueckmeldung_keine',
  rolle: 'alarm',
  text: 'Keine Rückmeldung',
  mittelKey: null,
};

describe('funkrufKurz', () => {
  it('das letzte Wort', () => {
    expect(funkrufKurz('Rotkreuz Musterstadt 83-1')).toBe('83-1');
    expect(funkrufKurz('ELW')).toBe('ELW');
    expect(funkrufKurz('  Florian  1 ')).toBe('1');
  });
});

describe('listenZeilen', () => {
  it('nur Einheiten, flach in Baumfolge, Untereinheiten mit Tiefe', () => {
    const raster = [
      einheit(1, [fahrzeug(1), person(1), einheit(2, [fahrzeug(2), einheit(3)])]),
      ohneEinheit,
    ];
    const liste = listenZeilen(raster);
    expect(liste.map((l) => [l.key, l.tiefe])).toEqual([
      ['eh-1', 0],
      ['eh-2', 1],
      ['eh-3', 2],
      ['eh-ohne', 0],
    ]);
    // Die Zeile behält ihre Mittel: Fahrzeugchips und Stärke lesen sie.
    expect(liste[0].zeile.children).toHaveLength(3);
  });

  it('lässt das Raster unverändert', () => {
    const raster = [einheit(1, [fahrzeug(1)])];
    listenZeilen(raster);
    expect(raster[0].children).toHaveLength(1);
  });
});

describe('gesuchteListenZeilen', () => {
  const voll = [
    einheit(1, [fahrzeug(1), person(1), einheit(2, [fahrzeug(2)]), einheit(3, [person(3)])], {
      bezeichnung: 'Sanitätszug',
    }),
    einheit(4, [fahrzeug(4)], { bezeichnung: 'Betreuungsgruppe', funkrufname: 'Rotkreuz 4' }),
    ohneEinheit,
  ];

  it('ohne Suche alle Zeilen', () => {
    expect(gesuchteListenZeilen(voll, [], '  ').map((l) => l.key)).toEqual([
      'eh-1',
      'eh-2',
      'eh-3',
      'eh-4',
      'eh-ohne',
    ]);
  });

  it('Mitteltreffer: nur seine Einheit mit Obereinheit als Rahmen, Zeilen aus dem vollen Raster', () => {
    // Die Suche ließ nur Fahrzeug 2 stehen.
    const gesucht = [einheit(1, [einheit(2, [fahrzeug(2)]), einheit(3)]), einheit(4)];
    const liste = gesuchteListenZeilen(voll, gesucht, '83-2');
    expect(liste.map((l) => [l.key, l.tiefe])).toEqual([
      ['eh-1', 0],
      ['eh-2', 1],
    ]);
    // Die Obereinheit behält ihre eigenen Mittel (Chips, Kräfte), nur Untereinheiten fallen weg.
    expect(liste[0].zeile.children?.map((k) => k.key)).toEqual(['ef-1', 'ep-1', 'eh-2']);
  });

  it('Namenstreffer: die Einheit mit allen Untereinheiten; Funkrufname zählt', () => {
    expect(gesuchteListenZeilen(voll, [], 'sanitätszug').map((l) => l.key)).toEqual([
      'eh-1',
      'eh-2',
      'eh-3',
    ]);
    expect(gesuchteListenZeilen(voll, [], 'rotkreuz 4').map((l) => l.key)).toEqual(['eh-4']);
  });

  it('„Ohne Einheit“ nur mit Treffer; ohne Treffer leer', () => {
    expect(gesuchteListenZeilen(voll, [ohneEinheit], '83-9').map((l) => l.key)).toEqual([
      'eh-ohne',
    ]);
    expect(gesuchteListenZeilen(voll, [einheit(1), einheit(4)], 'xyz')).toEqual([]);
  });
});

describe('fahrzeugChips', () => {
  it('ein Chip je eigenem Fahrzeug mit Kurzform, Code und Ton', () => {
    const { chips, mehr } = fahrzeugChips(einheit(1, [fahrzeug(1), einheit(2, [fahrzeug(2)])]));
    expect(mehr).toBe(0);
    expect(chips).toEqual([
      {
        key: 'ef-1',
        kurz: '83-1',
        name: 'Rotkreuz Musterstadt 83-1',
        code: 'S4',
        wort: 'Am Einsatzort',
        ton: 'normal',
      },
    ]);
  });

  it('ab fünf Fahrzeugen vier Chips und der Rest als Zahl', () => {
    const z = einheit(
      1,
      [1, 2, 3, 4, 5, 6].map((i) => fahrzeug(i)),
    );
    const { chips, mehr } = fahrzeugChips(z);
    expect(chips).toHaveLength(4);
    expect(mehr).toBe(2);
  });

  it('genau vier: alle', () => {
    expect(
      fahrzeugChips(
        einheit(
          1,
          [1, 2, 3, 4].map((i) => fahrzeug(i)),
        ),
      ).mehr,
    ).toBe(0);
  });
});

describe('istFrei', () => {
  it('Einheitenstatus verfügbar (Hand)', () => {
    const z = einheit(1, [], {
      einheitStatus: {
        quelle: 'hand',
        verteilung: [],
        status: { status_id: 2, label: 'Frei', kategorie: 'verfuegbar', sortier: 2 },
      },
    });
    expect(istFrei(z)).toBe(true);
  });

  it('ein freies Fahrzeug in einer gemischten Einheit', () => {
    expect(istFrei(einheit(1, [fahrzeug(1), fahrzeug(2, 'verfuegbar')]))).toBe(true);
  });

  it('nur gebunden: nicht frei; Fahrzeug einer Untereinheit zählt nicht', () => {
    expect(istFrei(einheit(1, [fahrzeug(1), einheit(2, [fahrzeug(2, 'verfuegbar')])]))).toBe(false);
  });
});

describe('Sichten', () => {
  const raster = [
    einheit(1, [fahrzeug(1), einheit(2, [fahrzeug(2, 'verfuegbar')]), einheit(3)]),
    ohneEinheit,
  ];
  const q: SichtQuellen = {
    hinweise: new Map([[3, [hinweis]]]),
    ohneAuftrag: new Set([2, 3]),
  };

  it('alle: kein Filter', () => {
    expect(sichtTreffer(raster, 'alle', q)).toBeNull();
  });

  it('aufmerksamkeit: Einheiten mit Hinweis, auch Untereinheiten', () => {
    expect(sichtTreffer(raster, 'aufmerksamkeit', q)).toEqual(new Set([3]));
  });

  it('ohne Auftrag: die Menge der Quelle; ohne lesbare Quelle kein Filter', () => {
    expect(sichtTreffer(raster, 'ohne-auftrag', q)).toEqual(new Set([2, 3]));
    expect(sichtTreffer(raster, 'ohne-auftrag', { ...q, ohneAuftrag: null })).toBeNull();
  });

  it('frei: rekursiv', () => {
    expect(sichtTreffer(raster, 'frei', q)).toEqual(new Set([2]));
  });

  it('Zahlen: rekursiv, „Ohne Einheit“ zählt nicht; unlesbar null', () => {
    expect(sichtZahlen(raster, q)).toEqual({
      alle: 3,
      aufmerksamkeit: 1,
      'ohne-auftrag': 2,
      frei: 1,
    });
    expect(sichtZahlen(raster, { ...q, ohneAuftrag: null })['ohne-auftrag']).toBeNull();
    // Ohne lesbare Meldungen ist „Aufmerksamkeit“ unvollständig: keine Zahl, kein Filter (D4).
    expect(sichtZahlen(raster, { ...q, hinweise: null }).aufmerksamkeit).toBeNull();
    expect(sichtTreffer(raster, 'aufmerksamkeit', { ...q, hinweise: null })).toBeNull();
  });

  it('leere Lage: Nullen, keine erfundenen Treffer', () => {
    expect(sichtZahlen([], { hinweise: new Map(), ohneAuftrag: new Set() })).toEqual({
      alle: 0,
      aufmerksamkeit: 0,
      'ohne-auftrag': 0,
      frei: 0,
    });
  });
});

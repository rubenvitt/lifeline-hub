import { describe, expect, it } from 'vitest';
import type { RasterZeile } from '../meldebildRaster';
import { abschnittSpalten, OHNE_ABSCHNITT } from './abschnittSpalten';
import { listenZeilen } from './einheitenliste';
import { testZeile } from './testZeile';

const staerke = (gesamt: number) => ({ fuehrer: 0, unterfuehrer: 0, mannschaft: gesamt, gesamt });
const fahrzeug = (id: number) => testZeile({ key: `ef-${id}`, art: 'fahrzeug' });
const einheit = (id: number, name: string, kinder: RasterZeile[] = [], teil = {}) =>
  testZeile({
    key: `eh-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: name,
    children: kinder,
    ...teil,
  });

const ABSCHNITTE = [
  { id: 2, name: 'UHS Turnhalle', sortier: 2 },
  { id: 1, name: 'Sanitätsdienst', sortier: 1, lagezustand: 'angespannt' as const },
  { id: 3, name: 'Logistik', sortier: 3 },
];

// Zug (Abschnitt 1) mit Staffel darunter; Gruppe aus dem Zug in Abschnitt 2 abgestellt; Trupp
// ohne Abschnitt; dazu „Ohne Einheit“.
const raster = [
  einheit(
    10,
    'Sanitätszug',
    [
      fahrzeug(1),
      einheit(11, 'Rettungsstaffel', [fahrzeug(2), fahrzeug(3)], { staerke: staerke(4) }),
    ],
    {
      staerke: staerke(6),
    },
  ),
  einheit(12, 'Sanitätsgruppe UHS', [fahrzeug(4)], {
    staerke: staerke(2),
    abgestelltAus: 'Sanitätszug',
  }),
  einheit(13, 'Logistiktrupp', [], { staerke: staerke(2) }),
  testZeile({ key: 'eh-ohne', art: 'einheit', bezeichnung: 'Ohne Einheit', staerke: staerke(1) }),
];
const ABSCHNITT_VON: Record<number, number | null> = { 10: 1, 11: 1, 12: 2, 13: null };
const von = (id: number) => ABSCHNITT_VON[id] ?? null;

describe('abschnittSpalten', () => {
  it('Spalten in der Reihenfolge der Abschnittsliste, „Ohne Abschnitt“ am Ende', () => {
    const spalten = abschnittSpalten(listenZeilen(raster), ABSCHNITTE, von, true);
    expect(spalten.map((s) => s.name)).toEqual([
      'Sanitätsdienst',
      'UHS Turnhalle',
      'Logistik',
      OHNE_ABSCHNITT,
    ]);
    expect(spalten[0].lagezustand).toBe('angespannt');
    expect(spalten[spalten.length - 1].karten.map((k) => k.key)).toEqual(['eh-13', 'eh-ohne']);
  });

  it('Untereinheit und abgestellte Einheit tragen ihre Obereinheit', () => {
    const [san, uhs] = abschnittSpalten(listenZeilen(raster), ABSCHNITTE, von, true);
    expect(san.karten.map((k) => [k.key, k.unter])).toEqual([
      ['eh-10', null],
      ['eh-11', 'Sanitätszug'],
    ]);
    expect(uhs.karten.map((k) => [k.key, k.unter])).toEqual([['eh-12', 'Sanitätszug']]);
  });

  it('Kopfzahlen: Kräfte nur über die obersten Karten, Fahrzeuge über alle, „Ohne Einheit“ ist keine Einheit', () => {
    const spalten = abschnittSpalten(listenZeilen(raster), ABSCHNITTE, von, true);
    const [san, uhs, logistik, ohne] = spalten;
    expect([san.einheiten, san.kraefte?.gesamt, san.fahrzeuge]).toEqual([2, 6, 3]);
    expect([uhs.einheiten, uhs.kraefte?.gesamt, uhs.fahrzeuge]).toEqual([1, 2, 1]);
    expect([logistik.einheiten, logistik.kraefte, logistik.fahrzeuge]).toEqual([0, null, 0]);
    expect([ohne.einheiten, ohne.kraefte?.gesamt]).toEqual([1, 3]);
  });

  it('gefiltert entfallen Spalten ohne Karte', () => {
    const nurStaffel = listenZeilen([raster[0]]);
    const spalten = abschnittSpalten(nurStaffel, ABSCHNITTE, von, false);
    expect(spalten.map((s) => s.name)).toEqual(['Sanitätsdienst']);
  });

  it('ein unbekannter Abschnitt (nicht in der Liste) zählt als ohne Abschnitt', () => {
    const spalten = abschnittSpalten(listenZeilen([raster[2]]), ABSCHNITTE, () => 99, false);
    expect(spalten.map((s) => [s.name, s.karten.length])).toEqual([[OHNE_ABSCHNITT, 1]]);
  });
});

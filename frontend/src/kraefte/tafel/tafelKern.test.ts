import { describe, expect, it } from 'vitest';
import { testZeile } from '../meldebild/testZeile';
import { OHNE_EINHEIT_SCHLUESSEL, type RasterZeile } from '../meldebildRaster';
import {
  baueTafel,
  halteTafel,
  kurzname,
  ohneBelegt,
  tafelKarten,
  type TafelAbschnitt,
} from './tafelKern';

const st = (f: number, uf: number, m: number) => ({
  fuehrer: f,
  unterfuehrer: uf,
  mannschaft: m,
  gesamt: f + uf + m,
});

const eh = (id: number, extra: Partial<RasterZeile> = {}) =>
  testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: `E${id}`, ...extra });

const ab = (id: number, sortier: number, ueber: number | null = null): TafelAbschnitt => ({
  id,
  name: `A${id}`,
  sortier,
  ueber_abschnitt_id: ueber,
});

describe('baueTafel (LLH-2540)', () => {
  it('legt je obersten Abschnitt eine Spalte in Reihenfolge an, Unterabschnitte als Gruppen', () => {
    const t = baueTafel([], [ab(2, 20), ab(1, 10), ab(3, 5, 1), ab(4, 1, 1)], () => null);
    expect(t.spalten.map((s) => s.key)).toEqual(['sp-1', 'sp-2']);
    expect(t.spalten[0].gruppen.map((g) => [g.key, g.tiefe])).toEqual([
      ['ab-1', 0],
      ['ab-4', 1],
      ['ab-3', 1],
    ]);
  });

  it('ordnet Einheiten nach wirksamem Abschnitt und summiert Stärke und Einheiten je Spalte', () => {
    const unter = eh(11, { staerke: st(0, 1, 2) });
    const raster = [
      eh(10, { staerke: st(1, 0, 3), children: [unter] }),
      eh(20, { staerke: st(0, 1, 1) }),
    ];
    const t = baueTafel(raster, [ab(1, 1), ab(3, 1, 1)], (id) => (id === 10 ? 3 : null));
    const sp = t.spalten[0];
    expect(sp.gruppen[1].karten.map((k) => k.key)).toEqual(['eh-10']);
    // Untereinheiten stecken in der Obereinheit: zwei Einheiten, Stärke der Wurzel.
    expect(sp.einheiten).toBe(2);
    expect(sp.staerke).toEqual(st(1, 0, 3));
    expect(t.ohne.karten.map((k) => k.key)).toEqual(['eh-20']);
  });

  it('stellt nicht Übernommenes, Nicht eingeteilt und unbekannte Abschnitte nach „Ohne Abschnitt“', () => {
    const frei = testZeile({ key: 'ep-1', art: 'person' });
    const raster = [
      eh(1, { isNichtUebernommen: true }),
      eh(2),
      testZeile({
        key: OHNE_EINHEIT_SCHLUESSEL,
        art: 'einheit',
        children: [frei],
        staerke: st(0, 0, 1),
      }),
    ];
    const t = baueTafel(raster, [ab(5, 1)], (id) => (id === 2 ? 99 : 5));
    expect(t.ohne.nichtUebernommen.map((k) => k.key)).toEqual(['eh-1']);
    expect(t.ohne.karten.map((k) => k.key)).toEqual(['eh-2']);
    expect(t.ohne.nichtEingeteilt?.children).toEqual([frei]);
    expect(t.ohne.staerke).toEqual(st(0, 0, 1));
    expect(ohneBelegt(t.ohne, 0)).toBe(true);
  });

  it('lässt „Ohne Abschnitt“ leer, wenn nichts dort steht; Erwartetes belegt sie', () => {
    const t = baueTafel([eh(1)], [ab(1, 1)], () => 1);
    expect(ohneBelegt(t.ohne, 0)).toBe(false);
    expect(ohneBelegt(t.ohne, 1)).toBe(true);
    // „Nicht eingeteilt“ ohne Mittel ist keine Belegung.
    const leer = baueTafel(
      [testZeile({ key: OHNE_EINHEIT_SCHLUESSEL, art: 'einheit', children: [] })],
      [],
      () => null,
    );
    expect(leer.ohne.nichtEingeteilt).toBeNull();
  });

  it('übersteht einen Zyklus unter Abschnitten: jede Gruppe genau einmal', () => {
    const t = baueTafel([], [ab(1, 1, 2), ab(2, 2, 1)], () => null);
    const alle = t.spalten.flatMap((s) => s.gruppen.map((g) => g.abschnittId));
    expect(alle.sort()).toEqual([1, 2]);
  });

  it('zeigt einen leeren Abschnitt als Spalte', () => {
    const t = baueTafel([], [ab(1, 1)], () => null);
    expect(t.spalten).toHaveLength(1);
    expect(t.spalten[0].einheiten).toBe(0);
    expect(t.spalten[0].staerke).toBeNull();
  });
});

describe('halteTafel (Zuflussschleuse, Prüfliste 12)', () => {
  const abschnitte = [ab(1, 1), ab(2, 2)];
  const vorher = baueTafel([eh(10), eh(20)], abschnitte, (id) => (id === 10 ? 1 : 2));
  const folge = tafelKarten(vorher).map((k) => k.zeile.key);
  const platz = new Map(tafelKarten(vorher).map((k) => [k.zeile.key, k.platz] as const));

  it('hält neue Karten zurück und zählt sie', () => {
    const frisch = baueTafel([eh(10), eh(20), eh(30)], abschnitte, (id) => (id === 10 ? 1 : 2));
    const h = halteTafel(frisch, folge, platz);
    expect(tafelKarten(h.tafel).map((k) => k.zeile.key)).toEqual(['eh-10', 'eh-20']);
    expect(h.neu).toBe(1);
    expect(h.umgehaengt).toBe(0);
  });

  it('lässt eine umgehängte Karte an ihrem alten Platz, mit frischem Inhalt', () => {
    const frisch = baueTafel([eh(10, { bezeichnung: 'neu' }), eh(20)], abschnitte, () => 2);
    const h = halteTafel(frisch, folge, platz);
    expect(h.tafel.spalten[0].gruppen[0].karten.map((k) => k.bezeichnung)).toEqual(['neu']);
    expect(h.tafel.spalten[0].einheiten).toBe(1);
    expect(h.umgehaengt).toBe(1);
  });

  it('lässt Entfallenes sofort weg und stellt eine Karte ohne alten Platz an den neuen', () => {
    const frisch = baueTafel([eh(10)], [ab(2, 2)], () => 2);
    const h = halteTafel(frisch, folge, platz);
    expect(tafelKarten(h.tafel)).toEqual([
      { zeile: expect.objectContaining({ key: 'eh-10' }), platz: 'ab-2' },
    ]);
    expect(h.neu).toBe(0);
    expect(h.umgehaengt).toBe(0);
  });
});

describe('kurzname', () => {
  it.each([
    ['Lena Beispiel', 'Beispiel L.'],
    ['Beispiel, Lena', 'Beispiel L.'],
    ['  Max   Muster  Mann ', 'Mann M.'],
    ['Einzelname', 'Einzelname'],
    ['Beispiel,', 'Beispiel'],
  ])('%s → %s', (ein, aus) => expect(kurzname(ein)).toBe(aus));
});

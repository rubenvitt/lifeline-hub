import { describe, expect, it } from 'vitest';
import { bahnLage, flaechenLage, ORTS_RING } from './SchnellwahlAnker';
import { FUSS_ABSTAND } from './KartenFuss';
import { UEBERLAGERUNG_RAND } from './KartenUeberlagerung';

/** Stand der Schnellwahl an der Druckstelle (LLH-2576): rein, ohne Layout prüfbar. */
describe('flaechenLage', () => {
  const karte = { breite: 1024, hoehe: 700 };
  const flaeche = { breite: 320, hoehe: 360 };
  const knopf = 72;
  const rechterRand = karte.breite - (UEBERLAGERUNG_RAND + knopf + FUSS_ABSTAND);

  it('rechts neben der Stelle, der Ring bleibt frei', () => {
    const lage = flaechenLage({ x: 200, y: 300, ...karte }, flaeche, knopf);
    expect(lage.left).toBeGreaterThanOrEqual(200 + ORTS_RING / 2);
    expect(lage.top).toBe(300 - ORTS_RING);
  });

  it('nah an der Knopfspalte links der Stelle, nie über den Knöpfen', () => {
    const lage = flaechenLage({ x: 800, y: 300, ...karte }, flaeche, knopf);
    expect(lage.left + flaeche.breite).toBeLessThanOrEqual(800 - ORTS_RING / 2);
    expect(lage.left + flaeche.breite).toBeLessThanOrEqual(rechterRand);
  });

  it('unten gehalten: die Fläche endet über dem Kartenrand', () => {
    const lage = flaechenLage({ x: 200, y: 680, ...karte }, flaeche, knopf);
    expect(lage.top + flaeche.hoehe).toBeLessThanOrEqual(karte.hoehe - FUSS_ABSTAND);
  });

  it('oben gehalten und höher als die Karte: sie beginnt am Rand und rollt in sich', () => {
    const lage = flaechenLage({ x: 200, y: 5, breite: 1024, hoehe: 300 }, flaeche, knopf);
    expect(lage.top).toBe(FUSS_ABSTAND);
    expect(lage.maxHeight).toBe(300 - 2 * FUSS_ABSTAND);
  });

  it('schmale Karte: am linken Rand', () => {
    const lage = flaechenLage({ x: 100, y: 200, breite: 400, hoehe: 700 }, flaeche, knopf);
    expect(lage.left).toBe(FUSS_ABSTAND);
  });
});

/** Bahn am Handschirm (LLH-2576): am Rand gegenüber der Stelle, nie über dem Ring. */
describe('bahnLage', () => {
  const karte = { breite: 390, hoehe: 650 };
  const knopf = 72;

  it('Stelle oben: Bahn am unteren Rand, endet vor dem Ring', () => {
    const lage = bahnLage({ x: 150, y: 200, ...karte }, 320, knopf);
    expect(lage.bottom).toBe(FUSS_ABSTAND);
    expect(lage.top).toBeUndefined();
    expect(karte.hoehe - FUSS_ABSTAND - lage.maxHeight).toBeGreaterThanOrEqual(200 + ORTS_RING / 2);
  });

  it('Stelle unten: Bahn am oberen Rand, endet vor dem Ring', () => {
    const lage = bahnLage({ x: 150, y: 500, ...karte }, 320, knopf);
    expect(lage.top).toBe(FUSS_ABSTAND);
    expect(lage.bottom).toBeUndefined();
    expect(FUSS_ABSTAND + lage.maxHeight).toBeLessThanOrEqual(500 - ORTS_RING / 2);
  });

  it('nie über der Knopfspalte', () => {
    const lage = bahnLage({ x: 150, y: 200, ...karte }, 320, knopf);
    expect(lage.left + lage.width).toBeLessThanOrEqual(
      karte.breite - (UEBERLAGERUNG_RAND + knopf + FUSS_ABSTAND),
    );
  });
});

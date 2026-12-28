import { act, renderHook } from '@testing-library/react';
import type { Key } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FENSTER_EINTRAG, FENSTER_ENDE, useFensterAusschnitt } from './fensterAusschnitt';

/**
 * Rollen im selben Ausschnitt rendert nicht (LLH-2703). Vorher setzte jeder Rollschritt die Sicht
 * als Zustand und renderte den Verwender neu, die ganze Tabelle, auch wenn dieselben Zeilen
 * stehen blieben. Im Handy-Querformat mit 4-facher Drosselung dauerte ein Schritt bis ~1 s.
 *
 * jsdom misst nichts: der Start des ersten Eintrags liegt bei `-bildlauf` (Seite oben 0), alle
 * Einträge sind geschätzt (100 px), der Sichtbereich ist 400 px hoch, der Überhang 800 px.
 */

const SCHLUESSEL: readonly Key[] = Array.from({ length: 1000 }, (_, i) => `z${i}`);
let bildlauf = 0;

function startElement(): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ top: -bildlauf }) as DOMRect;
  return el;
}

async function rolleAuf(y: number) {
  bildlauf = y;
  await act(async () => {
    window.dispatchEvent(new Event('scroll'));
    // Das Bild des Zuhörers und eines danach: beide in derselben Schleife.
    await new Promise<void>((fertig) => requestAnimationFrame(() => fertig()));
    await new Promise<void>((fertig) => requestAnimationFrame(() => fertig()));
  });
}

/** Gerenderte Einträge `von`…`bis` mit fester Höhe und Messende, wie sie der Verwender hängt. */
function eintraege(von: number, bis: number, hoehe: number): HTMLElement {
  const wurzel = document.createElement('div');
  const el = (i: number, attr: string, wert: string) => {
    const e = document.createElement('div');
    e.setAttribute(attr, wert);
    e.getBoundingClientRect = () => ({ top: i * hoehe - bildlauf }) as DOMRect;
    wurzel.append(e);
  };
  for (let i = von; i < bis; i++) el(i, FENSTER_EINTRAG, `z${i}`);
  el(bis, FENSTER_ENDE, '');
  return wurzel;
}

function zeige(
  anker: Key | null = null,
  wurzelElement: HTMLElement = document.createElement('div'),
) {
  const start = { current: startElement() };
  const wurzel = { current: wurzelElement };
  let renders = 0;
  const ergebnis = renderHook(
    ({ anker: a }: { anker: Key | null }) => {
      renders += 1;
      return useFensterAusschnitt({
        schluessel: SCHLUESSEL,
        aktiv: true,
        schaetzung: 100,
        start,
        wurzel,
        anker: a,
      });
    },
    { initialProps: { anker } },
  );
  return { ergebnis, renders: () => renders };
}

describe('useFensterAusschnitt beim Rollen (LLH-2703)', () => {
  let hoeheVorher: number;
  beforeEach(() => {
    hoeheVorher = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 400 });
    bildlauf = 0;
  });
  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: hoeheVorher });
  });

  it('zwölf Rollschritte zu 6 px im selben Ausschnitt rendern nicht neu', async () => {
    const { ergebnis, renders } = zeige();
    await rolleAuf(5_010);
    const vorher = ergebnis.result.current;
    const rendersVorher = renders();

    // 5 010 … 5 082 px: Unterkante 4 210 … 4 282, Oberkante 6 210 … 6 282, keine Zeilengrenze.
    for (let schritt = 1; schritt <= 12; schritt++) await rolleAuf(5_010 + schritt * 6);

    expect(renders()).toBe(rendersVorher);
    expect(ergebnis.result.current).toBe(vorher);
  });

  it('ein Schritt über die Grenze einer Zeile rendert einmal, mit dem neuen Ausschnitt', async () => {
    const { ergebnis, renders } = zeige();
    await rolleAuf(5_010);
    const vorher = ergebnis.result.current;
    const rendersVorher = renders();

    await rolleAuf(5_100);

    expect(renders()).toBe(rendersVorher + 1);
    // Unterkante 4 300 px: Zeile 42 endet dort, erster Eintrag ist jetzt 43.
    expect(ergebnis.result.current.von).toBe(vorher.von + 1);
    expect(ergebnis.result.current.oben).toBe(ergebnis.result.current.von * 100);
  });

  it('ein Sprung weit nach unten trägt den Ausschnitt mit', async () => {
    const { ergebnis } = zeige();
    await rolleAuf(40_000);
    const a = ergebnis.result.current;
    // 39 200 … 41 200 px bei 100 px je Zeile.
    expect(a.von).toBe(392);
    expect(a.bis).toBe(412);
    expect(a.oben + (a.bis - a.von) * 100 + a.unten).toBe(a.gesamt);
  });

  it('gemessene Zeilen so hoch wie geschätzt rendern nicht ein zweites Mal', async () => {
    const { ergebnis, renders } = zeige(null, eintraege(0, 12, 100));
    await rolleAuf(0);
    // Einhängen und Start des Bildlaufs; die Messung (zwölf Zeilen à 100 px) ändert nichts.
    expect(renders()).toBe(2);
    expect(ergebnis.result.current.bis).toBe(12);
  });

  it('der Deeplink-Anker gilt bis zum ersten Rollschritt, auch innerhalb des Ausschnitts', async () => {
    const { ergebnis } = zeige('z700');
    expect(ergebnis.result.current.von).toBeLessThanOrEqual(700);
    expect(ergebnis.result.current.bis).toBeGreaterThan(700);

    await rolleAuf(6);

    // Die Sicht steht oben: der Ausschnitt folgt ihr, nicht mehr dem Anker.
    expect(ergebnis.result.current.von).toBe(0);
  });
});

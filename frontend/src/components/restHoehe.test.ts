/**
 * Rechnung der Resthöhe (LLH-1294). jsdom rechnet kein Layout: Lage und Höhen setzt der Test; das
 * gerenderte Ergebnis (kein Bildlauf bei kurzer Liste, Tastenfeld am Rand) misst
 * `e2e/verpflegung-ausgabe.spec.ts` „Höhe“ am Stab und am Gerät.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { restHoeheVon, scrollbereichVon } from './restHoehe';

function kasten(el: HTMLElement, top: number) {
  el.getBoundingClientRect = () => ({ top }) as DOMRect;
}

function setze(el: HTMLElement, feld: 'clientHeight' | 'clientTop' | 'scrollTop', wert: number) {
  Object.defineProperty(el, feld, { configurable: true, value: wert });
}

afterEach(() => {
  document.body.innerHTML = '';
  window.scrollY = 0;
});

describe('restHoehe', () => {
  it('ohne rollenden Vorfahren rollt das Dokument: 100dvh minus Lage im Dokument, Polsterung aufgehoben', () => {
    document.body.innerHTML = '<div><div id="ziel"></div></div>';
    const ziel = document.getElementById('ziel')!;
    expect(scrollbereichVon(ziel)).toBeNull();
    kasten(ziel, 40);
    window.scrollY = 120;
    // Die Lage zählt im Dokument, nicht im Fenster: gerollt bleibt der Wert derselbe.
    expect(restHoeheVon(ziel)).toEqual({
      minHeight: 'calc(100dvh - 160px - var(--lfh-rahmen-unten, 0px))',
      marginBottom: 'calc(-1 * var(--lfh-seiten-polsterung, 0px))',
      unten: 'var(--lfh-seiten-polsterung, 0px)',
      kante: 'var(--lfh-rahmen-unten, 0px)',
      // Ein klebender Kopf hängt sich unter den klebenden Rahmen (LLH-1504).
      oben: 'var(--lfh-rahmen-oben, 0px)',
    });
  });

  it('body mit `overflow-x: hidden` (überlauf-y wird `auto`) gilt weiter als Dokument', () => {
    document.body.style.overflowX = 'hidden';
    document.body.innerHTML = '<div id="ziel"></div>';
    expect(scrollbereichVon(document.getElementById('ziel')!)).toBeNull();
    document.body.style.removeProperty('overflow-x');
  });

  it('im eigenen Scrollbereich (Gerätehülle): sichtbare Höhe minus Lage darin, unten und oben über die Polsterung', () => {
    document.body.innerHTML =
      '<main id="bereich" style="overflow-y: auto; padding: 12px"><div><div id="ziel"></div></div></main>';
    const bereich = document.getElementById('bereich')!;
    const ziel = document.getElementById('ziel')!;
    expect(scrollbereichVon(ziel)).toBe(bereich);
    // Kopfzeile 56 px über dem Bereich, Bereich 560 px hoch (Navigation darunter zählt nicht),
    // Seitenkopf 70 px über dem Ziel, 30 px gerollt.
    kasten(bereich, 56);
    setze(bereich, 'clientHeight', 560);
    setze(bereich, 'clientTop', 0);
    setze(bereich, 'scrollTop', 30);
    kasten(ziel, 56 + 70 - 30);
    expect(restHoeheVon(ziel)).toEqual({
      // Bis an die Kante, über die untere Polsterung hinweg; der Fuß klebt um sie tiefer und
      // nimmt sie als Innenabstand zurück.
      minHeight: `${560 - 70}px`,
      marginBottom: '-12px',
      unten: '12px',
      kante: '-12px',
      // Der Rahmen steht außerhalb des Bereichs: oben klebt es an seiner Kante, über die
      // Polsterung hinweg.
      oben: '-12px',
    });
  });

  it('reicht der Bereich nicht, wird die Mindesthöhe 0 statt negativ', () => {
    document.body.innerHTML =
      '<main id="bereich" style="overflow-y: scroll"><div id="ziel"></div></main>';
    const bereich = document.getElementById('bereich')!;
    const ziel = document.getElementById('ziel')!;
    kasten(bereich, 0);
    setze(bereich, 'clientHeight', 100);
    setze(bereich, 'clientTop', 0);
    setze(bereich, 'scrollTop', 0);
    kasten(ziel, 400);
    expect(restHoeheVon(ziel).minHeight).toBe('0px');
  });
});

import { useEffect, useLayoutEffect, useRef } from 'react';
import { readRahmenOben } from '../../components/rahmenOben';
import { rahmenUntenPx } from '../../components/rahmenUnten';
import { SICHT_VAR, WEG_VAR } from '../rahmen/useWeichen';

const px = (wert: string) => parseFloat(wert) || 0;

/** Wo das Element steht, und zwischen welchen Rändern es nichts verdeckt. */
function readLage(el: Element) {
  const { top, bottom } = el.getBoundingClientRect();
  const rand = getComputedStyle(el);
  return {
    top,
    bottom,
    oben: readRahmenOben() + px(rand.scrollMarginTop),
    unten: window.innerHeight - rahmenUntenPx() - px(rand.scrollMarginBottom),
  };
}

/**
 * Rollt gerade so weit, dass der Eintrag bis zu seiner letzten Taste im Bild steht, höchstens bis sein
 * Kopf oben anliegt. Nie weich, also auch bei reduzierter Bewegung richtig.
 *
 * Gerechnet statt `scrollIntoView`: Der Browser hält oben die Ortszeile frei, auch wenn sie beim Rollen
 * nach unten weicht, und hält den Eintrag quer am Handy dann für höher als den Platz. Und solange der
 * Fokus im Rahmen steht, etwa auf „Eintragen“, hält er die Leiste unten gar nicht frei (`index.css`).
 */
export function zeigeEintrag(el: Element | null | undefined): void {
  if (!el) return;
  const wurzel = getComputedStyle(document.documentElement);
  /** So hoch ist die Ortszeile, solange sie zu sehen ist, und danach. */
  const sicht = px(wurzel.getPropertyValue(SICHT_VAR));
  const weg = px(wurzel.getPropertyValue(WEG_VAR));
  const { top, bottom, oben, unten } = readLage(el);
  const bisOrt = top - oben;
  const bisKopf = bisOrt + sicht;
  const passtOhneOrt = bottom - top <= unten - oben + sicht;
  const read = () => {
    // Beim Hochrollen kommt die Ortszeile wieder.
    if (bottom <= unten) return bisOrt < 0 ? Math.max(bisOrt - weg, bottom - unten) : 0;
    if (bisKopf < 0 || (bisOrt < 0 && !passtOhneOrt)) return bisOrt - weg;
    const um = Math.min(bottom - unten, bisKopf);
    // Was unter der Ortszeile klebt, rückt erst nach, wenn sie ganz gewichen ist.
    return bisOrt >= 0 && um > bisOrt ? Math.max(um, sicht) : um;
  };
  const um = read();
  if (um !== 0) window.scrollBy?.({ top: um, behavior: 'instant' });
}

/** Womit jemand weitergeht, auch wenn es im Eintrag beginnt. */
const ROLLEN = ['wheel', 'touchmove'] as const;
/** Womit jemand weitergeht, wenn es woanders geschieht. */
const DANEBEN = ['pointerdown', 'keydown'] as const;
const LEISE = { capture: true, passive: true };

/**
 * Für eine Meldung, die nach einem Druck unter den Tasten erscheint, etwa der Grund einer Ablehnung:
 * Sie kommt mit ihrem Eintrag ins Bild. Die Antwort kann dauern; wer inzwischen rollt oder woanders
 * weitermacht, dem rückt nichts weg.
 */
export function useInsBild(meldung: string | null | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const wartet = useRef(false);
  useEffect(() => {
    const weiter = () => {
      wartet.current = false;
    };
    const daneben = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) weiter();
    };
    for (const art of ROLLEN) window.addEventListener(art, weiter, LEISE);
    for (const art of DANEBEN) window.addEventListener(art, daneben, LEISE);
    return () => {
      for (const art of ROLLEN) window.removeEventListener(art, weiter, LEISE);
      for (const art of DANEBEN) window.removeEventListener(art, daneben, LEISE);
    };
  }, []);
  useLayoutEffect(() => {
    if (!meldung || !wartet.current) return;
    wartet.current = false;
    const li = ref.current?.closest('li');
    if (!li) return;
    // Wer den Kopf schon hinter sich hat, den holt die Meldung nicht zu ihm zurück.
    const { top, oben } = readLage(li);
    zeigeEintrag(top < oben ? ref.current : li);
  }, [meldung]);
  return {
    ref,
    /** Vor dem Senden zu rufen. */
    merkeDruck: () => {
      wartet.current = true;
    },
  };
}

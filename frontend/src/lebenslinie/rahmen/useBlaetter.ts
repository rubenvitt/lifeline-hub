import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { isOhneDruck } from '../../routing/platzAdresse';
import type { BlattArt } from './Blatt';
import type { BereichKey } from './navigation';

export interface OffenesBlatt {
  art: BlattArt;
  /** Bei „Module“: der Bereich, mit dem es aufging. */
  bereich?: BereichKey;
  /** Bei „Marken“: welche Marke der Zeitlinie, denn jede öffnet ihr eigenes. */
  gruppe?: string;
  knopf: RefObject<HTMLElement | null>;
}

/**
 * Die Blätter des Rahmens, höchstens eines zur Zeit. Es schließt bei einem Klick auf die Seite, beim
 * Wechsel des Orts und bei jedem Zurück. Was in einem Fenster darüber geschieht, lässt es offen,
 * ebenso ein Wechsel, den niemand gedrückt hat: Die Antwort auf ein Speichern schließt nur die Akte,
 * und die Weiche der Module nach dem Einsatzwechsel schließt kein Menü, das schon aufging.
 *
 * Die Alarme bleiben bei einem Klick auf die Seite stehen: Neben ihnen wird weiter gearbeitet. Kein
 * Blatt ist ein Schritt im Verlauf, auch sie nicht; Zurück führte sonst in ein Blatt, das längst zu
 * ist.
 */
export function useBlaetter(rahmen: RefObject<HTMLElement | null>) {
  const location = useLocation();
  const { pathname, key } = location;
  const isZurueck = useNavigationType() === 'POP';
  const [ort, setOrt] = useState({ pathname, key });
  const [blatt, setBlatt] = useState<OffenesBlatt | null>(null);
  if (ort.key !== key) {
    setOrt({ pathname, key });
    if ((isZurueck || ort.pathname !== pathname) && !isOhneDruck(ort.key, location)) setBlatt(null);
  }

  const press = useEffectEvent((e: MouseEvent) => {
    const ziel = e.target as Element;
    if (rahmen.current?.contains(ziel) && !ziel.closest('[data-ll-blatt], [data-ll-oeffnet]'))
      setBlatt(null);
  });
  const isOffen = blatt !== null && blatt.art !== 'alarme';
  useEffect(() => {
    if (!isOffen) return;
    const listener = (e: MouseEvent) => press(e);
    // `click`, nicht `pointerdown`: Das Ziel rückte sonst unter dem Finger weg.
    document.addEventListener('click', listener, true);
    return () => document.removeEventListener('click', listener, true);
  }, [isOffen]);

  return {
    blatt,
    close: () => setBlatt(null),
    /** Offen bleibt es offen. */
    open: (art: BlattArt, knopf: HTMLElement) =>
      setBlatt((offen) => (offen?.art === art ? offen : { art, knopf: { current: knopf } })),
    /** Derselbe Knopf schließt, ein anderer wechselt das Blatt. */
    toggle: (art: BlattArt, knopf: HTMLElement, bereich?: BereichKey, gruppe?: string) =>
      setBlatt((offen) =>
        offen?.art === art && offen.bereich === bereich && offen.gruppe === gruppe
          ? null
          : { art, bereich, gruppe, knopf: { current: knopf } },
      ),
  };
}

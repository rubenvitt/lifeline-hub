import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';
import type { BlattArt } from './Blatt';
import type { BereichKey } from './navigation';

export interface OffenesBlatt {
  art: BlattArt;
  /** Bei „Module“: der Bereich, mit dem es aufging. */
  bereich?: BereichKey;
  knopf: RefObject<HTMLElement | null>;
}

/**
 * Die Blätter des Rahmens, höchstens eines zur Zeit. Es schließt bei einem Klick auf die Seite und
 * beim Wechsel des Orts. Was in einem Fenster darüber geschieht, lässt es offen.
 */
export function useBlaetter(rahmen: RefObject<HTMLElement | null>) {
  const { pathname } = useLocation();
  const [ort, setOrt] = useState(pathname);
  const [blatt, setBlatt] = useState<OffenesBlatt | null>(null);
  if (ort !== pathname) {
    setOrt(pathname);
    setBlatt(null);
  }

  const press = useEffectEvent((e: MouseEvent) => {
    const ziel = e.target as Element;
    if (rahmen.current?.contains(ziel) && !ziel.closest('[data-ll-blatt], [data-ll-oeffnet]'))
      setBlatt(null);
  });
  const isOffen = blatt !== null;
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
    /** Derselbe Knopf schließt, ein anderer wechselt das Blatt. */
    toggle: (art: BlattArt, knopf: HTMLElement, bereich?: BereichKey) =>
      setBlatt((offen) =>
        offen?.art === art && offen.bereich === bereich
          ? null
          : { art, bereich, knopf: { current: knopf } },
      ),
  };
}

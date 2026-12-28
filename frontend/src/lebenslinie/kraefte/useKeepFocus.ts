import { useLayoutEffect, useRef } from 'react';

/**
 * Verschwindet unter einem eigenen Schritt, was den Fokus trägt, setzt `onVerlust` ihn neu. Nur dann:
 * Was andere ändern, holt niemandem den Fokus hierher. Gehört in das Bauteil um den ganzen Teil, damit
 * eine Zeile, die ihren Fokus selbst hält, vorher dran ist.
 */
export function useKeepFocus(laeuft: boolean, onVerlust: () => void) {
  const warLaeuft = useRef(laeuft);
  useLayoutEffect(() => {
    if ((laeuft || warLaeuft.current) && document.activeElement === document.body) onVerlust();
    warLaeuft.current = laeuft;
  });
}

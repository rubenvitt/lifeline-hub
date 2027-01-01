import { useLayoutEffect } from 'react';
import { readRahmenOben } from '../../components/rahmenOben';

/**
 * Holt eine Fläche ins Bild, wenn sie aufgeht: Quer am Handy klebt ihre Taste im Kopf der Seite, und wer
 * schon gerollt hat, sähe sonst nichts davon. Den Abstand zum Kopf sagt ihr `scroll-margin`.
 */
export function useShowFlaeche(id: string, isOffen: boolean): void {
  useLayoutEffect(() => {
    const flaeche = isOffen && document.getElementById(id);
    if (!flaeche) return;
    const abstand = parseFloat(getComputedStyle(flaeche).scrollMarginTop) || 0;
    const fehlt = flaeche.getBoundingClientRect().top - abstand - readRahmenOben();
    if (fehlt < 0) window.scrollBy({ top: fehlt, behavior: 'instant' });
  }, [id, isOffen]);
}

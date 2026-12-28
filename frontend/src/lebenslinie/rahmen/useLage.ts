import { useEffectEvent, useLayoutEffect } from 'react';

/**
 * Ruft `measure`, solange `aktiv` gilt, vor dem ersten Bild und danach, sobald sich im Rahmen etwas
 * nach oben oder unten verschiebt: Die Seite rollt, ein Band erscheint, Hand oder Fenster ändern
 * sich. Ein Band im Rahmen macht ihn höher oder die Seite niedriger, die Betriebszeile steht darüber
 * und macht nur das Dokument höher.
 * Ändert sich `stand`, misst er gleich neu.
 */
export function useLage(measure: () => void, aktiv = true, stand?: unknown): void {
  const run = useEffectEvent(measure);
  useLayoutEffect(() => {
    if (!aktiv) return;
    const listener = () => run();
    listener();
    // Ein Bild später: Was `measure` setzt, kann die Höhe ändern, die hier beobachtet wird.
    let bild = 0;
    const beobachter = new ResizeObserver(() => {
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(listener);
    });
    for (const e of document.querySelectorAll('body, .ll-rahmen, .ll-rahmen-inhalt, .ll-ort'))
      beobachter.observe(e);
    window.addEventListener('scroll', listener, { passive: true });
    window.addEventListener('resize', listener);
    return () => {
      beobachter.disconnect();
      cancelAnimationFrame(bild);
      window.removeEventListener('scroll', listener);
      window.removeEventListener('resize', listener);
    };
  }, [aktiv, stand]);
}

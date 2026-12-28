import { useLayoutEffect, useRef, type FocusEvent } from 'react';

/**
 * Gibt den Fokus dorthin zurück, woher er kam, wenn die Taste unter ihm verschwindet. `stand` ist das,
 * wovon die Tasten abhängen; die Handler gehören an die Fläche um sie.
 */
export function useFokusZurueck(stand: unknown) {
  const herkunft = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    herkunft.current?.focus({ preventScroll: true });
    herkunft.current = null;
  }, [stand]);

  return {
    onFocus: (e: FocusEvent) => {
      // Ohne `relatedTarget` kommt er aus einem anderen Fenster zurück oder aus dem Leeren.
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
        herkunft.current = e.relatedTarget as HTMLElement;
    },
    onBlur: (e: FocusEvent) => {
      // Geht er in ein anderes Fenster, bleibt das Ziel `activeElement`. Verschwindet die Taste
      // unter ihm, meldet React kein `blur`.
      const isVerlassen = e.relatedTarget
        ? !e.currentTarget.contains(e.relatedTarget)
        : document.activeElement !== e.target;
      if (isVerlassen) herkunft.current = null;
    },
  };
}

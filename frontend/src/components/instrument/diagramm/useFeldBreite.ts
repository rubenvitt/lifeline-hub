import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Breite eines Elements in px, nachgeführt über `ResizeObserver` (LLH-2359). Diagramme zeichnen
 * in Pixeln statt per viewBox zu skalieren: Schrift und Punkte bleiben scharf und rund, Höhen
 * fest. Solange nichts gemessen ist (erster Durchgang, jsdom, Druckvorschau ohne Layout), gilt
 * `ersatz`.
 */
export function useFeldBreite(ref: RefObject<HTMLElement | null>, ersatz: number): number {
  const [breite, setBreite] = useState(ersatz);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const uebernehmen = (b: number) => {
      if (b > 0) setBreite((alt) => (Math.abs(alt - b) < 0.5 ? alt : b));
    };
    uebernehmen(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver((eintraege) => {
      for (const e of eintraege) uebernehmen(e.contentRect.width);
    });
    beobachter.observe(el);
    return () => beobachter.disconnect();
  }, [ref]);
  return breite;
}

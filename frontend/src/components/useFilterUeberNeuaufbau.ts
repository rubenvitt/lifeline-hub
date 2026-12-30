import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Eine Statuswahl hinter „Filter“ baut ihre `Datensicht` neu auf (`key`, damit keine Suche still eine
 * fremde Menge filtert). Dabei klappte der Filter zu und der Fokus fiele auf die Seite, mit den
 * Pfeiltasten nach jedem Schritt. Die Seite hält deshalb beides.
 */
export function useFilterUeberNeuaufbau(schluessel: string) {
  const [isOffen, setIsOffen] = useState(false);
  const wahlRef = useRef<HTMLDivElement>(null);
  const knopfRef = useRef<HTMLButtonElement>(null);
  const ziel = useRef<'wahl' | 'knopf' | null>(null);

  useLayoutEffect(() => {
    if (ziel.current === 'knopf') knopfRef.current?.focus();
    if (ziel.current === 'wahl')
      wahlRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    ziel.current = null;
  }, [schluessel]);

  return {
    /** Um die Statuswahl. */
    wahlRef,
    /** Vor dem Wechsel: wohin der Fokus danach gehört. */
    markFokus: (wohin: 'wahl' | 'knopf') => {
      ziel.current = wohin;
    },
    /** Für die `Datensicht`. */
    datensicht: {
      wahlenVerborgen: !isOffen,
      onWahlenVerborgen: (verborgen: boolean) => setIsOffen(!verborgen),
      filterKnopfRef: knopfRef,
    },
  };
}

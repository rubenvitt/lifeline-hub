import { useId, useLayoutEffect, useSyncExternalStore } from 'react';

/** Die begonnenen Eingaben der Seite, die mit dem letzten Tippen am Ende. */
let begonnen: readonly string[] = [];
const zuhoerer = new Set<() => void>();

function setBegonnen(neu: readonly string[]) {
  begonnen = neu;
  zuhoerer.forEach((melde) => melde());
}

function subscribe(melde: () => void) {
  zuhoerer.add(melde);
  return () => zuhoerer.delete(melde);
}

/**
 * Wurde hier zuletzt getippt? Nur diese Eingabe trägt die gefüllte Taste (Regel 8). Endet sie,
 * folgt die davor begonnene. `entwurf`: das Getippte; `null`, solange nichts begonnen ist.
 */
export function useIsLetzteEingabe(entwurf: string | null): boolean {
  const id = useId();
  // Jedes Tippen räumt den alten Platz und stellt sich hinten an.
  useLayoutEffect(() => {
    if (entwurf === null) return;
    setBegonnen([...begonnen, id]);
    return () => setBegonnen(begonnen.filter((b) => b !== id));
  }, [id, entwurf]);
  return useSyncExternalStore(subscribe, () => begonnen[begonnen.length - 1] === id);
}

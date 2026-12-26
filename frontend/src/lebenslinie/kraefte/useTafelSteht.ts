import { useEffect, useState } from 'react';

/** So lange wartet die Tafel auf das, was neben den Einheiten noch lädt. */
const WARTEN_MS = 2000;

/**
 * Steht die Tafel da? Kommen die Listen fast zusammen, steht alles auf einmal, und nichts rückt. Hängt
 * eine, steht die Tafel nach zwei Sekunden trotzdem: Wer Einheiten sucht, wartet nie auf eine
 * Nachforderung. Was einmal steht, geht nicht wieder ins Gerippe zurück.
 */
export function useTafelSteht(hasEinheiten: boolean, isAllesDa: boolean) {
  const [steht, setSteht] = useState(false);
  /** Es fehlte noch etwas, als die Tafel schon stand. */
  const [isSpaet, setIsSpaet] = useState(false);
  if (!steht && hasEinheiten && isAllesDa) setSteht(true);
  if (steht && !isAllesDa && !isSpaet) setIsSpaet(true);

  useEffect(() => {
    if (steht || !hasEinheiten) return;
    const uhr = setTimeout(() => setSteht(true), WARTEN_MS);
    return () => clearTimeout(uhr);
  }, [steht, hasEinheiten]);

  return { steht, isSpaet };
}

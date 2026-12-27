import { useEffect, useState } from 'react';

/** So lange wartet die Tafel auf das, was neben den Einheiten noch lädt, und die Akte nach einem Konflikt. */
export const WARTEN_MS = 2000;

/**
 * Steht die Tafel da? Kommen die Listen fast zusammen, steht alles auf einmal, und nichts rückt. Hängt
 * eine, steht die Tafel nach zwei Sekunden trotzdem: Wer Einheiten sucht, wartet nie auf eine
 * Nachforderung. Was steht, geht nur dann ins Gerippe zurück, wenn auch die Einheiten wieder fehlen,
 * etwa nach einem Fehler: Eine Tafel ohne sie sagte überall „keine“.
 */
export function useTafelSteht(hasEinheiten: boolean, isAllesDa: boolean) {
  const [steht, setSteht] = useState(false);
  /** Es fehlte noch etwas, als die Tafel schon stand. */
  const [isSpaet, setIsSpaet] = useState(false);
  /** Seit sie steht, war einmal alles da. Lädt danach etwas neu, hält niemand mehr Platz dafür frei. */
  const [isFertig, setIsFertig] = useState(false);
  if (steht && !hasEinheiten) {
    setSteht(false);
    setIsSpaet(false);
    setIsFertig(false);
  }
  if (!steht && hasEinheiten && isAllesDa) setSteht(true);
  if (steht && hasEinheiten && isAllesDa && !isFertig) setIsFertig(true);
  if (steht && hasEinheiten && !isAllesDa && !isSpaet && !isFertig) setIsSpaet(true);

  useEffect(() => {
    if (steht || !hasEinheiten) return;
    const uhr = setTimeout(() => setSteht(true), WARTEN_MS);
    return () => clearTimeout(uhr);
  }, [steht, hasEinheiten]);

  return { steht, isSpaet, isFertig };
}

import { useMemo } from 'react';
import type { FRAME_QUERY } from '../api/frameQuery';
import { useFunkrufnamenEinsatz } from '../stammdaten/vorschlagsquellen';

/**
 * Funkrufnamen des aktuellen Einsatzes als Text: disponierte Fahrzeuge (Funkrufname, OPTA in
 * Klammern) + Einheiten (Name), alphabetisch. Für das `@`-Menü der Schnellerfassung; die Von/An-
 * Felder nehmen die Quellen des Vorschlagsfelds (`stammdaten/vorschlagsquellen.ts`, LLH-1144),
 * aus derselben Abbildung. `options`: im Rahmen `FRAME_QUERY`, auf einer Seite nichts.
 */
export function useFunkrufnamen(einsatzId: number, options?: typeof FRAME_QUERY): string[] {
  const vorschlaege = useFunkrufnamenEinsatz(einsatzId, true, options);
  return useMemo(() => vorschlaege.map((v) => v.wert), [vorschlaege]);
}

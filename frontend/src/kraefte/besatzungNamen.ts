/**
 * Namen der Besatzung liefert der Server nur mit Freigabe Personal (LLH-2694, ADR-0206). Ohne sie
 * fehlt `name` an jedem Eintrag; Anzahl, Funktion und Position bleiben, der Einheitsführer auch.
 */
export function hatNamen(personen: readonly { name?: string | null }[]): boolean {
  return personen.every((p) => p.name != null);
}

/** Steht statt der Namen, wo die Freigabe Personal fehlt. */
export const NAMEN_GESPERRT = 'keine Freigabe';

/** Die Einträge mit Namen; ohne Freigabe Personal keiner. */
export function mitNamen<T extends { name?: string | null }>(
  personen: readonly T[],
): (T & { name: string })[] {
  return personen.filter((p): p is T & { name: string } => p.name != null);
}

/**
 * Listenmodell der Kräfteübersicht (LLH-2241, design.md D4, D5): Zeilen, Fahrzeug-Chips und
 * Sichten über die Rasterzeilen. Rein; die Seite reicht Quellen und Uhr herein.
 */

/** Kurzform eines Funkrufnamens für Chips und Hinweise: das letzte Wort („83-1“). */
export function funkrufKurz(name: string): string {
  const teile = name.trim().split(/\s+/);
  return teile[teile.length - 1] ?? name;
}

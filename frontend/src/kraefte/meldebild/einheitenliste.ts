import type { RasterZeile } from '../meldebildRaster';

/**
 * Kleine Lesarten der Einheiten über die Rasterzeilen (früher Listenmodell der Kräfteübersicht,
 * LLH-2241; Liste und Sichten entfielen mit der Tafel, LLH-2540). Rein.
 */

/** Kurzform eines Funkrufnamens für Karten und Hinweise: das letzte Wort („83-1“). */
export function funkrufKurz(name: string): string {
  const teile = name.trim().split(/\s+/);
  return teile[teile.length - 1] || name;
}

function eigeneFahrzeuge(z: RasterZeile): RasterZeile[] {
  return (z.children ?? []).filter((k) => k.art === 'fahrzeug');
}

/** Frei: der Einheitenstatus ist „verfügbar“ oder eines ihrer EIGENEN Fahrzeuge ist es. */
export function istFrei(z: RasterZeile): boolean {
  const s = z.einheitStatus;
  if ((s?.status?.kategorie ?? s?.kategorie) === 'verfuegbar') return true;
  return eigeneFahrzeuge(z).some((f) => f.kategorie === 'verfuegbar');
}

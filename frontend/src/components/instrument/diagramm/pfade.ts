/**
 * SVG-Pfade des Diagramm-Baukastens (LLH-2359, ADR-0139). Rein; Festlegungen in `pfade.test.ts`.
 *
 *  - `linienPfad`: gerade Stücke zwischen Messpunkten (Pegel). Ein einzelner Punkt ist ein Pfad
 *    ohne Linie, die Marke zeigt ihn.
 *  - `stufenPfad`: zwischen zwei Meldungen gilt die ältere weiter, es wird NIE interpoliert; die
 *    Linie endet an der jüngsten Meldung (keine Fortschreibung bis jetzt).
 *  - `obenRundRechteck`: Säulenteil, nur oben rund; die Säule steht auf der Grundlinie.
 */

export interface Punkt {
  x: number;
  y: number;
}

/** Auf zwei Nachkommastellen; hält Pfade kurz und Tests lesbar. */
export const runde = (v: number) => Math.round(v * 100) / 100;

export function linienPfad(punkte: readonly Punkt[]): string {
  return punkte.map((p, i) => `${i === 0 ? 'M' : 'L'}${runde(p.x)} ${runde(p.y)}`).join(' ');
}

export function stufenPfad(punkte: readonly Punkt[]): string {
  return punkte
    .map((p, i) => (i === 0 ? `M ${runde(p.x)} ${runde(p.y)}` : `H ${runde(p.x)} V ${runde(p.y)}`))
    .join(' ');
}

/** Rechteck mit Radius `r` nur an den oberen Ecken (Radius höchstens halbe Breite/Höhe). */
export function obenRundRechteck(x: number, y: number, b: number, h: number, r: number): string {
  const k = Math.max(0, Math.min(r, b / 2, h));
  if (k === 0) return `M${runde(x)} ${runde(y)} H${runde(x + b)} V${runde(y + h)} H${runde(x)} Z`;
  return (
    `M${runde(x)} ${runde(y + h)} V${runde(y + k)} Q${runde(x)} ${runde(y)} ${runde(x + k)} ${runde(y)} ` +
    `H${runde(x + b - k)} Q${runde(x + b)} ${runde(y)} ${runde(x + b)} ${runde(y + k)} V${runde(y + h)} Z`
  );
}

/**
 * Ablesung des Diagramm-Baukastens (LLH-2359, ADR-0139): welcher Punkt, welches Band, welche
 * Zeile am Zeiger liegt, und wohin eine Taste führt. Rein; Festlegungen in `ablesung.test.ts`.
 *
 * Ein Diagramm ist EIN Tab-Stopp. Die Pfeiltasten wandern entlang seiner Achse: ←/→ über die
 * Zeit, ↑/↓ über Zeilen; Pos1/Ende springen an den Anfang bzw. das Ende, Esc beendet die
 * Ablesung. Aus dem Ruhezustand führt ← (bzw. ↑) zum Jüngsten bzw. Letzten, → (↓) zum Ersten.
 */

export type Ableserichtung = 'waagerecht' | 'senkrecht';

/** Index des Punkts mit dem kleinsten Abstand in x; bei Gleichstand der frühere. */
export function naechsterPunkt(xs: readonly number[], x: number): number | null {
  let beste: number | null = null;
  xs.forEach((px, i) => {
    if (beste == null || Math.abs(px - x) < Math.abs(xs[beste] - x)) beste = i;
  });
  return beste;
}

/** Band unter `x` bei `anzahl` gleich breiten Bändern über `breite`; außerhalb `null`. */
export function bandAn(x: number, breite: number, anzahl: number): number | null {
  if (anzahl <= 0 || breite <= 0 || x < 0 || x > breite) return null;
  return Math.min(anzahl - 1, Math.floor((x / breite) * anzahl));
}

/** Zeile unter `y` bei Zeilen der Höhe `zeilenHoehe` ab `oben`; außerhalb `null`. */
export function zeileAn(
  y: number,
  oben: number,
  zeilenHoehe: number,
  anzahl: number,
): number | null {
  if (zeilenHoehe <= 0) return null;
  const i = Math.floor((y - oben) / zeilenHoehe);
  return i >= 0 && i < anzahl ? i : null;
}

/**
 * Nächster Index nach `taste`. `undefined`: die Taste gehört nicht dem Diagramm (der Browser
 * behält sie, Tab und Bildlauf bleiben frei). `null`: Ablesung beenden.
 */
export function tastenSchritt(
  aktiv: number | null,
  anzahl: number,
  taste: string,
  richtung: Ableserichtung,
): number | null | undefined {
  const [zurueck, vor] =
    richtung === 'waagerecht' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  if (anzahl <= 0) return taste === 'Escape' ? null : undefined;
  const letzter = anzahl - 1;
  switch (taste) {
    case zurueck:
      return aktiv == null ? letzter : Math.max(0, aktiv - 1);
    case vor:
      return aktiv == null ? 0 : Math.min(letzter, aktiv + 1);
    case 'Home':
      return 0;
    case 'End':
      return letzter;
    case 'Escape':
      return aktiv == null ? undefined : null;
    default:
      return undefined;
  }
}

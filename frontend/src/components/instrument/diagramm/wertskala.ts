/**
 * Wertskala des Diagramm-Baukastens (LLH-2359, ADR-0139): welcher Wert auf welcher Höhe steht.
 * Rein, ohne React; jede Festlegung in `wertskala.test.ts`.
 *
 * Die Regeln sind Optionen, weil sie fachlich sind und je Diagramm anders:
 *  - `abNull`: Die Achse beginnt bei 0. Ein Anteil oder eine Menge wird nicht durch eine
 *    abgeschnittene Achse übertrieben (Stufenlinie, Säulen).
 *  - `mindestSpanne`: Kleinste dargestellte Spanne; 1 cm Schwankung darf nicht wie Hochwasser
 *    aussehen (Pegel). Die Werte stehen dann mittig.
 *  - `mindestOben`: Kleinster oberer Rand; drei Kontakte in einer Stunde sind keine Spitzenlast.
 *  - `luft`: Luft über (und ohne `abNull` unter) den Werten, als Anteil der Spanne.
 *  - `zusatz`: Werte, die im Bild liegen müssen, ohne zur Reihe zu gehören (Prognose, Plangröße,
 *    Kapazität).
 */

export interface WertskalaOptionen {
  abNull?: boolean;
  mindestSpanne?: number;
  mindestOben?: number;
  luft?: number;
  zusatz?: readonly (number | null | undefined)[];
}

export interface Wertskala {
  unten: number;
  oben: number;
  /** Höhe eines Werts im Feld `0 … hoehe` (y wächst nach unten). */
  y: (wert: number) => number;
}

/** Skala über `werte` in einem Feld der Höhe `hoehe`. Ohne Spanne fällt sie auf 0 … 1 zurück. */
export function wertskala(
  werte: readonly number[],
  hoehe: number,
  optionen: WertskalaOptionen = {},
): Wertskala {
  const { abNull = false, mindestSpanne = 0, mindestOben, luft = 0, zusatz = [] } = optionen;
  const alle = [...werte, ...zusatz].filter((v): v is number => v != null && Number.isFinite(v));
  let unten = abNull ? 0 : alle.length ? Math.min(...alle) : 0;
  let oben = alle.length ? Math.max(...alle, abNull ? 0 : -Infinity) : 0;
  if (mindestOben != null) oben = Math.max(oben, mindestOben);
  const spanne = oben - unten;
  if (!abNull && spanne < mindestSpanne) {
    const mitte = (oben + unten) / 2;
    unten = mitte - mindestSpanne / 2;
    oben = mitte + mindestSpanne / 2;
  } else if (abNull) {
    oben *= 1 + luft;
  } else {
    unten -= spanne * luft;
    oben += spanne * luft;
  }
  if (!(oben > unten)) oben = unten + 1;
  const y = (wert: number) => hoehe - ((wert - unten) / (oben - unten)) * hoehe;
  return { unten, oben, y };
}

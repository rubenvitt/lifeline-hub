/**
 * Kennwerte einer Pegelstation als Bezüge der Verlaufskurve (LLH-2461, Entwurf
 * `docs/superpowers/specs/2026-12-17-v6k0tasy-pegel-kennwerte-design.md`).
 *
 * PEGELONLINE führt je Station gewässerkundliche Hauptwerte; die App zeigt nur die drei Mittelwerte,
 * ausgeschrieben statt als Kürzel. Keiner ist eine Meldestufe (LFH-881), und kein Wort hier heißt so.
 */

/** Ein Kennwert mit dem Wort, das an der Kurve steht. */
export interface Bezug {
  wort: string;
  cm: number;
}

/** Die Felder der Verlaufsroute (`PegelVerlauf`), je weggelassen, wenn die Station sie nicht führt. */
export interface KennwertFelder {
  mnw_cm?: number | null;
  mw_cm?: number | null;
  mhw_cm?: number | null;
}

export const MITTLERES_NIEDRIGWASSER = 'Mittleres Niedrigwasser';
export const MITTELWASSER = 'Mittelwasser';
export const MITTLERES_HOCHWASSER = 'Mittleres Hochwasser';

/** Die geführten Kennwerte, aufsteigend nach Höhe. Rein. */
export function bezuegeAus(felder: KennwertFelder | null | undefined): Bezug[] {
  if (!felder) return [];
  const alle: [string, number | null | undefined][] = [
    [MITTLERES_NIEDRIGWASSER, felder.mnw_cm],
    [MITTELWASSER, felder.mw_cm],
    [MITTLERES_HOCHWASSER, felder.mhw_cm],
  ];
  return alle
    .filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]))
    .map(([wort, cm]) => ({ wort, cm }))
    .sort((a, b) => a.cm - b.cm);
}

/** Wo die Bezüge zur Skala `[unten, oben]` der Kurve liegen. */
export interface BezugsLage {
  /** In der Skala: als Linie im Bild. */
  imBild: Bezug[];
  /** Der nächste über der Skala, als Randvermerk oben; `null`, wenn keiner darüber liegt. */
  darueber: Bezug | null;
  /** Der nächste unter der Skala, als Randvermerk unten. */
  darunter: Bezug | null;
}

/**
 * Teilt die Bezüge nach der Skala auf. Die Bezüge ziehen die Skala nicht mit (Variante A des
 * Entwurfs): Sonst läge die Kurve meist über mehr als einen Meter gezeichnet und wäre flach. Je Rand
 * zählt nur der nächstgelegene. Rein.
 */
export function bezugsLage(bezuege: readonly Bezug[], unten: number, oben: number): BezugsLage {
  const aufsteigend = [...bezuege].sort((a, b) => a.cm - b.cm);
  return {
    imBild: aufsteigend.filter((b) => b.cm >= unten && b.cm <= oben),
    darueber: aufsteigend.find((b) => b.cm > oben) ?? null,
    darunter: [...aufsteigend].reverse().find((b) => b.cm < unten) ?? null,
  };
}

/**
 * Lagen der Beschriftungen in px von oben: jede eine Zeile über ihrer Linie, am oberen Rand darunter;
 * liegen zwei näher als eine Zeile, rückt die tiefere nach unten. Ergebnis in der Reihenfolge der
 * Eingabe. Rein.
 */
export function beschriftungsLagen(linienY: readonly number[], zeile = 12): number[] {
  const basis = linienY.map((y) => (y < zeile + 2 ? y + zeile : y - 3));
  const reihenfolge = basis.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const ergebnis = [...basis];
  let vorige = -Infinity;
  for (const { y, i } of reihenfolge) {
    const lage = Math.max(y, vorige + zeile);
    ergebnis[i] = lage;
    vorige = lage;
  }
  return ergebnis;
}

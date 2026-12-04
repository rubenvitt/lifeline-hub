import { DARSTELLUNG_NAME, type Schreibweise } from '../anzeige/schreibweise';
import type { Zeitdarstellung } from '../api/types';
import type { NebenwegVarianten } from './EinsatzSeite';

/** Die festen Schreibweisen in der Reihenfolge der Wahl (`SchreibweiseWahl`). */
const FESTE: readonly Zeitdarstellung[] = ['taktisch', 'datum_uhrzeit'];

/**
 * Schreibweise einer Ausgabe vom Server als Spielarten ihres Nebenwegs (LLH-2435): der Weg selbst
 * bleibt ein Klick in der Schreibweise des Einsatzes, der Winkel daneben bietet „Taktisch“ und
 * „Datum und Uhrzeit“. `weg` ist das Etikett des Wegs („Excel“, „CSV exportieren“).
 */
export function schreibweiseVarianten(
  weg: string,
  waehle: (wahl: Schreibweise) => void,
): NebenwegVarianten {
  return {
    name: `${weg}: Schreibweise`,
    eintraege: FESTE.map((d) => ({
      key: d,
      label: DARSTELLUNG_NAME[d],
      onWahl: () => waehle(d),
    })),
  };
}

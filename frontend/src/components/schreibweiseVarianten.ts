import { DARSTELLUNG_NAME, type Schreibweise } from '../anzeige/schreibweise';
import type { Zeitdarstellung } from '../api/types';
import type { NebenwegVarianten } from './EinsatzSeite';

/** Die festen Schreibweisen in der Reihenfolge der Wahl (`SchreibweiseWahl`). */
const FESTE: readonly Zeitdarstellung[] = ['taktisch', 'datum_uhrzeit'];

/**
 * Schreibweise einer Ausgabe vom Server als Spielarten ihres Nebenwegs (LLH-2435): der Weg selbst
 * bleibt ein Klick in der Schreibweise des Einsatzes, der Winkel daneben bietet „Taktisch“ und
 * „Datum und Uhrzeit“. `was` nennt die Ausgabe im Genitiv („der Excel-Mappe“, „des Drucks“); der
 * Name des Winkels („Schreibweise der Excel-Mappe“) beginnt bewusst nicht mit dem Etikett des
 * Knopfs, damit beide Teile des geteilten Knopfs eigene Namen tragen.
 */
export function schreibweiseVarianten(
  was: string,
  waehle: (wahl: Schreibweise) => void,
): NebenwegVarianten {
  return {
    name: `Schreibweise ${was}`,
    eintraege: FESTE.map((d) => ({
      key: d,
      label: DARSTELLUNG_NAME[d],
      onWahl: () => waehle(d),
    })),
  };
}

import type { EinsatzAnzeige } from '../../api/types';
import { isUebung } from '../../einsatz/einsatzart';

/** Wer den Einsatz führt, wenn er hier nur als Kopie eines anderen Hubs liegt; sonst `null`. */
export function kopieVon(einsatz: EinsatzAnzeige | undefined): string | null {
  const fuehrung = einsatz?.fuehrung;
  if (fuehrung && !fuehrung.fuehrend) return fuehrung.bei;
  return einsatz?.spiegel?.gegenstelle ?? null;
}

/** Der Name ohne vorangestelltes „Übung“: Das Wort steht als Marke daneben. */
export const nameNebenMarke = (einsatz: EinsatzAnzeige): string =>
  (isUebung(einsatz) && einsatz.bezeichnung.replace(/^übung(?![\p{L}\d])[\s:,./|–—-]*/iu, '')) ||
  einsatz.bezeichnung;

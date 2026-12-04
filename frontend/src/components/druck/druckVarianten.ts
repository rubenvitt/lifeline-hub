import type { Zeitdarstellung } from '../../api/types';
import {
  DARSTELLUNG_NAME,
  einsatzSchreibweiseLabel,
  type Schreibweise,
} from '../../anzeige/schreibweise';
import type { NebenwegVariante } from '../EinsatzSeite';

/** Zugänglicher Name des Pfeils am „Drucken / als PDF“. */
export const DRUCK_VARIANTEN_NAME = 'Schreibweise des Drucks wählen';

/**
 * Die Schreibweisen eines Drucks an Ort und Stelle (LLH-2435) als Abwandlungen des Druckknopfs:
 * zuerst die des Einsatzes (die Vorgabe, ein Klick wie bisher), dann Taktisch und Datum und Uhrzeit.
 */
export function druckVarianten(
  einsatz: Zeitdarstellung | null | undefined,
  drucken: (wahl: Schreibweise) => void,
): NebenwegVariante[] {
  return [
    {
      key: 'einsatz',
      label: einsatzSchreibweiseLabel(einsatz),
      vorgabe: true,
      onWahl: () => drucken('einsatz'),
    },
    { key: 'taktisch', label: DARSTELLUNG_NAME.taktisch, onWahl: () => drucken('taktisch') },
    {
      key: 'datum_uhrzeit',
      label: DARSTELLUNG_NAME.datum_uhrzeit,
      onWahl: () => drucken('datum_uhrzeit'),
    },
  ];
}

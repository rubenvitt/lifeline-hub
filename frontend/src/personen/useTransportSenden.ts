import { useQueryClient } from '@tanstack/react-query';
import {
  ladePerson,
  type TransportEingabe,
  type TransportErwartetEingabe,
} from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import type { PersonDetail } from '../api/types';
import { OFFEN_LASSEN } from '../components/InlineAngabe';
import { useFeldKonflikt } from '../components/useFeldKonflikt';
import {
  aufFrischenStand,
  strittigeAngaben,
  strittigText,
  transportErwartet,
} from './transportAbgleich';

/** Abgelehnt, damit das Formular mit der Eingabe offen bleibt (Escape an der Rückfrage). */
export class TransportOffenGelassen extends Error {
  constructor() {
    super('Transport offen gelassen');
  }
}

/**
 * Sendet einen Transportstand mit dem Stand beim Öffnen (LLH-2744) über den Ablauf
 * „Zwischenzeitlich geändert“ (`useFeldKonflikt`): ein 409 lädt die Person frisch; streiten zwei
 * um dieselbe Angabe, nennt die Rückfrage deren neuen Wert. „Meine Änderung übernehmen“ setzt den
 * Stand auf den frischen auf ({@link aufFrischenStand}) und sendet erneut, „Verwerfen und neu
 * laden“ endet ohne Senden, Escape lehnt mit {@link TransportOffenGelassen} ab (die Eingabe bleibt).
 * Ohne Streit um eine Angabe (etwa storniert) bleibt der 409 der Fehler.
 */
export function useTransportSenden<T>(
  einsatzId: number,
  personId: number,
  senden: (eingabe: TransportEingabe) => Promise<T>,
) {
  const qc = useQueryClient();
  const konflikt = useFeldKonflikt();
  return async (
    eingabe: TransportEingabe & { erwartet: TransportErwartetEingabe },
  ): Promise<T | undefined> => {
    let frisch: TransportErwartetEingabe | undefined;
    let ergebnis: T | undefined;
    const ausgang = await konflikt<TransportErwartetEingabe, PersonDetail>({
      etikett: 'Transport',
      erwartet: eingabe.erwartet,
      speichern: async (erwartet) => {
        ergebnis = await senden(
          erwartet === undefined && frisch
            ? aufFrischenStand(eingabe, eingabe.erwartet, frisch)
            : eingabe,
        );
      },
      ladeFrisch: async () => {
        const person = await qc.fetchQuery({
          queryKey: einsatzKeys.person(einsatzId, personId),
          queryFn: () => ladePerson(einsatzId, personId),
          staleTime: 0,
        });
        void qc.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
        return person;
      },
      aktuell: (person) => {
        frisch = transportErwartet(person);
        return {
          wert: frisch,
          anzeige: strittigText(strittigeAngaben(eingabe, eingabe.erwartet, frisch)),
        };
      },
      // Kein Feldkonflikt, solange um keine Angabe gestritten wird.
      gleich: (wert, erwartet) => strittigeAngaben(eingabe, erwartet, wert).length === 0,
      leer: () => false,
      text: () => '',
    });
    if (ausgang === OFFEN_LASSEN) throw new TransportOffenGelassen();
    return ergebnis;
  };
}

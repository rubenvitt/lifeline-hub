import type { EinsatzAnzeige, Meldung } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import {
  darfImEinsatzErfassen,
  darfImEinsatzSchreiben,
  nurErfassen,
} from '../../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR } from '../../offline/verbindung';

/** Steht an der Taste „Empfang bestätigen“ in der Zeile. */
export const UEBER_FUNK = 'ohne Netz über Funk bestätigen';

/** Der Satz, der statt der Schritte dasteht, wenn an der Meldung keiner geht; sonst `null`. */
export function getSperre(
  einsatz: EinsatzAnzeige,
  isOhneNetz: boolean,
  m: Pick<Meldung, 'bestaetigung_pflicht' | 'ist_bestaetigt'>,
): string | null {
  if (!darfImEinsatzSchreiben(einsatz, 'meldungen')) {
    if (darfImEinsatzErfassen(einsatz, 'meldungen') && nurErfassen(einsatz, 'meldungen'))
      return 'Meldungen erfassen und eigene berichtigen geht, bearbeiten nicht.';
    return `Nur lesen, ${einsatzRechteGrund(einsatz, 'meldungen')}.`;
  }
  if (!isOhneNetz) return null;
  return m.bestaetigung_pflicht && !m.ist_bestaetigt
    ? 'Ohne Netz nicht möglich. Empfang bitte über Funk bestätigen.'
    : `${OHNE_VERBINDUNG_NICHT_AENDERBAR}.`;
}

import { useMutation } from '@tanstack/react-query';
import type { Schreibweise } from '../anzeige/schreibweise';
import { exportDateiname, speichereDatei, type ExportInhalt } from './dateiSpeichern';

/**
 * CSV-Export einer Einsatzliste (LFH-728): laden, unter einem Dateinamen speichern, Fehler halten.
 *
 * Der Fehler kommt NICHT in den Toast, sondern an die Seite (`fehler` in den `hinweis`-Slot,
 * `SpeicherFehler`, LFH-345) und verschwindet beim nächsten Versuch von selbst. Er gilt nur dem
 * Einsatz, für den er entstand: nach einem Einsatzwechsel auf derselben Seite steht er nicht über
 * der fremden Liste.
 *
 * `networkMode: 'always'`: mit TanStacks Vorgabe pausierte der Export ohne Netz — der Knopf
 * drehte ohne Meldung, und nach der Rückkehr der Verbindung liefe er ungefragt nach (beim
 * Personen-Export samt Audit-Eintrag), womöglich Minuten später und auf einer anderen Seite. So
 * scheitert er sofort mit `NetzFehler` und meldet sich an der Seite.
 *
 * Ein Export mit Zeiten nimmt eine Schreibweise (LLH-2435): `exportieren()` die des Einsatzes,
 * `exportieren('taktisch')` eine feste; `laden` reicht sie an den Server weiter.
 */
export function useCsvExport(
  einsatzId: number,
  inhalt: ExportInhalt,
  laden: (einsatzId: number, schreibweise: Schreibweise) => Promise<Blob>,
) {
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async ({ id, schreibweise }: { id: number; schreibweise: Schreibweise }) => {
      const datei = await laden(id, schreibweise);
      speichereDatei(datei, exportDateiname(inhalt, id));
    },
  });
  const fuerDiesen = mutation.variables?.id === einsatzId;
  return {
    exportieren: (schreibweise: Schreibweise = 'einsatz') =>
      mutation.mutate({ id: einsatzId, schreibweise }),
    laeuft: fuerDiesen && mutation.isPending,
    fehler: fuerDiesen ? mutation.error : null,
  };
}

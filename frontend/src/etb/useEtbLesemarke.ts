import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ladeEtbLesemarke, listeEtb, setzeEtbLesemarke } from '../api/etb';
import { einsatzKeys } from '../api/queryKeys';

/** Bis wohin die Person gelesen hat. Linie, Banner und Zeilen fragen dieselbe Abfrage. */
export function useEtbLesemarke(einsatzId: number, ohneSystem = false) {
  return useQuery({
    queryKey: einsatzKeys.etbLesemarke(einsatzId, ohneSystem),
    queryFn: () => ladeEtbLesemarke(einsatzId, ohneSystem),
  });
}

/** Setzt die Marke auf `bisLfdNr`: den Höchststand der gezeigten Marke, nie „alles bis jetzt“. */
export function useEtbLesemarkeSetzen(einsatzId: number, ohneSystem: boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (bisLfdNr: number) => setzeEtbLesemarke(einsatzId, bisLfdNr, ohneSystem),
    /*
     * Ein Abruf, der VOR dem Markieren losging, läse die alte Marke und käme nach der Antwort an
     * — `setQueryData` bricht ihn nicht ab, er überschriebe den neuen Stand. Deshalb erst
     * abbrechen und nach dem Setzen frisch lesen: sonst fehlte der Eintrag, dessen Ereignis den
     * abgebrochenen Abruf ausgelöst hatte, bis zum nächsten Ereignis.
     */
    onMutate: () => qc.cancelQueries({ queryKey: einsatzKeys.etbLesemarke(einsatzId) }),
    onSuccess: (neu) => qc.setQueryData(einsatzKeys.etbLesemarke(einsatzId, ohneSystem), neu),
    onSettled: () => qc.invalidateQueries({ queryKey: einsatzKeys.etbLesemarke(einsatzId) }),
  });
}

/**
 * Der Eintrag, an dem die Marke steht. Der Sprung braucht seine Kennung, die Marke kennt nur die
 * Nummer: ein Abruf der einen Seite direkt darunter, ohne Filter — unter dem Filter, der die Linie
 * verdrängt hat, stünde er meist nicht. Scheitert der Abruf, gibt es kein Ziel.
 */
export async function findMarkeEintrag(einsatzId: number, nr: number): Promise<number | null> {
  try {
    const [ziel] = await listeEtb(einsatzId, { before_lfd_nr: nr + 1, limit: 1 });
    return ziel?.id ?? null;
  } catch {
    return null;
  }
}

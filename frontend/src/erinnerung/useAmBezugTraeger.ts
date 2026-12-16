import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { ladeModulFreigaben } from '../api/einsaetze';
import { listeOffeneMeldungen } from '../api/meldungen';
import { listeOffeneAuftraege } from '../api/auftraege';
import { einsatzKeys } from '../api/queryKeys';
import { freigabeVon } from '../einsatz/modulRegistry';
import { bezugTraeger, type BezugModul } from './amBezug';

// Ohne Stand und ohne Aussicht darauf: gescheitert, oder ohne Netz angehalten (`paused`).
type BezugAbruf = Pick<UseQueryResult<unknown>, 'data' | 'isError' | 'isPending' | 'fetchStatus'>;
const hasNoStand = (q: BezugAbruf) =>
  q.data === undefined && (q.isError || (q.isPending && q.fetchStatus === 'paused'));

/**
 * Wer trägt eine automatische Frist (LLH-1908, {@link bezugTraeger})? Lädt dafür die Freigaben und
 * die offenen Meldungen und Aufträge, mit den Schlüsseln der Modulseiten (ein Abruf, ein Cache),
 * und nur, solange `aktiv`. Solange Freigaben oder eine Bezugsliste laden, gilt die Frist als
 * getragen (sonst blitzte sie auf; `laedt` sagt es); scheitert ein Abruf, trägt das Modul nichts:
 * eine fällige Frist zu viel ist besser als eine verschwiegene. Geteilt von der Seite Erinnerungen
 * (`?nur=faellig`) und dem Block in den Eingängen (LLH-2312).
 */
export function useAmBezugTraeger(
  einsatzId: number,
  aktiv: boolean,
): { traegt: (modul: BezugModul, bezugId: number) => boolean; laedt: boolean } {
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
    enabled: aktiv,
  });
  const meldungenFrei = freigabeVon('meldungen', freigabenQuery.data);
  const auftraegeFrei = freigabeVon('auftraege', freigabenQuery.data);
  const bezugMeldungenQuery = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
    queryFn: () => listeOffeneMeldungen(einsatzId),
    enabled: aktiv && meldungenFrei === true,
  });
  const bezugAuftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle'),
    queryFn: () => listeOffeneAuftraege(einsatzId),
    enabled: aktiv && auftraegeFrei === true,
  });
  const bezugListe = <T extends { id: number }>(
    frei: boolean | undefined,
    q: BezugAbruf & { data: T[] | undefined },
  ) => {
    if (hasNoStand(freigabenQuery)) return null;
    if (frei === undefined) return undefined;
    if (!frei || hasNoStand(q)) return null;
    return q.data;
  };
  const traegt = bezugTraeger({
    meldungen: bezugListe(meldungenFrei, bezugMeldungenQuery),
    auftraege: bezugListe(auftraegeFrei, bezugAuftraegeQuery),
    abloesung: freigabeVon('abloesung', freigabenQuery.data) ?? !hasNoStand(freigabenQuery),
  });
  const laedt =
    (freigabenQuery.isPending && !hasNoStand(freigabenQuery)) ||
    (meldungenFrei === true && bezugMeldungenQuery.isPending && !hasNoStand(bezugMeldungenQuery)) ||
    (auftraegeFrei === true && bezugAuftraegeQuery.isPending && !hasNoStand(bezugAuftraegeQuery));
  return { traegt, laedt };
}

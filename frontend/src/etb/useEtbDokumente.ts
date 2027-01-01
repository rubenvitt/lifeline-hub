import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listeDokumente } from '../api/dokumente';
import { einsatzKeys } from '../api/queryKeys';
import { dokumenteJeEintrag } from './zeitachseModell';

/**
 * Dokumente der Ablage mit ETB-Bezug (LFH-743): EINE Sammelabfrage über die Dokumentenliste, nach
 * Eintrag zugeordnet. Das Modulrecht `dokumente` (`isFrei`) bleibt maßgeblich — ohne Freigabe (auch
 * solange sie lädt oder scheitert) geht keine Anfrage und es erscheint kein Verweis. Live über das
 * Ereignis `dokument` (derselbe Key wie die Dokumentenseite).
 */
export function useEtbDokumente(einsatzId: number, isFrei: boolean) {
  const query = useQuery({
    queryKey: einsatzKeys.dokumente(einsatzId),
    queryFn: () => listeDokumente(einsatzId),
    enabled: isFrei,
  });
  // `enabled: false` hält nur den Abruf an: ein Stand von vor dem Rechteentzug bleibt im Cache.
  const liste = isFrei ? query.data : undefined;
  return useMemo(() => (liste ? dokumenteJeEintrag(liste) : undefined), [liste]);
}

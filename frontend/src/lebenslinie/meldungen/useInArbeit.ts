import { setzeMeldungStatus } from '../../api/meldungen';
import type { Meldung } from '../../api/types';
import { meldungenPfad } from '../../routing/deeplinks';
import { useAblehnungen } from '../bausteine';
import { ohneInArbeitText } from './useMeldungSchritte';
import { useMeldungSpeicher } from './useMeldungSpeicher';

/**
 * Wer aus einer Meldung einen Auftrag erteilt, hat sie bearbeitet. Der Status geht nur vorwärts: Ist sie
 * schon in Bearbeitung oder erledigt, bleibt er. Lehnt nie ab, denn der Auftrag steht, und wer hier eine
 * Ablehnung sähe, erteilte einen zweiten. Was fehlt, steht im Rahmen, bis es jemand liest: Eine Quittung
 * ginge von selbst und liegt am Handy hinter der Akte.
 */
export function useInArbeit(einsatzId: number): (danach: Meldung) => Promise<void> {
  const { show, thenReload } = useMeldungSpeicher(einsatzId);
  const { melde } = useAblehnungen();
  return async (danach) => {
    show(danach);
    if (danach.status === 'in_bearbeitung' || danach.status === 'erledigt') return;
    const { id, lfd_nr } = danach;
    try {
      await thenReload(async () =>
        show(await setzeMeldungStatus(einsatzId, id, 'in_bearbeitung')),
      )();
    } catch (e) {
      melde({
        text: ohneInArbeitText(`Auftrag aus Nr. ${lfd_nr} erteilt`, e),
        ziel: meldungenPfad(einsatzId, { meldung: id }),
        vorgang: 'auftrag',
      });
    }
  };
}

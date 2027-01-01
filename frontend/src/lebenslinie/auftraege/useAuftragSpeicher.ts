import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Auftrag } from '../../api/types';
import { ersetzeAuftraege } from '../../auftraege/auftragCache';
import { buildThenReload } from '../liste/buildThenReload';
import { isVollziehbar } from './regeln';

/** Was jeder Schritt an einem Auftrag mit der Antwort des Servers tut. */
export function useAuftragSpeicher(einsatzId: number) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const showInListe = (neu: Auftrag, phase: 'offen' | 'vollzogen', isDrin: boolean) =>
      replaceDaten<Auftrag[]>(
        queryClient,
        einsatzKeys.auftraegePhase(einsatzId, phase, 'alle', 'alle', ''),
        (alt) => {
          if (!isDrin) return alt.filter((a) => a.id !== neu.id);
          return alt.some((a) => a.id === neu.id) ? alt : [...alt, neu];
        },
      );
    /** Zeigt ihn sofort: in jeder Liste, die ihn kennt, in der richtigen und einzeln. */
    const show = (neu: Auftrag): Auftrag => {
      const queryKey = einsatzKeys.auftraege(einsatzId);
      for (const query of queryClient.getQueryCache().findAll({ queryKey }))
        replaceDaten<unknown>(queryClient, query.queryKey, (alt) =>
          ersetzeAuftraege(alt, (a) => (a.id === neu.id ? neu : a)),
        );
      showInListe(neu, 'offen', isVollziehbar(neu));
      showInListe(neu, 'vollzogen', neu.bearbeitungsstatus === 'vollzogen');
      // Verlässt er die Listen, steht in der offenen Akte sonst bis zum nächsten Abruf der alte Stand. Die
      // Antwort ist sein ganzer Stand von jetzt, darf also als geladen gelten.
      queryClient.setQueryData(einsatzKeys.auftragEinzeln(einsatzId, neu.id), neu);
      return neu;
    };
    const thenReload = buildThenReload(queryClient, [
      einsatzKeys.auftraege(einsatzId),
      einsatzKeys.meldungen(einsatzId),
      einsatzKeys.uebernahmen(einsatzId),
      einsatzKeys.erinnerungen(einsatzId),
      einsatzKeys.etb(einsatzId),
      einsatzKeys.modulZaehler(einsatzId),
      einsatzKeys.alarme(einsatzId),
    ]);
    return { show, thenReload };
  }, [einsatzId, queryClient]);
}

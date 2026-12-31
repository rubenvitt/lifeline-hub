import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { BefehlAnzeige, BefehlKopf } from '../../api/types';
import { buildThenReload } from '../liste/buildThenReload';

/** Was jeder Schritt an einem Befehl mit der Antwort des Servers tut. */
export function useBefehlSpeicher(einsatzId: number) {
  const queryClient = useQueryClient();
  return useMemo(() => {
    /** Zeigt ihn sofort, in der Liste ohne den Text: Die hält nur Köpfe. */
    const show = (neu: BefehlAnzeige): BefehlAnzeige => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { abschnitte: _text, ...kopf } = neu;
      replaceDaten<BefehlKopf[]>(queryClient, einsatzKeys.befehle(einsatzId), (alt) =>
        alt.some((b) => b.id === neu.id)
          ? alt.map((b) => (b.id === neu.id ? kopf : b))
          : [...alt, kopf],
      );
      // Die Antwort ist sein ganzer Stand von jetzt, darf also als geladen gelten.
      queryClient.setQueryData(einsatzKeys.befehl(einsatzId, neu.id), neu);
      return neu;
    };
    const thenReload = buildThenReload(queryClient, [
      einsatzKeys.befehle(einsatzId),
      [einsatzKeys.befehl(einsatzId, 0)[0], einsatzId],
      einsatzKeys.etb(einsatzId),
      einsatzKeys.modulZaehler(einsatzId),
    ]);
    return { show, thenReload };
  }, [einsatzId, queryClient]);
}

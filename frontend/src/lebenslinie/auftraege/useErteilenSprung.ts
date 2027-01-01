import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { einsatzKeys } from '../../api/queryKeys';
import { auftraegePfad } from '../../routing/deeplinks';
import { platzStandVonAussen, useBestellterWechsel } from '../../routing/platzAdresse';
import { toErteilen, type Herkunft } from './neuerAuftragKern';

/**
 * „Auftrag erteilen“ auf einer anderen Seite: der Sprung ins Formular „Neuer Auftrag“. „Schließen“ führt
 * von dort zurück, auch aus dem erteilten Auftrag. Bis die Auftragsseite steht, bleibt diese im Bild: Der
 * zweite Tipp eines Doppeltipps ginge sonst noch einen Schritt weiter, und „zurück“ stünde im Formular.
 */
export function useErteilenSprung(einsatzId: number): (herkunft: Herkunft) => void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const wechsel = useBestellterWechsel();
  return useCallback(
    (herkunft) => {
      if (wechsel.isBestellt()) return;
      const { art, aus } = herkunft;
      const key = art === 'meldung' ? einsatzKeys.meldungEinzeln : einsatzKeys.etbEinzeln;
      // Das Formular steht gleich da, mit dem, was die Person eben las. Der Stand gilt als alt und lädt neu.
      queryClient.setQueryData(key(einsatzId, aus.id), aus, { updatedAt: 0 });
      void navigate(auftraegePfad(einsatzId, { erteilen: toErteilen(herkunft) }), {
        state: platzStandVonAussen(auftraegePfad(einsatzId)),
      });
    },
    [einsatzId, navigate, queryClient, wechsel],
  );
}

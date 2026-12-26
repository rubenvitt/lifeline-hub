import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { nimmEinheitEntlassungZurueck } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { TafelRueckkehr } from '../../kraefte/tafel/EinheitEntlassen';
import { useQuittung } from '../bausteine';

/** Wer auf der alten Seite eine Einheit entlässt, kommt mit ihr im `state` hierher zurück. */
export function useEntlassenQuittung(einsatzId: number) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const melde = useQuittung();
  const entlassen = (location.state as TafelRueckkehr | null)?.einheitEntlassen;
  const erledigt = useRef<string | null>(null);
  useEffect(() => {
    if (!entlassen || erledigt.current === location.key) return;
    erledigt.current = location.key;
    const { eid, name } = entlassen;
    const reload = () =>
      Promise.all(
        [
          einsatzKeys.einheiten(einsatzId),
          einsatzKeys.personal(einsatzId),
          einsatzKeys.fahrzeuge(einsatzId),
          einsatzKeys.material(einsatzId),
          einsatzKeys.etb(einsatzId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    void reload();
    melde({
      text: `${name} entlassen`,
      zuruecknehmen: async () => {
        const { ausgelassen } = await nimmEinheitEntlassungZurueck(einsatzId, eid);
        if (ausgelassen.length > 0)
          melde({
            text: `${name} wieder im Einsatz, ohne ${ausgelassen
              .map((a) => `${a.bezeichnung} (${a.grund})`)
              .join(', ')}`,
          });
        void reload();
      },
    });
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [entlassen, location, navigate, queryClient, melde, einsatzId]);
}

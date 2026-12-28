import { useQueryClient } from '@tanstack/react-query';
import { listeEinheiten, uebernehmeEinheit, weiseEinheitAb } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Einheit } from '../../api/types';
import { useQuittung } from '../bausteine';
import { readFrisch } from './readFrisch';
import { useReload } from './useReload';
import { einheitWeg, type Rueckwege } from './useRueckwege';

/** Eine unangemeldet eingetroffene Einheit übernehmen oder abweisen. */
export function useUebernahme(einsatzId: number, einheitId: number, name: string, wege: Rueckwege) {
  const queryClient = useQueryClient();
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const queryKey = einsatzKeys.einheiten(einsatzId);

  /** Hat ein anderer sie gerade übernommen, ist geschehen, was die Person wollte. */
  const isSchonUebernommen = async (e: unknown) => {
    const alle = { queryKey, queryFn: () => listeEinheiten(einsatzId) };
    const frisch = await readFrisch(queryClient, alle, e);
    const einheit = frisch.find((e) => e.id === einheitId);
    return einheit !== undefined && einheit.nicht_uebernommen_seit == null;
  };

  return {
    /** Sie bleibt, wo sie steht; wohin sie gehört, sagt danach „Verschieben“. */
    uebernehmen: async () => {
      try {
        const neu = await uebernehmeEinheit(einsatzId, einheitId, {});
        replaceDaten<Einheit[]>(queryClient, queryKey, (alt) =>
          alt.map((e) => (e.id === einheitId ? neu : e)),
        );
        wege.end(einheitWeg(einheitId), `${name} übernommen`);
      } catch (e) {
        if (!(await isSchonUebernommen(e))) throw e;
        melde({ text: `${name} war schon übernommen` });
      }
      void reload();
    },
    abweisen: async () => {
      await weiseEinheitAb(einsatzId, einheitId);
      wege.end(einheitWeg(einheitId), `${name} abgewiesen`);
      void reload();
    },
  };
}

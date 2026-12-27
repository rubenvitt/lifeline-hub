import { useQueryClient } from '@tanstack/react-query';
import { listeEinheiten, uebernehmeEinheit, weiseEinheitAb } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit } from '../../api/types';
import { useQuittung } from '../bausteine';
import { useReload } from './useReload';

/** Eine unangemeldet eingetroffene Einheit übernehmen oder abweisen. */
export function useUebernahme(einsatzId: number, einheitId: number, name: string) {
  const queryClient = useQueryClient();
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const queryKey = einsatzKeys.einheiten(einsatzId);

  /** Hat ein anderer sie gerade übernommen, ist geschehen, was die Person wollte. */
  const isSchonUebernommen = async () => {
    const frisch = await queryClient.fetchQuery({
      queryKey,
      queryFn: () => listeEinheiten(einsatzId),
      staleTime: 0,
    });
    const einheit = frisch.find((e) => e.id === einheitId);
    return einheit !== undefined && einheit.nicht_uebernommen_seit == null;
  };

  return {
    /** Sie bleibt, wo sie steht; wohin sie gehört, sagt danach „Verschieben“. */
    uebernehmen: async () => {
      try {
        const neu = await uebernehmeEinheit(einsatzId, einheitId, {});
        queryClient.setQueryData<Einheit[]>(queryKey, (alt) =>
          alt?.map((e) => (e.id === einheitId ? neu : e)),
        );
        melde({ text: `${name} übernommen` });
      } catch (e) {
        if (!(await isSchonUebernommen().catch(() => false))) throw e;
        melde({ text: `${name} war schon übernommen` });
      }
      void reload();
    },
    abweisen: async () => {
      await weiseEinheitAb(einsatzId, einheitId);
      melde({ text: `${name} abgewiesen` });
      void reload();
    },
  };
}

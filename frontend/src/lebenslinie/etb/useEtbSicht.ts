import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { listeEtb, type EtbFilterWerte, type EtbOrdnung } from '../../api/etb';
import type { EtbEintragAnzeige } from '../../api/types';
import type { EtbListe } from '../../etb/useEtbListe';
import { istGefiltert } from '../../etb/zeitachseModell';
import { etbFilterPfad } from '../../routing/deeplinks';
import { registerEtbSicht } from '../rahmen/etbSicht';

const isVor = (a: EtbEintragAnzeige, b: EtbEintragAnzeige) =>
  a.ereigniszeit === b.ereigniszeit ? a.id < b.id : a.ereigniszeit < b.ereigniszeit;

/**
 * Sagt „Eintragen“ und dem erneuten Senden, ob ein neuer Eintrag hier zu sehen ist. Ob er zum Filter
 * passt, entscheidet allein der Server. Passt er und liegt das Ende des Buchs nicht im Fenster, holt die
 * Seite es; sonst bleibt sie, wo sie ist.
 *
 * Gefragt wird nach dem eben gewählten Filter, nicht nach dem gezeichneten: Der Router zeichnet eine
 * neue Adresse nachrangig, und auf einem langsamen Gerät ist die Antwort auf „Eintragen“ früher da.
 */
export function useEtbSicht(
  einsatzId: number,
  getFilter: () => EtbFilterWerte,
  ordnung: EtbOrdnung,
  liste: EtbListe,
): void {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const jetzt = useRef({ ordnung, liste });
  useLayoutEffect(() => {
    jetzt.current = { ordnung, liste };
  });
  useEffect(() => {
    const ausser = (id: number, wo: string) => ({
      wo,
      show: () => navigate(etbFilterPfad(einsatzId, getFilter(), { eintrag: id })),
    });

    /** Der Eintrag passt zum Filter. */
    const findeImFenster = (e: EtbEintragAnzeige) => {
      const { ordnung, liste } = jetzt.current;
      const { eintraege, query, schluessel, zumKopf } = liste;
      const juengster = eintraege[0];
      const aeltester = eintraege[eintraege.length - 1];
      if (!juengster) return null;
      // Nach Nummer ist er der letzte im Buch.
      if (ordnung === 'nr') {
        if (query.hasPreviousPage) void zumKopf();
        return null;
      }
      if (query.hasNextPage && isVor(e, aeltester))
        return Promise.resolve(ausser(e.id, 'weiter oben'));
      if (!query.hasPreviousPage || isVor(e, juengster)) return null;
      return zumKopf().then((isDa) => {
        const seiten = qc.getQueryData<InfiniteData<EtbEintragAnzeige[]>>(schluessel)?.pages;
        return !isDa || seiten?.some((s) => s.some((x) => x.id === e.id))
          ? null
          : ausser(e.id, 'weiter oben');
      });
    };

    return registerEtbSicht(einsatzId, (e) => {
      const filter = getFilter();
      if (!istGefiltert(filter)) return findeImFenster(e);
      return listeEtb(einsatzId, { ...filter, limit: 1, before_lfd_nr: e.lfd_nr + 1 }).then(
        ([letzter]) =>
          letzter?.id === e.id ? findeImFenster(e) : ausser(e.id, 'außerhalb des Filters'),
      );
    });
  }, [einsatzId, getFilter, navigate, qc]);
}

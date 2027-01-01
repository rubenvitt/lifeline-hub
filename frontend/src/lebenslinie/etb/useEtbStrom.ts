import { useMemo } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import type { EtbFilterWerte, EtbOrdnung } from '../../api/etb';
import { useAuth } from '../../auth/AuthContext';
import { useAntraegeAusCache } from '../../einsatz/spiegel/useSpiegelAntraege';
import { berichtigungsindex } from '../../etb/zeitachseModell';
import type { EtbDokument } from '../../etb/EtbDokumente';
import { etbAntraegeAlsAusstehend } from '../../etb/etbZeile';
import type { EtbListe } from '../../etb/useEtbListe';
import { useUnterwegs } from '../../etb/entwuerfe/unterwegs';
import { useEtbErfassung } from '../../offline/useEtbErfassung';
import { buildPosten, buildVorgemerkt } from './etbPosten';

interface StromProps {
  einsatzId: number;
  filter: EtbFilterWerte;
  ordnung: EtbOrdnung;
  konventionen: AnzeigeKonventionen;
  liste: EtbListe;
  dokumente: ReadonlyMap<number, readonly EtbDokument[]> | undefined;
  /** Nummer der Lesemarke, wo ihre Linie im Strom steht. */
  marke: number | null;
  einzeln: ReadonlySet<number>;
}

/** Was im Strom steht: das Gesendete, das Vorgemerkte und was davon von diesem Gerät kommt. */
export function useEtbStrom({
  einsatzId,
  filter,
  ordnung,
  konventionen,
  liste: { eintraege },
  dokumente,
  marke,
  einzeln,
}: StromProps) {
  const benutzerId = useAuth().benutzer?.id;
  const { ausstehend, abgelehnt, eigeneClientIds, erfassen, abgelehntVerwerfen } = useEtbErfassung(
    einsatzId,
    benutzerId,
  );
  const unterwegs = useUnterwegs();
  const antraege = useAntraegeAusCache(einsatzId);

  const ohneBuendel = filter.typ === 'system' || !!filter.q;
  const posten = useMemo(
    () =>
      buildPosten(eintraege, {
        ordnung,
        konventionen,
        ohneBuendel,
        brichtNach: marke,
        einzeln,
        hatDokument: (id) => (dokumente?.get(id)?.length ?? 0) > 0,
      }),
    [eintraege, ordnung, konventionen, ohneBuendel, marke, einzeln, dokumente],
  );
  // Am Spiegel beantragte Einträge stehen wie vorgemerkte da: Beide haben noch keine Nummer.
  const vorgemerkt = useMemo(
    () =>
      buildVorgemerkt(eintraege, {
        ausstehend: [...ausstehend, ...etbAntraegeAlsAusstehend(antraege, benutzerId, einsatzId)],
        abgelehnt,
      }),
    [eintraege, ausstehend, antraege, abgelehnt, benutzerId, einsatzId],
  );
  const { grundeintrag } = useMemo(() => berichtigungsindex(eintraege), [eintraege]);
  const eigene = useMemo(
    () => new Set([...eigeneClientIds, ...unterwegs]),
    [eigeneClientIds, unterwegs],
  );
  return {
    posten,
    vorgemerkt,
    grundeintrag,
    eigene,
    unterwegs,
    benutzerId,
    erfassen,
    abgelehntVerwerfen,
  };
}

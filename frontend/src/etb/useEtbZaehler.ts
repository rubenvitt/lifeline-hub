import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ladeEtbZaehler, type EtbFilterWerte } from '../api/etb';
import { einsatzKeys } from '../api/queryKeys';
import { istGefiltert } from './zeitachseModell';

/**
 * Exakte Zählungen (LFH-612, Spec `etb-zaehler`, kwc2yszv D7), alle unter dem `etb`-Präfix, das
 * `etb`-Live-Ereignis zieht sie mit. Gleiche Filter ergeben gleiche Schlüssel: ohne Typfilter
 * teilen sich `treffer` und `jeTyp` EINE Abfrage.
 *  - `treffer`: über denselben Filter wie die Liste („n Treffer“ ist genau ihre Menge).
 *  - `jeTyp`: derselbe Filter ohne den Typ — ein Segment nennt, was ein Wechsel zeigte.
 *  - `mitSystem`: dazu ohne den Ausschluss — die Zahl am Umschaltknopf und „m Systemeinträge
 *    ausgeblendet“ im Kopf (LFH-958).
 *  - `gesamt`: für „n von m“ (LLH-1071) dieselbe Zählung ohne Filter, aber mit der Vorgabe der
 *    Systemeinträge — „7 von 112“ vergleicht dieselbe Art Einträge. Unter demselben Präfix und in
 *    derselben Bauart wie der Kopf: der Modulzähler liefe über ein anderes Sammelfenster und stünde
 *    kurz neben einer unpassenden Trefferzahl.
 */
export function useEtbZaehler(einsatzId: number, filter: EtbFilterWerte) {
  const treffer = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filter),
    queryFn: () => ladeEtbZaehler(einsatzId, filter),
  });
  const filterOhneTyp = useMemo<EtbFilterWerte>(() => {
    const { typ: _typ, ...rest } = filter;
    void _typ;
    return rest;
  }, [filter]);
  const jeTyp = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filterOhneTyp),
    queryFn: () => ladeEtbZaehler(einsatzId, filterOhneTyp),
  });
  const filterMitSystem = useMemo<EtbFilterWerte>(() => {
    const { ohne_system: _aus, ...rest } = filterOhneTyp;
    void _aus;
    return rest;
  }, [filterOhneTyp]);
  const mitSystem = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, filterMitSystem),
    queryFn: () => ladeEtbZaehler(einsatzId, filterMitSystem),
  });
  const gesamtFilter = useMemo<EtbFilterWerte>(
    () => (filter.ohne_system ? { ohne_system: true } : {}),
    [filter.ohne_system],
  );
  const gesamt = useQuery({
    queryKey: einsatzKeys.etbZaehler(einsatzId, gesamtFilter),
    queryFn: () => ladeEtbZaehler(einsatzId, gesamtFilter),
    enabled: istGefiltert(filter),
  });
  return { treffer, jeTyp, mitSystem, gesamt };
}

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listeEtb, type EtbFilterWerte } from '../api/etb';
import { einsatzKeys } from '../api/queryKeys';
import type { EtbEintragAnzeige } from '../api/types';
import { alsBackendZeit, alsZeitpunkt } from '../anzeige/zeitEingabe';
import type { useLetzteLagebesprechung } from '../lagebesprechung/useLetzteLagebesprechung';

/**
 * Nachträge vor der Lagebesprechung (LLH-1071/LLH-1080, Entscheidung Ruben 17.10.2026): „seit
 * LB“ grenzt nach Ereigniszeit ab. Wer nach der Besprechung einen früheren Funkspruch nachträgt,
 * fiele still heraus. Eine Seite mit denselben Filtern bis zur Besprechung, absteigend nach
 * Nummer: was eine höhere Kennung als der Besprechungseintrag trägt (die Kennung wächst mit der
 * Nummer, `etb/seitenfenster.ts`), wurde danach erfasst. Mehr als eine Seite zählt „99+“.
 */
export function useEtbNachtraege(
  einsatzId: number,
  filter: EtbFilterWerte,
  { stand, von }: ReturnType<typeof useLetzteLagebesprechung>,
): EtbEintragAnzeige[] {
  const seitLb =
    stand != null &&
    filter.von != null &&
    filter.bis == null &&
    alsZeitpunkt(filter.von)?.isSame(alsZeitpunkt(von)) === true;
  const filterOhneZeit = useMemo<EtbFilterWerte>(() => {
    const { von: _v, bis: _b, ...rest } = filter;
    void _v;
    void _b;
    return rest;
  }, [filter]);
  const lbZeit = von ?? undefined;
  const lbEintrag = stand?.etb_eintrag_id;
  /*
   * `?? null`, nie `undefined` im Schlüssel (LLH-1412): TanStack lässt `undefined` beim Hashen weg.
   * Ohne Lagebesprechung und ohne Zeitfilter lag die Abfrage sonst im Fach der Seitenkette
   * (`useEtbListe`), und deren Neuladen lief mit den Optionen dieser Abfrage (ohne
   * `getNextPageParam`).
   */
  const query = useQuery({
    queryKey: einsatzKeys.etbListe(einsatzId, {
      ...filterOhneZeit,
      nachtraegeVorLb: lbEintrag ?? null,
    }),
    queryFn: () => listeEtb(einsatzId, { ...filterOhneZeit, bis: lbZeit }),
    enabled: seitLb && lbZeit != null && lbEintrag != null,
  });
  return useMemo(() => {
    const lb = alsZeitpunkt(lbZeit);
    if (!seitLb || lb == null || lbEintrag == null) return [];
    return (query.data ?? []).filter(
      (e) => e.id > lbEintrag && (alsZeitpunkt(e.ereigniszeit)?.isBefore(lb) ?? false),
    );
  }, [query.data, seitLb, lbZeit, lbEintrag]);
}

/**
 * Der Anfang des Zeitraums, der alle Nachträge zeigt: auf die volle Minute wie jede Grenze der
 * Zeitraumwahl. „seit 0810“ zeigt dann auch, was um 08:10:20 geschah, wenn der früheste Nachtrag um
 * 08:10:35 lag.
 */
export function anfangDerNachtraege(nachtraege: readonly EtbEintragAnzeige[]): string {
  const frueheste = nachtraege.reduce(
    (frueh, e) => (e.ereigniszeit < frueh ? e.ereigniszeit : frueh),
    nachtraege[0].ereigniszeit,
  );
  return alsBackendZeit(alsZeitpunkt(frueheste)!.startOf('minute'));
}

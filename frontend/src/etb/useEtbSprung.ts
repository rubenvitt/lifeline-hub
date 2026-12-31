import { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { listeEtb, type EtbFilterWerte, type EtbOrdnung } from '../api/etb';
import { zuAnker } from '../components/listenFenster';
import { etbFilterPfad, parseRouteId } from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { sprungAnker } from './ordnungSprung';
import { etbSeitenAbfrageZeit, sprungRichtung } from './seitenfenster';
import type { EtbListe } from './useEtbListe';

interface EtbSprungProps {
  einsatzId: number;
  filter: EtbFilterWerte;
  ordnung: EtbOrdnung;
  liste: EtbListe;
  /** Das Ziel liegt im Fenster. */
  onZiel: (eintragId: number) => void;
  /** Um das Ziel zu zeigen, sind jetzt die Systemeinträge eingeblendet. */
  onEingeblendet: () => void;
  /**
   * Der Server hat gesucht, und unter diesem Filter steht das Ziel nicht. `true`: Die Seite führt
   * selbst weiter; sonst wird der Param geräumt.
   */
  onAusserhalb?: (eintragId: number) => boolean;
}

/**
 * Deeplink `?eintrag=<id>`: die Seite blättert in die Richtung des Ziels (LFH-947, design.md D4: die
 * Kennung wächst mit der laufenden Nummer), bis es im Fenster liegt; mit `maxPages` fällt dabei das
 * andere Ende weg, das Ziel liegt in der zuletzt geholten Seite. Ist in der Richtung nichts mehr zu
 * holen, wird der Param ohne Ziel geräumt. Liefert die gesuchte Kennung, solange sie in der Adresse
 * steht.
 */
export function useEtbSprung({
  einsatzId,
  filter,
  ordnung,
  liste,
  onZiel,
  onEingeblendet,
  onAusserhalb,
}: EtbSprungProps): number | null {
  const [searchParams] = useSearchParams();
  // Der Sprung gilt einmal je Verlaufseintrag (`useLinkAuftrag`, LLH-1558) und räumt aus einer Kopie
  // statt der Instanz, die Render und andere Effekte lesen.
  const auftrag = useLinkAuftrag();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { query, schluessel, listenFilter } = liste;
  const zielEintragId = parseRouteId(searchParams.get('eintrag') ?? undefined);
  /*
   * Läuft oder lief schon ein Anker-Abruf für dieses Ziel in dieser Liste (Ziel und Filter)? Der
   * Effekt läuft bei jeder Änderung neu, auch bevor eine Navigation mit eingeblendeten
   * Systemeinträgen committet ist (sie läuft als Transition).
   */
  const ankerFuer = useRef<string | null>(null);
  // Das Ziel kann ein ausgeblendeter Systemeintrag sein (LFH-958, seit kwc2yszv D6 die Vorgabe).
  const ausgeblendetMoeglich = !!filter.ohne_system && filter.typ == null;
  useEffect(() => {
    if (zielEintragId == null) return;
    if (auftrag.verbraucht()) return;
    if (query.isLoading) return;
    if (query.isFetchingNextPage || query.isFetchingPreviousPage) return;
    const blendeEin = () => {
      const { ohne_system: _aus, ...mitSystem } = filter;
      void _aus;
      navigate(etbFilterPfad(einsatzId, mitSystem, { eintrag: zielEintragId }), { replace: true });
      onEingeblendet();
    };
    const richtung = sprungRichtung(query.data?.pages ?? [], zielEintragId);
    if (richtung === 'da') {
      ankerFuer.current = null;
      onZiel(zielEintragId);
      auftrag.raeume('eintrag');
      return;
    }
    /*
     * Nach Ereigniszeit sagt die Kennung nichts über die Lage in der Liste (LLH-2289): ein Ziel
     * außerhalb des Fensters öffnet das Fenster an ihm, statt dorthin zu blättern. Die Ankerseite
     * beginnt mit dem Ziel, wenn es zum Filter passt. Passt es nicht, kommt sie trotzdem (200,
     * ohne das Ziel; 422 heißt nur „nicht in diesem Einsatz“): bei der Vorgabe ist es vielleicht
     * ein ausgeblendeter Systemeintrag — dann wie unten einblenden, sonst den Param räumen. Ein
     * zweiter Abruf liefe ins selbe Fenster ohne Ziel und ersetzte es bei jedem Datenwechsel.
     */
    const anker = sprungAnker(ordnung, richtung, zielEintragId);
    if (anker != null) {
      const ankerSchluessel = `${zielEintragId}|${JSON.stringify(listenFilter)}`;
      if (ankerFuer.current === ankerSchluessel) return;
      ankerFuer.current = ankerSchluessel;
      let zielGeladen = false;
      void zuAnker(
        qc,
        schluessel,
        () =>
          listeEtb(einsatzId, { ...listenFilter, ...etbSeitenAbfrageZeit(anker) }).then((seite) => {
            zielGeladen = seite.some((e) => e.id === zielEintragId);
            return seite;
          }),
        anker,
      ).then((ok) => {
        // Erst nach der Entscheidung frei: ein Lauf dazwischen holte die Ankerseite noch einmal.
        // Mit dem Ziel im Fenster läuft der Effekt mit den neuen Daten wieder und meldet es.
        if (ok && zielGeladen) {
          ankerFuer.current = null;
          return;
        }
        if (ok && ausgeblendetMoeglich) {
          // Die Marke bleibt: für diese Liste ist entschieden, die eingeblendete hat einen anderen
          // Schlüssel und holt ihren eigenen Anker.
          blendeEin();
          return;
        }
        ankerFuer.current = null;
        if (!(ok && onAusserhalb?.(zielEintragId))) auftrag.raeume('eintrag');
      });
      return;
    }
    // Scheiterte das letzte Blättern an einer Serverantwort, gibt der Sprung auf: sonst riefe der
    // Effekt nach jedem Fehler sofort wieder ab (ohne Wiederholung, `api/queryClient.ts`).
    const gescheitert = query.isFetchNextPageError || query.isFetchPreviousPageError;
    if (!gescheitert && richtung === 'aelter' && query.hasNextPage) {
      query.fetchNextPage();
      return; // nach dem Laden re-läuft der Effekt (query.data ändert sich)
    }
    if (!gescheitert && richtung === 'neuer' && query.hasPreviousPage) {
      query.fetchPreviousPage();
      return;
    }
    if (!gescheitert && ausgeblendetMoeglich) {
      // Einblenden und erneut suchen (LFH-958, design.md D5). Der zweite Durchlauf findet das Ziel
      // oder räumt den Param wie sonst. Unter einem Typfilter verbirgt der Ausschluss nichts, was
      // der Filter zeigen würde.
      blendeEin();
      return;
    }
    if (gescheitert || !onAusserhalb?.(zielEintragId)) auftrag.raeume('eintrag');
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    zielEintragId,
    query.data,
    query.hasNextPage,
    query.hasPreviousPage,
    query.isFetchingNextPage,
    query.isFetchingPreviousPage,
    query.isFetchNextPageError,
    query.isFetchPreviousPageError,
    query.isLoading,
    filter.ohne_system,
    auftrag,
    ordnung,
  ]);
  return zielEintragId;
}

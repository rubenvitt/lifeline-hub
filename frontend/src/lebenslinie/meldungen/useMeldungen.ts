import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { listeAuftraege } from '../../api/auftraege';
import { ApiError } from '../../api/client';
import {
  abschlussCursor,
  ladeMeldung,
  ladeMeldungKennzahlen,
  listeAbgeschlosseneMeldungen,
  listeErledigteBestaetigungUeberfaellig,
  listeOffeneMeldungen,
  MELDUNGEN_SEITE,
  type AbschlussCursor,
} from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { Meldung } from '../../api/types';
import {
  kopfVerlassen,
  LISTEN_MAX_SEITEN,
  useKopfBeimVerlassen,
  zumKopf,
} from '../../components/listenFenster';
import { useSprungSperreStand } from '../../einsatz/useSprungSperre';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import type { Eingrenzung, FrageKey } from './fragen';
import type { AuftragStand } from './MeldungZeile';

const KEINE: readonly Meldung[] = [];

const SEITEN = {
  // Ältere laden schiebt die neueste Seite hinaus; zurück geht es über `showNeueste`.
  maxPages: LISTEN_MAX_SEITEN,
  initialPageParam: undefined as AbschlussCursor | undefined,
  getNextPageParam: (letzte: Meldung[]) =>
    letzte.length < MELDUNGEN_SEITE ? undefined : abschlussCursor(letzte[letzte.length - 1]),
};

/** Zwischen zwei Seiten kann sich der Bestand verschieben: Dann steht eine Meldung in beiden. */
const vereine = (seiten: Meldung[][] | undefined): Meldung[] => [
  ...new Map((seiten ?? []).flat().map((m) => [m.id, m])).values(),
];

/**
 * Die Meldungen der Seite. Die offenen kommen ganz, in jeder Richtung: Aus ihnen zählen die Fragen.
 * Die erledigten kommen seitenweise und erst, wenn sie jemand sehen will, ihre Zahl kommt vom Server.
 */
export function useMeldungen(
  einsatzId: number,
  frage: FrageKey | null,
  { nur, richtung }: Eingrenzung,
  /** Ohne die Freigabe des Moduls fragt niemand danach: Wer nur die Lage sieht, bekäme lauter Absagen. */
  isLesbar = true,
) {
  const richtungFilter = richtung === 'alle' ? undefined : richtung;
  const offene = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
    queryFn: () => listeOffeneMeldungen(einsatzId),
    enabled: isLesbar,
  });
  const zahlen = useQuery({
    queryKey: einsatzKeys.meldungKennzahlen(einsatzId, richtung),
    queryFn: () => ladeMeldungKennzahlen(einsatzId, richtungFilter),
    enabled: isLesbar,
  });
  /** Wie viele es ohne den Filter der Richtung sind. */
  const zahlenAlle = useQuery({
    queryKey: einsatzKeys.meldungKennzahlen(einsatzId, 'alle'),
    queryFn: () => ladeMeldungKennzahlen(einsatzId),
    enabled: frage === 'erledigt',
  });
  const queryClient = useQueryClient();
  const erledigteKey = einsatzKeys.meldungenPhase(einsatzId, 'abgeschlossen', richtung);
  const loadErledigte = (vor?: AbschlussCursor) =>
    listeAbgeschlosseneMeldungen(einsatzId, richtungFilter, vor);
  const erledigte = useInfiniteQuery({
    ...SEITEN,
    queryKey: erledigteKey,
    queryFn: ({ pageParam }) => loadErledigte(pageParam),
    // Ist nichts mehr offen, sagt die Seite, wann zuletzt etwas erledigt wurde.
    enabled: frage === 'erledigt' || (offene.data?.length === 0 && !!zahlen.data?.erledigt),
  });
  // Der Zähler „Bestätigung überfällig“ zählt auch erledigte, also zeigt sein Link sie.
  const hasUeberfaellige = nur === 'bestaetigung';
  const ueberfaelligeKey = einsatzKeys.meldungenBestaetigungUeberfaellig(einsatzId, richtung);
  const loadUeberfaellige = (vor?: AbschlussCursor) =>
    listeErledigteBestaetigungUeberfaellig(einsatzId, richtungFilter, vor);
  const ueberfaellige = useInfiniteQuery({
    ...SEITEN,
    queryKey: ueberfaelligeKey,
    queryFn: ({ pageParam }) => loadUeberfaellige(pageParam),
    enabled: hasUeberfaellige,
  });
  useKopfBeimVerlassen(erledigteKey, frage === 'erledigt');
  useKopfBeimVerlassen(ueberfaelligeKey, hasUeberfaellige);

  const erledigteListe = useMemo(() => vereine(erledigte.data?.pages), [erledigte.data]);
  const ueberfaelligeListe = useMemo(
    () => (hasUeberfaellige ? vereine(ueberfaellige.data?.pages) : []),
    [hasUeberfaellige, ueberfaellige.data],
  );
  return {
    offene: { query: offene, liste: geladeneDaten(offene) ?? KEINE },
    erledigte: {
      query: erledigte,
      liste: erledigteListe,
      /** Lädt die Seite mit den neuesten; `null`, solange sie dasteht. */
      showNeueste: kopfVerlassen(erledigte.data)
        ? () => zumKopf(queryClient, erledigteKey, loadErledigte)
        : null,
    },
    ueberfaellige: {
      query: ueberfaellige,
      liste: ueberfaelligeListe,
      showNeueste: kopfVerlassen(ueberfaellige.data)
        ? () => zumKopf(queryClient, ueberfaelligeKey, loadUeberfaellige)
        : null,
    },
    zahlen,
    /** Zahl der erledigten ohne Eingrenzung. */
    erledigtGesamt: geladeneDaten(zahlenAlle)?.erledigt ?? null,
  };
}

/** Die offene Meldung. Steht sie in keiner geladenen Liste, holt die Seite sie einzeln. */
export function useOffeneMeldung(
  einsatzId: number,
  id: number | null,
  listen: readonly (readonly Meldung[])[],
  isListeLadend: boolean,
) {
  const geladen = id === null ? undefined : listen.flat().find((m) => m.id === id);
  const einzeln = useQuery({
    queryKey: einsatzKeys.meldungEinzeln(einsatzId, id ?? 0),
    queryFn: () => ladeMeldung(einsatzId, id!),
    enabled: id !== null && !geladen && !isListeLadend,
  });
  const isNichtGefunden =
    !geladen && einzeln.error instanceof ApiError && einzeln.error.status === 404;
  return {
    meldung: geladen ?? (id === null ? undefined : geladeneDaten(einzeln)),
    zustand: geladen ? ('daten' as const) : abrufZustand(einzeln),
    fehler: einzeln.error,
    erneut: () => void einzeln.refetch(),
    isNichtGefunden,
  };
}

/**
 * An wen die Aufträge aus den Meldungen gingen und ob sie vollzogen sind. Eine Liste für alle, nur wo
 * es einen gibt und die Person die Aufträge lesen darf; sonst bleibt es bei „Auftrag erteilt“.
 */
export function useAuftragStand(einsatzId: number, meldungen: readonly Meldung[]) {
  const isFrei = useSprungSperreStand(einsatzId)('auftraege') === 'frei';
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  const { data } = useQuery({
    queryKey: einsatzKeys.auftraege(einsatzId),
    queryFn: () => listeAuftraege(einsatzId),
    enabled: isFrei && darfFremdeModule && meldungen.some(hasGeltendenAuftrag),
  });
  const je = useMemo(
    () =>
      new Map<number, AuftragStand>(
        data?.map((a) => [
          a.id,
          {
            an:
              a.empfaenger
                .map((e) => e.snap_anzeige.trim())
                .filter(Boolean)
                .join(', ') || null,
            isVollzogen: ['vollzogen', 'abgenommen'].includes(a.bearbeitungsstatus),
          },
        ]),
      ),
    [data],
  );
  return (m: Meldung): AuftragStand | undefined =>
    m.auftrag_id == null ? undefined : je.get(m.auftrag_id);
}

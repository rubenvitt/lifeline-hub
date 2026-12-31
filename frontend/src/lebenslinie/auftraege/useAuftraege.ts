import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import {
  AUFTRAEGE_SEITE,
  auftragAbschlussCursor,
  ladeAuftrag,
  ladeAuftragKennzahlen,
  listeAbgeschlosseneAuftraege,
  listeAuftraege,
  listeOffeneAuftraege,
} from '../../api/auftraege';
import { listeBefehle } from '../../api/befehle';
import { listeOffeneMeldungen, type AbschlussCursor } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag, BefehlKopf, Meldung } from '../../api/types';
import { parseEmpfaengerFilter } from '../../auftraege/empfaengerFilterKern';
import {
  kopfVerlassen,
  LISTEN_MAX_SEITEN,
  useKopfBeimVerlassen,
  zumKopf,
} from '../../components/listenFenster';
import type { SprungSperreStand } from '../../einsatz/useSprungSperre';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import { vereine } from '../liste/seiten';
import { useEinzeln, type EinzelnQuelle } from '../liste/useEinzeln';
import type { Eingrenzung, Quellen } from './fragen';
import { findOhneAuftrag } from './gruppen';

const KEINE_AUFTRAEGE: readonly Auftrag[] = [];
const KEINE_BEFEHLE: readonly BefehlKopf[] = [];
const KEINE_MELDUNGEN: readonly Meldung[] = [];

/** Wie der Server die Liste eingrenzt, mit den Teilen ihres Schlüssels. */
function toFilter({ richtung, empf }: Pick<Eingrenzung, 'richtung' | 'empf'>, suche: string) {
  return {
    teile: [richtung, empf ?? 'alle', suche] as const,
    filter: {
      ...(richtung !== 'alle' && { richtung }),
      ...parseEmpfaengerFilter(empf),
      ...(suche && { suche }),
    },
  };
}

/** Zahlen des Servers über den ganzen Bestand, auch über das, was nicht geladen ist. */
function useZahlen(einsatzId: number, { teile, filter }: ReturnType<typeof toFilter>, an = true) {
  return useQuery({
    queryKey: einsatzKeys.auftragKennzahlen(einsatzId, ...teile),
    queryFn: () => ladeAuftragKennzahlen(einsatzId, filter),
    enabled: an,
  });
}

/**
 * Woraus die Seite besteht: die offenen Aufträge, die vollzogenen ohne Abnahme, die Befehle und die
 * offenen Meldungen, jede Quelle für sich und ganz; aus ihnen zählen die Fragen. Die abgeschlossenen
 * Aufträge kommen seitenweise und erst, wenn sie jemand sehen will, ihre Zahl kommt vom Server.
 */
export function useAuftraege(
  einsatzId: number,
  {
    isAbgeschlossen,
    eingrenzung,
    suche: roh,
    meldungenStand,
  }: {
    /** Ist die Frage „abgeschlossen“ gestellt? */
    isAbgeschlossen: boolean;
    eingrenzung: Pick<Eingrenzung, 'richtung' | 'empf'>;
    suche: string;
    /** Darf die Person die Meldungen lesen? */
    meldungenStand: SprungSperreStand;
  },
) {
  const suche = isAbgeschlossen ? roh.trim() : '';
  const hasMeldungen = meldungenStand === 'frei';
  const offene = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle', ''),
    queryFn: () => listeOffeneAuftraege(einsatzId),
  });
  const vollzogene = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'vollzogen', 'alle', 'alle', ''),
    queryFn: () => listeAuftraege(einsatzId, { status: 'vollzogen' }),
  });
  const befehle = useQuery({
    queryKey: einsatzKeys.befehle(einsatzId),
    queryFn: () => listeBefehle(einsatzId),
  });
  const meldungen = useQuery({
    queryKey: einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
    queryFn: () => listeOffeneMeldungen(einsatzId),
    enabled: hasMeldungen,
  });

  const gesucht = toFilter(eingrenzung, suche);
  const zahlenAlle = useZahlen(einsatzId, toFilter({ richtung: 'alle' }, ''));
  const zahlen = useZahlen(einsatzId, toFilter(eingrenzung, ''));
  const zahlenGesucht = useZahlen(einsatzId, gesucht, isAbgeschlossen);
  /** Der Server zählt die vollzogenen zu den abgeschlossenen, auch unter einem Suchbegriff. */
  const vollzogeneGesucht = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'vollzogen', ...gesucht.teile),
    queryFn: () => listeAuftraege(einsatzId, { status: 'vollzogen', ...gesucht.filter }),
    enabled: suche !== '',
  });

  const queryClient = useQueryClient();
  const seitenKey = einsatzKeys.auftraegePhase(einsatzId, 'abgeschlossen', ...gesucht.teile);
  const loadSeite = (vor?: AbschlussCursor) =>
    listeAbgeschlosseneAuftraege(einsatzId, gesucht.filter, vor);
  const abgeschlossene = useInfiniteQuery({
    queryKey: seitenKey,
    queryFn: ({ pageParam }) => loadSeite(pageParam),
    // Ältere laden schiebt die neueste Seite hinaus; zurück geht es über `showNeueste`.
    maxPages: LISTEN_MAX_SEITEN,
    initialPageParam: undefined as AbschlussCursor | undefined,
    getNextPageParam: (letzte: Auftrag[]) =>
      letzte.length < AUFTRAEGE_SEITE
        ? undefined
        : auftragAbschlussCursor(letzte[letzte.length - 1]),
    enabled: isAbgeschlossen,
  });
  useKopfBeimVerlassen(seitenKey, isAbgeschlossen);

  const quellen: Quellen = {
    auftraege: abrufZustand(offene),
    vollzogene: abrufZustand(vollzogene),
    befehle: abrufZustand(befehle),
    meldungen: hasMeldungen
      ? abrufZustand(meldungen)
      : meldungenStand === 'gesperrt'
        ? 'gesperrt'
        : 'laden',
  };
  const geladen = {
    offene: geladeneDaten(offene) ?? KEINE_AUFTRAEGE,
    vollzogene: geladeneDaten(vollzogene) ?? KEINE_AUFTRAEGE,
  };
  // Zwischen zwei Abrufen wechselt ein Auftrag die Liste: Er steht nur einmal da, im späteren Schritt.
  const laufende = useMemo(
    () => vereine([[...geladen.offene], [...geladen.vollzogene]]),
    [geladen.offene, geladen.vollzogene],
  );
  const abgeschlosseneListe = useMemo(
    () =>
      isAbgeschlossen
        ? vereine(abgeschlossene.data?.pages).filter((a) => a.bearbeitungsstatus !== 'vollzogen')
        : [],
    [isAbgeschlossen, abgeschlossene.data],
  );
  const geladeneSeiten = abgeschlossene.data?.pages.flat() ?? [];
  const meldungenDaten = hasMeldungen ? geladeneDaten(meldungen) : undefined;
  const sofortmeldungen = useMemo(() => {
    const alle = meldungenDaten ?? KEINE_MELDUNGEN;
    return {
      ohneAuftrag: findOhneAuftrag(alle),
      mitAuftrag: alle.filter((m) => istSofort(m) && hasGeltendenAuftrag(m)),
    };
  }, [meldungenDaten]);

  return {
    queries: { auftraege: offene, vollzogene, befehle, meldungen },
    quellen,
    laufende,
    /** Jede Liste mit ihrer Abfrage, für den offenen Auftrag. */
    auftragQuellen: [
      { liste: geladen.offene, query: offene },
      { liste: geladen.vollzogene, query: vollzogene },
      { liste: abgeschlosseneListe, query: abgeschlossene },
    ],
    befehle: geladeneDaten(befehle) ?? KEINE_BEFEHLE,
    sofortmeldungen,
    abgeschlossene: {
      query: abgeschlossene,
      liste: abgeschlosseneListe,
      /** Der älteste geladene, solange der Server noch ältere hat. */
      letzter: abgeschlossene.hasNextPage
        ? (geladeneSeiten[geladeneSeiten.length - 1] ?? null)
        : null,
      /** Lädt die Seite mit den neuesten; `null`, solange sie dasteht. */
      showNeueste: kopfVerlassen(abgeschlossene.data)
        ? () => zumKopf(queryClient, seitenKey, loadSeite)
        : null,
    },
    zahlen: {
      alle: zahlenAlle,
      /** Mit der Eingrenzung der Adresse, ohne die Suche. */
      eingegrenzt: zahlen,
      /** Mit Eingrenzung und Suche. */
      gesucht: zahlenGesucht,
      vollzogeneGesucht,
    },
  };
}

export type AuftraegeDaten = ReturnType<typeof useAuftraege>;

/** Der offene Auftrag. Steht er in keiner geladenen Liste, holt die Seite ihn einzeln. */
export function useOffenerAuftrag(
  einsatzId: number,
  id: number | null,
  quellen: readonly EinzelnQuelle<Auftrag>[],
  isListeLadend: boolean,
) {
  const { ding: auftrag, ...stand } = useEinzeln({
    id,
    quellen,
    isListeLadend,
    queryKey: einsatzKeys.auftragEinzeln(einsatzId, id ?? 0),
    load: (nr) => ladeAuftrag(einsatzId, nr),
  });
  return { auftrag, ...stand };
}

import { useMemo, useState } from 'react';
import {
  onlineManager,
  useInfiniteQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  ladeEtbLesemarke,
  listeEtb,
  SEITENGROESSE,
  type EtbFilterWerte,
  type EtbOrdnung,
} from '../api/etb';
import { einsatzKeys } from '../api/queryKeys';
import type { EtbEintragAnzeige } from '../api/types';
import {
  fensterOptionen,
  useKopfAnnehmen,
  type FensterParam,
} from '../components/fensterBeideRichtungen';
import { kopfVerlassen, zumKopf as fensterZumKopf } from '../components/listenFenster';
import {
  buchstandDerSeiten,
  lesemarkeVorAbruf,
  seiteMitStand,
  teilenMitStaenden,
  type Seitenstaende,
} from './buchstandDerListe';
import { setzeEtbOrdnung } from './ordnungStore';
import {
  ETB_CURSOR,
  ETB_CURSOR_ZEIT,
  etbListenFilter,
  etbSeitenAbfrage,
  etbSeitenAbfrageZeit,
  type EtbZeitCursor,
} from './seitenfenster';

/** Der Cursor der Liste: die laufende Nummer, nach Ereigniszeit der Eintrag (LLH-2289). */
type EtbCursor = number | EtbZeitCursor;

/**
 * Die Fenster-Optionen der Liste je Ordnung. Beide Adapter bedienen dieselbe Liste; die Abfrage
 * deutet den Seitenparameter in `queryFn` je Ordnung, der Cache-Schlüssel trennt sie
 * (`etbListenFilter`).
 */
function fensterJeOrdnung(ordnung: EtbOrdnung) {
  const optionen =
    ordnung === 'zeit'
      ? fensterOptionen(ETB_CURSOR_ZEIT, SEITENGROESSE)
      : fensterOptionen(ETB_CURSOR, SEITENGROESSE);
  /*
   * Der Doppelschritt über `unknown` ist sicher, weil keine Seite je beide Cursorarten sieht: der
   * Schlüssel trägt die Ordnung (`etbListenFilter`, `ordnung: 'zeit'` nur nach Zeit), also hat jede
   * Ordnung ihren eigenen Cache-Eintrag. Ein Seitenparameter, den der eine Adapter schrieb, kommt
   * nur zum selben Adapter und zur `queryFn` derselben Ordnung zurück. Fiele die Ordnung aus dem
   * Schlüssel, läse der Zeit-Adapter Nummern und umgekehrt — dann trüge der Cast nicht mehr.
   */
  return optionen as unknown as ReturnType<typeof fensterOptionen<EtbEintragAnzeige, EtbCursor>>;
}

/**
 * Die Einträge des Tagebuchs als Seitenfenster (LFH-947, `etb/seitenfenster.ts`; seit LLH-2036 über
 * `components/fensterBeideRichtungen.ts`): höchstens `FENSTER_MAX_SEITEN` Seiten, in beide
 * Richtungen blätterbar. Ein Live-Ereignis lädt damit höchstens so viele Seiten neu, wie im
 * Fenster liegen — nicht so viele, wie je geblättert wurde. Eine nicht volle `neuer`-Seite vorn
 * wird zum Kopf (`useKopfAnnehmen`), damit das nächste Neuladen die neuesten Einträge liest.
 *
 * Nach Ereigniszeit (LLH-2289, `etb/ordnungStore.ts`) trägt der Listenschlüssel `ordnung: 'zeit'`
 * und die Abfrage Eintrags-Cursor; nach Nummer bleiben Schlüssel und Parameter unverändert.
 */
export function useEtbListe(einsatzId: number, filter: EtbFilterWerte, ordnung: EtbOrdnung) {
  const qc = useQueryClient();
  const listenFilter = useMemo(() => etbListenFilter(filter, ordnung), [filter, ordnung]);
  const schluessel = einsatzKeys.etbListe(einsatzId, listenFilter);
  /*
   * Höchststand des Buchs je Seite (LLH-2518, `etb/buchstandDerListe.ts`): nach Zeit trägt jede
   * Seite den Stand der Lesemarke von vor ihrem Abruf. Die Achse nimmt ihn statt der Lesemarke,
   * die einem eben committeten Nachtrag vorauseilen kann.
   */
  const [seitenstaende] = useState<Seitenstaende>(() => new WeakMap());
  const query = useInfiniteQuery({
    queryKey: schluessel,
    // Die Casts tragen aus demselben Grund wie in `fensterJeOrdnung`: der Schlüssel trennt die
    // Caches der Ordnungen, ein Seitenparameter kommt nur zu seiner eigenen Ordnung zurück.
    queryFn: ({ pageParam }) =>
      ordnung === 'zeit'
        ? seiteMitStand(
            seitenstaende,
            () =>
              lesemarkeVorAbruf(qc, einsatzKeys.etbLesemarke(einsatzId, !!filter.ohne_system), () =>
                ladeEtbLesemarke(einsatzId, !!filter.ohne_system),
              ),
            () =>
              listeEtb(einsatzId, {
                ...listenFilter,
                ...etbSeitenAbfrageZeit(pageParam as FensterParam<EtbZeitCursor>),
              }),
          )
        : listeEtb(einsatzId, {
            ...filter,
            ...etbSeitenAbfrage(pageParam as FensterParam<number>),
          }),
    structuralSharing: teilenMitStaenden(seitenstaende),
    ...fensterJeOrdnung(ordnung),
  });
  useKopfAnnehmen(schluessel, query.data, SEITENGROESSE);

  const seiten = query.data?.pages;
  /** In Serverordnung, neueste zuerst. */
  const eintraege = useMemo(() => seiten?.flat() ?? [], [seiten]);

  return {
    query,
    schluessel,
    listenFilter,
    eintraege,
    /*
     * Der Höchststand, den die geladenen Seiten kennen (LLH-2518), nicht der der Lesemarke selbst.
     * Je Render gerechnet (wenige Seiten), nicht gemerkt: ein Abruf, der eine Seite unverändert
     * lässt, hebt ihren Stand (`teilenMitStaenden`), ohne dass die Seiten ihre Identität ändern.
     */
    buchstand: buchstandDerSeiten(seiten, seitenstaende),
    /**
     * Holt den Kopf und ersetzt das Fenster durch ihn (`components/listenFenster.ts`, LLH-2036).
     * Scheitert der Abruf, bleibt das Fenster, wie es ist — kein `resetQueries`, das ließe bei
     * schlechtem Netz eine leere Zeitachse zurück. Kam während des Abrufs ein Live-Ereignis, wird der
     * Kopf noch einmal geholt.
     */
    zumKopf: () => fensterZumKopf(qc, schluessel, () => listeEtb(einsatzId, listenFilter)),
  };
}

export type EtbListe = ReturnType<typeof useEtbListe>;

/**
 * Umschalten der Ordnung (LLH-2289, I3): die neue Ordnung lädt vom Kopf, wie beim Öffnen. Ein
 * Fenster der Zielordnung ohne Kopf (Sprung-Anker, „Neuere laden“) wird vorher verworfen, sonst
 * käme es unverändert zurück. Ohne Netz bleibt es: verworfen ließe es nur einen Ladekreis
 * (dieselbe Abwägung wie `useKopfBeimVerlassen`).
 */
export function wechsleEtbOrdnung(
  qc: QueryClient,
  einsatzId: number,
  filter: EtbFilterWerte,
  neu: EtbOrdnung,
): void {
  const ziel = einsatzKeys.etbListe(einsatzId, etbListenFilter(filter, neu));
  if (onlineManager.isOnline() && kopfVerlassen(qc.getQueryData(ziel))) {
    qc.removeQueries({ queryKey: ziel, exact: true });
  }
  setzeEtbOrdnung(neu);
}

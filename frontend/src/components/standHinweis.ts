import {
  hashKey,
  notifyManager,
  useQueryClient,
  type Query,
  type QueryKey,
} from '@tanstack/react-query';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { isSingleFrameFailure } from '../api/frameQuery';
import { isEinsatzKey } from '../api/queryKeys';
import { istVerbindungsfehler } from '../offline/verbindung';

/** Query-Hashes, für die ein eigener Hinweis spricht, solange er steht. */
type Deckung = readonly string[];
type Anmelden = (deckung: Deckung) => () => void;

/**
 * „Stand womöglich veraltet“ für alle Seiten (`offline/AGENTS.md`, „Ein Fehler mit Daten ist ein
 * Stand“): `EinsatzSeite` zeigt den Hinweis im Kopf, sobald eine beobachtete Abfrage des Einsatzes
 * ihren alten Stand nach einem Verbindungsfehler weiter trägt. Zeigt die Seite selbst einen
 * (`SeitenStandVeraltet`, `StandVeraltetHinweis`), meldet der die Abfragen an, die er deckt; der im
 * Kopf spricht nur noch für die übrigen.
 *
 * Eine Abfrage, die nur der Einsatzrahmen hält, zählt erst nach dem zweiten vergeblichen Versuch
 * (`api/frameQuery.ts`).
 */
const EigenerHinweisKontext = createContext<Anmelden | null>(null);

export const EigenerHinweisProvider = EigenerHinweisKontext.Provider;

/**
 * Um eine Fläche, die verborgen montiert bleibt (Reiter): Ein Hinweis, den niemand sieht, deckt
 * nichts, also spricht der Kopf.
 */
export function HinweisFlaeche({
  isSichtbar,
  children,
}: {
  isSichtbar: boolean;
  children: ReactNode;
}) {
  const anmelden = useContext(EigenerHinweisKontext);
  return createElement(EigenerHinweisProvider, { value: isSichtbar ? anmelden : null }, children);
}

/** Meldet einen eigenen Hinweis der Seite an, solange er steht. Vor dem Malen, also ohne Doppelbild. */
export function useEigenerHinweis(deckt: readonly QueryKey[]): void {
  const anmelden = useContext(EigenerHinweisKontext);
  // Ein Text statt der Liste: Die Aufrufer bauen sie bei jedem Render neu.
  const deckung = JSON.stringify(deckt.map((key) => hashKey(key)));
  useLayoutEffect(() => anmelden?.(JSON.parse(deckung) as Deckung), [anmelden, deckung]);
}

const isVeraltet = (q: Query) =>
  isEinsatzKey(q.queryKey) &&
  q.state.status === 'error' &&
  q.state.data !== undefined &&
  istVerbindungsfehler(q.state.error) &&
  !isSingleFrameFailure(q);

/**
 * Der Hinweis im Kopf: ob eine beobachtete Abfrage des Einsatzes alten Stand trägt, die kein
 * eigener Hinweis der Seite deckt, und wie genau diese neu laden.
 */
export function useKopfStandHinweis(): {
  anmelden: Anmelden;
  veraltet: boolean;
  nachladen: () => void;
} {
  const client = useQueryClient();
  const [eigene, setEigene] = useState<readonly Deckung[]>([]);
  const anmelden = useCallback((deckung: Deckung) => {
    setEigene((alle) => [...alle, deckung]);
    return () => setEigene((alle) => alle.filter((d) => d !== deckung));
  }, []);
  const ungedeckt = (q: Query) => isVeraltet(q) && !eigene.some((d) => d.includes(q.queryHash));
  const abonnieren = useCallback(
    (melden: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(melden)),
    [client],
  );
  const veraltet = useSyncExternalStore(
    abonnieren,
    () => client.getQueryCache().findAll({ type: 'active', predicate: ungedeckt }).length > 0,
    () => false,
  );
  const nachladen = () => void client.refetchQueries({ type: 'active', predicate: ungedeckt });
  return { anmelden, veraltet, nachladen };
}

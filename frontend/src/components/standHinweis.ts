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
import { istAblehnung } from '../api/abrufZustand';
import { isSingleFrameFailure } from '../api/frameQuery';
import { isEinsatzKey } from '../api/queryKeys';
import { istVerbindungsfehler } from '../offline/verbindung';
import { gemeinsamerDatenstand } from './Datenstand';

/** Query-Hashes, für die ein eigener Hinweis spricht, solange er steht. */
type Deckung = readonly string[];
type Anmelden = (deckung: Deckung) => () => void;

/**
 * „Stand womöglich veraltet“ für alle Seiten (`offline/AGENTS.md`, „Ein Fehler mit Daten ist ein
 * Stand“): `EinsatzSeite` zeigt den Hinweis im Kopf, sobald eine beobachtete Abfrage des Einsatzes
 * ihren alten Stand nach einem Verbindungs- oder Serverfehler weiter trägt (nicht nach einer
 * Ablehnung, `istAblehnung`). Zeigt die Seite selbst einen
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
  !istAblehnung(q.state.error) &&
  !isSingleFrameFailure(q);

/**
 * Warum der Stand alt ist: `verbindung` nach einem Leitungsfehler (der Datenstand sagt dann
 * „offline“), `server`, wenn der Server geantwortet hat, aber nicht mit den Daten (500, eigene 503
 * bei Überlast, LLH-2673). Schon eine gestörte Antwort macht es zum Serverfall: Der Server ist dann
 * erreichbar, also kein „offline“.
 */
export type StandGrund = 'verbindung' | 'server';

/** Der Kopf-Hinweis, wie `EinsatzSeite` ihn zeigt. */
export interface KopfStandHinweis {
  anmelden: Anmelden;
  /** `null`: Kein beobachteter Stand ist alt, der Kopf schweigt. */
  grund: StandGrund | null;
  /** Der älteste Stand der betroffenen Abfragen (`dataUpdatedAt`, Geräteuhr), sonst `0`. */
  stand: number;
  nachladen: () => void;
}

/**
 * Der Hinweis im Kopf: ob eine beobachtete Abfrage des Einsatzes alten Stand trägt, die kein
 * eigener Hinweis der Seite deckt, warum, seit wann, und wie genau diese neu laden.
 */
export function useKopfStandHinweis(): KopfStandHinweis {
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
  // Ein Text als Schnappschuss: `useSyncExternalStore` vergleicht mit `Object.is`.
  const lage = useSyncExternalStore(
    abonnieren,
    () => lageVon(client.getQueryCache().findAll({ type: 'active', predicate: ungedeckt })),
    () => '',
  );
  const [grund, stand] = lage === '' ? [null, 0] : lage.split(':');
  const nachladen = () => void client.refetchQueries({ type: 'active', predicate: ungedeckt });
  return {
    anmelden,
    grund: grund as StandGrund | null,
    stand: Number(stand),
    nachladen,
  };
}

/** `grund:stand` der veralteten Abfragen, leer ohne. */
function lageVon(veraltete: readonly Query[]): string {
  if (veraltete.length === 0) return '';
  const grund: StandGrund = veraltete.some((q) => !istVerbindungsfehler(q.state.error))
    ? 'server'
    : 'verbindung';
  return `${grund}:${gemeinsamerDatenstand(...veraltete.map((q) => q.state.dataUpdatedAt))}`;
}

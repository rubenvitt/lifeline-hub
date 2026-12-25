import { notifyManager, useQueryClient, type Query } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
} from 'react';
import { isEinsatzKey } from '../api/queryKeys';
import { istVerbindungsfehler } from '../offline/verbindung';

/**
 * „Stand womöglich veraltet“ an EINER Stelle (`offline/AGENTS.md`, „Ein Fehler mit Daten ist ein
 * Stand“): `EinsatzSeite` zeigt den Hinweis im Kopf, sobald eine beobachtete Abfrage des Einsatzes
 * ihren alten Stand nach einem Verbindungsfehler weiter trägt. Zeigt die Seite selbst einen
 * (`SeitenStandVeraltet`, `StandVeraltetHinweis`), meldet der sich hier an, und der im Kopf entfällt.
 */
const EigenerHinweisKontext = createContext<(() => () => void) | null>(null);

export const EigenerHinweisProvider = EigenerHinweisKontext.Provider;

/** Meldet einen eigenen Hinweis der Seite an, solange er steht. Vor dem Malen, also ohne Doppelbild. */
export function useEigenerHinweis(): void {
  const anmelden = useContext(EigenerHinweisKontext);
  useLayoutEffect(() => anmelden?.(), [anmelden]);
}

const isVeraltet = (q: Query) =>
  isEinsatzKey(q.queryKey) &&
  q.state.status === 'error' &&
  q.state.data !== undefined &&
  istVerbindungsfehler(q.state.error);

/** Trägt gerade eine beobachtete Abfrage des Einsatzes alten Stand, und wie lädt sie neu? */
export function useVeralteterStand(): { veraltet: boolean; nachladen: () => void } {
  const client = useQueryClient();
  const abonnieren = useCallback(
    (melden: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(melden)),
    [client],
  );
  const veraltet = useSyncExternalStore(
    abonnieren,
    () => client.getQueryCache().findAll({ type: 'active', predicate: isVeraltet }).length > 0,
    () => false,
  );
  const nachladen = useCallback(
    () => void client.refetchQueries({ type: 'active', predicate: isVeraltet }),
    [client],
  );
  return { veraltet, nachladen };
}

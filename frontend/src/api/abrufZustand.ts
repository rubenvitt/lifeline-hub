import type { FetchStatus } from '@tanstack/react-query';
import { istVerbindungsfehler } from '../offline/verbindung';
import { ApiError } from './client';

/**
 * Abrufzustand einer Liste, die eine Seite neben ihrer eigenen lädt. `gesperrt` ist 403: die
 * Modulfreigabe der Person deckt die Quelle nicht (ein Modul-Gate deckt den eigenen Pfad, nicht
 * die Nachbarn). Das ist kein Defekt, und es ist erst recht kein leerer Bestand; wer daraus eine
 * „0" macht, meldet eine Lage, die niemand geprüft hat.
 *
 * Geteilt von Meldebild und Funkplan (LFH-548), damit beide dieselbe Weiche fahren.
 */
export type AbrufZustand = 'daten' | 'laden' | 'fehler' | 'gesperrt';

/** Die Felder einer Abfrage, aus denen der Zustand gelesen wird (`UseQueryResult` passt). */
interface AbrufFelder {
  data?: unknown;
  error: unknown;
  isError: boolean;
  isPending: boolean;
  fetchStatus: FetchStatus;
}

/**
 * Ohne Netz angehalten und noch nie geladen (LLH-2376): TanStack hält eine Abfrage mit
 * `networkMode: 'online'` (Vorgabe) ohne Verbindung an, statt sie scheitern zu lassen. Sie steht
 * dann auf `pending` mit `fetchStatus` `paused`; `isLoading` (`isPending && isFetching`) und
 * `isError` sind beide falsch. Wer nur diese beiden fragt, landet im Datenzweig und zeigt aus
 * `data ?? []` einen Leerzustand: „0", „Noch keine …", „Keine Daten". Das ist kein leerer Bestand,
 * sondern ein nicht geladener; die Stelle zeigt ihren Ladefehler. Mit dem Netz lädt TanStack von
 * selbst nach (`refetchOnReconnect`).
 */
export function angehaltenOhneStand(q: { isPending: boolean; fetchStatus: FetchStatus }): boolean {
  return q.isPending && q.fetchStatus === 'paused';
}

/**
 * Kein Stand, und es kommt gerade auch keiner: gescheitert oder ohne Netz angehalten (LLH-2376).
 * Die Weiche für den Fehlerzweig einer Seite, deren Liste sonst leer erschiene. Mit Daten (alter
 * Stand nach einem gescheiterten Nachladen) ist es kein Fehler ohne Stand.
 */
export function ohneStand(q: {
  data: unknown;
  isError: boolean;
  isPending: boolean;
  fetchStatus: FetchStatus;
}): boolean {
  return q.data === undefined && (q.isError || angehaltenOhneStand(q));
}

/**
 * Tritt der Ladefehler an die Stelle des Inhalts? Ohne Stand, sobald nichts mehr lädt. Mit Stand
 * nur nach einer Antwort des Servers: Ein Verbindungsfehler sagt nichts über die Daten auf dem
 * Gerät, und ob der Browser den Abruf anhält oder scheitern lässt, ist Zufall (`offline/AGENTS.md`,
 * „Ein Fehler mit Daten ist ein Stand“). Die Seite zeigt sie weiter, `Datenstand` sagt „offline“.
 * Nach 403 und 404 hält der Cache nichts mehr (`raeumeNachRechteentzug`).
 */
export function isNichtGeladen(q: AbrufFelder): boolean {
  if (angehaltenOhneStand(q)) return true;
  return q.isError && (q.data === undefined || !istVerbindungsfehler(q.error));
}

/**
 * Die Daten einer Abfrage, solange sie tragen: auch der vorgehaltene Stand nach einem
 * Verbindungsfehler, aber keine Daten, die der Server abgelehnt hat (`isNichtGeladen`). Für Zähler,
 * Marken und Sperren, die bei `undefined` schweigen.
 */
export function geladeneDaten<T>(q: AbrufFelder & { data: T | undefined }): T | undefined {
  return isNichtGeladen(q) ? undefined : q.data;
}

/**
 * Steht ein vorgehaltener Stand da, dessen letzter Abruf nicht durchkam: am Verbindungsfehler
 * gescheitert oder ohne Netz angehalten? Er bleibt lesbar, darf aber weder Ruhe noch Aktualität
 * behaupten (`offline/AGENTS.md`, „Ein Fehler mit Daten ist ein Stand“). Während eines neuen
 * Versuchs bleibt die Antwort stehen, bis er gelingt.
 */
export function isStandVeraltet(q: AbrufFelder): boolean {
  return q.data !== undefined && !isNichtGeladen(q) && (q.isError || q.fetchStatus === 'paused');
}

export function abrufZustand(q: AbrufFelder): AbrufZustand {
  if (q.error instanceof ApiError && q.error.status === 403) return 'gesperrt';
  // Ohne Netz angehalten lädt nichts (LLH-2376): „lädt" stünde dort bis zum nächsten Netz.
  if (isNichtGeladen(q)) return 'fehler';
  // `isPending`, nicht `isLoading`: in TanStack v5 ist `isLoading = isPending && isFetching`. Eine
  // pausierte Abfrage hätte sonst „Daten“, nämlich keine, und jede Zählung daraus behauptete „0“
  // (LFH-548, Review).
  if (q.isPending) return 'laden';
  return 'daten';
}

const RANG: Record<AbrufZustand, number> = { daten: 0, laden: 1, fehler: 2, gesperrt: 3 };

/**
 * Der Zustand einer Aussage, die aus mehreren Quellen gerechnet wird: der schlechteste. Gesperrt
 * vor Fehler, weil der Grund „nicht freigegeben" auch nach einem erneuten Laden gilt.
 */
export function schlechtesterZustand(...zustaende: AbrufZustand[]): AbrufZustand {
  return zustaende.reduce<AbrufZustand>((a, b) => (RANG[b] > RANG[a] ? b : a), 'daten');
}

/**
 * {@link abrufZustand} einer Liste, die an der Freigabe ihres Moduls hängt (LLH-1462, Spec
 * `modul-freigabe`): Die Seite fragt eine gesperrte Liste gar nicht erst ab, also kommt `gesperrt`
 * aus der Freigabe, nicht aus einem 403. `frei` ist `undefined`, solange die Freigaben unbekannt
 * sind; die Abfrage wartet dann (`enabled: frei === true`), und die Aussage lädt, bis die
 * Freigaben gescheitert sind (`freigabenGescheitert`): dann ist sie ein Fehler.
 */
export function zustandNachFreigabe(
  q: AbrufFelder,
  frei: boolean | undefined,
  freigabenGescheitert = false,
): AbrufZustand {
  if (frei === false) return 'gesperrt';
  // Ohne Freigaben fragt die Liste nie: gescheiterte Freigaben sind ihr Fehler, kein Laden.
  if (frei === undefined) return freigabenGescheitert ? 'fehler' : 'laden';
  return abrufZustand(q);
}

/** Kurzgrund für eine Quelle ohne Daten, wie Seite und Bericht ihn nennen („— (nicht geladen)“). */
export const ZUSTAND_GRUND: Record<Exclude<AbrufZustand, 'daten'>, string> = {
  gesperrt: 'nicht freigegeben',
  fehler: 'nicht geladen',
  laden: 'lädt',
};

/** Eine geladene Liste mit ihrem Abrufzustand; ohne `daten`-Zustand ist `daten` leer und zählt nicht. */
export interface Quelle<T> {
  zustand: AbrufZustand;
  daten: readonly T[];
}

/**
 * Schreibweise der Zeiten in allem, was gedruckt, exportiert oder versandt wird (LLH-2435,
 * Entscheidung Ruben 03.12.2026): wählbar, Vorgabe ist die Darstellung des Einsatzes, die Wahl am
 * Gerät wirkt dort nie (E4). Am Bildschirm gilt weiter die wirksame Darstellung mit Gerät
 * (`AnzeigeKonventionenContext.tsx`).
 *
 * Auf dem Draht (Adresse `?schreibweise=`, Export-Parameter, Ausgang) heißt „Einsatz“ ein
 * fehlender Wert; sonst steht dort die Darstellung wie in den Einstellungen.
 */
import type { Zeitdarstellung } from '../api/types';

/** `einsatz` folgt der Darstellung des Einsatzes (ohne Gerät), die beiden anderen legen sie fest. */
export type Schreibweise = 'einsatz' | Zeitdarstellung;

/** Erlaubte Werte, exhaustiv (für `useAdressWert`). */
export const SCHREIBWEISEN: Record<Schreibweise, true> = {
  einsatz: true,
  taktisch: true,
  datum_uhrzeit: true,
};

/** Name einer Darstellung, wie ihn Einstellungen und Gerätewahl nennen. */
export const DARSTELLUNG_NAME: Record<Zeitdarstellung, string> = {
  taktisch: 'Taktisch',
  datum_uhrzeit: 'Datum und Uhrzeit',
};

/** Die Darstellung, die eine Wahl ergibt; `einsatz` nimmt die des Einsatzes. */
export function aufgeloesteSchreibweise(
  wahl: Schreibweise,
  einsatz: Zeitdarstellung | null | undefined,
): Zeitdarstellung {
  return wahl === 'einsatz' ? (einsatz ?? 'taktisch') : wahl;
}

/** Die Wahl als Draht-Wert: `undefined` für „Einsatz“, sonst die Darstellung. */
export function schreibweiseParam(wahl: Schreibweise): Zeitdarstellung | undefined {
  return wahl === 'einsatz' ? undefined : wahl;
}

/**
 * Die Wahl als Query einer Ausgabe vom Server (Excel, CSV, Akte-ZIP; Server
 * `routes::support::SchreibweiseQuery`): leer für „Einsatz“, sonst `?time_notation=…`.
 */
export function schreibweiseQuery(wahl: Schreibweise): string {
  const wert = schreibweiseParam(wahl);
  return wert === undefined ? '' : `?time_notation=${wert}`;
}

/** Beschriftung der Vorgabe: nennt, was der Einsatz vorgibt („Einsatz (taktisch)“). */
export function einsatzSchreibweiseLabel(einsatz: Zeitdarstellung | null | undefined): string {
  return `Einsatz (${DARSTELLUNG_NAME[einsatz ?? 'taktisch'].toLowerCase()})`;
}

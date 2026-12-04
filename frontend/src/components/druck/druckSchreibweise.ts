/**
 * Schreibweise des NÄCHSTEN Drucks an Ort und Stelle (LLH-2435, Entwurf Frage 1: Wahl als Menü
 * am „Drucken / als PDF“). Gesetzt unmittelbar vor dem Druckdialog (`useDrucken`), gelesen von
 * den Konventions-Providern, solange `useDruckModus` druckt; `afterprint` stellt zurück. So bleibt
 * der Bildschirm bei der Wahl am Gerät, und Strg+P druckt wie bisher in der des Einsatzes.
 *
 * Druckansichten mit eigener Seite tragen ihre Wahl in der Adresse (`DruckVorschau`); dort
 * übersteuert `DruckKonventionen` diesen Wert.
 */
import { useSyncExternalStore } from 'react';
import type { Zeitdarstellung } from '../../api/types';
import { schreibweiseParam, type Schreibweise } from '../../anzeige/schreibweise';

let einmalig: Zeitdarstellung | null = null;
const listeners = new Set<() => void>();

function melde(): void {
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function lies(): Zeitdarstellung | null {
  return einmalig;
}

/** Setzt die Schreibweise des anstehenden Drucks; `einsatz` = keine eigene (Vorgabe). */
export function setzeDruckSchreibweise(wahl: Schreibweise): void {
  const neu = schreibweiseParam(wahl) ?? null;
  if (neu === einmalig) return;
  einmalig = neu;
  melde();
}

if (typeof window !== 'undefined') {
  window.addEventListener('afterprint', () => setzeDruckSchreibweise('einsatz'));
}

/** Die gewählte Darstellung des laufenden Drucks; `null` = die des Einsatzes. */
export function useDruckSchreibweiseEinmalig(): Zeitdarstellung | null {
  return useSyncExternalStore(subscribe, lies, () => null);
}

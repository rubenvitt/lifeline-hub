import { useSyncExternalStore } from 'react';
import { sicherLesen, sicherSchreiben } from '../../lib/sichererSpeicher';
import type { Gliederung } from './gruppen';

/**
 * Wie dieses Gerät die Betroffenen gliedert, für alle Einsätze. Einen Filter und die Suche merkt es sich
 * nie: Wer am nächsten Tag öffnet, sähe sonst nur einen Teil. Nimmt der Speicher nichts an, trägt das
 * Modul die Wahl bis zum Neuladen.
 */
const KEY = 'lfh:betroffene:gliederung';
const ERLAUBT: Record<Gliederung, true> = { ohne: true, sichtung: true, ort: true };
const VORGABE: Gliederung = 'sichtung';
const listeners = new Set<() => void>();
let ungespeichert: Gliederung | undefined;

const isGliederung = (wert: string | null): wert is Gliederung =>
  wert !== null && Object.prototype.hasOwnProperty.call(ERLAUBT, wert);

function readGliederung(): Gliederung {
  if (ungespeichert !== undefined) return ungespeichert;
  const wert = sicherLesen(KEY);
  return isGliederung(wert) ? wert : VORGABE;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function saveGliederung(neu: Gliederung): void {
  ungespeichert = sicherSchreiben(KEY, neu) ? undefined : neu;
  for (const listener of listeners) listener();
}

export const useGliederung = (): Gliederung =>
  useSyncExternalStore(subscribe, readGliederung, () => VORGABE);

/**
 * Ordnung der ETB-Zeitachse dieses Geräts (localStorage), reaktiv über useSyncExternalStore — wie
 * die Zeitdarstellung (`anzeige/zeitDarstellungStore.ts`). LLH-2289: Vorgabe ist die laufende
 * Nummer (`nr`); wer nach Ereigniszeit lesen will, wählt `zeit`. Die Wahl gilt je Gerät, nicht je
 * Einsatz oder Person. Der Druck nimmt sie nie (er ordnet immer nach Nummer).
 *
 * Versagt der Speicher (voll oder gesperrt), trägt das Modul die Wahl (LFH-942): sie wirkt sofort
 * in allen Abonnenten und bis zum Neuladen.
 */
import { useSyncExternalStore } from 'react';
import type { EtbOrdnung } from '../api/etb';
import { sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';

const KEY = 'lifeline.etb.ordnung';
const listeners = new Set<() => void>();

/** Die Wahl, die der Speicher nicht aufnahm; `undefined`, solange er sie trägt. */
let gewaehlt: EtbOrdnung | undefined;

export function leseEtbOrdnung(): EtbOrdnung {
  if (gewaehlt !== undefined) return gewaehlt;
  return sicherLesen(KEY) === 'zeit' ? 'zeit' : 'nr';
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Setzt die Ordnung dieses Geräts. */
export function setzeEtbOrdnung(o: EtbOrdnung): void {
  gewaehlt = sicherSchreiben(KEY, o) ? undefined : o;
  listeners.forEach((l) => l());
}

/** Die Ordnung dieses Geräts, `nr` ohne Wahl. */
export function useEtbOrdnung(): EtbOrdnung {
  return useSyncExternalStore(subscribe, leseEtbOrdnung, () => 'nr');
}

/** Nur für Tests: vergisst die Wahl im Modul, damit der nächste Test vom Speicher liest. */
export function etbOrdnungVergessenFuerTests(): void {
  gewaehlt = undefined;
}

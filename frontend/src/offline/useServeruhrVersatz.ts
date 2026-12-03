import { useSyncExternalStore } from 'react';
import { abonniereServeruhr, angezeigterVersatzMs } from './serveruhr';

/**
 * Serveruhr minus Geräteuhr in ms, wie ihn die Anzeige führt (LLH-2324): `0` ohne frische
 * Messung, sonst der Versatz aus `offline/serveruhr.ts`. Zeichnet neu, sobald er sich um mehr als
 * eine Sekunde ändert, auch wenn ein anderer Tab gemessen hat.
 */
export function useServeruhrVersatz(): number {
  return useSyncExternalStore(abonniereServeruhr, angezeigterVersatzMs, () => 0);
}

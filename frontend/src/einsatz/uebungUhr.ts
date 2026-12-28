import type { UebungAnzeige } from '../api/types';

/**
 * Übungszeit jetzt (LLH-2715, ADR-0205): der Stand beim letzten Wechsel, solange die Uhr steht,
 * sonst Stand plus die seit `running_since` vergangene Serverzeit. `jetztMs` ist Serverzeit
 * (`useUhr`); läuft sie hinter dem Start zurück, bleibt es beim Stand.
 */
export function uebungszeitJetzt(uebung: UebungAnzeige, jetztMs: number): number {
  if (uebung.state !== 'laeuft' || !uebung.running_since) return uebung.exercise_time_ms;
  const seit = Date.parse(uebung.running_since);
  if (Number.isNaN(seit)) return uebung.exercise_time_ms;
  return uebung.exercise_time_ms + Math.max(0, jetztMs - seit);
}

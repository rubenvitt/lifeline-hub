import dayjs from 'dayjs';
import { SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN } from '../../api/eingabegrenzen';
import { dauer } from '../../anzeige/dauer';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { tagUndUhrzeit, uhrzeit } from '../../anzeige/zeitDarstellung';

/**
 * Dauer und Zeitraum eines Blocks im Schichtplan (LLH-2424, `frontend/src/kraefte/AGENTS.md`,
 * „Schichtplan“). Ein Block über 24 h ist ungewöhnlich, nicht gesperrt: die Dialoge und der Zug im
 * Raster fragen einmal nach ({@link langeDauerGrund}), und ab 24 h nennt die Anzeige den Tag des
 * Endes ({@link blockZeitraum}), weil „0600–1200“ sonst wie 6 h gelesen würde.
 */

const MINUTE_MS = 60_000;

/** Echte Minuten zwischen Beginn und Ende (über eine Zeitumstellung zählt die Dauer, nicht die Wanduhr). */
export function dauerMinutenVon(vonMs: number, bisMs: number): number {
  return Math.round((bisMs - vonMs) / MINUTE_MS);
}

/** Der Grund der Rückfrage („dauert 30 h“); `null`, solange die Dauer üblich ist (bis 24 h). */
export function langeDauerGrund(minuten: number): string | null {
  return minuten > SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN ? `dauert ${dauer(minuten)}` : null;
}

/**
 * Der Zeitraum eines Blocks für Kachel, Liste und Druck: unter 24 h Uhrzeit–Uhrzeit, ab 24 h das
 * Ende mit Tag.
 */
export function blockZeitraum(vonMs: number, bisMs: number, konv: AnzeigeKonventionen): string {
  const ende =
    dauerMinutenVon(vonMs, bisMs) >= SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN
      ? tagUndUhrzeit(dayjs(bisMs), konv)
      : uhrzeit(dayjs(bisMs), konv);
  return `${uhrzeit(dayjs(vonMs), konv)}–${ende}`;
}

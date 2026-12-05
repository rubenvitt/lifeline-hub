import dayjs from 'dayjs';
import {
  ABLOESUNG_RHYTHMUS_MAX_MINUTEN,
  SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN,
} from '../../api/eingabegrenzen';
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
 * Grund einer eingegebenen Länge („Länge je Schicht“, Schichtlänge eines Postens). Leer, über
 * 7 Tage oder neben dem 5-Minuten-Raster fragt nicht: das lehnt die Feldregel ab.
 */
export function langeLaengeGrund(minuten: number | null): string | null {
  if (minuten == null || minuten > ABLOESUNG_RHYTHMUS_MAX_MINUTEN || minuten % 5 !== 0) return null;
  return langeDauerGrund(minuten);
}

/**
 * Grund eines Zugs im Raster (aufziehen, Kante ziehen, verschieben): die neue Dauer liegt über
 * 24 h und ist nicht die, die der Block schon hat. Wer einen langen Block nur verschiebt, wird
 * nicht erneut gefragt.
 */
export function zugDauerGrund(
  vonMs: number,
  bisMs: number,
  bisher: { von: number; bis: number } | null | undefined,
): string | null {
  const minuten = dauerMinutenVon(vonMs, bisMs);
  if (bisher != null && dauerMinutenVon(bisher.von, bisher.bis) === minuten) return null;
  return langeDauerGrund(minuten);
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

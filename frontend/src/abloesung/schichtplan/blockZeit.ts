import dayjs from 'dayjs';
import {
  ABLOESUNG_RHYTHMUS_MAX_MINUTEN,
  SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN,
} from '../../api/eingabegrenzen';
import { dauer } from '../../anzeige/dauer';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { tagUndUhrzeit, uhrzeit, wanduhr } from '../../anzeige/zeitDarstellung';

/**
 * Dauer und Zeitraum eines Blocks im Schichtplan (LLH-2424, `frontend/src/kraefte/AGENTS.md`,
 * „Schichtplan“). Ein Block über 24 h ist ungewöhnlich, nicht gesperrt: die Dialoge und der Zug im
 * Raster fragen einmal nach ({@link langeDauerGrund}), und ab 24 h nennt die Anzeige den Tag des
 * Endes ({@link blockZeitraum}), weil „0600–1200“ sonst wie 6 h gelesen würde. Über eine
 * Zeitumstellung zählt dafür auch die Wanduhr (LLH-2479).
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
 * Minuten zwischen Beginn und Ende nach der Wanduhr der Anzeigezone, so wie man sie aus
 * „0600–0600“ abliest. Über die Frühjahrsumstellung ist das eine Stunde mehr als die echte Dauer,
 * über die Herbstumstellung eine weniger.
 */
function wanduhrMinuten(vonMs: number, bisMs: number, konv: AnzeigeKonventionen): number {
  const [a, b] = [wanduhr(dayjs(vonMs), konv), wanduhr(dayjs(bisMs), konv)];
  if (!a || !b) return dauerMinutenVon(vonMs, bisMs);
  const ortszeit = (d: dayjs.Dayjs) =>
    Date.UTC(d.year(), d.month(), d.date(), d.hour(), d.minute());
  return dauerMinutenVon(ortszeit(a), ortszeit(b));
}

/**
 * Der Zeitraum eines Blocks für Kachel, Liste und Druck: unter 24 h Uhrzeit–Uhrzeit, ab 24 h das
 * Ende mit Tag. Den Tag nennt das Ende, sobald die echte Dauer ODER die Wanduhr 24 h erreicht
 * (LLH-2479): 06:00 bis 06:00 am Folgetag über die Frühjahrsumstellung dauert nur 23 h, läse sich
 * ohne Tag aber wie 0 h; 06:00 bis 05:30 über die Herbstumstellung dauert 24 h 30 min und hat
 * schon die Rückfrage gestellt. Die Rückfrage selbst bleibt an der echten Dauer.
 */
export function blockZeitraum(vonMs: number, bisMs: number, konv: AnzeigeKonventionen): string {
  const mitTag =
    dauerMinutenVon(vonMs, bisMs) >= SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN ||
    wanduhrMinuten(vonMs, bisMs, konv) >= SCHICHTPLAN_BLOCK_UEBLICH_MAX_MINUTEN;
  const ende = mitTag ? tagUndUhrzeit(dayjs(bisMs), konv) : uhrzeit(dayjs(bisMs), konv);
  return `${uhrzeit(dayjs(vonMs), konv)}–${ende}`;
}

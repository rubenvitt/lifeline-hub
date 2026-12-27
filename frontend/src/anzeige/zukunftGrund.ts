import type { Dayjs } from 'dayjs';
import { dauer, relativ } from './dauer';

/**
 * Wie weit ein Zeitpunkt vor der Serveruhr liegen darf, ohne als „in der Zukunft“ zu gelten: die
 * Toleranz, die der Server Zeitpunkten aus dem Client lässt (`ZUKUNFT_TOLERANZ_SEKUNDEN`,
 * `crates/lifeline-fachmodule/src/routen_support.rs`). Uhren gehen nie gleich.
 */
export const ZUKUNFT_TOLERANZ_S = 60;

/** Volle Minuten, die `zeit` nach `jetzt` liegt, mindestens eine; `null` = nicht in der Zukunft. */
function minutenVoraus(zeit: Dayjs | null | undefined, jetzt: Dayjs): number | null {
  if (zeit == null) return null;
  const sekunden = zeit.diff(jetzt, 'second');
  if (sekunden <= ZUKUNFT_TOLERANZ_S) return null;
  return Math.max(1, Math.round(sekunden / 60));
}

/**
 * „liegt 25 min in der Zukunft“ (ab 24 h mit Tagen), wenn `zeit` mehr als
 * {@link ZUKUNFT_TOLERANZ_S} nach `jetzt` (Serveruhr) liegt; sonst `null`. Ungewöhnlich, nicht
 * verboten (LLH-2276, `components/ungewoehnlich.tsx`).
 */
export function zukunftGrund(zeit: Dayjs | null | undefined, jetzt: Dayjs): string | null {
  const minuten = minutenVoraus(zeit, jetzt);
  return minuten === null ? null : `liegt ${dauer(minuten, { tage: true })} in der Zukunft`;
}

/**
 * Derselbe Abstand in der Kurzform der Dauern („in 25 min“), für den Hinweis neben der Eingabe
 * eines Zeitfelds: dort verdrängte der volle Satz den getippten Text (LLH-2426).
 */
export function zukunftKurz(zeit: Dayjs | null | undefined, jetzt: Dayjs): string | null {
  const minuten = minutenVoraus(zeit, jetzt);
  return minuten === null ? null : relativ(minuten, 'in');
}

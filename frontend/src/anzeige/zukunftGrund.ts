import type { Dayjs } from 'dayjs';
import { dauer } from './dauer';

/**
 * Wie weit ein Zeitpunkt vor der Serveruhr liegen darf, ohne als „in der Zukunft“ zu gelten: die
 * Toleranz, die der Server Zeitpunkten aus dem Client lässt (`ZUKUNFT_TOLERANZ_SEKUNDEN`,
 * `src/routes/support.rs`). Uhren gehen nie gleich.
 */
export const ZUKUNFT_TOLERANZ_S = 60;

/**
 * „liegt 25 min in der Zukunft“ (ab 24 h mit Tagen), wenn `zeit` mehr als
 * {@link ZUKUNFT_TOLERANZ_S} nach `jetzt` (Serveruhr) liegt; sonst `null`. Ungewöhnlich, nicht
 * verboten (LLH-2276, `components/ungewoehnlich.tsx`).
 */
export function zukunftGrund(zeit: Dayjs | null | undefined, jetzt: Dayjs): string | null {
  if (zeit == null) return null;
  const sekunden = zeit.diff(jetzt, 'second');
  if (sekunden <= ZUKUNFT_TOLERANZ_S) return null;
  return `liegt ${dauer(Math.max(1, Math.round(sekunden / 60)), { tage: true })} in der Zukunft`;
}

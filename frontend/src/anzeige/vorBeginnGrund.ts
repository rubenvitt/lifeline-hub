import type { Dayjs } from 'dayjs';
import { dauer } from './dauer';
import type { AnzeigeKonventionen } from './format';
import { zeitKurz } from './zeitDarstellung';
import { alsZeitpunkt } from './zeitEingabe';

/**
 * „liegt 20 min vor der Alarmzeit (13:30)“ (ab 24 h mit Tagen), wenn `zeit` vor `beginn`
 * (`einsatz.begonnen_at`) liegt; sonst `null`. Der Text nennt den Beginn so, wie ihn die
 * Einsatzdaten zeigen („Alarmzeit“), damit auffindbar ist, wo er sich berichtigen lässt.
 * Ungewöhnlich, nicht verboten: der Einsatz wird oft später angelegt, als er begann (LLH-2423,
 * `components/ungewoehnlich.tsx`).
 *
 * Verglichen wird auf die Minute, weil das Feld nur Minuten kennt: der Beginn 13:30:42 macht die
 * Eingabe „13:30“ nicht ungewöhnlich. Ohne Zeit oder ohne lesbaren Beginn gibt es keinen Grund;
 * dann fragt niemand, und der Server nimmt die Zeit an. `jetzt` entscheidet nur, ob der Beginn mit
 * Tag steht ({@link zeitKurz}); Vorgabe ist dort die Serveruhr.
 */
export function vorBeginnGrund(
  zeit: Dayjs | null | undefined,
  beginn: string | null | undefined,
  konv: AnzeigeKonventionen,
  jetzt?: Dayjs | number,
): string | null {
  const start = alsZeitpunkt(beginn)?.startOf('minute');
  if (zeit == null || !zeit.isValid() || !start) return null;
  const minuten = start.diff(zeit.startOf('minute'), 'minute');
  if (minuten <= 0) return null;
  return `liegt ${dauer(minuten, { tage: true })} vor der Alarmzeit (${zeitKurz(start, konv, jetzt)})`;
}

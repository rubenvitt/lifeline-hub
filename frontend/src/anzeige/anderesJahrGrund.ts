import type { Dayjs } from 'dayjs';
import type { AnzeigeKonventionen } from './format';
import { naechsterTag } from './uhrzeit';
import { wanduhr } from './zeitDarstellung';

/**
 * „liegt im Jahr 2025“, wenn `zeit` nicht im laufenden Jahr der Anzeigezone liegt; sonst `null`. Wer
 * am Morgen „28.12. 0600“ tippt und 0600 ist noch nicht gewesen, meint fast nie das Vorjahr, aber so
 * liest es der Zeit-Parser (`zeitParser.ts`). Ungewöhnlich, nicht verboten
 * (`components/ungewoehnlich.tsx`). Der Tag davor fragt nie: In der Neujahrsnacht ist er üblich.
 */
export function anderesJahrGrund(
  zeit: Dayjs | null | undefined,
  konv: AnzeigeKonventionen,
  jetzt: Dayjs,
): string | null {
  const d = wanduhr(zeit, konv);
  const heute = wanduhr(jetzt, konv);
  if (!d || !heute || d.year() === heute.year()) return null;
  if (naechsterTag(d.format('YYYY-MM-DD')) === heute.format('YYYY-MM-DD')) return null;
  return `liegt im Jahr ${d.year()}`;
}

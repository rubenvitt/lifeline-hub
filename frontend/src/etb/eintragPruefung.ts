import type { Dayjs } from 'dayjs';
import type { EinsatzAnzeige, EtbTyp } from '../api/types';
import { nurErfassen } from '../einsatz/schreibrecht';
import {
  fehlendeSeiten,
  laengenVerstoss,
  parseNurBefehl,
  type MetadatenWerte,
  type NurBefehl,
  type TextRange,
  type ZeitBefehl,
} from './schnellerfassungModell';

/** Was einen Eintrag vor dem Senden anhält. Wo es steht und wohin der Fokus geht, sagt die Fläche. */
export type EintragHalt =
  | { art: 'leer' }
  /** Ein lesbares `/zeit` steht noch im Text: Zeit übernehmen, sichtbar, und noch nicht senden. */
  | { art: 'zeit'; zeitpunkt: Dayjs; rest: string }
  /** Der Text ist nur ein Befehl (LLH-1754). Er wirkt oder bleibt stehen, gesendet wird er nie. */
  | { art: 'befehl'; befehl: NurBefehl }
  | { art: 'pflicht'; seiten: ('von' | 'an')[] }
  | { art: 'zuLang'; grund: string }
  /** `angabe` ist die Stelle im Text; ohne sie steht die unlesbare Zeit im Feld (LLH-1866). */
  | { art: 'zeitUnlesbar'; grund: string; angabe: TextRange | null };

/**
 * Die Prüfung vor dem Senden, für jede Fläche, die ins ETB schreibt (`Schnellerfassung.tsx`,
 * `lebenslinie/rahmen/useSchreibzeile.ts`): der erste Halt in fester Folge, `null` heißt senden. Eine
 * neue Regel für Einträge gehört hierher.
 *
 * Danach fragt die Fläche bei einer Zeit in der Zukunft nach (`useUngewoehnlich`); das hängt am
 * vorigen Druck, nicht am Eintrag.
 */
export function checkEintrag({
  inhalt,
  typen,
  wirksam,
  zeitBefehl,
  zeitGrund,
}: {
  inhalt: string;
  /** Die Typen, die ein Befehl hier setzen darf. */
  typen: readonly EtbTyp[];
  /** Von und An samt eigener Stelle (`wirksameMetadaten`). */
  wirksam: MetadatenWerte;
  /** Das `/zeit` im Text (`parseZeitBefehl`). */
  zeitBefehl: ZeitBefehl | null;
  /** Warum das Getippte im Feld Zeit nicht lesbar ist, sonst `null`. */
  zeitGrund: string | null;
}): EintragHalt | null {
  if (inhalt.trim() === '') return { art: 'leer' };
  if (zeitBefehl?.ok)
    return { art: 'zeit', zeitpunkt: zeitBefehl.zeitpunkt, rest: zeitBefehl.rest };
  const befehl = parseNurBefehl(inhalt, typen);
  if (befehl) return { art: 'befehl', befehl };
  const seiten = fehlendeSeiten(wirksam);
  if (seiten.length > 0) return { art: 'pflicht', seiten };
  const zuLang = laengenVerstoss(inhalt, wirksam);
  if (zuLang) return { art: 'zuLang', grund: zuLang };
  // Gesendet würde sonst „jetzt“, und der Eintrag ließe sich nur noch berichtigen.
  if (zeitBefehl)
    return { art: 'zeitUnlesbar', grund: zeitBefehl.grund, angabe: zeitBefehl.angabe };
  if (zeitGrund !== null) return { art: 'zeitUnlesbar', grund: zeitGrund, angabe: null };
  return null;
}

/**
 * Hat ein Eintrag dieser Art den Weg in den Meldungseingang? Wer in den Meldungen nur erfasst, hat ihn
 * bei Lage nicht: Der Server lehnte ihn mit 403 ab, es entstünde eine Lagemeldung (LLH-1817, LLH-2525).
 */
export const isEingangMoeglich = (typ: EtbTyp, einsatz: EinsatzAnzeige): boolean =>
  typ === 'meldung' || (typ === 'lage' && !nurErfassen(einsatz, 'meldungen'));

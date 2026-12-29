import type { WetterAnzeige } from '../api/types';
import { unwetterLage } from './unwetter';

/**
 * Weiß dieses Gerät, ob am Einsatzort ein Unwetter gilt? Nur `bekannt` heißt ja. `abgeschaltet`:
 * Der Server läuft ohne Internet (LLH-2680) und bekommt keine Warnungen. Das ist keine Störung,
 * gesagt wird es trotzdem.
 */
export type Warnstand = 'laedt' | 'unbekannt' | 'bekannt' | 'abgeschaltet';

export interface WarnstandLage {
  /** Ohne Freigaben fragt niemand nach dem Wetter; `gescheitert` heißt: Sie sind nicht abrufbar. */
  modul: 'laedt' | 'gescheitert' | 'gesperrt' | 'frei';
  /** Die Warnungen der letzten Antwort für den heutigen Einsatzort; fehlt, solange keine kam. */
  teil: WetterAnzeige['warnungen'] | undefined;
  /** Seit der letzten Antwort kam der Abruf wiederholt nicht durch. */
  isGescheitert: boolean;
}

/**
 * Der eine Warnstand aus allem, was über Freigabe, Abruf und Antwort bekannt ist. Ob gerade wieder
 * gefragt wird und ob ein Alarm offen ist, steht mit Absicht nicht in der Lage: Beides macht einen
 * unbekannten Stand nicht bekannt.
 */
export function readWarnstand(
  { modul, teil, isGescheitert }: WarnstandLage,
  jetzt: number,
): Warnstand {
  // Für dieses Konto gibt es keine Warnungen; daran ist nichts unbekannt.
  if (modul === 'gesperrt') return 'bekannt';
  if (modul === 'gescheitert') return 'unbekannt';
  if (modul === 'laedt') return 'laedt';
  // Vor „kein Ort“: Inzwischen kann einer gesetzt sein, nach dessen Wetter nie jemand gefragt hat.
  if (isGescheitert) return 'unbekannt';
  if (!teil) return 'laedt';
  // Ohne Einsatzort gibt es auch keine.
  if (teil.zustand === 'kein_ort') return 'bekannt';
  if (teil.zustand === 'abgeschaltet') return 'abgeschaltet';
  return unwetterLage(teil, jetzt) ? 'bekannt' : 'unbekannt';
}

import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Erinnerung } from '../api/types';
import { GRUPPE_LABEL, type FaelligGruppe } from '../kommunikation/gruppierung';

dayjs.extend(utc);

/** Wort und Ton einer fälligen Erinnerung — die „Nächsten Marken“ lesen sie, wenn ihre Zeit
 *  verstrichen ist ({@link erinnerungZustand}). */
export const ERINNERUNG_FAELLIG = { wort: 'fällig', ton: 'achtung' } as const;

/**
 * Gruppen der Seite Erinnerungen (LLH-1911): wie bei den übrigen Kommunikations-Modulen, nur die
 * erste heißt „Fällig“ statt „Überfällig“. Eine Erinnerung ist ein Wecker, keine Frist — sie ist
 * nie „überfällig“ (`frontend/AGENTS.md`, „Linker Kartenrand“).
 */
export const ERINNERUNG_GRUPPE_LABEL: Record<FaelligGruppe, string> = {
  ...GRUPPE_LABEL,
  ueberfaellig: 'Fällig',
};

/**
 * Zustand einer offenen Erinnerung im Überblick (LLH-1749, Spec `ueberblick-offene-vorgaenge`):
 * EINE Stelle für Wort und Ton, die der Abschnitt „Erinnerungen“ der Offenen Vorgänge und die
 * „Nächsten Marken“ gemeinsam lesen — vorher hieß dieselbe Erinnerung dort „fällig“ (gelb) und
 * hier „überfällig“ (rot). Eine Erinnerung ist ein Wecker, keine Frist mit Soll: sie wird „fällig“
 * in der Achtungsrolle, nie „überfällig“ in Alarm.
 *
 * Fällig heißt `ist_faellig` vom Server ODER `faellig_at <= jetzt`: so schlägt sie mit der
 * Seitenuhr um, gleichzeitig mit der Marke, ohne neuen Abruf. `jetzt` in Millisekunden (UTC).
 */
export function erinnerungZustand(
  e: Pick<Erinnerung, 'ist_faellig' | 'faellig_at'>,
  jetzt: number,
): { wort: 'fällig' | 'bald'; ton: 'achtung' | null } {
  return istFaellig(e, jetzt) ? { ...ERINNERUNG_FAELLIG } : { wort: 'bald', ton: null };
}

/**
 * Fällig nach dem Server ODER nach der Seitenuhr. Auch das Modul liest so (LLH-2491): ein Stand
 * von der Platte trägt das Flag vom Zeitpunkt des Abrufs, ohne Netz kommt kein neues.
 */
export function istFaellig(e: Pick<Erinnerung, 'ist_faellig' | 'faellig_at'>, jetzt: number) {
  if (e.ist_faellig) return true;
  const faellig = dayjs.utc(e.faellig_at);
  return faellig.isValid() && faellig.valueOf() <= jetzt;
}

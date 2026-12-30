import { apiGet, apiSend } from './client';
import type { TakeoverReference, UebernahmeAnzeige } from './types';

const pfad = (einsatzId: number) => `/api/incidents/${einsatzId}/takeovers`;

/** Die laufenden Übernahmen des Einsatzes, soweit das Konto das Modul der Sache lesen darf. */
export function loadUebernahmen(einsatzId: number): Promise<UebernahmeAnzeige[]> {
  return apiGet<UebernahmeAnzeige[]>(pfad(einsatzId));
}

/**
 * „Ich übernehme das“, für 15 Minuten. Der Erste gewinnt: Hat es schon jemand, antwortet der Server
 * mit 409 und nennt Stelle und Uhrzeit.
 */
export function startUebernahme(
  einsatzId: number,
  bezug: TakeoverReference,
): Promise<UebernahmeAnzeige> {
  return apiSend<UebernahmeAnzeige>(pfad(einsatzId), 'POST', bezug);
}

export const NOCH_DRAN_MINUTEN = [15, 30, 60] as const;

/** „Noch dran“, ab jetzt gerechnet; nur wer übernommen hat. */
export function extendUebernahme(
  einsatzId: number,
  uebernahmeId: number,
  minutes: (typeof NOCH_DRAN_MINUTEN)[number],
): Promise<UebernahmeAnzeige> {
  return apiSend<UebernahmeAnzeige>(`${pfad(einsatzId)}/${uebernahmeId}/extend`, 'POST', {
    minutes,
  });
}

/** Zurückgeben: Der Alarm ist danach wieder ohne Bearbeiter. */
export function returnUebernahme(einsatzId: number, uebernahmeId: number): Promise<void> {
  return apiSend<void>(`${pfad(einsatzId)}/${uebernahmeId}/return`, 'POST');
}

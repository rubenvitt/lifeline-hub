import { apiSend } from './client';
import type { UebungAnzeige, Zuordnung } from './types';

/**
 * Übung und Übungsuhr steuern (LLH-2715, ADR-0205): nur mit „Übung leiten“ und nur in Übungen.
 * Gelesen wird die Uhr über den Einsatzkopf (`EinsatzAnzeige.exercise`), der nach jedem Wechsel
 * live nachzieht.
 */
const path = (einsatzId: number, schritt = '') => `/api/incidents/${einsatzId}/exercise${schritt}`;

/** Bereitet die Übung vor, auf Wunsch mit einem Drehbuch und der Zuordnung seiner Rollen
 *  (LLH-2716); die Übung bekommt eine Abschrift des Drehbuchs. */
export function bereiteUebungVor(
  einsatzId: number,
  drehbuch?: { script_id: number; cast: Zuordnung[] },
): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId), 'POST', drehbuch);
}

export function starteUebung(einsatzId: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId, '/start'), 'POST');
}

export function halteUebungAn(einsatzId: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId, '/pause'), 'POST');
}

export function setzeUebungFort(einsatzId: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId, '/resume'), 'POST');
}

/** Springt auf eine Übungszeit, nur vorwärts (sonst 422). */
export function springeInUebung(einsatzId: number, ms: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId, '/jump'), 'POST', { exercise_time_ms: ms });
}

export function beendeUebung(einsatzId: number): Promise<void> {
  return apiSend<void>(path(einsatzId, '/end'), 'POST');
}

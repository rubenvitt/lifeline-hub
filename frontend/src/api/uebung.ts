import { apiSend } from './client';
import type { UebungAnzeige } from './types';

/**
 * Übung und Übungsuhr steuern (LLH-2715, ADR-0205): nur mit „Übung leiten“ und nur in Übungen.
 * Gelesen wird die Uhr über den Einsatzkopf (`EinsatzAnzeige.exercise`), der nach jedem Wechsel
 * live nachzieht.
 */
const path = (einsatzId: number, schritt = '') => `/api/incidents/${einsatzId}/exercise${schritt}`;

export function bereiteUebungVor(einsatzId: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId), 'POST');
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

import { apiGet, apiSend } from './client';
import type {
  EinlageAusgabe,
  ErfasstZuordnung,
  Reaktion,
  ReaktionSetzen,
  UebungAnzeige,
  UebungAuswertung,
  UebungEinlagen,
  UebungEintrag,
  Zuordnung,
} from './types';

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

/** Springt genau auf die nächste offene Einlage (LLH-2717); ohne kommende Einlage 422. */
export function springeZurNaechstenEinlage(einsatzId: number): Promise<UebungAnzeige> {
  return apiSend<UebungAnzeige>(path(einsatzId, '/jump'), 'POST', { to: 'next_inject' });
}

export function beendeUebung(einsatzId: number): Promise<void> {
  return apiSend<void>(path(einsatzId, '/end'), 'POST');
}

/**
 * Regie (LLH-2717): Einlagen der offenen Übung mit Wortlaut, Regie-Notiz und erwarteter Reaktion,
 * nur für die, die die Übung leiten. Jede Änderung antwortet mit der ganzen Liste.
 */
export function ladeEinlagen(einsatzId: number): Promise<UebungEinlagen> {
  return apiGet<UebungEinlagen>(path(einsatzId, '/injects'));
}

/** „Jetzt einspielen“ (digital) bzw. „Vorgelesen“ (Sprechzettel). */
export function spieleEinlageEin(einsatzId: number, nr: number): Promise<UebungEinlagen> {
  return apiSend<UebungEinlagen>(path(einsatzId, `/injects/${nr}/play`), 'POST');
}

export function ueberspringeEinlage(einsatzId: number, nr: number): Promise<UebungEinlagen> {
  return apiSend<UebungEinlagen>(path(einsatzId, `/injects/${nr}/skip`), 'POST');
}

export function nimmEinlageWiederAuf(einsatzId: number, nr: number): Promise<UebungEinlagen> {
  return apiSend<UebungEinlagen>(path(einsatzId, `/injects/${nr}/reopen`), 'POST');
}

/** Ausgabeweg einer offenen Einlage; `null` stellt die Vorgabe wieder her. */
export function setzeAusgabe(
  einsatzId: number,
  nr: number,
  output: EinlageAusgabe | null,
): Promise<UebungEinlagen> {
  return apiSend<UebungEinlagen>(path(einsatzId, `/injects/${nr}/output`), 'PUT', { output });
}

export function setzeSelbstlauf(einsatzId: number, an: boolean): Promise<UebungEinlagen> {
  return apiSend<UebungEinlagen>(path(einsatzId, '/self-run'), 'PUT', { self_run: an });
}

/**
 * Auswertung (LLH-2724): Übungen des Einsatzes und je Übung, was mit jeder Einlage geschah. Lesbar
 * auch nach dem Ende und dem Abschluss, nur mit „Übung leiten“; Zuordnen und Setzen nur im aktiven
 * Übungseinsatz an dieser Instanz. Jede Änderung antwortet mit der ganzen Auswertung.
 */
const auswertungPfad = (einsatzId: number, uebungId: number, rest = '') =>
  `/api/incidents/${einsatzId}/exercises/${uebungId}/evaluation${rest}`;

export function ladeUebungen(einsatzId: number): Promise<UebungEintrag[]> {
  return apiGet<UebungEintrag[]>(`/api/incidents/${einsatzId}/exercises`);
}

export function ladeAuswertung(einsatzId: number, uebungId: number): Promise<UebungAuswertung> {
  return apiGet<UebungAuswertung>(auswertungPfad(einsatzId, uebungId));
}

/** „Erfasst“ einer vorgelesenen Einlage; ein leeres Objekt kehrt zum Vorschlag zurück. */
export function setzeErfasst(
  einsatzId: number,
  uebungId: number,
  nr: number,
  zuordnung: ErfasstZuordnung,
): Promise<UebungAuswertung> {
  return apiSend<UebungAuswertung>(
    auswertungPfad(einsatzId, uebungId, `/injects/${nr}/captured`),
    'PUT',
    zuordnung,
  );
}

/** Reaktion von Hand; ohne `met` gilt wieder die Regel. */
export function setzeReaktion(
  einsatzId: number,
  uebungId: number,
  nr: number,
  art: Reaktion,
  setzen: ReaktionSetzen,
): Promise<UebungAuswertung> {
  return apiSend<UebungAuswertung>(
    auswertungPfad(einsatzId, uebungId, `/injects/${nr}/reactions/${art}`),
    'PUT',
    setzen,
  );
}

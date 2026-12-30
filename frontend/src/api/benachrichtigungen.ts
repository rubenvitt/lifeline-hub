import { apiGet, apiSend, mitParametern, type ApiSendOptionen } from './client';
import type {
  BenachrichtigungAnzeige,
  BenachrichtigungArt,
  BenachrichtigungVerlauf,
  BenachrichtigungVorgabeArt,
  BenachrichtigungVorgaben,
  OpenAlarms,
  VorgabeFunktion,
} from './types';

/**
 * Eine eigene Benachrichtigung mit Text (`GET /api/notifications/{id}`). Eine fremde oder
 * aufgeräumte antwortet 404: der Aufrufer zeigt dann nichts.
 */
export function ladeBenachrichtigung(id: number): Promise<BenachrichtigungAnzeige> {
  return apiGet<BenachrichtigungAnzeige>(`/api/notifications/${id}`);
}

/**
 * Die offenen eigenen Benachrichtigungen der letzten zwölf Stunden, jüngste zuerst. Grundlage
 * des Nachreichens (design.md D5): nach `lagged`, nach einem Neuaufbau und beim Öffnen eines
 * Einsatzes.
 */
export function ladeOffeneBenachrichtigungen(): Promise<BenachrichtigungAnzeige[]> {
  return apiGet<BenachrichtigungAnzeige[]>(mitParametern('/api/notifications', { offen: true }));
}

/**
 * Quittiert eine eigene Benachrichtigung; idempotent. Der Server meldet es allen Verbindungen.
 * `offlineQueueBenutzerId` bindet ein vorgemerktes Quittieren an seinen Benutzer (LLH-1477).
 */
export function quittiereBenachrichtigung(id: number, optionen?: ApiSendOptionen): Promise<void> {
  return apiSend<void>(`/api/notifications/${id}/acknowledge`, 'POST', undefined, optionen);
}

/**
 * Der Verlauf eines Einsatzes für den Knopf „Eingänge“ (LLH-1143, design.md D3): die jüngsten
 * eigenen Benachrichtigungen mit Text und die Zahl der ungelesenen Eingänge darunter.
 */
export function ladeBenachrichtigungVerlauf(einsatzId: number): Promise<BenachrichtigungVerlauf> {
  return apiGet<BenachrichtigungVerlauf>(`/api/incidents/${einsatzId}/notifications`);
}

/**
 * Die offenen eigenen Alarme eines Einsatzes, je Sache einer, auch gesehene und ohne Zeitfenster.
 * Über der Obergrenze nennt `total` die ganze Zahl.
 */
export function loadOffeneAlarme(einsatzId: number): Promise<OpenAlarms> {
  return apiGet<OpenAlarms>(`/api/incidents/${einsatzId}/alarms`);
}

/**
 * „Alle gelesen“ (design.md D4): alles bis einschließlich `bisId` außer Alarmen. Der Server meldet
 * es den anderen Tabs mit einem Ereignis samt `gelesen_bis`. `offlineQueueBenutzerId` wie beim
 * Quittieren (LLH-1477).
 */
export function markiereBenachrichtigungenGelesen(
  einsatzId: number,
  bisId: number,
  optionen?: ApiSendOptionen,
): Promise<void> {
  return apiSend<void>(
    `/api/incidents/${einsatzId}/notifications/read`,
    'POST',
    { bis_id: bisId },
    optionen,
  );
}

/**
 * Die Vorgabe je Funktion am Einsatz (LLH-1421, design.md D4): für jede einstellbare Art die
 * Funktionen, für die sie still ist (gespeichert oder Katalog).
 */
export function ladeBenachrichtigungVorgaben(einsatzId: number): Promise<BenachrichtigungVorgaben> {
  return apiGet<BenachrichtigungVorgaben>(`/api/incidents/${einsatzId}/notification-defaults`);
}

/** Setzt die Vorgabe einer Art (ersetzt ihren Stand); liefert den neuen Stand der Art. */
export function setzeBenachrichtigungVorgabe(
  einsatzId: number,
  art: BenachrichtigungArt,
  still: VorgabeFunktion[],
): Promise<BenachrichtigungVorgabeArt> {
  return apiSend<BenachrichtigungVorgabeArt>(
    `/api/incidents/${einsatzId}/notification-defaults/${art}`,
    'PUT',
    { still },
  );
}

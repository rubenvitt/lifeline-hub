import type { VersionsstandAnzeige } from './types';
import { apiGet, apiSend } from './client';

/**
 * Laufende Version des Servers, die zuletzt gestartete und der Lesestand der Neuigkeiten
 * (GET /api/release-notes). Die Versionen gelten für die Instanz, der Lesestand für die
 * angemeldete Person (LLH-2286).
 */
export function ladeVersionsstand(): Promise<VersionsstandAnzeige> {
  return apiGet<VersionsstandAnzeige>('/api/release-notes');
}

/**
 * Die laufende Version für die angemeldete Person als gelesen markieren
 * (POST /api/release-notes/read); andere Personen behalten ihren Hinweis. Aufgerufen beim
 * Öffnen der Neuigkeiten-Seite und beim Schließen der Hinweiskarte.
 */
export function markiereNeuigkeitenGelesen(): Promise<VersionsstandAnzeige> {
  return apiSend<VersionsstandAnzeige>('/api/release-notes/read', 'POST');
}

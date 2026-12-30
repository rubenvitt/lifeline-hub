import type { BenutzerAnzeige, Einmalpasswort, OrgRolle, SystemRolle } from './types';
import { apiGet, apiSend } from './client';

export function listeBenutzer(): Promise<BenutzerAnzeige[]> {
  return apiGet<BenutzerAnzeige[]>('/api/users');
}

export interface NeuerBenutzer {
  anzeigename: string;
  benutzername: string;
  passwort: string;
  system_rolle?: SystemRolle;
  org_rolle?: OrgRolle;
}

export function legeBenutzerAn(b: NeuerBenutzer): Promise<BenutzerAnzeige> {
  return apiSend<BenutzerAnzeige>('/api/users', 'POST', b);
}

/**
 * Deaktivieren. Darf das Konto als letzte aktive Person laufender Einsätze den Zugriff verwalten,
 * antwortet der Server 409 `letzte_einsatzleitung` mit den Einsätzen; `bestaetigt` sendet erneut mit
 * `confirmed: true` (LLH-2198).
 */
export function deaktiviereBenutzer(id: number, bestaetigt = false): Promise<BenutzerAnzeige> {
  return bestaetigt
    ? apiSend<BenutzerAnzeige>(`/api/users/${id}/deactivate`, 'POST', { confirmed: true })
    : apiSend<BenutzerAnzeige>(`/api/users/${id}/deactivate`, 'POST');
}

/**
 * Admin-Reset des zweiten Faktors (LFH-43, bedienbar seit LFH-1122): löscht Secret und
 * Wiederherstellungscodes und beendet alle Anmeldungen der Person.
 */
export function setzeZweitfaktorZurueck(id: number): Promise<BenutzerAnzeige> {
  return apiSend<BenutzerAnzeige>(`/api/users/${id}/totp/reset`, 'POST');
}

/** Partielle Änderung eines bestehenden Benutzers (LFH-286). Nur gesetzte Felder ändern sich. */
export interface PatchBenutzer {
  anzeigename?: string;
  system_rolle?: SystemRolle;
  org_rolle?: OrgRolle;
  aktiv?: boolean;
  /** Vormerkung für die neue Oberfläche in Übungen; gilt nur auf dieser Instanz. */
  neue_oberflaeche?: boolean;
}

export function bearbeiteBenutzer(id: number, patch: PatchBenutzer): Promise<BenutzerAnzeige> {
  return apiSend<BenutzerAnzeige>(`/api/users/${id}`, 'PATCH', patch);
}

/** Vergibt der Person ein Einmalpasswort (LFH-1121): der Server erzeugt es, beendet alle ihre
 *  Sitzungen und liefert es genau dieses eine Mal. `422` für das eigene oder ein SSO-Konto, `404`
 *  für ein fremdes, beides als {@link ApiError}. Die Antwort gehört nie in den Query-Cache. */
export function vergibEinmalpasswort(id: number): Promise<Einmalpasswort> {
  return apiSend<Einmalpasswort>(`/api/users/${id}/one-time-password`, 'POST');
}

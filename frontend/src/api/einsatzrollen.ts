import { ApiError, apiGet, apiSend } from './client';
import type { IncidentRole, IncidentRoleBody, PermissionCatalog } from './types';

/**
 * Einsatzrollen der Organisation (LLH-2282, `src/routes/einsatzrolle.rs`): die vier mitgelieferten
 * zuerst in Rangfolge, dann die eigenen nach Name. Lesen darf jede angemeldete Person (die
 * Rollenauswahl im Reiter „Zugriff“ braucht sie), schreiben nur System-Admin.
 */
export function loadEinsatzrollen(): Promise<IncidentRole[]> {
  return apiGet<IncidentRole[]>('/api/incident-roles');
}

/** Der Rechtekatalog: Gruppen mit ihren Rechten in der Folge, in der die Matrix sie zeigt. */
export function loadRechteKatalog(): Promise<PermissionCatalog> {
  return apiGet<PermissionCatalog>('/api/incident-roles/catalog');
}

export function createEinsatzrolle(daten: IncidentRoleBody): Promise<IncidentRole> {
  return apiSend<IncidentRole>('/api/incident-roles', 'POST', daten);
}

export function updateEinsatzrolle(id: number, daten: IncidentRoleBody): Promise<IncidentRole> {
  return apiSend<IncidentRole>(`/api/incident-roles/${id}`, 'PUT', daten);
}

/**
 * Bestätigt die neuen Rechte des Katalogs (LLH-2528): hebt den Katalogstand der Rolle, ohne ihre
 * Rechte zu ändern. Die Antwort ist die Rolle ohne neue Rechte.
 */
export function acknowledgeEinsatzrolle(id: number): Promise<IncidentRole> {
  return apiSend<IncidentRole>(`/api/incident-roles/${id}/acknowledge`, 'POST');
}

/**
 * 409 `rolle_vergeben` mit den Einsätzen (`rolleVergebenVon`), solange die Rolle in einem
 * laufenden Einsatz vergeben ist.
 */
export function deleteEinsatzrolle(id: number): Promise<void> {
  return apiSend<void>(`/api/incident-roles/${id}`, 'DELETE');
}

const UNBEKANNTE_RECHTE = 'Unbekannte Rechte: ';

/**
 * Die Rechte, die der Server nicht kennt, wenn `e` sein 400 „Unbekannte Rechte: a, b“ ist, sonst
 * `null` (das Feld für sich, Statuscode-Konvention in `src/AGENTS.md`). Die Seite zeigt sie
 * einzeln, statt die Rolle still zu beschneiden.
 */
export function unbekannteRechteVon(e: unknown): string[] | null {
  if (!(e instanceof ApiError) || e.status !== 400) return null;
  if (!e.message.startsWith(UNBEKANNTE_RECHTE)) return null;
  return e.message
    .slice(UNBEKANNTE_RECHTE.length)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

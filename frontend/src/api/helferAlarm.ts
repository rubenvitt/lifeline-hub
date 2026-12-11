import type {
  AlarmAusgeloest,
  HelferAlarmAnzeige,
  HelferGruppe,
  HelferGruppeErreichbarkeit,
} from './types';
import { apiGet, apiSend } from './client';

// Helfer-Alarm (ADR-0176, LLH-2567): Gruppen der Helfergeräte verwaltet die Leitung der
// Organisation, alarmiert wird aus dem Einsatz mit dem Recht `incident:helpers`.

const GRUPPEN = '/api/helper-groups';
const alarme = (einsatzId: number) => `/api/incidents/${einsatzId}/helper-alarms`;

/** `reason` des 409: den Einsatz führt eine andere Instanz, dort alarmieren. */
export const GRUND_NICHT_HIER_GEFUEHRT = 'incident_not_led_here';

/** Die Gruppen der eigenen Organisation mit Gerätezahl. */
export function loadHelferGruppen(): Promise<HelferGruppe[]> {
  return apiGet<HelferGruppe[]>(GRUPPEN);
}

/** Legt eine Gruppe an; 409 bei doppeltem Namen. */
export function createHelferGruppe(name: string): Promise<{ id: number }> {
  return apiSend<{ id: number }>(GRUPPEN, 'POST', { name });
}

/** Benennt eine Gruppe um; 409 bei doppeltem Namen. */
export function renameHelferGruppe(id: number, name: string): Promise<void> {
  return apiSend<void>(`${GRUPPEN}/${id}`, 'PATCH', { name });
}

/** Löscht eine Gruppe; ihre Geräte bleiben freigeschaltet. */
export function deleteHelferGruppe(id: number): Promise<void> {
  return apiSend<void>(`${GRUPPEN}/${id}`, 'DELETE');
}

/** Ersetzt die Gruppen eines Helfergeräts. */
export function setHelferGeraetGruppen(geraetId: number, groupIds: number[]): Promise<void> {
  return apiSend<void>(`/api/helper-devices/${geraetId}/groups`, 'PUT', { group_ids: groupIds });
}

/** Je Gruppe die Geräte, die ein Alarm jetzt träfe, und die erreichbaren davon. */
export function loadHelferAlarmErreichbarkeit(
  einsatzId: number,
): Promise<HelferGruppeErreichbarkeit[]> {
  return apiGet<HelferGruppeErreichbarkeit[]>(`${alarme(einsatzId)}/reachability`);
}

/** Die Alarme des Einsatzes, der jüngste zuerst; auch nach dem Abschluss lesbar. */
export function loadHelferAlarme(einsatzId: number): Promise<HelferAlarmAnzeige[]> {
  return apiGet<HelferAlarmAnzeige[]>(alarme(einsatzId));
}

/** Alarmiert die Gruppen; `text` ist optional. */
export function createHelferAlarm(
  einsatzId: number,
  groupIds: number[],
  text: string | null,
): Promise<AlarmAusgeloest> {
  return apiSend<AlarmAusgeloest>(alarme(einsatzId), 'POST', { group_ids: groupIds, text });
}

/** Beendet einen Alarm; die Antworten bleiben sichtbar. */
export function endHelferAlarm(einsatzId: number, alarmId: number): Promise<void> {
  return apiSend<void>(`${alarme(einsatzId)}/${alarmId}/end`, 'POST');
}

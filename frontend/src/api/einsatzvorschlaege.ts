import type { Einsatzvorschlag, EinsatzvorschlagDetail, EinsatzvorschlagListe } from './types';
import { apiGet, apiSend } from './client';

// Einsatzvorschläge aus Alarmmeldungen (LLH-1192, ADR-0198): nur mit Anlegerecht, sonst 404.
// Annehmen läuft über `POST /api/incidents` mit `einsatzvorschlag_id` (`legeEinsatzAn`).

export function listeEinsatzvorschlaege(): Promise<EinsatzvorschlagListe> {
  return apiGet<EinsatzvorschlagListe>('/api/incident-suggestions');
}

export function ladeEinsatzvorschlag(id: number): Promise<EinsatzvorschlagDetail> {
  return apiGet<EinsatzvorschlagDetail>(`/api/incident-suggestions/${id}`);
}

/** Mit einem laufenden Einsatz der Org verknüpfen; nicht mehr offen: 409. */
export function verknuepfeEinsatzvorschlag(
  id: number,
  einsatzId: number,
): Promise<Einsatzvorschlag> {
  return apiSend<Einsatzvorschlag>(`/api/incident-suggestions/${id}/link`, 'POST', {
    einsatz_id: einsatzId,
  });
}

/** Verwerfen; nicht mehr offen: 409. */
export function verwirfEinsatzvorschlag(id: number): Promise<Einsatzvorschlag> {
  return apiSend<Einsatzvorschlag>(`/api/incident-suggestions/${id}/discard`, 'POST');
}

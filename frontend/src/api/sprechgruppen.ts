import type {
  Betriebsart,
  Sprechgruppe,
  SprechgruppeAuchLokal,
  SprechgruppeEingabe,
} from './types';
import { apiGet, apiSend } from './client';

export function listeSprechgruppen(nurAktive?: boolean): Promise<Sprechgruppe[]> {
  const qs = nurAktive !== undefined ? `?nur_aktive=${nurAktive}` : '';
  return apiGet<Sprechgruppe[]>(`/api/talk-groups${qs}`);
}

/** Katalog-Sprechgruppen mit gleichnamiger Einsatz-Sprechgruppe (LLH-1645, Altbestand). Admin. */
export function listeSprechgruppenAuchLokal(): Promise<SprechgruppeAuchLokal[]> {
  return apiGet<SprechgruppeAuchLokal[]>('/api/talk-groups/also-local');
}

export function legeSprechgruppeAn(eingabe: SprechgruppeEingabe): Promise<Sprechgruppe> {
  return apiSend<Sprechgruppe>('/api/talk-groups', 'POST', eingabe);
}

export function aktualisiereSprechgruppe(
  id: number,
  eingabe: SprechgruppeEingabe,
): Promise<Sprechgruppe> {
  return apiSend<Sprechgruppe>(`/api/talk-groups/${id}`, 'PATCH', eingabe);
}

export function deaktiviereSprechgruppe(id: number): Promise<void> {
  return apiSend<void>(`/api/talk-groups/${id}/deactivate`, 'POST');
}

export function listeEinsatzSprechgruppen(einsatzId: number): Promise<Sprechgruppe[]> {
  return apiGet<Sprechgruppe[]>(`/api/incidents/${einsatzId}/talk-groups`);
}

export function legeEinsatzSprechgruppeAn(
  einsatzId: number,
  eingabe: { bezeichnung: string; betriebsart: Betriebsart; hinweis?: string },
): Promise<Sprechgruppe> {
  return apiSend<Sprechgruppe>(`/api/incidents/${einsatzId}/talk-groups`, 'POST', eingabe);
}

/** Felder einer einsatzlokalen Sprechgruppe; gesendet wird nur, was gesetzt ist (`null` leert). */
export type SprechgruppeFelder = Partial<{
  bezeichnung: string;
  betriebsart: Betriebsart;
  hinweis: string | null;
  netz: string | null;
  sicherheit: string | null;
}>;

/** 409 bei vorhandenem Namen, 404 bei Katalog- oder fremder Sprechgruppe. */
export function aendereEinsatzSprechgruppe(
  einsatzId: number,
  id: number,
  felder: SprechgruppeFelder,
): Promise<Sprechgruppe> {
  return apiSend<Sprechgruppe>(`/api/incidents/${einsatzId}/talk-groups/${id}`, 'PATCH', felder);
}

/** 409, solange Stellen die Sprechgruppe tragen; 404, wenn sie schon weg ist. */
export function entferneEinsatzSprechgruppe(einsatzId: number, id: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/talk-groups/${id}`, 'DELETE');
}

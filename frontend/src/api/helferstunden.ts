import { apiDatei, apiGet } from './client';
import { EXPORT_TIMEOUT_MS } from './exportTimeout';
import { schreibweiseQuery, type Schreibweise } from '../anzeige/schreibweise';
import type { Helferstunden } from './types';

/**
 * Helferstunden eines abgeschlossenen Einsatzes (LLH-2115): je Person ihre Perioden ab der
 * Alarmierung bis zur Entlassung, offene bis zum Abschluss. Liegt unter dem Modul Personal und
 * erbt dessen Sperre; vor dem Abschluss antwortet der Server mit 422.
 */
function pfad(einsatzId: number): string {
  return `/api/incidents/${einsatzId}/personnel/volunteer-hours`;
}

export function ladeHelferstunden(einsatzId: number): Promise<Helferstunden> {
  return apiGet<Helferstunden>(pfad(einsatzId));
}

/** Dieselben Zeilen als CSV, eine Zeile je Periode, Zeiten in der gewählten Schreibweise. */
export function ladeHelferstundenExport(
  einsatzId: number,
  schreibweise: Schreibweise = 'einsatz',
): Promise<Blob> {
  return apiDatei(`${pfad(einsatzId)}/export${schreibweiseQuery(schreibweise)}`, {
    timeoutMs: EXPORT_TIMEOUT_MS,
  });
}

import { apiGet, apiSend } from './client';
import type {
  PlanSymbolBody,
  PlanSymbolPatch,
  PlanZoneBody,
  PlanZonePatch,
  Skizze,
  SkizzeAblegenBody,
  SkizzePatch,
  SkizzenUebernahme,
  SkizzeSymbol,
  SkizzeZone,
} from './types';

/**
 * Skizzen an der Karte ohne Einsatz (LLH-2583, ADR-0182): eigene und für die Organisation
 * geteilte. Ändern und teilen nur der Ersteller (403), eine nicht lesbare Skizze ist 404, eine
 * Gerätesitzung 403. Bodies der Zeichnungen wie an der Karte einer Planung.
 */
const basis = '/api/sketches';

export function listSkizzen(): Promise<Skizze[]> {
  return apiGet<Skizze[]>(basis);
}

export function ladeSkizze(id: number): Promise<Skizze> {
  return apiGet<Skizze>(`${basis}/${id}`);
}

/** „Ablegen“: Name und alles, was gezeichnet ist, in einem Zug. */
export function legeSkizzeAn(body: SkizzeAblegenBody): Promise<Skizze> {
  return apiSend<Skizze>(basis, 'POST', body);
}

export function aendereSkizze(id: number, patch: SkizzePatch): Promise<Skizze> {
  return apiSend<Skizze>(`${basis}/${id}`, 'PATCH', patch);
}

export function loescheSkizze(id: number): Promise<void> {
  return apiSend<void>(`${basis}/${id}`, 'DELETE');
}

export function listSkizzeZonen(id: number): Promise<SkizzeZone[]> {
  return apiGet<SkizzeZone[]>(`${basis}/${id}/zones`);
}

export function legeSkizzeZoneAn(id: number, daten: PlanZoneBody): Promise<SkizzeZone> {
  return apiSend<SkizzeZone>(`${basis}/${id}/zones`, 'POST', daten);
}

export function aendereSkizzeZone(
  id: number,
  zoneId: number,
  daten: PlanZonePatch,
): Promise<SkizzeZone> {
  return apiSend<SkizzeZone>(`${basis}/${id}/zones/${zoneId}`, 'PATCH', daten);
}

export function loescheSkizzeZone(id: number, zoneId: number): Promise<void> {
  return apiSend<void>(`${basis}/${id}/zones/${zoneId}`, 'DELETE');
}

export function listSkizzeSymbole(id: number): Promise<SkizzeSymbol[]> {
  return apiGet<SkizzeSymbol[]>(`${basis}/${id}/free-symbols`);
}

export function legeSkizzeSymbolAn(id: number, daten: PlanSymbolBody): Promise<SkizzeSymbol> {
  return apiSend<SkizzeSymbol>(`${basis}/${id}/free-symbols`, 'POST', daten);
}

export function aendereSkizzeSymbol(
  id: number,
  symbolId: number,
  daten: PlanSymbolPatch,
): Promise<SkizzeSymbol> {
  return apiSend<SkizzeSymbol>(`${basis}/${id}/free-symbols/${symbolId}`, 'PATCH', daten);
}

export function loescheSkizzeSymbol(id: number, symbolId: number): Promise<void> {
  return apiSend<void>(`${basis}/${id}/free-symbols/${symbolId}`, 'DELETE');
}

/**
 * Kopiert die Zeichnungen auf die Lagekarte eines laufenden Einsatzes (alle Ansichten, ein
 * ETB-Eintrag). Recht wie das Zeichnen auf der Lagekarte; leer 422.
 */
export function uebernehmeSkizzeInEinsatz(
  einsatzId: number,
  skizzeId: number,
): Promise<SkizzenUebernahme> {
  return apiSend<SkizzenUebernahme>(
    `/api/incidents/${einsatzId}/sketches/${skizzeId}/transfer`,
    'POST',
  );
}

/** Kopiert die Zeichnungen an die Karte einer Planung; übernommene Planung 409, leer 422. */
export function uebernehmeSkizzeInPlanung(
  planungId: number,
  skizzeId: number,
): Promise<SkizzenUebernahme> {
  return apiSend<SkizzenUebernahme>(
    `/api/plans/${planungId}/sketches/${skizzeId}/transfer`,
    'POST',
  );
}

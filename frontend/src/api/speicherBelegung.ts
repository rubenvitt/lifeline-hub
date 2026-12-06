import { apiGet } from './client';
import type { components } from './types.generated';

export type IncidentStorage = components['schemas']['IncidentStorage'];
export type StorageFile = components['schemas']['StorageFile'];

/** Speicherbelegung eines Einsatzes nach Ablage, für die Sektion „Speicher“ (LLH-2459). */
export function ladeSpeicherBelegung(einsatzId: number): Promise<IncidentStorage> {
  return apiGet<IncidentStorage>(`/api/incidents/${einsatzId}/storage`);
}

import { apiGet } from './client';
import type { LagemonitorAnzeige } from './types';

/**
 * Verdichtetes Lagebild des Lagemonitors (LFH-892): für eine Gerätesitzung dieser Ansicht und die
 * Wand einer Person mit Leserecht auf das Lagebild (LLH-2730).
 */
export function ladeLagemonitor(einsatzId: number): Promise<LagemonitorAnzeige> {
  return apiGet<LagemonitorAnzeige>(`/api/incidents/${einsatzId}/situation-monitor`);
}

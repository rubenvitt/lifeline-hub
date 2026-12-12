import type { ZeichenBegriff } from './types';
import { apiGet, apiSend } from './client';

/** Eingabe für Anlegen und Ersetzen: immer der ganze Begriff (LLH-2579). */
export interface ZeichenBegriffEingabe {
  kuerzel: string;
  name: string;
  suchwoerter: string[];
  beschreibung: string | null;
  zeichen_spec: string;
}

export function listeZeichenBegriffe(): Promise<ZeichenBegriff[]> {
  return apiGet<ZeichenBegriff[]>('/api/symbol-terms');
}

export function legeZeichenBegriffAn(daten: ZeichenBegriffEingabe): Promise<ZeichenBegriff> {
  return apiSend<ZeichenBegriff>('/api/symbol-terms', 'POST', daten);
}

export function ersetzeZeichenBegriff(
  id: number,
  daten: ZeichenBegriffEingabe,
): Promise<ZeichenBegriff> {
  return apiSend<ZeichenBegriff>(`/api/symbol-terms/${id}`, 'PUT', daten);
}

export function loescheZeichenBegriff(id: number): Promise<void> {
  return apiSend<void>(`/api/symbol-terms/${id}`, 'DELETE');
}

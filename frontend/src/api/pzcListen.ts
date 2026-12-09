import { apiGet } from './client';
import type { PzcLists } from './types';

/**
 * PZC-Listen (`GET /api/pzc-lists`, `src/routes/pzc.rs`): die mitgelieferten Fassungen mit
 * Kopfangaben und Codes, dazu die Kennung der Vorgabe. Lesen darf jede angemeldete Person.
 */
export function loadPzcListen(): Promise<PzcLists> {
  return apiGet<PzcLists>('/api/pzc-lists');
}

import { apiGet, apiSend, mitParametern } from './client';
import type {
  Nachforderung,
  NachforderungArtUeblich,
  NachforderungEintreffenEingabe,
  NachforderungStatus,
  NachforderungZusageEingabe,
  NeueNachforderung,
  PatchNachforderung,
} from './types';

interface NachforderungFilter {
  status?: string;
}

export function listeNachforderungen(
  einsatzId: number,
  filter: NachforderungFilter = {},
): Promise<Nachforderung[]> {
  return apiGet<Nachforderung[]>(
    mitParametern(`/api/incidents/${einsatzId}/resource-requests`, { status: filter.status }),
  );
}

/**
 * Übliche Arten der Organisation (LLH-1379): aus anderen Einsätzen der Einsatz-Org, die der
 * Benutzer lesen darf, nach Zahl der Einsätze; ohne den laufenden.
 */
export function listeUeblicheArten(einsatzId: number): Promise<NachforderungArtUeblich[]> {
  return apiGet<NachforderungArtUeblich[]>(`/api/incidents/${einsatzId}/resource-requests/types`);
}

export function legeNachforderungAn(
  einsatzId: number,
  daten: NeueNachforderung,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(`/api/incidents/${einsatzId}/resource-requests`, 'POST', daten);
}

/** Bedarfs-Status weiterschalten (linear: zugesagt/unterwegs/eingetroffen). */
export function setzeNachforderungStatus(
  einsatzId: number,
  nachforderungId: number,
  status: NachforderungStatus,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}/status`,
    'POST',
    { status },
  );
}

/** Nachforderung ablehnen (Abzweig) mit optionalem Grund. */
export function lehneNachforderungAb(
  einsatzId: number,
  nachforderungId: number,
  grund?: string,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}/decline`,
    'POST',
    { grund },
  );
}

/** Zusage mit Menge, Wer und voraussichtlichem Eintreffen erfassen (LLH-1097 D4). */
export function erfasseZusage(
  einsatzId: number,
  nachforderungId: number,
  zusage: NachforderungZusageEingabe,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}/commitment`,
    'POST',
    zusage,
  );
}

/** Nachforderung durch die eigene Führung zurückziehen (terminal, LLH-1097 D8). */
export function zieheNachforderungZurueck(
  einsatzId: number,
  nachforderungId: number,
  grund?: string,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}/withdraw`,
    'POST',
    { grund },
  );
}

/** Offene Nachforderung bearbeiten, nur geänderte Felder (LLH-1097 D9). */
export function patcheNachforderung(
  einsatzId: number,
  nachforderungId: number,
  aenderung: PatchNachforderung,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}`,
    'PATCH',
    aenderung,
  );
}

/**
 * Eintreffen melden in einem Schritt (LLH-2296): Stufe „Eingetroffen“ aus „Zugesagt“ oder
 * „Unterwegs“, je nach `als` mit Übernahme als Einheiten (Verbleib frei) oder Material (Ort).
 */
export function meldeEintreffen(
  einsatzId: number,
  nachforderungId: number,
  eingabe: NachforderungEintreffenEingabe,
): Promise<Nachforderung> {
  return apiSend<Nachforderung>(
    `/api/incidents/${einsatzId}/resource-requests/${nachforderungId}/arrival`,
    'POST',
    eingabe,
  );
}

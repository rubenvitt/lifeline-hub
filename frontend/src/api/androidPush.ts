import { apiGet, apiSend } from './client';
import type { AndroidPushStand, BenachrichtigungArt } from './types';

/**
 * Meldungen der Android-App bei geschlossener App (LLH-2633, `src/routes/android_push.rs`). Ein
 * Gerätekonto bekommt 403, ein älterer Server ohne die Routen 404. Die Anmeldung hängt an Konto und
 * Gerät (`kennung`) und an der Sitzung, die sie zuletzt gemeldet hat (`an_dieser_sitzung`).
 */

/** Kennung, nach der gefragt wird, wenn die App für diesen Server noch keine hat. */
const KEINE_KENNUNG = '00000000-0000-0000-0000-000000000000';

export function ladeAndroidPushStand(kennung?: string): Promise<AndroidPushStand> {
  const abfrage = new URLSearchParams({ kennung: kennung ?? KEINE_KENNUNG });
  return apiGet<AndroidPushStand>(`/api/android-push?${abfrage.toString()}`);
}

/** Anmeldung dieses Geräts; kein Backend-Schema (der Server liest sie nur). */
export interface AndroidPushAnmeldungEingabe {
  /** UUID, die die App je Server erzeugt und behält (`registration_id` der Hülle). */
  kennung: string;
  /** 32 Byte als Base64url: das Geheimnis des Dauerdiensts. */
  geheimnis: string;
  inhalt?: boolean;
  stumm?: BenachrichtigungArt[];
}

export function meldeAndroidPushAn(e: AndroidPushAnmeldungEingabe): Promise<void> {
  return apiSend<void>('/api/android-push/registration', 'PUT', e);
}

export function meldeAndroidPushAb(kennung: string): Promise<void> {
  return apiSend<void>('/api/android-push/registration', 'DELETE', { kennung });
}

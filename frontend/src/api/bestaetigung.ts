import type { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import type { ConfirmStatus } from './types';
import { apiGet, apiSend } from './client';
import type { WebauthnRequestChallenge } from './webauthn';

/**
 * Bestätigung der laufenden Sitzung (LLH-2174): wer einen Passkey anlegt, bestätigt vorher binnen
 * zehn Minuten Passwort, Passkey oder die Anmeldung bei der Organisation. Die Routen liegen unter
 * `/api/auth/confirm`.
 */

/** `grund` des 422, wenn der Zweite Faktor bei aktivem Faktor fehlt. */
export const GRUND_CODE_NOETIG = 'code_noetig';

/** GET /api/auth/confirm — bis wann die Sitzung bestätigt ist und welche Wege das Konto hat. */
export function ladeBestaetigung(): Promise<ConfirmStatus> {
  return apiGet<ConfirmStatus>('/api/auth/confirm');
}

/** POST /api/auth/confirm — Passwortweg, bei aktivem zweiten Faktor mit Code. 204. */
export function bestaetigeMitPasswort(password: string, code?: string): Promise<void> {
  return apiSend<void>('/api/auth/confirm', 'POST', {
    password,
    ...(code ? { code } : {}),
  });
}

/** POST /api/auth/confirm/passkey/start — Herausforderung über die eigenen Passkeys. */
export function bestaetigePasskeyStart(): Promise<WebauthnRequestChallenge> {
  return apiSend<WebauthnRequestChallenge>('/api/auth/confirm/passkey/start', 'POST');
}

/** POST /api/auth/confirm/passkey/finish — Ergebnis von `startAuthentication`. 204. */
export function bestaetigePasskeyAbschluss(cred: AuthenticationResponseJSON): Promise<void> {
  return apiSend<void>('/api/auth/confirm/passkey/finish', 'POST', cred);
}

/**
 * Adresse des SSO-Wegs (Top-Level-Navigation, kein JSON): der Server schickt zurück auf `von`,
 * mit `bestaetigt=1` oder `bestaetigung=fehlgeschlagen` angehängt.
 */
export function ssoBestaetigungUrl(von: string): string {
  return `/api/auth/oidc/confirm?von=${encodeURIComponent(von)}`;
}

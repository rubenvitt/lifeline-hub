import type { PasskeyAnzeige, PasskeysEntfernt } from './types';
import { apiGet, apiSend } from './client';

/**
 * Eigene Passkeys sehen und entfernen (LLH-2174). Die Liste trägt keine Schlüsseldaten. Entfernen
 * braucht keine Bestätigung; `end_sessions` beendet dabei alle anderen Anmeldungen der Person.
 */

/** `grund` des 422 beim Entfernen des letzten Passkeys eines Kontos unter Passkey-Pflicht. */
export const GRUND_LETZTER_PASSKEY = 'letzter_passkey_unter_pflicht';

export function ladeEigenePasskeys(): Promise<PasskeyAnzeige[]> {
  return apiGet<PasskeyAnzeige[]>('/api/auth/passkeys');
}

export function entferneEigenenPasskey(
  id: number,
  endSessions: boolean,
): Promise<PasskeysEntfernt> {
  return apiSend<PasskeysEntfernt>(
    `/api/auth/passkeys/${id}?end_sessions=${endSessions ? 'true' : 'false'}`,
    'DELETE',
  );
}

/** Passkeys einer Person für den Admin (LLH-2174). Die Liste trägt keine Schlüsseldaten. */
export function ladePasskeysVon(benutzerId: number): Promise<PasskeyAnzeige[]> {
  return apiGet<PasskeyAnzeige[]>(`/api/users/${benutzerId}/passkeys`);
}

/**
 * Entfernt einen Passkey der Person. `end_sessions` beendet dabei alle Anmeldungen des Kontos.
 * Unter Passkey-Pflicht lehnt der Server den letzten ab (422, `grund` {@link GRUND_LETZTER_PASSKEY}).
 */
export function entfernePasskeyVon(
  benutzerId: number,
  id: number,
  endSessions: boolean,
): Promise<PasskeysEntfernt> {
  return apiSend<PasskeysEntfernt>(
    `/api/users/${benutzerId}/passkeys/${id}?end_sessions=${endSessions ? 'true' : 'false'}`,
    'DELETE',
  );
}

/** Entfernt alle Passkeys der Person; sonst wie {@link entfernePasskeyVon}. */
export function entferneAllePasskeysVon(
  benutzerId: number,
  endSessions: boolean,
): Promise<PasskeysEntfernt> {
  return apiSend<PasskeysEntfernt>(
    `/api/users/${benutzerId}/passkeys?end_sessions=${endSessions ? 'true' : 'false'}`,
    'DELETE',
  );
}

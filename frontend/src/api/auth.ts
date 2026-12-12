import type { AppCode, AuthProvider, BenutzerAnzeige, MeAntwort } from './types';
import { ERWARTETER_BENUTZER_HEADER, apiGet, apiSend } from './client';
import { setzeUebergangsKennung } from '../auth/identitaet';

/** Schmale Antwort auf `POST /api/auth/login`, wenn TOTP als zweiter Faktor aktiv ist: KEIN
 *  Benutzer, KEINE Session; der Server setzt ein HttpOnly `mfa_pending`-Cookie, weiter geht es
 *  über `totpFinish()` (`api/totp.ts`). Serverseitig `#[serde(untagged)]` und bewusst nicht im
 *  Typ-Codegen: die Nicht-TOTP-Form bleibt byte-identisch `BenutzerAnzeige`. */
export interface MfaErforderlich {
  mfa_erforderlich: string;
}

/** Schmale Antwort auf `POST /api/auth/login` bzw. `POST /api/auth/totp/finish`, wenn das Konto
 *  unter Änderungszwang steht (LFH-1121, Einmalpasswort): KEIN Benutzer, KEINE Session; der Server
 *  setzt ein HttpOnly `passwort_wechsel`-Cookie, weiter geht es über {@link passwortFestlegen}.
 *  Wie {@link MfaErforderlich} untagged und nicht im Typ-Codegen. */
export interface PasswortWechselErforderlich {
  passwort_wechsel_erforderlich: true;
}

export function login(
  benutzername: string,
  passwort: string,
): Promise<BenutzerAnzeige | MfaErforderlich | PasswortWechselErforderlich> {
  return apiSend<BenutzerAnzeige | MfaErforderlich | PasswortWechselErforderlich>(
    '/api/auth/login',
    'POST',
    { benutzername, passwort },
  );
}

/** Legt nach einem Login mit Einmalpasswort das eigene Passwort fest (LFH-1121) und öffnet damit
 *  erst die Sitzung. Die Identität kommt allein aus dem `passwort_wechsel`-Cookie. `422`, wenn das
 *  neue dem bisherigen gleicht, `400` bei falscher Länge, `401` ohne gültigen Zwischenschritt —
 *  alle als {@link ApiError}. Request-DTO handgepflegt (Server: `PasswortFestlegen`). */
export function passwortFestlegen(neuesPasswort: string): Promise<BenutzerAnzeige> {
  return apiSend<BenutzerAnzeige>('/api/auth/password/set', 'POST', {
    neues_passwort: neuesPasswort,
  });
}

/** Kopf der erwarteten Sitzung beim Abmelden (LLH-1535, Server `ERWARTETE_SITZUNG_HEADER`). */
export const ERWARTETE_SITZUNG_HEADER = 'X-Erwartete-Sitzung';

/**
 * Meldet die Sitzung des Cookies ab. Mit `erwartet` nur, wenn sie diesem Benutzer und, falls
 * bekannt, dieser Sitzung gehört (sonst 412, nichts wird beendet): für das Nachholen einer
 * gescheiterten Abmeldung, das sonst eine inzwischen neue Anmeldung träfe.
 */
export function logout(erwartet?: Pick<MeAntwort, 'id' | 'sitzung'>): Promise<void> {
  if (!erwartet) return apiSend<void>('/api/auth/logout', 'POST');
  const koepfe: Record<string, string> = { [ERWARTETER_BENUTZER_HEADER]: String(erwartet.id) };
  if (erwartet.sitzung) koepfe[ERWARTETE_SITZUNG_HEADER] = erwartet.sitzung;
  return apiSend<void>('/api/auth/logout', 'POST', undefined, { koepfe });
}

/** Der angemeldete Benutzer; eine Gerätesitzung (LFH-892) trägt zusätzlich `geraet`. */
export async function me(): Promise<MeAntwort> {
  const antwort = await apiGet<MeAntwort>('/api/auth/me');
  // Vor jedem Vergleich mit dem Tab bekannt (LLH-2378, ADR-0179): Sätze unter der instanzweiten
  // Kennung von vor dem Update zählen wie Altbestand, nicht als fremdes Konto.
  setzeUebergangsKennung(antwort.speicher_kennung_instanz);
  return antwort;
}

/** Lädt die aktiven Auth-Provider für die Login-UI (serverseitig auf `aktiviert==true`
 *  gefiltert). Die volle Liste für die Verwaltung liefert {@link providerListeAdmin}. */
export function providerListe(): Promise<AuthProvider[]> {
  return apiGet<AuthProvider[]>('/api/auth/providers');
}

/** Lädt die VOLLE Provider-Liste inkl. deaktivierter für die Verwaltung. Lesen dürfen Admin und
 *  Führungskraft (nur `id`, `typ`, `anzeigename`, `aktiviert`, LLH-2225), Schalten nur der Admin;
 *  `401`/`403` als {@link ApiError}. */
export function providerListeAdmin(): Promise<AuthProvider[]> {
  return apiGet<AuthProvider[]>('/api/auth/providers/admin');
}

/** Schaltet einen Auth-Provider an/aus (Admin) und gibt die aktualisierte Liste zurück. `404`
 *  (unbekannt) und `409` (Lockout: letzter admin-tauglicher Login-Weg) kommen als
 *  {@link ApiError}. */
export function providerSchalten(id: string, aktiviert: boolean): Promise<AuthProvider[]> {
  return apiSend<AuthProvider[]>(`/api/auth/providers/${id}`, 'PUT', { aktiviert });
}

/** Mindestlänge eines neuen Passworts. Spiegel von `PASSWORT_MIN_LEN` in
 *  `src/routes/benutzer.rs` — die Grenze setzt der Server durch (400); hier steht sie nur, damit
 *  die Maske vor dem Absenden dasselbe sagt. */
export const PASSWORT_MIN_LAENGE = 8;

/** Wechselt das Passwort des angemeldeten Benutzers (LFH-471). `422` bei falschem bisherigem
 *  Passwort oder einem neuen aus bekannten Datenlecks (LLH-2284), `400` bei zu kurzem neuen, alles
 *  als {@link ApiError}. Die eigene Sitzung bleibt, alle anderen Sitzungen des Kontos beendet der
 *  Server. */
export function passwortAendern(altesPasswort: string, neuesPasswort: string): Promise<void> {
  return apiSend<void>('/api/auth/password', 'POST', {
    altes_passwort: altesPasswort,
    neues_passwort: neuesPasswort,
  });
}

/** Stellt aus der Browsersitzung einen Einmalcode für die Lifeline-App aus (LFH-818), gebunden an die
 *  `challenge` der Hülle. `401` ohne Sitzung, `400` bei falscher Form der `challenge`. Request-DTO
 *  handgepflegt (Server: `AppCodeAnfrage`). */
export function appCodeAusstellen(challenge: string): Promise<AppCode> {
  return apiSend<AppCode>('/api/auth/app-code', 'POST', { challenge });
}

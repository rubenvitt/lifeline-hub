import type {
  HelferGeraetAnzeige,
  HelferGeraetEinladung,
  HelferGeraetEinladungStand,
} from './types';
import { apiGet, apiSend } from './client';

// Helfer-App, Seite der Organisation: Helfergeräte freischalten, sperren, entfernen und der
// Org-QR, mit dem sich ein Gerät ohne Einsatz anmeldet. Der Server lässt nur den Org-Admin zu.

const BASIS = '/api/helper-devices';

/** Weiche der Helfer-App für Geräte der Organisation: ohne Sitzung, der Code steht im Fragment. */
export const HELFER_ORG_PFAD = '/helfer-org';

/**
 * Adresse im QR-Code des Org-QR: `<origin>/helfer-org#<CODE>`. Wie bei `helferAdresse` (Einsatz)
 * steht der Code im Fragment, das der Browser nie an den Server schickt. Nennt der Server eine
 * eigene Adresse (`url`), gilt sie; heute ist sie `null`.
 */
export function orgQrAdresse(code: string, url: string | null, origin = window.location.origin) {
  return url ?? `${origin}${HELFER_ORG_PFAD}#${encodeURIComponent(code)}`;
}

/**
 * Adresse zum Eintippen in der Helfer-App („Adresse eingeben“ mit Org-Code, LLH-2530): Host und
 * Port des Org-QR ohne `https://` und Pfad, z. B. `hub.example` oder `elw.local:8443`.
 */
export function orgQrHost(adresse: string): string {
  try {
    return new URL(adresse).host;
  } catch {
    return adresse;
  }
}

/** Alle Helfergeräte der Organisation, in jedem Zustand. */
export function loadHelferGeraete(): Promise<HelferGeraetAnzeige[]> {
  return apiGet<HelferGeraetAnzeige[]>(BASIS);
}

/** Stand des gültigen Org-QR (ohne Code); `null`, wenn keiner gilt. */
export function loadOrgQrStand(): Promise<HelferGeraetEinladungStand | null> {
  return apiGet<HelferGeraetEinladungStand | null>(`${BASIS}/invitations`);
}

/** Legt einen Org-QR an und ersetzt einen gültigen alten. Der Code steht nur in dieser Antwort. */
export function createOrgQr(): Promise<HelferGeraetEinladung> {
  return apiSend<HelferGeraetEinladung>(`${BASIS}/invitations`, 'POST');
}

/** Widerruft den Org-QR; schon freigeschaltete Geräte bleiben. */
export function revokeOrgQr(): Promise<void> {
  return apiSend<void>(`${BASIS}/invitations/revoke`, 'POST');
}

/** Schaltet ein beantragtes Gerät frei. */
export function confirmHelferGeraet(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}/confirm`, 'POST');
}

/** Lehnt ein beantragtes Gerät ab. */
export function rejectHelferGeraet(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}/reject`, 'POST');
}

/** Sperrt ein freigeschaltetes Gerät. */
export function deactivateHelferGeraet(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}/deactivate`, 'POST');
}

/** Schaltet ein gesperrtes Gerät wieder frei. */
export function reactivateHelferGeraet(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}/reactivate`, 'POST');
}

/** Entfernt ein Gerät; es kann sich neu beantragen. */
export function deleteHelferGeraet(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}`, 'DELETE');
}

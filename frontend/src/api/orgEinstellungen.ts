import type {
  OrgEinstellungen,
  OrgEinstellungenUpdate,
  OrgModulEinstellungen,
  OrgModulEinstellungUpdate,
} from './types';
import { apiGet, apiSend } from './client';

/** Org-weite Einstellungen laden (GET /api/org-settings).
 *  Berechtigung: admin oder fuehrungskraft. */
export function ladeOrgEinstellungen(): Promise<OrgEinstellungen> {
  return apiGet<OrgEinstellungen>('/api/org-settings');
}

/** Org-weite Einstellungen setzen (PUT /api/org-settings, Vollersatz).
 *  Berechtigung: nur system_rolle=admin (sonst 403). */
export function speichereOrgEinstellungen(
  update: OrgEinstellungenUpdate,
): Promise<OrgEinstellungen> {
  return apiSend<OrgEinstellungen>('/api/org-settings', 'PUT', update);
}

/** „Fremdebenen dürfen das eigene Netz abrufen“ setzen (PUT /api/org-settings/foreign-layers/lan,
 *  LLH-2131). Der Schalter gilt je Instanz und wird nie verteilt, deshalb auch setzbar, wenn ein
 *  Hub die übrigen Einstellungen liefert. Berechtigung: nur system_rolle=admin. */
export function setzeFremdebenenLan(allowed: boolean): Promise<OrgEinstellungen> {
  return apiSend<OrgEinstellungen>('/api/org-settings/foreign-layers/lan', 'PUT', { allowed });
}

/** Geocoder-URL setzen (PUT /api/org-settings/geocoder, LLH-2183). Sie gilt je Instanz und wird
 *  nie verteilt, deshalb auch setzbar, wenn ein Hub die übrigen Einstellungen liefert. `null` =
 *  die Vorgabe gilt. Berechtigung: nur system_rolle=admin. */
export function setzeGeocoder(url: string | null): Promise<OrgEinstellungen> {
  return apiSend<OrgEinstellungen>('/api/org-settings/geocoder', 'PUT', { url });
}

/** Alle Modul-Vorgaben laden (GET /api/org-module-settings).
 *  Berechtigung: admin oder fuehrungskraft.
 *  Antwort: sparse Map — fehlt ein Key = keine Vorgabe (sichtbar, frei). */
export function ladeOrgModulEinstellungen(): Promise<OrgModulEinstellungen> {
  return apiGet<OrgModulEinstellungen>('/api/org-module-settings');
}

/** Vorgabe für ein Modul setzen (PUT /api/org-module-settings/:modulKey).
 *  Berechtigung: nur system_rolle=admin (sonst 403).
 *  `benoetigte_rolle = null` = kein Rollen-Zwang (frei); `sichtbar = false` blendet das Modul für
 *  alle Einsätze ohne eigenen Wert aus (LLH-1179). */
export function setzeOrgModulEinstellung(
  modulKey: string,
  vorgabe: OrgModulEinstellungUpdate,
): Promise<void> {
  return apiSend<void>(`/api/org-module-settings/${modulKey}`, 'PUT', vorgabe);
}

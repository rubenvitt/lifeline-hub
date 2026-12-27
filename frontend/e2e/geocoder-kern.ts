import { expect, type APIRequestContext } from '@playwright/test';

/**
 * Geocoder der Organisation in e2e-Suite und Bildlauf (LLH-2063).
 *
 * Port 9 (discard) auf Loopback: niemand antwortet, die Verbindung wird sofort verweigert. Beide
 * globalen Vorbereitungen lenken den Geocoder hierher, damit kein Lauf eine Koordinate oder einen
 * Suchtext an den öffentlichen Nominatim schickt (`NOMINATIM_DEFAULT`, `crates/lifeline-fachmodule/src/geocoding/mod.rs`)
 * und die Ort-Vorschau nie einen Ortsnamen trägt, der vom Netz des Laufs abhängt.
 */
export const GEOCODER_LOOPBACK = 'http://127.0.0.1:9';

export type OrgEinstellungen = Record<string, unknown>;

/**
 * Setzt die Geocoder-URL der Instanz und liefert die vorherigen Einstellungen. Die URL hat einen
 * eigenen Schreibweg (`PUT /api/org-settings/geocoder`, LLH-2183); der allgemeine PUT überliest sie.
 * Zurück geht es mit demselben Aufruf und `vorher.geocoder_url`.
 */
export async function setGeocoderUrl(
  request: APIRequestContext,
  url: string | null,
): Promise<OrgEinstellungen> {
  const alt = await request.get('/api/org-settings');
  expect(alt.ok(), await alt.text()).toBeTruthy();
  const vorher = (await alt.json()) as OrgEinstellungen;
  const antwort = await request.put('/api/org-settings/geocoder', { data: { url } });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  expect(((await antwort.json()) as OrgEinstellungen).geocoder_url ?? null).toBe(url);
  return vorher;
}

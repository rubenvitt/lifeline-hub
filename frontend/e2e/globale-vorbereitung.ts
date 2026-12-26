import { expect, request, type FullConfig } from '@playwright/test';
import { kontoAnlegen } from './konto-anlegen';
import { startAdminAnmelden } from './rollen-kern';
import { GEOCODER_LOOPBACK, setGeocoderUrl } from './geocoder-kern';

/**
 * Standard-Rufname des Admins (LFH-894). Ohne ihn fragte jede ETB-Erfassung zuerst nach dem
 * Rufnamen, und die Von/An-Pflicht hielte jeden über die Oberfläche geschriebenen Eintrag auf.
 * Er gilt für den ganzen Lauf, weil die Temp-DB über den Lauf lebt und der Admin in fast jeder
 * Spec schreibt. Wer die Abfrage selbst prüft, nimmt eine frisch angelegte Person
 * (`etb-standard-rufname.spec.ts`).
 */
export const E2E_STANDARD_RUFNAME = { von: 'ELW 1', an: 'ELW 1' };

/**
 * Zweiter System-Admin, bei dem die neue Oberfläche an ist (Lebenslinie). Am Admin des Laufs stünden
 * sonst fremde Übungen im neuen Rahmen. Er entsteht vor der ersten Spec: Sobald eine Spec eine zweite
 * Organisation anlegt, vergibt die Verwaltung die Rolle nicht mehr (403, ADR-0134).
 */
export const LL_ADMIN = { benutzername: 'e2e-ll-admin', passwort: 'e2e-ll-admin-pw-123' };

/**
 * Legt das Passwort des Start-Admins fest (AUTH-09, `startAdminAnmelden`). Läuft nach dem Start
 * der Webserver, vor der ersten Spec. Jeder Shard der CI hat sein eigenes
 * Backend und läuft deshalb hier durch.
 */
export default async function globaleVorbereitung(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL;
  const api = await request.newContext({ baseURL });
  try {
    await startAdminAnmelden(api);
    const gesetzt = await api.put('/api/user-settings/etb_standard_rufname', {
      data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
    });
    expect(gesetzt.ok(), `Standard-Rufname: ${gesetzt.status()} ${await gesetzt.text()}`).toBe(
      true,
    );
    const { id } = await kontoAnlegen(
      api,
      { anzeigename: 'E2E LL-Admin', system_rolle: 'admin', ...LL_ADMIN },
      baseURL,
    );
    const schalter = await api.patch(`/api/users/${id}`, { data: { neue_oberflaeche: true } });
    expect(schalter.ok(), `Neue Oberfläche: ${schalter.status()} ${await schalter.text()}`).toBe(
      true,
    );
    // Kein Drittdienst (LLH-2063): ohne eigene URL fragte die Ort-Vorschau den öffentlichen
    // Nominatim, und ob ein Ortsname käme, hinge am Netz des Laufs (`e2e/geocoder-kern.ts`).
    await setGeocoderUrl(api, GEOCODER_LOOPBACK);
  } finally {
    await api.dispose();
  }
}

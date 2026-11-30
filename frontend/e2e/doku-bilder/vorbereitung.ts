import { expect, request, type FullConfig } from '@playwright/test';
import { E2E_STANDARD_RUFNAME } from '../globale-vorbereitung';
import { startAdminAnmelden } from '../rollen-kern';
import { GEOCODER_LOOPBACK, setGeocoderUrl } from '../geocoder-kern';

/**
 * Vorbereitung des Bildlaufs (LFH-1128, Design LFH-1127, D3): legt das Passwort des Start-Admins fest und meldet ihn damit an (AUTH-09), setzt den
 * Standard-Rufnamen wie im e2e-Lauf (sonst hielte die Von/An-Pflicht jede ETB-Erfassung auf),
 * lenkt den Geocoder der Organisation auf Loopback (LLH-2063) und spielt die Demo-Daten ein
 * (`POST /api/demo-data/starkregen`, Backend mit `--demo-daten`). Läuft einmal je Lauf nach dem
 * Start der Webserver; die Temp-DB ist neu, der Import also nie doppelt.
 *
 * Was die Demo-Daten nicht tragen, füllt die Bilder-Spec des Kapitels selbst über die API
 * (`fuelle` in `kern.ts`).
 */
export default async function vorbereitung(config: FullConfig) {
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
    // Kein Drittdienst (LLH-2063): ohne eigene URL fragte die Ort-Vorschau den öffentlichen
    // Nominatim, und ob ein Ortsname käme, hinge am Netz des Laufs (`e2e/geocoder-kern.ts`).
    await setGeocoderUrl(api, GEOCODER_LOOPBACK);
    // Nur die Starkregen-Lage: die Bilder der übrigen Kapitel zeigen ihren Einsatz (LLH-1576).
    const demo = await api.post('/api/demo-data/starkregen');
    expect(demo.status(), `Demo-Daten: ${demo.status()} ${await demo.text()}`).toBe(201);
  } finally {
    await api.dispose();
  }
}

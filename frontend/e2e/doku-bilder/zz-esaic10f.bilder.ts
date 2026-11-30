import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anmelden, expect, test, uhrAnhalten } from './kern';

// Wegwerf-Spec: Bilder der Änderung für den PR zu LLH-2183. Wird nach dem PR wieder entfernt.
const ZIEL = fileURLToPath(new URL('../../../pr-bilder/esaic10f/', import.meta.url));

test.describe('zz-esaic10f', () => {
  test('Geocoder am ELW unter Hub-Einstellungen', async ({ page }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    await page.route('**/api/instance/master-data/origin', (route) =>
      route.fulfill({
        json: {
          quelle: 'Hub DRK Landesverband',
          vom_hub: { org_einstellungen: [''] },
          admins_ohne_passkey: [],
        },
      }),
    );
    await page.route('**/api/org-settings', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const antwort = await route.fetch();
      const json = (await antwort.json()) as Record<string, unknown>;
      await route.fulfill({ response: antwort, json: { ...json, geocoder_url: null } });
    });
    await page.goto('/admin/einstellungen/anzeige');
    const formular = page.locator('form');
    const feld = formular.getByLabel('Geocoder-URL');
    await expect(feld).toBeEnabled();
    await expect(formular.getByLabel('Zeitzone')).toBeDisabled();
    await formular.screenshot({ path: join(ZIEL, 'hub-geocoder-bedienbar.png'), caret: 'hide' });

    await feld.fill('ftp://geocoder.example');
    await formular.getByRole('button', { name: 'Speichern' }).click();
    await expect(formular.getByText('Nur http:// oder https://')).toBeVisible();
    await formular.screenshot({ path: join(ZIEL, 'geocoder-url-ungueltig.png'), caret: 'hide' });
  });
});

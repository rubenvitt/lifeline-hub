import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { anmelden, expect, KONTEXTE, test } from './kern';

// Wegwerf-Spec LLH-2131: Bilder der Seite „Anzeige-Konventionen“ mit einer Speichern-Leiste.
const ausgabe = process.env.VERIFY_AUSGABE ?? '/tmp/lifeline-verify';
test.use({ viewport: KONTEXTE.fuekw });

test('LLH-2131 Bilder', async ({ page }) => {
  mkdirSync(ausgabe, { recursive: true });
  const fehler: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') fehler.push(`Konsole: ${m.text()}`);
  });
  page.on('pageerror', (e) => fehler.push(`Ausnahme: ${e.message}`));
  await anmelden(page);

  // 1) Freie Instanz: Schalter einschalten und speichern.
  await page.goto('/admin/einstellungen/anzeige');
  const schalter = page.getByRole('switch', { name: /Fremdebenen dürfen das eigene Netz abrufen/ });
  await expect(schalter).toBeVisible();
  await schalter.click();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Einstellungen gespeichert')).toBeVisible();
  await expect(schalter).toBeChecked();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(ausgabe, '1-frei-gespeichert.png') });

  // 2) Org-Einstellungen vom Hub (Herkunft gestellt): nur der Schalter ist frei.
  await page.route('**/api/instance/master-data/origin', (r) =>
    r.fulfill({
      json: { quelle: 'Hub DRK Kreisverband', vom_hub: { org_einstellungen: [''] }, admins_ohne_passkey: [] },
    }),
  );
  await page.goto('/admin/einstellungen/anzeige');
  await expect(page.getByText('außer Fremdebenen')).toBeVisible();
  await expect(page.getByLabel(/Geocoder-URL/)).toBeDisabled();
  const knopf = page.getByRole('button', { name: 'Speichern' });
  await expect(knopf).toBeDisabled();
  await schalter.click();
  await expect(knopf).toBeEnabled();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(ausgabe, '2-vom-hub-schalter-geaendert.png') });
  await knopf.click();
  await expect(page.getByText('Einstellungen gespeichert')).toBeVisible();
  await expect(schalter).not.toBeChecked();
  expect(fehler).toEqual([]);
});

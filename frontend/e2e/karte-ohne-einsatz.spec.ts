import { expect, test } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';

// Karte ohne Einsatz (LLH-2574): Einstieg über das Benutzermenü, Messen, Ortssuche per Koordinate und die
// Zusagen am Handschirm (Leiste per Vorgabe zu, Messen gibt die Karte frei), wie im Smoke der
// Lagekarte. Ohne konfigurierte Grundkarte lädt keine Kachel (`blindStyle`).

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test('Karte ohne Einsatz: über das Benutzermenü erreichbar, misst und findet eine Koordinate', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const seitenFehler: Error[] = [];
  page.on('pageerror', (fehler) => seitenFehler.push(fehler));
  const einsatzrouten: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/incidents/')) einsatzrouten.push(r.url());
  });

  await anmeldenPerApi(page, ADMIN, PW);
  await page.setViewportSize({ width: 1280, height: 800 });
  // Seit 13.12. im Benutzermenü (alpha-rot-Fix): der Kopf trägt keinen Karte-Link mehr.
  await page.getByRole('button', { name: 'Benutzermenü' }).click();
  await page.getByRole('menuitem', { name: 'Karte', exact: true }).click();
  await expect(page).toHaveURL(/\/karte$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Karte' })).toBeVisible();
  const canvas = page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas');
  await expect(canvas).toHaveCount(1);
  // Ab hier zählt nur, was die Karte selbst fragt, nicht die Einsatzliste davor.
  einsatzrouten.length = 0;

  const messen = page.getByRole('button', { name: 'Messen' });
  await messen.click();
  await expect(messen).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lfh="messwert"]')).toHaveText('—');
  await page.keyboard.press('Escape');
  await expect(messen).toHaveAttribute('aria-pressed', 'false');

  await page.getByLabel('Ort suchen').fill('51.000, 10.000');
  await expect(page.getByRole('heading', { name: 'Koordinate' })).toBeVisible();

  expect(einsatzrouten).toEqual([]);

  // Handschirm 390 × 844: die Leiste ist per Vorgabe zu, Messen gibt die Karte frei.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(canvas).toHaveCount(1);
  await expect(page.locator('#karte-leiste')).toBeHidden();
  await page.getByRole('button', { name: 'Messen' }).click();
  await expect(page.locator('[data-lfh="messwert"]')).toBeVisible();
  await expect(page.locator('#karte-leiste')).toBeHidden();
  const kartenBox = (await canvas.boundingBox())!;
  const fuss = (await page.locator('[data-lfh="karten-fuss"] > *').first().boundingBox())!;
  expect(fuss.y - Math.max(kartenBox.y, 0), 'über dem Fuß bleibt Karte').toBeGreaterThan(200);

  expect(seitenFehler.map((f) => f.message)).toEqual([]);
});

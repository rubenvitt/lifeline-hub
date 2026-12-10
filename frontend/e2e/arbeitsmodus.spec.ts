import { expect, test, type Page } from '@playwright/test';
import { etbVonSetzen } from './etb-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Arbeitsmodus (LLH-2305, `frontend/AGENTS.md`, Rahmen, „Arbeitsmodus“): ETB und Lagekarte ohne
 * Rail, Modulpanel und Suche; Störung und Alarmzentrale bleiben im Kopf. Die Einzelheiten des
 * Rahmens prüft `src/einsatz/EinsatzLayout.test.tsx`; hier zählt, dass die echten Seiten im Modus
 * bedienbar bleiben und der Tab ihn über das Neuladen hält.
 */

test.use({ viewport: { width: 1440, height: 900 } });

async function einsatzAnlegen(page: Page): Promise<number> {
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `Arbeitsmodus ${Date.now()}` },
  });
  expect(antwort.ok(), `Einsatz: ${antwort.status()}`).toBe(true);
  return ((await antwort.json()) as { id: number }).id;
}

const rail = (page: Page) => page.getByRole('navigation', { name: 'Kategorien' });
const verlassen = (page: Page) => page.getByRole('button', { name: 'Arbeitsmodus verlassen' });

test('ETB im Arbeitsmodus: erfassen, Störung im Kopf, verlassen', async ({ page, context }) => {
  await anmeldenAlsAdmin(page);
  const id = await einsatzAnlegen(page);
  await page.goto(`/einsaetze/${id}/etb?arbeitsmodus=1`);
  await expect(verlassen(page)).toBeVisible();
  await expect(rail(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${id}/etb$`));
  await expect(page.locator('[data-lfh="kopf-alarm"]')).toBeVisible();
  await expect(page.locator('[data-lfh="kopf-uhr"]')).toBeVisible();

  const inhalt = page.getByPlaceholder('Inhalt …');
  await etbVonSetzen(page);
  await inhalt.fill('Probe im Arbeitsmodus');
  await inhalt.press('Enter');
  await expect(
    page.getByTestId('etb-ereigniszeile').filter({ hasText: 'Probe im Arbeitsmodus' }),
  ).toHaveCount(1);
  await expect(verlassen(page)).toBeVisible();

  await context.setOffline(true);
  await expect(page.locator('[data-lfh="kopf-sync"]')).toContainText(/offline/i);
  await context.setOffline(false);

  await verlassen(page).click();
  await expect(rail(page)).toBeVisible();
});

test('Lagekarte: Einstieg im Seitenkopf, Neuladen hält den Modus', async ({ page }) => {
  await anmeldenAlsAdmin(page);
  const id = await einsatzAnlegen(page);
  await page.goto(`/einsaetze/${id}/lagekarte`);
  // Erst die geladene Karte: das Gerippe davor trägt einen eigenen Knopf (`EinsatzSeite`).
  await expect(page.getByRole('button', { name: 'Zeichenwerkzeuge' })).toBeVisible();
  await page.getByRole('button', { name: 'Arbeitsmodus', exact: true }).click();
  await expect(verlassen(page)).toBeVisible();
  await expect(page.locator('[data-lfh="modul-panel"]')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Einsätze' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zeichenwerkzeuge' })).toBeVisible();
  await page.reload();
  await expect(verlassen(page)).toBeVisible();
  await expect(rail(page)).toHaveCount(0);
});

import { expect, test } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { pdfAuszug } from './pdf-kern';
import { uebungMitDrehbuch } from './regie-kern';

/**
 * Regieplan – Druckansicht (LLH-2717): alle Einlagen mit Kästchen, der Druckkopf trägt „ÜBUNG“,
 * unter Druckmedium steht nur die Druckwurzel. Chromium belegt dazu das Randfeld im PDF.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test('Regieplan: Einlagen und ÜBUNG auf dem Blatt', async ({ page }) => {
  await anmeldenPerApi(page, 'admin', PW, { startseite: false });
  const einsatzId = await uebungMitDrehbuch(page, `ÜBUNG – Regieplan ${Date.now()}`);

  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/regie`);
  await page.getByRole('button', { name: 'Regieplan – Druckansicht' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsatzdaten/regie/druck$`));
  const wurzel = page.locator('[data-lfh="druckwurzel"]');
  await expect(wurzel.locator('[data-lfh="druckkopf"][data-uebung]')).toBeVisible();
  const zeilen = wurzel.locator('[data-lfh="regieplan-tabelle"] tbody tr');
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.nth(0)).toContainText('Polizei → Einsatzleitung');
  await expect(zeilen.nth(1)).toContainText('Rettungsstaffel → Abschnitt Nord');
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled();

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeHidden();
  await expect(zeilen).toHaveCount(2);
  if (page.context().browser()?.browserType().name() !== 'chromium') return;
  const seiten = await pdfAuszug(await page.pdf({ format: 'A4', preferCSSPageSize: true }));
  expect(seiten[0].text).toContain('ÜBUNG');
  expect(seiten.map((s) => s.text).join('\n')).toContain('Kellerweg erreicht');
});

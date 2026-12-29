import { expect, test } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { pdfAuszug } from './pdf-kern';
import { uebungMitDrehbuch } from './regie-kern';

/**
 * Auswertung der Übung (LLH-2724): nach dem Ende öffnet die Regie die Auswertung, die digitale
 * Einlage steht mit Eingang und „digital“ da, die Druckansicht trägt beide Einlagen und „ÜBUNG“.
 * Unter Druckmedium steht nur die Druckwurzel.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test('Auswertung: Einlagen nach dem Ende, Druckansicht mit ÜBUNG', async ({ page }) => {
  await anmeldenPerApi(page, 'admin', PW, { startseite: false });
  const einsatzId = await uebungMitDrehbuch(page, `ÜBUNG – Auswertung ${Date.now()}`);
  const start = await page.request.post(`/api/incidents/${einsatzId}/exercise/start`);
  expect(start.ok(), await start.text()).toBe(true);
  // Der Takt der Regie spielt die digitale Einlage (T+0) binnen zwei Sekunden ein.
  await expect
    .poll(
      async () => {
        const r = await page.request.get(`/api/incidents/${einsatzId}/exercise/injects`);
        const daten = (await r.json()) as { injects: { nr: number; state: string }[] };
        return daten.injects.find((e) => e.nr === 1)?.state;
      },
      { timeout: 15_000 },
    )
    .toBe('eingespielt');
  const ende = await page.request.post(`/api/incidents/${einsatzId}/exercise/end`);
  expect(ende.ok(), await ende.text()).toBe(true);

  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten/regie`);
  await page.getByRole('button', { name: 'Auswertung', exact: true }).click();
  await expect(page).toHaveURL(/\/einsatzdaten\/regie\/auswertung$/);
  await expect(page.getByRole('group', { name: 'Zusammenfassung der Übung' })).toBeVisible();
  const einlagen = page.locator('[data-lfh="auswertung-einlage"]');
  await expect(einlagen).toHaveCount(2);
  await expect(einlagen.nth(0)).toContainText('digital');
  await expect(einlagen.nth(1)).toContainText('nicht gelaufen');

  await page.getByRole('link', { name: 'Druckansicht' }).click();
  await expect(page).toHaveURL(/\/einsatzdaten\/regie\/auswertung\/druck\?uebung=\d+$/);
  const wurzel = page.locator('[data-lfh="druckwurzel"]');
  await expect(wurzel.locator('[data-lfh="druckkopf"][data-uebung]')).toBeVisible();
  const zeilen = wurzel.locator('[data-lfh="auswertung-einlagen"] tbody tr');
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.nth(0)).toContainText('Polizei → Einsatzleitung');
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled();

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeHidden();
  await expect(zeilen).toHaveCount(2);
  if (page.context().browser()?.browserType().name() !== 'chromium') return;
  const seiten = await pdfAuszug(await page.pdf({ format: 'A4', preferCSSPageSize: true }));
  expect(seiten[0].text).toContain('ÜBUNG');
  expect(seiten.map((s) => s.text).join('\n')).toContain('Zusammenfassung');
});

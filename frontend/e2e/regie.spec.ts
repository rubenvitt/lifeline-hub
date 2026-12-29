import { expect, test } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { uebungMitDrehbuch } from './regie-kern';

/**
 * Regie der Übung (LLH-2717): vom Paneel „Übung“ in die Regie, starten; der Takt des Servers
 * spielt die digitale Einlage zur Zeit als Meldung ein, die Regie liest die Funk-Einlage vor.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test('Regie: starten, digitale Einlage geht als Meldung ein, Sprechzettel vorlesen', async ({
  page,
}) => {
  await anmeldenPerApi(page, 'admin', PW, { startseite: false });
  const einsatzId = await uebungMitDrehbuch(page, `ÜBUNG – Starkregen Musterstadt ${Date.now()}`);

  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten`);
  await page.getByRole('button', { name: 'Regie öffnen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einsatzdaten/regie$`));
  await expect(page.getByRole('heading', { name: 'Regie', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Starten' }).click();
  await expect(page.getByText('Läuft', { exact: true })).toBeVisible();
  // Der Takt läuft alle 2 s; die digitale Einlage bei T+0:00 geht damit gleich ein.
  const meldung = page.getByRole('link', { name: /^Meldung \d+$/ });
  await expect(meldung).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Zur nächsten Einlage · T+1:00' }).click();
  const karte = page.getByRole('article', { name: 'Einlage 02' });
  await expect(karte).toContainText('Rettungsstaffel → Abschnitt Nord');
  await expect(karte).toContainText('Bei Rückfrage: Treppenhaus überflutet.');
  await karte.getByRole('button', { name: 'Vorgelesen' }).click();
  await expect(karte).toBeHidden();
  await expect(page.locator('[data-lfh="regie-gelaufen-zeile"]')).toHaveCount(2);
  await expect(page.locator('[data-lfh="regie-gelaufen-zeile"]').first()).toContainText(
    'vorgelesen',
  );

  await meldung.click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/meldungen`));
  await expect(page.getByText('Polizei: Brücke Bahnhofstraße gesperrt.').first()).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Ein Hinweis der Alarmzeile führt mit einem Klick an die auflösende Handlung (LLH-2428,
 * ADR-0161): der Ablauf über zwei Seiten, den kein Seitentest zeigt.
 *
 * GESÄT: ein Einsatz mit drei gewöhnlichen Meldungen und einer Sofortmeldung, über die API.
 *
 * GEPRÜFT: „1 Sofortmeldung“ im Überblick landet auf `/meldungen?nur=sofort`; über der Liste
 * steht das Band „Gefiltert · Sofortmeldungen“, die eine Karte ist hervorgehoben, die
 * gewöhnlichen fehlen. „Bestätigen“ löst den Hinweis: die eingegrenzte Liste ist leer, das Band
 * bleibt, „Filter zurücksetzen“ zeigt wieder alle.
 *
 * Mutationsproben: `nur: e.art` in `lage/alarmZiel.ts` entfernt → rot an der Adresse; der Filter
 * `NUR_REGEL` in `MeldungenPage.tsx` übergangen → rot an der fehlenden gewöhnlichen Meldung.
 */

const WORTLAUT = 'Deichbruch bei Station 12, Wasser läuft in die Siedlung.';

test('„1 Sofortmeldung“ führt auf die eingegrenzte Liste, „Bestätigen“ löst den Hinweis', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await anmeldenAlsAdmin(page);
  const einsatzId = await einsatzPerApi(page, `E2E Sprungziel ${Date.now()}`);
  for (let i = 1; i <= 3; i += 1) {
    const m = await page.request.post(`/api/incidents/${einsatzId}/reports`, {
      data: {
        absender: `Florian ${i}`,
        meldeweg: 'funk',
        inhalt: `Lage unverändert ${i}`,
        ereigniszeit: '2026-10-01 09:00:00',
      },
    });
    expect(m.ok(), `Meldung ${i}: ${m.status()}`).toBe(true);
  }
  const sofort = await page.request.post(`/api/incidents/${einsatzId}/reports`, {
    data: {
      absender: 'Deichwache Nord',
      meldeweg: 'funk',
      inhalt: WORTLAUT,
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      ereigniszeit: '2026-10-01 09:30:00',
    },
  });
  expect(sofort.ok(), `Sofortmeldung: ${sofort.status()}`).toBe(true);

  await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
  const zeile = page.locator('[data-lfh="alarm-zeile"]');
  await zeile.getByRole('link', { name: /^1 Sofortmeldung/ }).click();

  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/meldungen\\?nur=sofort$`));
  const band = page.locator('[data-lfh="filterhinweis"]');
  await expect(band).toContainText('Gefiltert');
  await expect(band).toContainText('Sofortmeldungen');
  const hervorgehoben = page.locator('[data-hervorgehoben="true"]');
  await expect(hervorgehoben).toHaveCount(1);
  await expect(hervorgehoben).toContainText(WORTLAUT);
  await expect(hervorgehoben).toBeInViewport();
  await expect(page.getByText('Lage unverändert 1')).toHaveCount(0);

  // Die auflösende Handlung steht an der Karte: ein Klick, eine Rückfrage.
  await hervorgehoben.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await page
    .locator('.ant-popover:not(.ant-popover-hidden)')
    .getByRole('button', { name: 'Bestätigen', exact: true })
    .click();

  await expect(page.getByText('Keine offenen Sofortmeldungen')).toBeVisible();
  await expect(band).toContainText('Sofortmeldungen');
  await band.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/meldungen$`));
  await expect(page.getByText('Lage unverändert 1')).toBeVisible();
  await expect(page.getByText(WORTLAUT)).toBeVisible();
});

// Am Handy verdrängt „Stand unvollständig: …“ die rote Lage nicht: Der Hinweis steht kurz daneben,
// und seine Liste nennt die Quellen. Sie rückt ins Fenster, statt links hinauszuragen; das zeigt nur
// der Browser. Mutationsprobe: `align` am `Popover` in `AlarmZeile.tsx` entfernt → rot.
test('Handy: neben „Stand unvollständig“ bleibt die rote Lage stehen, die Liste passt ins Fenster', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await anmeldenAlsAdmin(page);
  const einsatzId = await einsatzPerApi(page, `E2E Alarmzeile kurz ${Date.now()}`);
  const auftrag = await page.request.post(`/api/incidents/${einsatzId}/tasks`, {
    data: {
      auftrag_text: 'Pumpe umsetzen',
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'EA Nord' }],
      frist_at: '2026-10-01 09:00:00',
    },
  });
  expect(auftrag.ok(), await auftrag.text()).toBe(true);
  await page.route(
    (url) => /\/api\/incidents\/\d+\/(sectors|units)$/.test(url.pathname),
    (route) => route.abort('connectionreset'),
  );
  await page.goto(`/einsaetze/${einsatzId}/ueberblick`);

  const zeile = page.locator('[data-lfh="alarm-zeile"]');
  const kurz = zeile.getByRole('button', { name: /^Stand unvollständig: .*nicht geladen$/ });
  await expect(kurz).toBeVisible({ timeout: 20_000 });
  await expect(zeile.getByRole('link', { name: /^1 Auftrag überfällig/ })).toBeInViewport({
    ratio: 1,
  });

  await kurz.click();
  const liste = page.locator('[data-lfh="alarm-liste"]');
  await expect(liste).toContainText('Einsatzabschnitte');
  await expect(liste).toBeInViewport({ ratio: 1 });
});

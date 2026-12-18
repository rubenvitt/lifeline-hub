import { expect, test } from '@playwright/test';
import { anmelden, einsatzAnlegen, eintreffenBuchen, tafelKarte } from './meldebild-kern';

/**
 * Ein Hinweis trägt seinen Ausweg (LLH-2274, `frontend/AGENTS.md`, „Rückwege und Fehler“):
 * Der Hinweis „Keine Rückmeldung“ an der Karte der Tafel öffnet über „Rückmeldung erfassen“ die
 * vorbelegte Erfassung (LLH-2540). Gespeichert löst die Rückmeldung den Hinweis auf: der Fuß der
 * Karte zeigt „gerade eben“, der Hinweis verschwindet. Nur im Browser: der echte Server zählt die
 * Meldung als Rückmeldung. Die Einheit ist eingetroffen: ohne Eintreffen gilt keine
 * Rückmeldepflicht und es gibt keinen Hinweis (LLH-2612).
 */
test('Rückmeldung erfassen löst „Keine Rückmeldung“ auf', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Rückmeldung ${Date.now()}`);
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/units`, {
    data: { name: '1. Zug' },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const zug = ((await antwort.json()) as { id: number }).id;
  await eintreffenBuchen(page, einsatzId, zug);

  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  const karte = tafelKarte(page, `eh-${zug}`);
  const hinweis = karte.locator('[data-lfh="tafel-hinweis"]', { hasText: 'Keine Rückmeldung' });
  await expect(hinweis).toHaveCount(1);

  await hinweis.getByRole('button', { name: 'Rückmeldung erfassen' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Rückmeldung 1. Zug' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Inhalt / Wortlaut')).toHaveValue('Lage unverändert');
  await dialog.getByRole('button', { name: 'Erfassen' }).click();
  await expect(dialog).toBeHidden();

  // Der Klick öffnet nur die Erfassung, nicht zugleich den Arbeitsplatz der Einheit.
  await expect(page).toHaveURL(/\/kraefteuebersicht$/);
  await expect(karte.locator('[data-lfh="einheit-rueckmeldung"]')).toHaveText('gerade eben');
  await expect(hinweis).toHaveCount(0);
});

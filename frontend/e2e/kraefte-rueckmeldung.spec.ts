import { expect, test } from '@playwright/test';
import { anmelden, einsatzAnlegen, seitenblick } from './meldebild-kern';

/**
 * Ein Hinweis trägt seinen Ausweg (LLH-2274, `frontend/AGENTS.md`, „Rückwege und Fehler“):
 * „Keine Rückmeldung“ in der Spalte „Rückmeldung“ öffnet die vorbelegte Erfassung. Gespeichert
 * löst die Rückmeldung den Hinweis auf: die Spalte zeigt „gerade eben“, und die Einheit verlässt
 * „Braucht Aufmerksamkeit“. Nur im Browser: der echte Server zählt die Meldung als Rückmeldung.
 */
test('Rückmeldung erfassen löst „Keine Rückmeldung“ auf', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Rückmeldung ${Date.now()}`);
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/units`, {
    data: { name: '1. Zug' },
  });
  expect(antwort.ok(), await antwort.text()).toBeTruthy();
  const zug = ((await antwort.json()) as { id: number }).id;

  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  const zeile = page.locator(`[data-lfh="kraefte-liste"] tr[data-row-key="eh-${zug}"]`);
  const paneel = page.locator('[data-lfh="aufmerksamkeit-eintrag"]', { hasText: '1. Zug' });
  await expect(paneel).toHaveCount(1);

  await zeile
    .getByRole('button', { name: 'Keine Rückmeldung, Rückmeldung 1. Zug erfassen' })
    .click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Rückmeldung 1. Zug' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Inhalt / Wortlaut')).toHaveValue('Lage unverändert');
  await dialog.getByRole('button', { name: 'Erfassen' }).click();
  await expect(dialog).toBeHidden();

  // Der Klick öffnet nur die Erfassung, nicht zugleich den Seitenblick.
  await expect(seitenblick(page)).toHaveCount(0);
  await expect(zeile.locator('[data-lfh="einheit-rueckmeldung"]')).toHaveText('gerade eben');
  await expect(paneel).toHaveCount(0);
});

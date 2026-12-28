import { expect, test } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { oeffneMenue } from './menue-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Arbeitsplatz (LLH-2727, Epic LLH-2726 „Mehrere Bildschirme“): zwei Fenster derselben Anmeldung
 * kennen sich. Das zeigt nur der Browser: zwei Seiten in einem Kontext, wie zwei Fenster am
 * Doppelmonitor. Die Logik (Modul bleibt, außerhalb kein Folgen, offene Eingabe hält an, ohne
 * BroadcastChannel wie heute) prüft Vitest in `src/arbeitsplatz/arbeitsplatz.test.tsx`.
 */
test('Einsatz, Licht und Helligkeit folgen dem anderen Fenster', async ({ page }) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const stempel = Date.now();
  const erster = await einsatzPerApi(page, `E2E Arbeitsplatz A ${stempel}`);
  const nameZweiter = `E2E Arbeitsplatz B ${stempel}`;
  const zweiter = await einsatzPerApi(page, nameZweiter);

  // Rechts die Lagekarte im ersten Einsatz, links die Einsatzliste.
  const rechts = await page.context().newPage();
  await rechts.goto(`/einsaetze/${erster}/lagekarte`);
  await expect(rechts).toHaveURL(new RegExp(`/einsaetze/${erster}/lagekarte`));
  await page.goto('/einsaetze');

  // Links in den zweiten Einsatz: rechts folgt und bleibt auf der Lagekarte.
  await page.getByRole('link', { name: nameZweiter }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter}(/|$)`));
  await expect(rechts).toHaveURL(new RegExp(`/einsaetze/${zweiter}/lagekarte`));

  // Licht und Helligkeit links gewählt, rechts sofort wirksam.
  await page.goto('/einsaetze');
  const menue = await oeffneMenue(page, page.getByRole('button', { name: 'Benutzermenü' }));
  await menue
    .getByRole('radiogroup', { name: 'Darstellung', exact: true })
    .getByRole('radio', { name: 'Hell' })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(rechts.locator('html')).toHaveAttribute('data-theme', 'light');

  await menue
    .getByRole('radiogroup', { name: 'Helligkeit in %' })
    .getByRole('radio', { name: '60 %' })
    .click();
  await expect(rechts.locator('html')).toHaveAttribute('data-helligkeit', '60');

  // Ein neu geladenes Fenster zieht niemanden mit: rechts bleibt im zweiten Einsatz.
  await page.goto(`/einsaetze/${erster}/etb`);
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${erster}/etb`));
  // oxlint-disable-next-line lfh/e2e-wartezeit -- geprüft wird, dass rechts stehen bleibt
  await page.waitForTimeout(500);
  await expect(rechts).toHaveURL(new RegExp(`/einsaetze/${zweiter}/lagekarte`));
});

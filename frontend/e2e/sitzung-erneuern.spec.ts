import { expect, test } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { anmeldenOhneStartseite } from './lageplan-kern';
import { ADMIN, ADMIN_PW } from './rollen-kern';

/*
 * LLH-2322 — Erneuern vor der Höchstdauer, ohne Seitenverlust.
 *
 * Eine halb erfasste Meldung, dann rückt die Höchstdauer der Sitzung auf „in 30 Minuten“.
 * DIREKTER DATENBANKGRIFF wie `aufbewahrung.spec.ts`: die Höchstdauer ist 30 Tage, einen
 * Auslöser dafür gibt es nicht und soll es nicht geben. Die Seite bemerkt den neuen Stand bei
 * der nächsten Prüfung (Tab wieder sichtbar), fragt einmal und bietet „Erneuern“ an. Nach der
 * Anmeldung derselben Person steht der Text noch im Formular, der Kopfhinweis ist weg, und die
 * alte Sitzung ist ersetzt. Ein zweiter Tab derselben Person arbeitet ohne Unterbrechung weiter.
 */

function datenbank(): string {
  const lauf = process.env.LIFELINE_E2E_LAUF;
  if (!lauf) throw new Error('LIFELINE_E2E_LAUF fehlt — läuft der Test außerhalb der Suite?');
  return (JSON.parse(lauf) as { datenbank: string }).datenbank;
}

/** Setzt die Höchstdauer der Sitzung `kennung` auf „in 30 Minuten“. */
function hoechstdauerGleich(kennung: string) {
  const db = new DatabaseSync(datenbank());
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const r = db
      .prepare(
        "UPDATE session SET hoechstens_bis = datetime('now', '+30 minutes'), \
           expires_at = datetime('now', '+30 minutes') WHERE kennung = ?",
      )
      .run(kennung);
    expect(r.changes, 'Sitzung in der Lauf-Datenbank').toBe(1);
  } finally {
    db.close();
  }
}

test('Erneuern vor der Höchstdauer behält die halb erfasste Meldung', async ({ page }) => {
  await anmeldenOhneStartseite(page, ADMIN, ADMIN_PW);
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Sitzung erneuern ${Date.now()}` },
  });
  expect(angelegt.ok(), `Einsatz anlegen: ${angelegt.status()}`).toBe(true);
  const einsatzId = String(((await angelegt.json()) as { id: number }).id);

  // Zweiter Tab derselben Person, im selben Browser.
  const zweiter = await page.context().newPage();
  await zweiter.goto(`/einsaetze/${einsatzId}`);

  await page.goto(`/einsaetze/${einsatzId}/meldungen`);
  await page.getByRole('button', { name: 'Meldung erfassen', exact: true }).click();
  const formular = page.getByRole('region', { name: 'Neue Meldung erfassen' });
  await expect(formular).toBeVisible();
  const inhalt = `Pegel Nord steigt ${Date.now()}`;
  await formular.getByLabel('Absender').fill('Florian Nord 1');
  await formular.getByLabel('Inhalt / Wortlaut').fill(inhalt);

  const me = (await (await page.request.get('/api/auth/me')).json()) as { sitzung: string };
  hoechstdauerGleich(me.sitzung);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  const kopf = page.locator('[data-lfh="kopf-anmeldung-endet"]');
  await expect(kopf).toHaveAttribute('data-stufe', 'gleich');
  const hinweis = page.getByRole('dialog', { name: 'Anmeldung endet bald' });
  await expect(hinweis).toBeVisible();
  await hinweis.getByRole('button', { name: 'Erneuern' }).click();

  const dialog = page.getByRole('dialog', { name: 'Anmeldung erneuern' });
  await expect(dialog.getByLabel('Benutzername')).toHaveValue(ADMIN);
  await dialog.getByLabel('Passwort').fill(ADMIN_PW);
  await dialog.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(kopf).toBeHidden();
  await expect(formular.getByLabel('Inhalt / Wortlaut')).toHaveValue(inhalt);
  await expect(formular.getByLabel('Absender')).toHaveValue('Florian Nord 1');

  // Die alte Sitzung ist ersetzt, nicht verdoppelt. Das e2e-Konto hat Sitzungen anderer Tests,
  // deshalb über die Kennung statt über die Anzahl.
  const sitzungen = (await (await page.request.get('/api/auth/sessions')).json()) as {
    kennung: string;
    aktuell: boolean;
  }[];
  expect(sitzungen.map((s) => s.kennung)).not.toContain(me.sitzung);
  expect(sitzungen.find((s) => s.aktuell)?.kennung).not.toBe(me.sitzung);

  // Der zweite Tab arbeitet mit der neuen Sitzung weiter; „Sitzung beendet“ löst sich ohne
  // Eingabe auf, falls er kurz erscheint.
  await zweiter.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(zweiter.getByRole('dialog', { name: 'Sitzung beendet' })).toBeHidden({
    timeout: 15_000,
  });
  const vomZweiten = await zweiter.request.get('/api/auth/me');
  expect(vomZweiten.status()).toBe(200);
});

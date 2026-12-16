import { expect, test } from '@playwright/test';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Erinnerungen von überall (LLH-2312): an einer Meldung angelegt, steht die Erinnerung in den
 * Eingängen jeder Seite und führt mit ihrem Bezug in das Modul Erinnerungen. Eine fällige lässt
 * sich dort erledigen, ohne die Seite zu verlassen. Ablauf über drei Flächen (Meldungen, Kopf,
 * Erinnerungen), deshalb e2e; Dialog, Kürzel und Auswahl des Blocks prüft Vitest.
 */

/** Zeitpunkt `minuten` ab jetzt in der Form des Servers ('YYYY-MM-DD HH:MM', UTC). */
function inMinuten(minuten: number): string {
  return new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

test('Erinnerung an einer Meldung anlegen, in den Eingängen sehen und erledigen', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const e = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Erinnerung überall ${Date.now()}` },
  });
  expect(e.ok(), `POST /api/incidents: ${e.status()}`).toBe(true);
  const einsatzId = ((await e.json()) as { id: number }).id;
  const m = await page.request.post(`/api/incidents/${einsatzId}/reports`, {
    data: {
      absender: 'Abschnitt Nord',
      meldeweg: 'funk',
      inhalt: 'Pegel steigt am Wehr',
      ereigniszeit: '2026-10-01 09:00:00',
    },
  });
  expect(m.ok(), `POST …/reports: ${m.status()}`).toBe(true);
  const nr = ((await m.json()) as { lfd_nr: number }).lfd_nr;
  const f = await page.request.post(`/api/incidents/${einsatzId}/reminders`, {
    data: { titel: 'Lagemeldung an die ILS', faellig_at: inMinuten(-5) },
  });
  expect(f.ok(), `POST …/reminders: ${f.status()}`).toBe(true);

  // An der Meldung anlegen: der Dialog steht über der Seite und trägt den Bezug.
  await page.goto(`/einsaetze/${einsatzId}/meldungen`);
  await page.getByRole('button', { name: `Aktionen zu Meldung ${nr}` }).click();
  await page.getByRole('menuitem', { name: 'Erinnerung anlegen' }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Neue Erinnerung' });
  await expect(dialog.getByText(`› Meldung #${nr}`)).toBeVisible();
  await expect(dialog.getByLabel('Titel')).toHaveValue(`Meldung #${nr}: Pegel steigt am Wehr`);
  await dialog.getByRole('button', { name: 'Erfassen' }).click();
  await expect(page.getByText('Erinnerung angelegt')).toBeVisible();
  await expect(page).toHaveURL(/\/meldungen/);

  // In den Eingängen: die fällige mit Knöpfen, die neue darunter.
  await page.locator('[data-lfh="kopf-eingaenge"]').click();
  const block = page.getByRole('region', { name: 'Erinnerungen' });
  const faellig = block.locator('li').filter({ hasText: 'Lagemeldung an die ILS' });
  await expect(faellig.getByText('fällig')).toBeVisible();
  await faellig.getByRole('button', { name: 'Erledigt (durchgeführt)' }).click();
  await expect(faellig).toHaveCount(0);

  // Der Titel führt zur Erinnerung im Modul, mit dem Verweis auf die Meldung.
  await block.getByRole('link', { name: `Meldung #${nr}: Pegel steigt am Wehr` }).click();
  await expect(page).toHaveURL(/\/erinnerungen\?erinnerung=\d+/);
  const karte = page.locator('[data-erinnerung-id]').filter({ hasText: 'Pegel steigt am Wehr' });
  await expect(karte.getByRole('link', { name: `› Meldung #${nr}` })).toBeVisible();
});

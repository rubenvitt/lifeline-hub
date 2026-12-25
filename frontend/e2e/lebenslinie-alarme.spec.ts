import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

/**
 * Ein Alarm im neuen Rahmen mit echtem Server (Regel 22, `src/lebenslinie/AGENTS.md`, „Gesehen ist
 * nicht erledigt“): kommen, sehen, übernehmen, enden, an zwei Schirmen. Die Flächen misst
 * `lebenslinie-rahmen.spec.ts` mit gestellten Alarmen, die Logik prüft Vitest.
 *
 * GESÄT: S3 und S2 haben den Einsatz offen, der Admin erfasst die Sofortmeldung über die API; eigene
 * Meldungen alarmieren nicht. Beide warten auf den Live-Strom, bevor gemeldet wird.
 */

const WORTLAUT = 'Turnhalle: Material kritisch, Nachschub fehlt';

async function addStabsstelle(
  admin: Page,
  einsatzId: string,
  funktion: 's2' | 's3',
): Promise<Konto> {
  const konto = await benutzerAnlegen(admin, 'fuehrungspersonal', `E2E ${funktion}`);
  await mitgliedEintragen(admin, einsatzId, konto.id, 'fuehrungspersonal');
  const stelle = await admin.request.put(`/api/incidents/${einsatzId}/members/${konto.id}`, {
    data: { einsatz_rolle: 'fuehrungspersonal', fuehrungsfunktion: funktion },
  });
  expect(stelle.ok(), await stelle.text()).toBe(true);
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  await benachrichtigungenQuittieren(konto);
  return konto;
}

async function openSchirm(browser: Browser, konto: Konto, einsatzId: string): Promise<Page> {
  const kontext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await kontext.newPage();
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
  );
  await page.goto(`/einsaetze/${einsatzId}/auftraege`);
  await strom;
  await expectZeichen(page, 'keiner offen');
  return page;
}

const zeichen = (page: Page) =>
  page.locator('[data-lfh="ll-rahmen-kopf"]').getByRole('button', { name: /^Alarme/ });
/** Ohne eine Geste sperrt der Browser den Ton, und das Zeichen sagt es dazu. */
const expectZeichen = (page: Page, stand: string) =>
  expect(zeichen(page)).toHaveAccessibleName(new RegExp(`^Alarme, ${stand}(, Ton gesperrt)?$`));
const zeile = (page: Page) => page.locator('.ll-alarmzeile');

test('Sofortmeldung: gesehen bleibt offen, übernommen sehen alle, bestätigt ist sie weg', async ({
  page: admin,
  browser,
}) => {
  await anmeldenAlsAdmin(admin, { startseite: false });
  // Eine Übung: Den neuen Rahmen gibt es nur dort (`EinsatzRahmenWahl`).
  const angelegt = await admin.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Alarm ${Date.now()}`, einsatzart: 'uebung' },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  const einsatzId = String(((await angelegt.json()) as { id: number }).id);
  const s3 = await openSchirm(browser, await addStabsstelle(admin, einsatzId, 's3'), einsatzId);
  const s2 = await openSchirm(browser, await addStabsstelle(admin, einsatzId, 's2'), einsatzId);

  const gemeldet = await admin.request.post(`/api/incidents/${einsatzId}/reports`, {
    data: {
      absender: 'UHS Turnhalle',
      meldeweg: 'funk',
      inhalt: WORTLAUT,
      meldungsart: 'sofortmeldung',
      ereigniszeit: '2026-10-01 09:30:00',
    },
  });
  expect(gemeldet.ok(), await gemeldet.text()).toBe(true);
  const { id } = (await gemeldet.json()) as { id: number };

  await expect(zeile(s3)).toContainText('Material kritisch');
  await expectZeichen(s3, '1 offen');

  // Gesehen: Die Zeile geht, der Kopf bleibt gefüllt.
  // Eine eben erschienene Zeile nimmt 400 ms lang nichts an.
  await expect(async () => {
    const gesehen = zeile(s3).getByRole('button', { name: 'Gesehen' });
    if (await gesehen.count()) await gesehen.click({ timeout: 1_000 });
    await expect(zeile(s3)).toHaveCount(0, { timeout: 1_000 });
  }).toPass();
  await expectZeichen(s3, '1 offen');
  await expect(zeichen(s3)).toHaveAttribute('data-stand', 'offen');

  // Auch nach dem Neuladen, also beim Server.
  await s3.reload();
  await expectZeichen(s3, '1 offen');
  await expect(zeile(s3)).toHaveCount(0);

  await zeichen(s3).click();
  const blatt = s3.getByRole('complementary', { name: 'Alarme und Eingänge' });
  await blatt.getByRole('button', { name: 'Ich übernehme das' }).click();
  await expectZeichen(s3, '1 offen, übernommen');
  await expect(zeichen(s3)).toHaveAttribute('data-stand', 'uebernommen');
  await expect(blatt.getByRole('group', { name: 'Noch dran' })).toBeVisible();

  // Der zweite Schirm nennt Stelle und Zeit, auch wenn dort noch niemand hingesehen hat.
  await expect(zeile(s2)).toContainText(/S3 seit \d{4,6}/);
  await expect(zeile(s2)).toContainText('Material kritisch');
  await expect(zeichen(s2)).toHaveAttribute('data-stand', 'uebernommen');

  // Erst mit der Ursache endet er, für beide.
  const bestaetigt = await admin.request.post(`/api/incidents/${einsatzId}/reports/${id}/confirm`);
  expect(bestaetigt.ok(), await bestaetigt.text()).toBe(true);
  for (const schirm of [s3, s2]) {
    await expectZeichen(schirm, 'keiner offen');
    await expect(zeile(schirm)).toHaveCount(0);
  }
});

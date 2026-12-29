import { expect, request, test, type Browser, type Page } from '@playwright/test';
import { anmeldenAls, anmeldenAlsAdmin, benutzerAnlegen, mitgliedEintragen } from './rollen-kern';

/**
 * „Alle gelesen“ nimmt „Aufgenommen in …“ in allen Fenstern weg (LLH-2706, alte Oberfläche).
 *
 * Der Server meldet „Alle gelesen“ mit EINEM Quittier-Ereignis, und zwar für den jüngsten
 * Eingang. Ist das nicht der Hinweis der Organisation, behielt ihn die Alarmzone jedes anderen
 * Fensters, etwa der Einsatzliste, und auch die des Fensters, in dem gelesen wurde. Der Verlauf
 * quittiert „Aufgenommen in …“ deshalb vorher einzeln; das Ereignis dafür geht an alle
 * Verbindungen der Person, auch an ein zweites Gerät.
 *
 * GESÄT: Die Person wird in einen Einsatz aufgenommen („Aufgenommen in …“, älter), danach meldet
 * ein zweites Konto eine Lagemeldung (Eingang, jünger). Drei Fenster der Person: Einsatzliste und
 * Einsatz im selben Browser, Einsatzliste auf einem zweiten Gerät (eigener Kontext).
 *
 * Mutationsprobe: der Vorlauf in `VerlaufPaneel.alleGelesen` entfernt → der Hinweis bleibt in allen
 * drei Fenstern stehen.
 */

const WORTLAUT = 'Pegel am Deichtor 2,40 m, steigend.';
const ZONE = '[data-lfh="alarmzone"]';

async function oeffnenMitStrom(page: Page, pfad: string, strompfad: string) {
  const strom = page.waitForResponse((r) => r.url().endsWith(strompfad) && r.status() === 200);
  await page.goto(pfad);
  await strom;
}

async function neuerKontext(browser: Browser, konto: { benutzername: string; passwort: string }) {
  const kontext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const anmeldung = await kontext.newPage();
  await anmeldenAls(anmeldung, konto.benutzername, konto.passwort, { startseite: false });
  await anmeldung.close();
  return kontext;
}

test('„Alle gelesen“ nimmt „Aufgenommen in …“ in jedem Fenster der Person weg (LLH-2706)', async ({
  page: admin,
  browser,
}) => {
  await anmeldenAlsAdmin(admin, { startseite: false });
  const bezeichnung = `E2E Aufnahme gelesen ${Date.now()}`;
  const angelegt = await admin.request.post('/api/incidents', { data: { bezeichnung } });
  expect(angelegt.ok(), `POST /api/incidents: ${angelegt.status()}`).toBe(true);
  const einsatzId = ((await angelegt.json()) as { id: number }).id;

  const person = await benutzerAnlegen(admin, 'fuehrungspersonal', 'E2E Gelesen');
  const melder = await benutzerAnlegen(admin, 'fuehrungspersonal', 'E2E Melder');
  await mitgliedEintragen(admin, String(einsatzId), person.id, 'fuehrungspersonal');
  await mitgliedEintragen(admin, String(einsatzId), melder.id, 'fuehrungspersonal');

  const hier = await neuerKontext(browser, person);
  const zweitesGeraet = await neuerKontext(browser, person);
  const liste = await hier.newPage();
  const einsatz = await hier.newPage();
  const fern = await zweitesGeraet.newPage();
  await oeffnenMitStrom(liste, '/einsaetze', '/api/live');
  await oeffnenMitStrom(fern, '/einsaetze', '/api/live');
  await oeffnenMitStrom(
    einsatz,
    `/einsaetze/${einsatzId}/erinnerungen`,
    `/api/incidents/${einsatzId}/live`,
  );

  const aufnahme = (page: Page) =>
    page.locator(ZONE).getByText(`Aufgenommen in ${bezeichnung}`, { exact: false });
  for (const page of [liste, einsatz, fern]) {
    await expect(aufnahme(page)).toBeVisible({ timeout: 20_000 });
  }

  const zweiter = await request.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const login = await zweiter.post('/api/auth/login', {
      data: { benutzername: melder.benutzername, passwort: melder.passwort },
    });
    expect(login.ok(), `Anmelden Melder: ${login.status()}`).toBe(true);
    const lage = await zweiter.post(`/api/incidents/${einsatzId}/reports`, {
      data: {
        absender: 'Abschnitt Deich Ost',
        meldeweg: 'funk',
        inhalt: WORTLAUT,
        meldungsart: 'lagemeldung',
        ereigniszeit: '2026-10-01 09:30:00',
      },
    });
    expect(lage.ok(), `Lagemeldung: ${lage.status()} ${await lage.text()}`).toBe(true);
  } finally {
    await zweiter.dispose();
  }

  // Aufnahme und Lagemeldung: zwei ungelesene Eingänge, die Lagemeldung ist der jüngere.
  const knopf = einsatz.getByRole('button', { name: 'Eingänge, 2 ungelesen' });
  await expect(knopf).toBeVisible({ timeout: 20_000 });
  await knopf.click();
  const verlauf = einsatz.getByRole('region', { name: 'Eingänge' });
  await expect(verlauf.getByRole('list', { name: 'Neu' }).getByRole('listitem')).toHaveCount(2);
  const gelesen = einsatz.waitForResponse((r) =>
    r.url().endsWith(`/api/incidents/${einsatzId}/notifications/read`),
  );
  await verlauf.getByRole('button', { name: 'Alle gelesen' }).click();
  expect((await gelesen).status()).toBe(204);
  await expect(einsatz.getByRole('button', { name: 'Eingänge, keine ungelesen' })).toBeVisible();

  for (const page of [einsatz, liste, fern]) {
    await expect(aufnahme(page)).toHaveCount(0, { timeout: 20_000 });
  }

  await hier.close();
  await zweitesGeraet.close();
});

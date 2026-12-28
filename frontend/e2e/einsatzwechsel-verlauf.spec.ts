import { expect, test, type Page } from '@playwright/test';
import { anmeldenAlsAdmin } from './rollen-kern';
import { dialogSteht } from './dialog-kern';

// Zurück und Vor des Browsers zwischen derselben Seite zweier Einsätze im alten Rahmen (LLH-2679).
// Über das Einsatzmenü geht der Weg über die Weiche der Module und hängt die Seite ohnehin aus; der
// Verlauf führt direkt von Seite zu Seite. Ohne eigenen Rahmen je Einsatz blieb dabei der lokale
// Zustand der Seite stehen, und eine begonnene Eingabe ging samt Formular in den anderen Einsatz.
//
// Mutationsprobe, rot gesehen: ohne `key` an `EinsatzLayout` in `EinsatzRahmenWahl.tsx` → beide Fälle.

let erster: { id: number; name: string };
let zweiter: { id: number; name: string };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const anlegen = async (name: string) => {
    const antwort = await page.request.post('/api/incidents', { data: { bezeichnung: name } });
    expect(antwort.ok(), await antwort.text()).toBe(true);
    return { id: ((await antwort.json()) as { id: number }).id, name };
  };
  const stempel = Date.now();
  erster = await anlegen(`Verlauf A ${stempel}`);
  zweiter = await anlegen(`Verlauf B ${stempel}`);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await anmeldenAlsAdmin(page, { startseite: false });
});

const kopf = (page: Page) => page.locator('[data-lfh="rahmen-kopf"]');
const wechsler = (page: Page) => kopf(page).locator('[data-lfh="kopf-einsatzname"] button');

/** Wechselt über das Einsatzmenü; der Fokus steht danach wieder am Namen des Einsatzes. */
async function wechsleZu(page: Page, einsatz: { id: number; name: string }) {
  await wechsler(page).click();
  await page.getByRole('menuitem', { name: new RegExp(einsatz.name) }).click();
  await expect(wechsler(page)).toHaveText(einsatz.name);
  await expect(wechsler(page)).toBeFocused();
}

test('eine begonnene Erinnerung geht mit Zurück und Vor nicht in den anderen Einsatz', async ({
  page,
}) => {
  await page.goto(`/einsaetze/${erster.id}/erinnerungen`);
  await expect(wechsler(page)).toHaveText(erster.name);
  await wechsleZu(page, zweiter);
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter.id}/erinnerungen$`));

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${erster.id}/erinnerungen$`));
  await expect(wechsler(page)).toHaveText(erster.name);
  await page.getByRole('button', { name: 'Erinnerung anlegen', exact: true }).click();
  await page.getByLabel('Titel', { exact: true }).fill('Lagemeldung an die ILS');

  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter.id}/erinnerungen$`));
  await expect(wechsler(page)).toHaveText(zweiter.name);
  await expect(page.getByRole('button', { name: 'Erinnerung anlegen', exact: true })).toBeVisible();
  await expect(page.getByLabel('Titel', { exact: true })).toHaveCount(0);

  // Auch nichts unterwegs: Der andere Einsatz hat keine Erinnerung bekommen.
  const offene = await page.request.get(`/api/incidents/${zweiter.id}/reminders`);
  expect(offene.ok(), await offene.text()).toBe(true);
  expect(JSON.stringify(await offene.json())).not.toContain('Lagemeldung an die ILS');
});

test('nach der Rückfrage steht im anderen Einsatz dessen eigener Stand', async ({ page }) => {
  const feld = page.getByLabel('Präfix Aufträge');
  await page.goto(`/einsaetze/${erster.id}/einstellungen/verhalten`);
  await expect(feld).toHaveValue('');
  await wechsleZu(page, zweiter);
  await page.getByRole('tab', { name: 'Verhalten' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter.id}/einstellungen/verhalten$`));

  // Zurück zum ersten Einsatz: dieselbe Seite, nur der andere Einsatz.
  const zurueck = () => page.evaluate(() => window.history.go(-2));
  await zurueck();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${erster.id}/einstellungen/verhalten$`));
  await expect(wechsler(page)).toHaveText(erster.name);
  await feld.fill('XA-');

  const vor = () => page.evaluate(() => window.history.go(2));
  await vor();
  const frage = await dialogSteht(page, 'Ungespeicherte Änderungen');
  await frage.getByRole('button', { name: 'Bleiben' }).click();
  await expect(frage).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${erster.id}/einstellungen/verhalten$`));
  await expect(feld).toHaveValue('XA-');

  await vor();
  await (
    await dialogSteht(page, 'Ungespeicherte Änderungen')
  )
    .getByRole('button', { name: 'Verwerfen' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter.id}/einstellungen/verhalten$`));
  await expect(wechsler(page)).toHaveText(zweiter.name);
  await expect(feld).toHaveValue('');
  // Der zweite Einsatz ist unverändert: Ein Wechsel fragt nicht mehr nach.
  await page.getByRole('tab', { name: 'Allgemein' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter.id}/einstellungen/allgemein$`));
});

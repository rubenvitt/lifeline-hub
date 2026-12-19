import { expect, test, type Locator, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmelden, tafelKarte } from './meldebild-kern';
import { lasseLosUeber } from './zug-kern';

/**
 * Umgliedern auf der Tafel der Seite Kräfte (LLH-2541, Entwurf LLH-2294): eine Person wechselt
 * über ihr Namensmenü in drei Schritten die Einheit, eine Einheit über ihr ⋮ den Abschnitt; die
 * Quittung am Fuß der Tafel nimmt den Schritt zurück. Mit der Maus geht dasselbe per Ziehen.
 * Gewartet wird auf Inhaltsanker, nie auf `networkidle` (LFH-385).
 */

const PERSON = 'Exempel, Tim';

async function seede(page: Page) {
  const einsatz = await einsatzPerApi(page, 'Umgliedern Musterstadt');
  const basis = `/api/incidents/${einsatz}`;
  const neu = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  const nord = await neu('/sectors', { name: 'Abschnitt Nord' });
  const sued = await neu('/sectors', { name: 'Abschnitt Süd' });
  const zug = await neu('/units', { name: '1. Zug Nordwest', abschnitt_id: nord });
  const trupp = await neu('/units', { name: 'Trupp Logistik' });
  const person = await neu('/personnel', { adhoc: { name: PERSON } });
  const platz = await page.request.put(`${basis}/personnel/${person}/placement`, {
    data: { unit_id: trupp, vehicle_id: null },
  });
  expect(platz.ok(), `Seeding placement: ${platz.status()} ${await platz.text()}`).toBe(true);
  return { einsatz, nord, sued, zug, trupp, person };
}

async function zeigeTafel(page: Page, einsatz: string) {
  await page.goto(`/einsaetze/${einsatz}/kraefteuebersicht`);
  const tafel = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
  await expect(tafel.getByText('Trupp Logistik', { exact: true })).toBeVisible();
  return tafel;
}

const quittung = (page: Page) => page.locator('[data-lfh="tafel-quittung"]');
const spalte = (page: Page, abschnitt: number | 'ohne') =>
  page.locator(`[data-lfh="tafel-spalte"][data-key="sp-${abschnitt}"]`);

/**
 * Zieht mit der Maus von `von` nach `nach`, in Schritten, damit der Sensor anspringt, und lässt
 * erst über dem markierten Ziel los (LLH-2617).
 */
async function ziehe(page: Page, von: Locator, nach: Locator) {
  const a = (await von.boundingBox())!;
  const b = (await nach.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 40), { steps: 12 });
  await expect(page.locator('[data-lfh="tafel-zug"]')).toBeVisible();
  await lasseLosUeber(page, nach);
}

test('Menüweg: Person in drei Schritten in eine andere Einheit, Rückgängig holt sie zurück', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await zeigeTafel(page, s.einsatz);
  const trupp = tafelKarte(page, `eh-${s.trupp}`);
  const zug = tafelKarte(page, `eh-${s.zug}`);

  await trupp.getByRole('button', { name: PERSON, exact: true }).click();
  await page.getByRole('menuitem', { name: 'In Einheit …' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '1. Zug Nordwest', exact: true }).click();

  await expect(zug.getByRole('button', { name: PERSON, exact: true })).toBeVisible();
  await expect(trupp.getByRole('button', { name: PERSON, exact: true })).toHaveCount(0);
  await expect(quittung(page)).toContainText(`${PERSON} → 1. Zug Nordwest`);

  await quittung(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(quittung(page)).toHaveCount(0);
  await expect(trupp.getByRole('button', { name: PERSON, exact: true })).toBeVisible();

  // Der Server hat den Platz wirklich zurückgesetzt, nicht nur die Anzeige.
  const liste = await page.request.get(`/api/incidents/${s.einsatz}/personnel`);
  const p = ((await liste.json()) as { id: number; einheit_id: number | null }[]).find(
    (x) => x.id === s.person,
  );
  expect(p?.einheit_id).toBe(s.trupp);
});

test('Menüweg: ⋮ → Abschnitt setzt die Einheit in die Spalte des Abschnitts', async ({ page }) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await zeigeTafel(page, s.einsatz);

  await tafelKarte(page, `eh-${s.trupp}`)
    .getByRole('button', { name: 'Aktionen zu Trupp Logistik' })
    .click();
  await page.getByRole('menuitem', { name: 'Abschnitt' }).hover();
  await page.getByRole('menuitem', { name: 'Abschnitt Süd' }).click();

  await expect(spalte(page, s.sued).locator(`[data-key="eh-${s.trupp}"]`)).toBeVisible();
  await expect(quittung(page)).toContainText('Trupp Logistik → Abschnitt Süd');
});

test('Ziehen: Karte in einen Abschnitt, Person auf eine andere Karte', async ({ page }) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await zeigeTafel(page, s.einsatz);

  await ziehe(
    page,
    tafelKarte(page, `eh-${s.trupp}`).locator('[data-lfh="tafel-karte-kopf"]').first(),
    spalte(page, s.nord),
  );
  await expect(spalte(page, s.nord).locator(`[data-key="eh-${s.trupp}"]`)).toBeVisible();
  await expect(quittung(page)).toContainText('Trupp Logistik → Abschnitt Nord');

  await ziehe(
    page,
    tafelKarte(page, `eh-${s.trupp}`).getByRole('button', { name: PERSON, exact: true }),
    tafelKarte(page, `eh-${s.zug}`).locator('[data-lfh="tafel-karte-kopf"]').first(),
  );
  await expect(
    tafelKarte(page, `eh-${s.zug}`).getByRole('button', { name: PERSON, exact: true }),
  ).toBeVisible();
  await expect(quittung(page)).toContainText(`${PERSON} → 1. Zug Nordwest`);
});

test('Entlassen: die Einheit geht mit ihren Kräften, Rückgängig holt beide zurück', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await zeigeTafel(page, s.einsatz);
  const trupp = tafelKarte(page, `eh-${s.trupp}`);

  await trupp.getByRole('button', { name: 'Aktionen zu Trupp Logistik' }).first().click();
  await page.getByRole('menuitem', { name: 'Entlassen …' }).click();
  const dialog = page.getByRole('dialog', { name: 'Trupp Logistik entlassen?' });
  await expect(dialog).toContainText('1 Person verlässt den Einsatz.');
  await dialog.getByRole('button', { name: 'Entlassen', exact: true }).click();

  await expect(quittung(page)).toContainText('Trupp Logistik entlassen');
  await expect(tafelKarte(page, `eh-${s.trupp}`)).toHaveCount(0);
  const aktiv = await page.request.get(`/api/incidents/${s.einsatz}/personnel`);
  expect(((await aktiv.json()) as { id: number }[]).some((p) => p.id === s.person)).toBe(false);

  await quittung(page).getByRole('button', { name: 'Rückgängig' }).click();
  await expect(quittung(page)).toHaveCount(0);
  await expect(
    tafelKarte(page, `eh-${s.trupp}`).getByRole('button', { name: PERSON, exact: true }),
  ).toBeVisible();

  // Der Server hat Einheit und Person wirklich zurück, mit dem alten Platz.
  const liste = await page.request.get(`/api/incidents/${s.einsatz}/personnel`);
  const p = ((await liste.json()) as { id: number; einheit_id: number | null }[]).find(
    (x) => x.id === s.person,
  );
  expect(p?.einheit_id).toBe(s.trupp);
});

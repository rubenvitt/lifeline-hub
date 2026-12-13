import { expect, test } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { waehleIn } from './auswahl-kern';
import { dialogSteht } from './dialog-kern';
import { einsatzPerApi } from './einsatz-kern';
import { waehleWerkzeug } from './leisten-kern';
import { oeffneMenue } from './menue-kern';

// Skizzen an der Karte ohne Einsatz (LLH-2583): auf `/karte` zeichnen, „Ablegen“ mit Namen,
// wieder öffnen (Kriterium), teilen und in einen laufenden Einsatz übernehmen. Bis zur Übernahme
// fragt die Karte keine Einsatzroute. Ohne konfigurierte Grundkarte lädt keine Kachel
// (`blindStyle`).

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

interface SkizzeZone {
  kind: string;
  circle_radius_m: number | null;
}

test('Skizze: zeichnen, ablegen, wieder öffnen, teilen und in einen Einsatz übernehmen', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const seitenFehler: Error[] = [];
  page.on('pageerror', (f) => seitenFehler.push(f));
  const einsatzrouten: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/incidents/')) einsatzrouten.push(r.url());
  });

  await anmeldenPerApi(page, ADMIN, PW);
  const einsatzName = `E2E Skizze Einsatz ${Date.now()}`;
  const einsatzId = await einsatzPerApi(page, einsatzName);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/karte');
  const canvas = page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas');
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  einsatzrouten.length = 0;
  await expect(page.getByRole('button', { name: 'Ablegen' })).toHaveCount(0);

  // Ein Kreis um die Suchnadel, Radius als Zahl: ohne Ziehen auf der Karte.
  await page.getByLabel('Ort suchen').fill('51.000, 10.000');
  await page.getByRole('list', { name: 'Koordinate' }).getByRole('button').first().click();
  await expect(page.locator('[data-lfh="suchnadel-band"]')).toBeVisible();
  await waehleWerkzeug(page, 'Absperrbereich als Kreis');
  const band = page.locator('[data-lfh="kreis-steuerung"]');
  await band.getByRole('button', { name: 'Suchnadel' }).click();
  await band.getByRole('spinbutton', { name: 'Radius in Metern' }).fill('150');
  await band.getByRole('button', { name: 'Übernehmen' }).click();
  // Serie (Vorgabe an): der Kreis steht im Entwurf, „Fertig“ beendet das Zeichnen.
  await expect(band).toContainText('1 gespeichert');
  await band.getByRole('button', { name: 'Fertig' }).click();
  await expect(band).toBeHidden();

  // Ablegen mit Namen: die Skizze öffnet sich.
  const name = `E2E Skizze ${Date.now()}`;
  await page.getByRole('button', { name: 'Ablegen' }).click();
  const dialog = await dialogSteht(page, 'Ablegen');
  await dialog.getByLabel('Name').fill(name);
  const anlage = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/sketches'),
  );
  await dialog.getByRole('button', { name: 'Ablegen' }).click();
  expect((await anlage).status()).toBe(201);
  await expect(page).toHaveURL(/\/karte\/skizzen\/\d+$/);
  const skizzeId = page.url().match(/\/karte\/skizzen\/(\d+)$/)![1];
  await expect(page.locator('[data-lfh="seitenkopf-meta"]')).toContainText(name);
  expect(einsatzrouten).toEqual([]);

  // Wieder öffnen: über die Leiste der Karte, nach dem Neuladen.
  await page.goto('/karte');
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(new RegExp(`/karte/skizzen/${skizzeId}$`));
  const zonen = (await (
    await page.request.get(`/api/sketches/${skizzeId}/zones`)
  ).json()) as SkizzeZone[];
  expect(zonen).toMatchObject([{ kind: 'absperrbereich', circle_radius_m: 150 }]);

  // Teilen über das Menü der Skizze.
  const ausloeser = page.getByRole('button', { name: `Aktionen zu ${name}` });
  let menue = await oeffneMenue(page, ausloeser);
  await menue.getByRole('menuitem', { name: 'Für die Organisation teilen' }).click();
  await expect(page.locator('[data-lfh="seitenkopf-meta"]')).toContainText('Geteilt');

  // Übernahme in den laufenden Einsatz: die Lagekarte öffnet sich mit dem Kreis.
  menue = await oeffneMenue(page, ausloeser);
  await menue.getByRole('menuitem', { name: 'In Einsatz übernehmen' }).click();
  const uebernahme = await dialogSteht(page, `${name} in Einsatz übernehmen`);
  await waehleIn(uebernahme.getByRole('combobox', { name: 'Einsatz' }), einsatzName);
  await uebernahme.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/lagekarte`));
  const lage = (await (await page.request.get(`/api/incidents/${einsatzId}/zones`)).json()) as {
    typ: string;
    kreis_radius_m: number | null;
  }[];
  expect(lage).toMatchObject([{ typ: 'absperrbereich', kreis_radius_m: 150 }]);

  // Handschirm: die Skizze öffnet und das Menü steht auch bei 390 px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/karte/skizzen/${skizzeId}`);
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: `Aktionen zu ${name}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zeichenwerkzeuge' })).toBeVisible();
  // Die Liste der Skizzen liegt in der Leiste; unter `lg` blendet sie der Kopf ein.
  await page.goto('/karte');
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Leiste einblenden' }).click();
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();

  expect(seitenFehler.map((f) => f.message)).toEqual([]);
});

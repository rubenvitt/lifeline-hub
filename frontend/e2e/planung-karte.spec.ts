import { expect, test, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { oeffneWerkzeugmenue, waehleWerkzeug } from './leisten-kern';
import { wireZeit } from './planung-kern';

// Karte einer Planung (LLH-2582): über den Knopf „Karte“ im Kopf der Planung erreichbar, ein Kreis
// wird gezeichnet und bleibt an der Planung gespeichert (Kriterium 1), und nach der Übernahme
// liegt er auf der Lagekarte des neuen Einsatzes (Kriterium 2). Die Karte fragt keine
// Einsatzroute. Ohne konfigurierte Grundkarte lädt keine Kachel (`blindStyle`).

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

interface PlanZone {
  kind: string;
  label: string | null;
  circle_radius_m: number | null;
}

async function planungAnlegen(page: Page, bezeichnung: string): Promise<number> {
  const morgen = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  morgen.setHours(8, 0, 0, 0);
  const ende = new Date(morgen.getTime() + 10 * 3600 * 1000);
  const r = await page.request.post('/api/plans', {
    data: { bezeichnung, von: wireZeit(morgen), bis: wireZeit(ende) },
  });
  expect(r.ok(), `POST /api/plans: ${r.status()} ${await r.text()}`).toBe(true);
  return ((await r.json()) as { kopf: { id: number } }).kopf.id;
}

test('Karte einer Planung: Kreis zeichnen, gespeichert, nach der Übernahme auf der Lagekarte', async ({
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
  await page.setViewportSize({ width: 1280, height: 800 });
  const bezeichnung = `E2E Planungskarte ${Date.now()}`;
  const planungId = await planungAnlegen(page, bezeichnung);

  await page.goto(`/planungen/${planungId}`);
  await expect(page.getByRole('heading', { level: 1, name: bezeichnung })).toBeVisible();
  await page.getByRole('button', { name: 'Karte', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/planungen/${planungId}/karte$`));
  const canvas = page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas');
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  einsatzrouten.length = 0;

  // Nur die Zonentypen der reinen Zeichnung.
  const menue = await oeffneWerkzeugmenue(page);
  await expect(menue.getByRole('button', { name: 'Absperrbereich', exact: true })).toBeVisible();
  await expect(menue.getByRole('button', { name: 'Gefahrengebiet' })).toHaveCount(0);
  await expect(menue.getByRole('button', { name: 'Evakuierungsbezirk' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Mitte über die Suchnadel, Radius als Zahl: ohne Ziehen auf der Karte.
  await page.getByLabel('Ort suchen').fill('51.000, 10.000');
  await page.getByRole('list', { name: 'Koordinate' }).getByRole('button').first().click();
  await expect(page.locator('[data-lfh="suchnadel-band"]')).toBeVisible();
  await waehleWerkzeug(page, 'Absperrbereich als Kreis');
  const band = page.locator('[data-lfh="kreis-steuerung"]');
  await expect(band).toBeVisible();
  await band.getByRole('button', { name: 'Suchnadel' }).click();
  await band.getByRole('spinbutton', { name: 'Radius in Metern' }).fill('150');
  const anfrage = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith(`/api/plans/${planungId}/zones`),
  );
  await band.getByRole('button', { name: 'Übernehmen' }).click();
  expect((await anfrage).status()).toBe(201);

  // Kriterium 1: gespeichert, auch nach dem Neuladen.
  await page.reload();
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  const zonen = (await (
    await page.request.get(`/api/plans/${planungId}/zones`)
  ).json()) as PlanZone[];
  expect(zonen).toMatchObject([{ kind: 'absperrbereich', circle_radius_m: 150 }]);
  expect(einsatzrouten).toEqual([]);

  // Handschirm: die Werkzeuge stehen auch bei 390 px.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Zeichenwerkzeuge' })).toBeVisible();

  // Kriterium 2: die Übernahme bringt den Kreis auf die Lagekarte des neuen Einsatzes.
  const vorschau = await page.request.post(`/api/plans/${planungId}/transfer/preview`, {
    data: { ziel: { art: 'neu' } },
  });
  expect(vorschau.ok(), await vorschau.text()).toBe(true);
  const { stand, zaehlung } = (await vorschau.json()) as {
    stand: number;
    zaehlung: { zonen_neu: number };
  };
  expect(zaehlung.zonen_neu).toBe(1);
  const ergebnis = await page.request.post(`/api/plans/${planungId}/transfer`, {
    data: { ziel: { art: 'neu' }, stand },
  });
  expect(ergebnis.ok(), await ergebnis.text()).toBe(true);
  const { einsatz_id: einsatzId } = (await ergebnis.json()) as { einsatz_id: number };
  const lage = (await (await page.request.get(`/api/incidents/${einsatzId}/zones`)).json()) as {
    typ: string;
    kreis_radius_m: number | null;
  }[];
  expect(lage).toMatchObject([{ typ: 'absperrbereich', kreis_radius_m: 150 }]);

  // Nach der Übernahme nur lesen: kein Zeichnen mehr.
  await page.reload();
  await expect(canvas).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Zeichenwerkzeuge' })).toHaveCount(0);

  expect(seitenFehler.map((f) => f.message)).toEqual([]);
});

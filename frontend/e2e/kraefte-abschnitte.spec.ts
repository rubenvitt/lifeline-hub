import { expect, test, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmelden, seitenblick } from './meldebild-kern';

/**
 * Kräfteübersicht nach Abschnitten (LLH-2241, design.md D8): je Einsatzabschnitt ein Feld mit
 * einer Karte je Einheit, die Untereinheit als eigene Karte „unter“ ihrer Obereinheit, Einheiten
 * ohne Abschnitt am Ende. Die Wahl bleibt am Gerät, eine Karte öffnet den Seitenblick, am Handy
 * rollt nichts quer.
 */

async function seede(page: Page) {
  const einsatz = await einsatzPerApi(page, 'Abschnitte Musterstadt');
  const basis = `/api/incidents/${einsatz}`;
  const neu = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  const nord = await neu('/sectors', { name: 'Abschnitt Nord' });
  const zug = await neu('/units', { name: '1. Zug Nordwest', abschnitt_id: nord });
  await neu('/units', { name: '1. Gruppe Nordwest', ueber_einheit_id: zug });
  await neu('/units', { name: 'Trupp Logistik' });
  return einsatz;
}

async function zeigeAbschnitte(page: Page, einsatz: string) {
  await page.goto(`/einsaetze/${einsatz}/kraefteuebersicht`);
  await expect(
    page.locator('[data-lfh="kraefte-liste"]').getByText('1. Gruppe Nordwest'),
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Abschnitte' }).click();
  const sicht = page.locator('[data-lfh="kraefte-abschnitte"]');
  await expect(sicht).toBeVisible();
  return sicht;
}

test('nach Abschnitten: Felder je Abschnitt, Untereinheit „unter“ der Obereinheit, Wahl bleibt, Karte öffnet den Seitenblick', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatz = await seede(page);
  const sicht = await zeigeAbschnitte(page, einsatz);

  const nord = sicht.getByRole('region', { name: 'Abschnitt Nord' });
  await expect(nord.locator('[data-lfh="abschnitt-meta"]')).toHaveText(
    /^2 Einheiten · .+ Kräfte · 0 Fahrzeuge$/,
  );
  await expect(nord.getByText('unter 1. Zug Nordwest')).toBeVisible();
  const ohne = sicht.getByRole('region', { name: 'Ohne Abschnitt' });
  await expect(ohne.getByRole('button', { name: 'Trupp Logistik', exact: true })).toBeVisible();

  // Die Wahl ist Gerätezustand: nach dem Neuladen steht die Sicht wieder.
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Abschnitte' })).toBeChecked();
  await expect(sicht.getByRole('region', { name: 'Abschnitt Nord' })).toBeVisible();

  await sicht.getByRole('button', { name: '1. Gruppe Nordwest', exact: true }).click();
  await expect(seitenblick(page)).toBeVisible();
  await expect(page.locator('.ant-drawer-open .ant-drawer-title')).toHaveText('1. Gruppe Nordwest');
});

test.describe('Handy', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('nach Abschnitten: die Felder stehen untereinander, nichts rollt quer', async ({ page }) => {
    await anmelden(page, { startseite: false });
    const einsatz = await seede(page);
    const sicht = await zeigeAbschnitte(page, einsatz);
    const felder = sicht.getByRole('region');
    await expect(felder).toHaveCount(2);
    const [oben, unten] = [await felder.nth(0).boundingBox(), await felder.nth(1).boundingBox()];
    expect(unten!.y, 'zweites Feld unter dem ersten').toBeGreaterThanOrEqual(
      oben!.y + oben!.height,
    );
    const quer = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(quer, 'kein waagerechter Bildlauf').toBeLessThanOrEqual(0);
  });
});

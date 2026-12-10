import { expect, test, type Page } from '@playwright/test';
import { stehendeAuswahl } from './auswahl-kern';
import { anmeldenAlsAdmin } from './rollen-kern';
import { arbeitsplatzMittel, oeffneArbeitsplatz } from './meldebild-kern';

/**
 * Einsatzfunktion je Person (LLH-1067, Spec `personal-einsatzangaben`), Durchstich im Browser:
 * in der Personalliste aus den Vorschlägen gesetzt, steht sie im Meldebild vor der Qualifikation
 * und im ETB als ein Eintrag. Gewartet wird auf Inhaltsanker, nie auf `networkidle` (LFH-385).
 */

const NAME = `Funktion ${Date.now()}`;

async function post(page: Page, pfad: string, data: unknown): Promise<number> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return ((await antwort.json()) as { id: number }).id;
}

test('Einsatzfunktion setzen: Meldebild nennt sie vor der Qualifikation, das ETB hält sie fest', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await post(page, '/api/incidents', { bezeichnung: `E2E ${NAME}` });
  const basis = `/api/incidents/${einsatzId}`;
  const einheitId = await post(page, `${basis}/units`, { name: 'Sanitätsgruppe' });
  const epId = await post(page, `${basis}/personnel`, {
    adhoc: { name: NAME, funktion: 'Notfallsanitäterin' },
  });
  // Im Meldebild stehen Personen unter ihrer Einheit.
  const zuordnung = await page.request.put(`${basis}/units/${einheitId}/personnel/${epId}`);
  expect(zuordnung.ok(), await zuordnung.text()).toBe(true);

  // Die Einsatzfunktion steht in der Ansicht „Personen“ ab `xxl` (LLH-2543).
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/personal`);
  const region = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
  await expect(region.getByText(NAME)).toBeVisible();
  await region.getByRole('button', { name: `Funktion zu ${NAME} eintragen` }).click();
  // Die Bearbeitung schwebt an der Zelle, außerhalb der Region (LLH-1795).
  const feld = page.getByRole('combobox', { name: `Funktion zu ${NAME}` });
  await feld.fill('sprech');
  const liste = await stehendeAuswahl(page);
  await liste
    .locator('.ant-select-item-option')
    .filter({ hasText: /^Sprechfunker$/ })
    .click();
  await expect(feld).toHaveValue('Sprechfunker');
  await page.getByRole('button', { name: `Funktion zu ${NAME} speichern` }).click();

  const wert = region.getByRole('button', { name: `Funktion zu ${NAME} bearbeiten` });
  await expect(wert).toHaveAccessibleDescription('Sprechfunker');
  // Die Qualifikation bleibt sichtbar unter der Einsatzfunktion.
  await expect(region.getByText('Notfallsanitäterin')).toBeVisible();

  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  const bereich = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
  await expect(
    bereich.locator(`[data-lfh="tafel-karte"][data-key="eh-${einheitId}"]`),
  ).toBeVisible();
  // Die Person steht im Arbeitsplatz ihrer Einheit (LLH-2559; vorher im Seitenblick).
  await oeffneArbeitsplatz(page, `eh-${einheitId}`);
  const zeile = arbeitsplatzMittel(page, `ep-${epId}`);
  await expect(zeile).toContainText(NAME);
  await expect(zeile).toContainText('Sprechfunker');
  await expect(zeile).not.toContainText('Notfallsanitäterin');

  const etb = await page.request.get(`${basis}/etb`);
  expect(etb.ok()).toBe(true);
  const inhalte = ((await etb.json()) as { inhalt: string }[])
    .map((e) => e.inhalt)
    .filter((i) => i.startsWith(`Person «${NAME}»`));
  expect(inhalte).toEqual([`Person «${NAME}»: Funktion «—» → «Sprechfunker»`]);
});

/**
 * Leere Einsatzfunktion neben einer Qualifikation (LLH-1791, Spec `personal-einsatzangaben`,
 * Szenario „Personalliste ohne Einsatzfunktion“): die Qualifikation steht als Wert, daneben ein
 * Stift mit dem Boden der Stufe; das Wort „Funktion eintragen“ steht nicht in der Zeile.
 *
 * Mutationsprobe: `ausloeser` in `kraefte/EinsatzfunktionZelle.tsx` entfernen → in der Zeile steht
 * wieder „Funktion eintragen“, der Test wird rot.
 */
for (const { dichte, soll } of [
  { dichte: 'kompakt', soll: 24 },
  { dichte: 'komfortabel', soll: 48 },
  { dichte: 'handschuh', soll: 72 },
] as const) {
  test(`Personalliste (${dichte}): Qualifikation als Wert, Stift statt „Funktion eintragen“`, async ({
    page,
  }) => {
    await anmeldenAlsAdmin(page, { startseite: false });
    const name = `Stift ${dichte} ${Date.now()}`;
    const einsatzId = await post(page, '/api/incidents', { bezeichnung: `E2E ${name}` });
    await post(page, `/api/incidents/${einsatzId}/personnel`, {
      adhoc: { name, funktion: 'Zugführer, Sprechfunker' },
    });
    await page.addInitScript((d) => localStorage.setItem('lifeline-hub.dichte', d), dichte);
    // Die Einsatzfunktion steht in der Ansicht „Personen“ ab `xxl` (LLH-2543).
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(`/einsaetze/${einsatzId}/personal`);
    const region = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
    const zeile = region.locator('tr.ant-table-row').filter({ hasText: name });
    await expect(zeile.getByText('Zugführer, Sprechfunker')).toBeVisible();
    await expect(zeile.getByText('Funktion eintragen', { exact: true })).toHaveCount(0);
    const stift = zeile.getByRole('button', { name: `Funktion zu ${name} eintragen` });
    const box = (await stift.boundingBox())!;
    expect(box.width, 'Stift breit genug').toBeGreaterThanOrEqual(soll - 0.5);
    expect(box.height, 'Stift hoch genug').toBeGreaterThanOrEqual(soll - 0.5);
  });
}

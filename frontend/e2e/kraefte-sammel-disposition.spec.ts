import { expect, test, type Locator, type Page } from '@playwright/test';
import { offeneAuswahl, waehleStehend } from './auswahl-kern';
import { anmeldenAlsAdmin } from './rollen-kern';
import { oeffneSeitenblick } from './meldebild-kern';

/**
 * Kräfte gesammelt disponieren (LLH-1100, Spec `kraefte-disposition`), Durchstich im Browser:
 * eine Gruppe Stamm-Personen in einem Absenden in Einheit und Fahrzeug, zwei Stamm-Fahrzeuge in
 * eine Einheit. Belegt wird es auf der Seite und im Seitenblick der Kräfteübersicht (LLH-2241): die
 * Personen stehen als Besatzung beim Fahrzeug, die Fahrzeuge bei der Einheit.
 * Gewartet wird auf Inhaltsanker, nie auf `networkidle` (LFH-385).
 */

const LAUF = Date.now();

async function post(page: Page, pfad: string, data: unknown): Promise<number> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return ((await antwort.json()) as { id: number }).id;
}

async function einsatzMitEinheit(page: Page, einheit: string) {
  const einsatzId = await post(page, '/api/incidents', {
    bezeichnung: `E2E Sammel-Disposition ${LAUF}`,
  });
  const einheitId = await post(page, `/api/incidents/${einsatzId}/units`, { name: einheit });
  return { einsatzId, einheitId };
}

/**
 * Wählt im Feld `feld` des Dialogs die Option `wert`, mit `suche` vorher eingetippt. Eine
 * Mehrfachauswahl bleibt nach der Wahl offen und deckte das nächste Feld zu: ein Klick auf den
 * Dialogtitel schließt sie, wie es auch ein Mensch täte.
 */
async function waehle(dialog: Locator, feld: string, wert: string, suche?: string) {
  const eingabe = dialog.getByRole('combobox', { name: feld });
  await eingabe.click();
  if (suche) await eingabe.fill(suche);
  await waehleStehend(dialog.page(), wert);
  await dialog.locator('.ant-modal-title').click();
  await expect(offeneAuswahl(dialog.page())).toHaveCount(0);
}

test('Personal disponieren: drei Personen in einem Absenden in Einheit und auf Fahrzeug', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page);
  const { einsatzId, einheitId } = await einsatzMitEinheit(page, 'Rettungsstaffel');
  const basis = `/api/incidents/${einsatzId}`;
  const efId = await post(page, `${basis}/vehicles`, {
    adhoc: { funkrufname: `Sammel ${LAUF} 83-1`, fahrzeugtyp: 'RTW' },
  });
  const zuordnung = await page.request.put(`${basis}/units/${einheitId}/vehicles/${efId}`);
  expect(zuordnung.ok(), await zuordnung.text()).toBe(true);
  const namen = ['Anna', 'Bernd', 'Carla'].map((v) => `Sammel ${LAUF} ${v}`);
  for (const [i, name] of namen.entries()) {
    await post(page, '/api/personnel', { name, personalnummer: `S${LAUF}-${i}` });
  }

  await page.goto(`/einsaetze/${einsatzId}/personal`);
  await expect(page.getByText('Noch kein Personal disponiert')).toBeVisible();
  await page.getByRole('button', { name: 'Personal disponieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Personal disponieren' });
  for (const [i, name] of namen.entries()) {
    await waehle(dialog, 'Personen', `${name} (S${LAUF}-${i})`, name);
  }
  await waehle(dialog, 'In Einheit', 'Rettungsstaffel');
  await waehle(dialog, 'Auf Fahrzeug', `Sammel ${LAUF} 83-1 (RTW)`);
  await dialog.getByRole('button', { name: 'Disponieren' }).click();

  await expect(
    page.locator('.ant-message-notice').filter({ hasText: '3 Kräfte disponiert' }),
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  const region = page.getByRole('region', { name: 'Personen im Einsatz', exact: true });
  for (const name of namen) await expect(region.getByText(name)).toBeVisible();

  // Im Seitenblick der Einheit sitzen alle drei auf dem Fahrzeug, keiner „Ohne Fahrzeug“.
  const eps = (await (await page.request.get(`${basis}/personnel`)).json()) as {
    id: number;
    name: string;
  }[];
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  const blick = await oeffneSeitenblick(page, `eh-${einheitId}`);
  const fahrzeuge = blick.getByRole('region', { name: 'Fahrzeuge · 1' });
  await expect(fahrzeuge.locator(`[data-key="ef-${efId}"]`)).toBeVisible();
  for (const ep of eps.filter((e) => namen.includes(e.name))) {
    await expect(fahrzeuge.locator(`[data-key="ep-${ep.id}"]`)).toBeVisible();
  }
  expect(eps.filter((e) => namen.includes(e.name))).toHaveLength(3);
  await expect(blick.getByRole('region', { name: /^Ohne Fahrzeug/ })).toHaveCount(0);
});

test('Fahrzeuge disponieren: zwei Fahrzeuge in einem Absenden in eine Einheit', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page);
  const { einsatzId, einheitId } = await einsatzMitEinheit(page, 'Sanitätszug');
  const funkrufnamen = ['83-1', '83-2'].map((n) => `Sammel ${LAUF} ${n}`);
  for (const funkrufname of funkrufnamen) {
    await post(page, '/api/vehicles', { funkrufname, fahrzeugtyp: 'KTW' });
  }

  await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
  await page.getByRole('button', { name: 'Fahrzeuge disponieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fahrzeuge disponieren' });
  for (const funkrufname of funkrufnamen) {
    await waehle(dialog, 'Fahrzeuge', `${funkrufname} (KTW)`, funkrufname);
  }
  await waehle(dialog, 'In Einheit', 'Sanitätszug');
  await dialog.getByRole('button', { name: 'Disponieren' }).click();

  await expect(
    page.locator('.ant-message-notice').filter({ hasText: '2 Fahrzeuge disponiert' }),
  ).toBeVisible();
  const region = page.getByRole('region', { name: 'Fahrzeuge im Einsatz', exact: true });
  for (const funkrufname of funkrufnamen) await expect(region.getByText(funkrufname)).toBeVisible();

  const efs = (await (await page.request.get(`/api/incidents/${einsatzId}/vehicles`)).json()) as {
    id: number;
    einheit_id: number | null;
  }[];
  expect(efs).toHaveLength(2);
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
  const blick = await oeffneSeitenblick(page, `eh-${einheitId}`);
  const fahrzeuge = blick.getByRole('region', { name: 'Fahrzeuge · 2' });
  for (const ef of efs) {
    expect(ef.einheit_id).toBe(einheitId);
    await expect(fahrzeuge.locator(`[data-key="ef-${ef.id}"]`)).toBeVisible();
  }
});

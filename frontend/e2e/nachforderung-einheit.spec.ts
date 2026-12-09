import { expect, test, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { zeigeReiter } from './einheit-fixture';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Eine Nachforderung beim Eintreffen als Einheit übernehmen und in den Bereitstellungsraum ihres
 * Ziels buchen (LLH-1383, seit LLH-2296 in einem Schritt), Durchstich im Browser: „2× RTW“ mit Ziel
 * BR Nord und Zusage „83-1“, „83-2“ per API bis „Unterwegs“ → „Eintreffen melden“ (Dialog
 * „Eintreffen“: „Einheiten“, Rufnamen, Typ und Verbleib vorbelegt) → „Eintreffen melden“. Danach
 * stehen beide Einheiten im Einsatz und im Raum, die Karte nennt sie mit Sprung, das Detail der
 * Einheit verweist zurück auf die hervorgehobene Karte.
 * Gewartet wird auf Inhaltsanker, nie auf `networkidle` (LFH-385).
 */

async function post<T = { id: number }>(page: Page, pfad: string, data: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return (await antwort.json()) as T;
}

async function get<T>(page: Page, pfad: string): Promise<T> {
  const antwort = await page.request.get(pfad);
  expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as T;
}

interface EinheitDraht {
  id: number;
  name: string;
  typ_label?: string | null;
  aktueller_br_id?: number | null;
  nachforderung_id?: number | null;
}

async function seed(page: Page) {
  const { id } = await post(page, '/api/incidents', {
    bezeichnung: `E2E Nachforderung Einheit ${Date.now()}`,
  });
  const einsatzId = String(id);
  const basis = `/api/incidents/${einsatzId}`;
  // Der Typ „RTW“ steht im Katalog (Vorbelegung des Typs aus der Art, D4).
  const typen = await get<{ label: string }[]>(page, '/api/unit-types');
  if (!typen.some((t) => t.label === 'RTW')) {
    await post(page, '/api/unit-types', { label: 'RTW', sortier: 90 });
  }
  const br = await post(page, `${basis}/staging-areas`, { bezeichnung: 'Nord' });
  await post(page, `${basis}/staging-areas/${br.id}/status`, { status: 'aktiv' });
  const nf = await post(page, `${basis}/resource-requests`, {
    art: 'RTW',
    anzahl: 2,
    adressat_kategorie: 'leitstelle',
    ziel_br_id: br.id,
  });
  await post(page, `${basis}/resource-requests/${nf.id}/commitment`, {
    rufnamen: ['83-1', '83-2'],
  });
  await post(page, `${basis}/resource-requests/${nf.id}/status`, { status: 'unterwegs' });
  return { einsatzId, nfId: nf.id, brId: br.id };
}

test.beforeEach(async ({ page }) => {
  await anmeldenAlsAdmin(page);
});

test('Eintreffen melden und als Einheit übernehmen mit Ziel BR Nord (LLH-1383, LLH-2296)', async ({
  page,
}) => {
  const { einsatzId, nfId, brId } = await seed(page);
  await page.goto(`/einsaetze/${einsatzId}/nachforderungen`);
  const unterwegs = page.locator('[data-lfh="board-spalte"][data-stufe="unterwegs"]');
  await unterwegs
    .locator(`[data-nachforderung-id="${nfId}"]`)
    .getByRole('button', { name: 'Eintreffen melden' })
    .click();
  const dialog = await dialogSteht(page, 'Eintreffen: 2× RTW');
  // Vorbelegt: „Einheiten“, die Rufnamen der Zusage, der Typ aus der Art, das Ziel als Verbleib.
  await expect(dialog.getByRole('radio', { name: 'Einheiten' })).toBeChecked();
  await expect(dialog).toContainText('83-1');
  await expect(dialog).toContainText('83-2');
  await expect(dialog.getByText('RTW', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Nord', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Eintreffen melden' }).click();
  await expect(dialog).toHaveCount(0);

  const eingetroffen = page.locator('[data-lfh="board-spalte"][data-stufe="eingetroffen"]');
  const karte = eingetroffen.locator(`[data-nachforderung-id="${nfId}"]`);

  await expect(karte).toContainText('Als Einheit übernommen: 83-1 ›, 83-2 ›');
  await expect(karte.getByRole('button', { name: 'Als Material übernehmen' })).toHaveCount(0);

  // Im Einsatz und im Raum, beide mit Herkunft.
  const einheiten = await get<EinheitDraht[]>(page, `/api/incidents/${einsatzId}/units`);
  const neu = einheiten.filter((e) => e.nachforderung_id === nfId);
  expect(neu.map((e) => e.name).sort()).toEqual(['83-1', '83-2']);
  for (const e of neu) {
    expect(e.aktueller_br_id).toBe(brId);
    expect(e.typ_label).toBe('RTW');
  }

  // Über den Sprung ins Detail der Einheit und von dort zurück auf die hervorgehobene Karte.
  // Die Herkunft steht in den Kopfdaten, im Reiter „Angaben“ des Arbeitsplatzes (LLH-2542).
  await karte.getByRole('link', { name: '83-1' }).click();
  await zeigeReiter(page, 'Angaben');
  const herkunft = page.getByRole('link', { name: `aus Nachforderung #${nfId}` });
  await expect(herkunft).toBeVisible();
  await herkunft.click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/nachforderungen$`));
  await expect(eingetroffen.locator(`[data-nachforderung-id="${nfId}"]`)).toHaveAttribute(
    'data-hervorgehoben',
    'true',
  );
});

import { expect, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht, eingeblendet } from './dialog-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Material am Ort (LLH-1225 Teil II), Durchstich im Browser: derselbe Baustein an UHS, Einheit,
 * Fahrzeug und Bereitstellungsraum, ein Schreibweg. Ein Posten der Einheit wird im UHS-Reiter
 * zugeordnet (die Einheit-Ansicht zeigt ihn nicht mehr, das ETB nennt alt und neu), Decken an der
 * UHS ausgegeben, ein Stromerzeuger auf ein Fahrzeug geladen (Block „Beladung“ und Meldebild),
 * Material im geplanten Bereitstellungsraum zugeordnet und gelöst, 20 von 50 Decken der Einheit
 * als Teilmenge an die UHS geholt (t1hvaqzu). Nach dem Lösen rückt nichts unter den Zeiger
 * (LLH-1254): ein zweiter Klick auf dieselbe Stelle löst keinen anderen Posten. Gewartet wird auf
 * Inhaltsanker, nie auf `networkidle` (LFH-385).
 */

async function post<T = { id: number }>(page: Page, pfad: string, data: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return (await antwort.json()) as T;
}

async function etbInhalte(page: Page, einsatzId: number): Promise<string[]> {
  const etb = await page.request.get(`/api/incidents/${einsatzId}/etb`);
  return ((await etb.json()) as { inhalt: string }[]).map((x) => x.inhalt);
}

async function seed(page: Page) {
  const { id: einsatzId } = await post(page, '/api/incidents', {
    bezeichnung: `E2E Material am Ort ${Date.now()}`,
  });
  const basis = `/api/incidents/${einsatzId}`;
  const einheit = await post(page, `${basis}/units`, { name: 'Staffel A' });
  const fahrzeug = await post(page, `${basis}/vehicles`, { adhoc: { funkrufname: 'Florian 1' } });
  const zuordnung = await page.request.put(`${basis}/units/${einheit.id}/vehicles/${fahrzeug.id}`);
  expect(zuordnung.ok(), `Fahrzeug zuordnen: ${await zuordnung.text()}`).toBe(true);
  const uhs = await post(page, `${basis}/uhs`, {
    typ: 'behandlungsplatz',
    bezeichnung: 'Turnhalle',
  });
  const br = await post(page, `${basis}/staging-areas`, { bezeichnung: 'BR Nord' });
  await post(page, `${basis}/material`, {
    adhoc: { bezeichnung: 'Trage' },
    einheit_id: einheit.id,
  });
  await post(page, `${basis}/material`, { adhoc: { bezeichnung: 'Stromerzeuger' } });
  await post(page, `${basis}/material`, { adhoc: { bezeichnung: 'Lichtmast' } });
  await post(page, `${basis}/material`, {
    adhoc: { bezeichnung: 'Wolldecke' },
    menge: 20,
    art: 'verbrauchsgut',
    uhs_id: uhs.id,
  });
  return { einsatzId, einheitId: einheit.id, uhsId: uhs.id, brId: br.id };
}

const zeile = (page: Page, bezeichnung: string) =>
  page.locator('[data-lfh="material-am-ort-zeile"]').filter({ hasText: bezeichnung });

/**
 * Wählt im Auswahlfeld „Material zuordnen“ einen Posten. Geklickt wird der sichtbare Eintrag (sein
 * `title` ist das Etikett); antds `role="option"` liegt in einer unsichtbaren Zugänglichkeitsliste.
 * Vorher: kein Eintrag ist abgeschnitten — der Ort steht am Ende des Etiketts und unterscheidet
 * gleichnamige Posten (Prüfliste Teil II).
 */
async function zuordnen(bereich: Locator, page: Page, etikett: string) {
  await bereich.getByRole('combobox', { name: 'Material zuordnen' }).click();
  const eintraege = page.locator(
    '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option',
  );
  await expect(eintraege.first()).toBeVisible();
  const abgeschnitten = await eintraege
    .locator('.ant-select-item-option-content')
    .evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
    );
  expect(abgeschnitten, 'abgeschnittene Einträge').toEqual([]);
  await eintraege.and(page.getByTitle(etikett, { exact: true })).click();
}

test.beforeEach(async ({ page }) => {
  await anmeldenAlsAdmin(page);
});

test('UHS-Reiter: Posten der Einheit zuordnen und Decken ausgeben; Einheit und ETB folgen (LLH-1225)', async ({
  page,
}) => {
  const s = await seed(page);
  // Der Bereich „Material“ der UHS (LLH-1133): Vorgabe ist die Belegung.
  await page.goto(`/einsaetze/${s.einsatzId}/unfallhilfsstellen/${s.uhsId}?bereich=material`);
  await expect(zeile(page, 'Wolldecke')).toContainText('20');
  const main = page.locator('main');

  // Zuordnen von einem anderen Ort: das Etikett nennt ihn, ein PATCH hängt um.
  await zuordnen(main, page, 'Trage · 1 · Staffel A');
  await expect(page.getByText('Trage zugeordnet')).toBeVisible();
  await expect(zeile(page, 'Trage')).toBeVisible();

  // Ausgeben an der UHS: die Zeile nennt den Rest.
  await zeile(page, 'Wolldecke').getByRole('button', { name: 'Wolldecke ausgeben' }).click();
  const ausgeben = page.getByRole('dialog', { name: 'Wolldecke ausgeben' });
  // Erst nach der Zoom-Animation tippen: währenddessen kann der Klick ins Feld danebengehen.
  await eingeblendet(ausgeben);
  await ausgeben.getByRole('spinbutton', { name: 'Menge ausgeben' }).fill('5');
  await ausgeben.getByRole('button', { name: 'Ausgeben' }).click();
  await expect(ausgeben).toHaveCount(0);
  await expect(zeile(page, 'Wolldecke')).toContainText('15 von 20 übrig');

  await page.goto(`/einsaetze/${s.einsatzId}/einheiten/${s.einheitId}?reiter=material`);
  const paneel = page.getByRole('region', { name: 'Material' });
  await expect(paneel.getByText('Kein Material', { exact: true })).toBeVisible();
  await expect(zeile(page, 'Trage')).toHaveCount(0);
  await expect
    .poll(async () => (await etbInhalte(page, s.einsatzId)).join('\n'))
    .toMatch(/«Trage».*Einheit «Staffel A» → UHS «Turnhalle»/);
});

test('Fahrzeug: Stromerzeuger laden – Block „Beladung“ und Meldebild „Beladung · 1 Posten“ (LLH-1225)', async ({
  page,
}) => {
  const s = await seed(page);
  await page.goto(`/einsaetze/${s.einsatzId}/fahrzeuge`);
  await page.getByRole('button', { name: 'Details zu Florian 1' }).click();
  const block = page.locator('[data-lfh="beladung-block"]');
  await expect(block.getByText('Keine Beladung')).toBeVisible();
  await zuordnen(block, page, 'Stromerzeuger · 1');
  await expect(zeile(page, 'Stromerzeuger')).toBeVisible();
  await expect(block).toContainText('1 Posten');

  // Die Gruppe „Beladung“ steht im Meldeblatt, dem Kräftebaum auf Papier (LLH-2241); im DOM
  // steht es immer ganz aufgeklappt.
  await page.goto(`/einsaetze/${s.einsatzId}/kraefteuebersicht`);
  const blatt = page.locator('[data-lfh="meldeblatt-druck"] tr');
  const beladung = blatt.filter({ hasText: /^Beladung/ });
  await expect(beladung).toHaveCount(1);
  await expect(beladung).toContainText(/Beladung\s*· 1 Posten/);
  await expect(blatt.filter({ hasText: 'Stromerzeuger' })).toHaveCount(1);
});

test('Bereitstellungsraum: im geplanten Raum zuordnen und lösen (LLH-1225)', async ({ page }) => {
  const s = await seed(page);
  await page.goto(`/einsaetze/${s.einsatzId}/bereitstellungsraeume/${s.brId}`);
  const sektion = page.getByTestId('br-material');
  await expect(sektion.getByText('Kein Material', { exact: true })).toBeVisible();
  await zuordnen(sektion, page, 'Lichtmast · 1');
  await expect(zeile(page, 'Lichtmast')).toBeVisible();
  await zeile(page, 'Lichtmast').getByRole('button', { name: 'Lichtmast lösen' }).click();
  await expect(page.getByText('Lichtmast gelöst')).toBeVisible();
  // Die Zeile hält ihre Stelle als „Gelöst“ (LLH-1254), bis Zeiger und Fokus draußen sind.
  await expect(sektion.getByRole('button', { name: 'Lichtmast gelöst' })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(zeile(page, 'Lichtmast')).toHaveCount(0);
  await expect(sektion.getByText('Kein Material', { exact: true })).toBeVisible();
});

test('UHS: Teilmenge hierher – 20 von 50 Rettungsdecken, der Rest bleibt an der Einheit (t1hvaqzu)', async ({
  page,
}) => {
  const s = await seed(page);
  await post(page, `/api/incidents/${s.einsatzId}/material`, {
    adhoc: { bezeichnung: 'Rettungsdecke' },
    menge: 50,
    art: 'verbrauchsgut',
    einheit_id: s.einheitId,
  });
  await page.goto(`/einsaetze/${s.einsatzId}/unfallhilfsstellen/${s.uhsId}?bereich=material`);
  await expect(zeile(page, 'Wolldecke')).toContainText('20');
  // Ein aufteilbares Verbrauchsgut fragt die Menge, vorbelegt mit der ganzen.
  await zuordnen(page.locator('main'), page, 'Rettungsdecke · 50 · Staffel A');
  const dialog = await dialogSteht(page, 'Rettungsdecke hierher');
  const feld = dialog.getByRole('spinbutton', { name: 'Menge hierher' });
  await expect(feld).toHaveValue('50');
  await feld.fill('20');
  await expect(dialog.getByText('Danach hier 20, Staffel A 30')).toBeVisible();
  await dialog.getByRole('button', { name: 'Hierher' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(zeile(page, 'Rettungsdecke')).toContainText('20');

  await page.goto(`/einsaetze/${s.einsatzId}/einheiten/${s.einheitId}?reiter=material`);
  await expect(zeile(page, 'Rettungsdecke')).toContainText('30');
  await expect
    .poll(() => etbInhalte(page, s.einsatzId))
    .toContain(
      'Material «Rettungsdecke» aufgeteilt: 50 → 30 + 20, davon 20: Einheit «Staffel A» → UHS «Turnhalle»',
    );
});

test('Einheit: zwei Klicks auf dieselbe Stelle lösen nur einen Posten (LLH-1254)', async ({
  page,
}) => {
  const s = await seed(page);
  const basis = `/api/incidents/${s.einsatzId}`;
  await post(page, `${basis}/material`, {
    adhoc: { bezeichnung: 'Spineboard' },
    einheit_id: s.einheitId,
  });
  const patches: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/material/')) patches.push(r.url());
  });
  await page.goto(`/einsaetze/${s.einsatzId}/einheiten/${s.einheitId}?reiter=material`);
  const paneel = page.getByRole('region', { name: 'Material' });
  const zeilen = paneel.locator('[data-lfh="material-am-ort-zeile"]');
  await expect(zeilen).toHaveCount(2);
  // Gelöst wird die obere Zeile; ohne Halten rückte die untere mit ihrem Knopf an diese Stelle.
  const oben = (await zeilen.first().textContent())?.includes('Trage') ? 'Trage' : 'Spineboard';
  const unten = oben === 'Trage' ? 'Spineboard' : 'Trage';
  const knopf = zeile(page, oben).getByRole('button', { name: `${oben} aus Einheit lösen` });
  // `mouse.click` nimmt Koordinaten im Bild: der Knopf muss darin liegen.
  await knopf.scrollIntoViewIfNeeded();
  const box = await knopf.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;

  // Erst wenn die Einheit neu geladen ist, stünde ohne Halten der fremde Knopf unter dem Zeiger.
  const abgleich = page.waitForResponse(async (r) => {
    if (r.request().method() !== 'GET' || !/\/units$/.test(new URL(r.url()).pathname)) {
      return false;
    }
    const einheiten = (await r.json()) as {
      id: number;
      material_mitglieder: { bezeichnung: string }[];
    }[];
    const einheit = einheiten.find((e) => e.id === s.einheitId);
    return einheit != null && !einheit.material_mitglieder.some((m) => m.bezeichnung === oben);
  });
  await page.mouse.click(x, y);
  await expect(page.getByText(`${oben} gelöst`)).toBeVisible();
  await abgleich;
  await page.mouse.click(x, y);
  await page.mouse.dblclick(x, y);

  // An der Stelle steht die träge Marke, nicht der Lösen-Knopf des anderen Postens.
  const unterDemZeiger = await page.evaluate(
    ([px, py]) => document.elementFromPoint(px, py)?.closest('button')?.getAttribute('aria-label'),
    [x, y],
  );
  expect(unterDemZeiger).toBe(`${oben} gelöst`);
  await expect(
    zeile(page, unten).getByRole('button', { name: `${unten} aus Einheit lösen` }),
  ).toBeVisible();
  expect(patches).toHaveLength(1);
  const material = (await (await page.request.get(`${basis}/material`)).json()) as {
    bezeichnung: string;
    einheit_id: number | null;
  }[];
  expect(material.find((m) => m.bezeichnung === oben)?.einheit_id).toBeNull();
  expect(material.find((m) => m.bezeichnung === unten)?.einheit_id).toBe(s.einheitId);
});

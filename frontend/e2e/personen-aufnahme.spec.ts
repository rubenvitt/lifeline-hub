import { expect, test, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Der Aufnahmeweg für Personen: die Sichtungskategorie geht mit der Anlage mit.
 *
 *  1. ≤ 4 Interaktionen, kein Seitenwechsel — gemessen am Modal der Liste, belegt über
 *     dieselbe URL vor und nach dem Erfassen. Die Aufnahme-ROUTE ist die Anspring-Adresse für
 *     andere Module und damit selbst ein Seitenwechsel.
 *  2. Serie: nach „Speichern und nächste" ist die Maske leer, der Fokus steht im ersten Feld,
 *     der Zähler ist gestiegen, und es wurde kein Dialog neu geöffnet.
 *
 * Kein `networkidle` (SSE-Strom).
 */
const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

/**
 * Die Sichtungs-Gruppe über die Feld-Id, nicht über `getByRole('radiogroup')`: die Id kommt aus
 * `name="sichtung"` am `Form.Item` und bindet an den abgesendeten Namen statt an die Zahl der
 * Radiogruppen auf der Seite.
 */
function sichtung(page: Page) {
  return page.locator('#sichtung');
}

/** Eine Sichtungsfläche über ihren Namen „<Kürzel>, <Wort>“ treffen (`SichtungsWahl`, LLH-1083). */
function skFlaeche(page: Page, label: string) {
  return sichtung(page).getByRole('radio', { name: new RegExp(`^${label},`) });
}

test('AK 2: eine gesichtete Person in ≤ 4 Interaktionen und ohne Seitenwechsel', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Aufnahme ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await expect(page.getByRole('button', { name: 'Betroffene erfassen' })).toBeVisible();

  const vorher = page.url();
  let interaktionen = 0;

  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  interaktionen += 1;
  await expect(sichtung(page)).toBeVisible();

  await skFlaeche(page, 'SK II').click();
  interaktionen += 1;

  await page
    .getByRole('dialog', { name: 'Betroffene erfassen' })
    .getByRole('button', { name: 'Erfassen', exact: true })
    .click();
  interaktionen += 1;

  // Die Quittung trägt Registriernummer UND Kategorie — die Sichtung kam in derselben Anlage an.
  await expect(page.getByText(/Erfasst als R-\d{3} · SK II/)).toBeVisible();
  expect(interaktionen, 'AK 2: höchstens vier Interaktionen').toBeLessThanOrEqual(4);
  expect(page.url(), 'AK 2: kein Seitenwechsel').toBe(vorher);
});

test('AK 3: „Speichern und nächste" leert, fokussiert zurück und zählt hoch', async ({ page }) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Serie ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen`);
  await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
  await expect(sichtung(page)).toBeVisible();

  await skFlaeche(page, 'SK I').click();
  await page.getByRole('button', { name: 'Speichern und nächste' }).click();

  // OHNE einen Dialog neu zu öffnen: er steht noch.
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText(/Erfasst: 1/)).toBeVisible();

  // Geleert — die zuvor gewählte Kategorie darf NICHT auf die nächste Person übergehen.
  const gewaehlt = sichtung(page).getByRole('radio', { checked: true });
  await expect(gewaehlt, 'die Sichtung wird je Person neu erhoben').toHaveCount(0);

  // Fokus zurück im ersten Feld, der GRUPPE der Sichtung, nicht auf „SK I“ (eon26eat D8: der
  // Ring auf SK I las sich wie eine Vorauswahl).
  await expect(sichtung(page)).toBeFocused();

  await skFlaeche(page, 'SK III').click();
  await page.getByRole('button', { name: 'Speichern und nächste' }).click();
  await expect(page.getByText(/Erfasst: 2/), 'der Zähler steigt').toBeVisible();
});

test('die Aufnahme-Route zeigt dieselbe Maske und erfasst in Serie', async ({ page }) => {
  // Die Anspring-Adresse für andere Module: existiert und trägt. Die Interaktionszahl misst
  // der Fall oben am Modal.
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Aufnahmeroute ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen/aufnahme`);

  await expect(page.getByRole('heading', { name: /Aufnahme/ })).toBeVisible();
  await skFlaeche(page, 'SK I').click();
  await page.getByRole('button', { name: 'Speichern und nächste' }).click();

  await expect(page.getByText(/Erfasst als R-\d{3} · SK I/)).toBeVisible();
  // Der Ort bleibt — das ist der Unterschied zum Primär-Knopf, der in die Liste zurückgeht.
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/personen/aufnahme`));
});

test('LFH-1142: nach „Speichern und nächste" sind beide Knöpfe sofort wieder bedienbar', async ({
  page,
}) => {
  // Die Quittung allein belegt nicht, dass die nächste Person erfasst werden kann: sie steht schon,
  // während die Knöpfe noch laden könnten. Belegt wird es, indem beide Knöpfe danach wirken —
  // antd verschluckt den Klick auf einen ladenden Knopf, die nächste Quittung bliebe dann aus.
  //
  // Der Name gehört dazu: antds Lade-Symbol trägt `aria-label="loading"`, und blieb sein
  // Ausblenden hängen, hieß der Knopf minutenlang „loading Erfassen“, obwohl er wieder bediente.
  // Das trat erst nach einigen Speicherungen auf, deshalb läuft die Serie mehrmals. Die Grenze
  // von 5 s liegt weit über dem Ausblenden (0,15 s) und weit unter dem Hängen (30 s bis 3 min).
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Aufnahme bedienbar ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen/aufnahme`);
  const serie = page.locator('main form button', { hasText: 'Speichern und nächste' });
  const erfassen = page.locator('main form button[type="submit"]');

  for (let n = 1; n <= 12; n += 1) {
    await skFlaeche(page, 'SK I').click();
    await serie.click();
    await expect(page.getByText(new RegExp(`Erfasst: ${n}$`))).toBeVisible();
    for (const [knopf, name] of [
      [serie, 'Speichern und nächste'],
      [erfassen, 'Erfassen'],
    ] as const) {
      await expect(knopf, `${name} lädt nach Person ${n} nicht mehr`).not.toHaveClass(
        /ant-btn-loading/,
      );
      await expect(knopf, `${name} heißt nach Person ${n} wieder so`).toHaveAccessibleName(name, {
        timeout: 5_000,
      });
    }
  }

  await skFlaeche(page, 'SK III').click();
  await erfassen.click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/personen$`));
});

test('S7: die Erfassungszeile erfasst per Kürzel in Serie, ohne Dialog', async ({ page }) => {
  // Die Kurzeingabe: EINE Eingabe, Enter erfasst, das Feld ist danach leer und fokussiert, die
  // Quittung steht an der Zeile und kommt aus der ANTWORT.
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Zeile ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen`);

  const feld = page.getByRole('textbox', { name: 'Kurzeingabe Person' });
  await feld.fill('Kowalski, Anna w 34 sk3');
  // Erkannt wird die Sichtung als BBK-`SichtungsTag`, nicht als Designfarbe.
  await expect(page.locator('[data-lfh="erkannt"] [data-sichtung="sk3"]')).toHaveText('SK III');
  await feld.press('Enter');

  await expect(feld).toHaveValue('');
  await expect(feld).toBeFocused();
  const zuletzt = page.locator('[data-lfh="zuletzt"]');
  await expect(zuletzt).toHaveText(/R-001 Kowalski, Anna · SK III$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Serie: sofort die nächste, ohne Namen.
  await feld.fill('unbekannt m ~50 skt');
  await feld.press('Enter');
  await expect(zuletzt).toHaveText(/R-002 · tot$/);
  await expect(page.locator('tr.ant-table-row')).toHaveCount(2);
});

test('S7b: „>verm“ in der Erfassungszeile meldet eine Person vermisst (LLH-2302)', async ({
  page,
}) => {
  // Derselbe Anlege-POST wie „Vermisst melden“: Status `vermisst`, die Person steht unter dem
  // Statusfilter „Vermisst“. Den Alarm belegt das Backend (`melde_vermisst` am POST).
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Zeile vermisst ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/personen`);

  const feld = page.getByRole('textbox', { name: 'Kurzeingabe Person' });
  await feld.fill('Kowalski, Anna w 34 sk3 >verm');
  const erkannt = page.locator('[data-lfh="erkannt"]');
  await expect(erkannt).toContainText('→ vermisst');
  await feld.press('Enter');
  // Eine Sichtung geht nicht mit vermisst: nichts angelegt, der Text bleibt.
  await expect(page.getByRole('alert')).toContainText('„sk3“ geht nicht mit vermisst');
  await expect(feld).toHaveValue('Kowalski, Anna w 34 sk3 >verm');

  await feld.fill('Kowalski, Anna w 34 >verm');
  await feld.press('Enter');
  await expect(feld).toHaveValue('');
  await expect(page.locator('[data-lfh="zuletzt"]')).toHaveText(/R-001 Kowalski, Anna · vermisst$/);

  await page.getByRole('tab', { name: 'Vermisst', exact: true }).click();
  await expect(page.locator('tr.ant-table-row')).toHaveCount(1);
  await expect(page.locator('tr.ant-table-row')).toContainText('Kowalski');
});

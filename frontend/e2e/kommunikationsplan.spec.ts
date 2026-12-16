import { expect, test, type Page } from '@playwright/test';
import { waehleIn, waehleStehend } from './auswahl-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { waehleDruckweg } from './druckweg-kern';
import { waehleImMenue } from './menue-kern';

/**
 * Kommunikationsplan S6 (LFH-848) als Organigramm (LLH-2601): die Nachweise, die NUR im Browser
 * gehen. jsdom rechnet kein Layout, wertet `@media print` und Container-Abfragen nicht aus.
 *
 * - FÜKW (1366 × 768, Panel offen): kein Überhang, „+ Leitstelle“ im ersten Bild, jede Lücke genau
 *   einmal als Marke und der Kopf zählt dieselbe Zahl (LLH-2603).
 * - TABLET (1024 px): die Abschnitte brechen in Spalten um, keine ragt heraus.
 * - 390 px: Kästen untereinander, Abschnitte klappen auf, kein Querlauf.
 * - ANLEGEN über „+ Leitstelle“ und „+ Verbindung“, LIVE in einer zweiten Seite ohne Neuladen;
 *   die Lücke schließt sich.
 * - DRUCKPFAD bei A4-Breite (680 px): keine Knöpfe, nichts ragt heraus.
 * - KATALOG „Externe Stellen“ (LLH-1165): die Wahl im echten AutoComplete übernimmt Bezeichnung
 *   und Rufnummer; die Rufnummer steht danach als Verbindung im Kasten der externen Stellen.
 *
 * Mutationsprobe (Prüfliste): `minmax(min(100%, 250px), 1fr)` der Reihe auf feste 400px → Tablet
 * rot; `data-luecke` an einer zweiten Stelle derselben Lücke → Zählprobe rot.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const FUEKW = { width: 1366, height: 768 };
const HANDSCHIRM = { width: 390, height: 844 };
const TABLET = { width: 1024, height: 768 };
const A4_DRUCKBREITE = 680;
const SUBPIXEL = 0.5;

/** Absichtlich lange, aber reale Werte. */
const FHP = 'Lagekartenführer';
const BEHOERDE = 'Polizeiinspektion Musterstadt-Nordwest, Führungsgruppe';
const NUMMER = '+49 421 361-12345';
const HINWEIS = 'Lagedienst rund um die Uhr, außerhalb Bürozeit über Zentrale';
const ABSCHNITT = 'Deichverteidigung Nordwest II';

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, 'admin', PW, optionen);
}

async function einsatzAnlegen(page: Page, name: string): Promise<string> {
  const antwort = await page.request.post('/api/incidents', { data: { bezeichnung: name } });
  expect(antwort.ok(), `Einsatz: ${await antwort.text()}`).toBeTruthy();
  return String(((await antwort.json()) as { id: number }).id);
}

interface Stelle {
  id: number;
  bezeichnung?: string | null;
  funktion?: string | null;
}

/** FHP mit langer Bezeichnung, eine Behörde mit zwei Verbindungen, ein Abschnitt mit Nummer —
 *  aber KEINE Leitstelle: die Lücke hat einen Treffer. */
async function seede(page: Page, einsatzId: string) {
  const basis = `/api/incidents/${einsatzId}`;
  const stelle = async (data: unknown): Promise<Stelle[]> => {
    const a = await page.request.post(`${basis}/staff/comms-plan/positions`, { data });
    expect(a.status(), `Stelle: ${await a.text()}`).toBe(201);
    return (await a.json()) as Stelle[];
  };
  await stelle({ stellenart: 'funktion', funktion: 's2' });
  await stelle({ stellenart: 'funktion', funktion: 'fuehrungshilfspersonal', bezeichnung: FHP });
  const plan = await stelle({ stellenart: 'behoerde', bezeichnung: BEHOERDE });
  const behoerde = plan.find((s) => s.bezeichnung === BEHOERDE)!;
  for (const data of [
    { mittel: 'festnetz', wert: NUMMER, hinweis: HINWEIS },
    { mittel: 'fax', wert: '+49 421 361-12399' },
  ]) {
    const a = await page.request.post(
      `${basis}/staff/comms-plan/positions/${behoerde.id}/connections`,
      { data },
    );
    expect(a.status(), `Verbindung: ${await a.text()}`).toBe(201);
  }
  const ab = await page.request.post(`${basis}/sectors`, {
    data: { name: ABSCHNITT, verbindungen: [{ mittel: 'festnetz', wert: '0421 500' }] },
  });
  expect(ab.ok(), `Abschnitt: ${await ab.text()}`).toBeTruthy();
}

const plan = (page: Page) => page.locator('[data-lfh="organigramm"]');

async function oeffne(page: Page, einsatzId: string) {
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen`);
  // Datenanker: die Nummer steht erst, wenn der gepflegte Plan geladen ist. Mit Schreibrecht
  // öffnet sie die Eingabe am Ort (Knopf), ohne ist sie ein `tel:`-Verweis.
  await expect(plan(page).getByText(NUMMER, { exact: true })).toBeVisible();
  await expect(plan(page).getByText(ABSCHNITT)).toBeVisible();
}

async function querlauf(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

test('Fükw mit offenem Panel: kein Überhang, Leitstelle im ersten Bild, Kopf zählt die Marken', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan ${Date.now()}`);
  await seede(page, einsatzId);
  await oeffne(page, einsatzId);
  await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();
  await expect(plan(page)).toHaveAttribute('data-form', 'breit');

  const ueberhang = await plan(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(ueberhang, `Organigramm ohne Überhang (${ueberhang}px)`).toBeLessThanOrEqual(SUBPIXEL);
  expect(await querlauf(page), 'Seite ohne waagerechten Bildlauf').toBeLessThanOrEqual(SUBPIXEL);

  const leitstelle = plan(page).locator('[data-luecke="fs:leitstelle"]');
  await expect(leitstelle).toHaveText('+ Leitstelle');
  await expect(leitstelle).toBeInViewport();

  const schluessel = await plan(page)
    .locator('[data-luecke]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-luecke')));
  expect(new Set(schluessel).size, 'jede Lücke genau einmal').toBe(schluessel.length);
  await expect(page.locator('[data-lfh="plankopf-luecken"]')).toHaveAttribute(
    'data-anzahl',
    String(schluessel.length),
  );
});

test('Tablet: die Abschnitte brechen in Spalten um, keine ragt heraus', async ({ page }) => {
  await page.setViewportSize(TABLET);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan Tablet ${Date.now()}`);
  await seede(page, einsatzId);
  for (const name of ['Abschnitt Ost', 'Abschnitt Süd', 'Abschnitt West']) {
    const a = await page.request.post(`/api/incidents/${einsatzId}/sectors`, { data: { name } });
    expect(a.ok(), `Abschnitt: ${await a.text()}`).toBeTruthy();
  }
  await oeffne(page, einsatzId);
  await expect(
    plan(page).locator('[data-lfh="org-reihe"] > [data-lfh="org-abschnitt"]'),
  ).toHaveCount(4);
  const lage = await plan(page).evaluate((org) => {
    const rechts = org.getBoundingClientRect().right;
    const spalten = Array.from(
      org.querySelectorAll('[data-lfh="org-reihe"] > [data-lfh="org-abschnitt"]'),
    ).map((s) => s.getBoundingClientRect());
    return {
      reihen: new Set(spalten.map((r) => Math.round(r.top))).size,
      ueber: Math.max(...spalten.map((r) => r.right - rechts)),
    };
  });
  expect(lage.reihen, 'vier Abschnitte brechen in mehr als eine Reihe um').toBeGreaterThan(1);
  expect(lage.ueber, 'keine Spalte ragt rechts heraus').toBeLessThanOrEqual(SUBPIXEL);
  expect(await querlauf(page), 'Seite ohne waagerechten Bildlauf').toBeLessThanOrEqual(SUBPIXEL);
});

test('390 px: Kästen untereinander, Abschnitte klappen auf, kein Querlauf', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan schmal ${Date.now()}`);
  await seede(page, einsatzId);
  await page.setViewportSize(HANDSCHIRM);
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen`);
  await expect(plan(page)).toHaveAttribute('data-form', 'handy');
  // Der Knopf der Klappzeile; „+ Einheit“ im geöffneten Kasten nennt den Abschnitt ebenfalls.
  const zeile = plan(page).locator('button[aria-expanded]', { hasText: ABSCHNITT });
  await expect(zeile).toHaveAttribute('aria-expanded', 'false');
  await expect(plan(page).getByText('0421 500')).toHaveCount(0);
  await zeile.click();
  await expect(zeile).toHaveAttribute('aria-expanded', 'true');
  await expect(plan(page).getByText('0421 500')).toBeVisible();
  expect(await querlauf(page), 'Seite ohne waagerechten Bildlauf bei 390 px').toBeLessThanOrEqual(
    SUBPIXEL,
  );
});

test('Leitstelle und Verbindung anlegen: die zweite Seite folgt live, die Lücke schließt sich', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan live ${Date.now()}`);
  await seede(page, einsatzId);
  await oeffne(page, einsatzId);
  const zweite = await context.newPage();
  await zweite.setViewportSize(FUEKW);
  await oeffne(zweite, einsatzId);
  await expect(plan(zweite).locator('[data-luecke="fs:leitstelle"]')).toBeVisible();

  await plan(page).locator('[data-luecke="fs:leitstelle"]').click();
  const maske = page.getByRole('dialog', { name: 'Stelle hinzufügen' });
  // Die Art ist vorbelegt (das Auswahlfeld zeigt sie neben dem leeren Suchfeld).
  await expect(maske).toContainText('Leitstelle');
  await maske.getByLabel('Bezeichnung').fill('ILS Nordwest');
  await maske.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(maske).toBeHidden();

  // Die Lücke wandert an die neue Leitstelle; ihr „+ Verbindung“ öffnet die Eingabe am Ort.
  await expect(plan(page).locator('[data-luecke="fs:leitstelle"]')).toHaveCount(0);
  await plan(page)
    .locator('[data-lfh="org-extern"] [data-luecke$=":leitstelle"]')
    .filter({ hasText: '+ Verbindung' })
    .click();
  const eingabe = page.getByRole('form', { name: 'Kommunikation ILS Nordwest' });
  const festnetz = eingabe.getByLabel('Festnetz');
  await expect(festnetz).toBeFocused();
  await festnetz.fill('0421 112 0');
  await eingabe.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(eingabe).toBeHidden();

  // Ohne Neuladen: das Ereignis des Fernmeldewesens zieht den Plan der zweiten Seite nach.
  await expect(plan(zweite).getByText('0421 112 0', { exact: true })).toBeVisible();
  await expect(plan(zweite).locator('[data-luecke$=":leitstelle"]')).toHaveCount(0);
  await expect(plan(page).locator('[data-luecke$=":leitstelle"]')).toHaveCount(0);
});

test('Druckpfad bei A4-Breite: ohne Knöpfe, nichts ragt heraus', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan Druck ${Date.now()}`);
  await seede(page, einsatzId);
  // Geöffnet am Fükw: bei 680 px stünde am Schirm die Handyform; der Druck zeigt immer die breite.
  await page.setViewportSize(FUEKW);
  await oeffne(page, einsatzId);
  await expect(plan(page).getByRole('button').first()).toBeVisible();
  await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });

  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Kommunikationsplan' });
  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('[data-lfh="druckkopf"]')).toContainText('Kommunikationsplan');
  await expect(plan(page)).toHaveAttribute('data-form', 'breit');
  await expect(plan(page).getByText('+ Mobil')).toHaveCount(0);
  const lage = await page.evaluate(() => {
    const wurzel = document.querySelector('.kommunikationsplan-print-root')!;
    const rechts = wurzel.getBoundingClientRect().right;
    const org = document.querySelector('[data-lfh="organigramm"]')!;
    const knoepfe = Array.from(wurzel.querySelectorAll('button'))
      .filter((b) => (b as HTMLElement).offsetParent !== null)
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
    const ueber = Math.max(
      ...Array.from(org.querySelectorAll('section, [data-lfh="org-abschnitt"]')).map(
        (k) => k.getBoundingClientRect().right - rechts,
      ),
    );
    return { knoepfe, ueber, ueberhang: org.scrollWidth - org.clientWidth };
  });
  expect(lage.knoepfe, 'keine sichtbaren Knöpfe im Druck').toEqual([]);
  expect(lage.ueberhang, `nichts im Bildlauf verborgen (${lage.ueberhang}px)`).toBeLessThanOrEqual(
    1,
  );
  expect(lage.ueber, 'kein Kasten ragt über die Druckwurzel').toBeLessThanOrEqual(SUBPIXEL);
  await page.emulateMedia({ media: null });
});

// Der Katalog gilt für die ganze Organisation und damit für jede Spec dieses Laufs: eigener Name,
// nie „zuständig“ (die Nachforderung belegt sonst vor), am Ende deaktiviert.
test('Katalog: Bezeichnung und Rufnummer einer Polizeidienststelle übernehmen', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const marke = Date.now();
  const name = `PI Katalogprobe ${marke}`;
  const rufnummer = `0421 110 ${marke % 1000}`;
  const angelegt = await page.request.post('/api/external-agencies', {
    data: { bezeichnung: name, art: 'polizei', rufnummer },
  });
  expect(angelegt.status(), `Katalog: ${await angelegt.text()}`).toBe(201);
  const katalogId = ((await angelegt.json()) as { id: number }).id;
  try {
    const einsatzId = await einsatzAnlegen(page, `E2E Kommunikationsplan Katalog ${marke}`);
    await seede(page, einsatzId);
    await oeffne(page, einsatzId);

    await waehleImMenue(
      page,
      page.getByRole('button', { name: 'Stelle hinzufügen' }),
      'Externe Stelle',
    );
    const maske = page.getByRole('dialog', { name: 'Stelle hinzufügen' });
    await waehleIn(maske.getByLabel('Art'), 'Behörde');
    await maske.getByLabel('Bezeichnung').fill('Katalogprobe');
    await waehleStehend(page, name);
    await expect(maske.getByLabel('Bezeichnung')).toHaveValue(name);
    await expect(maske.getByLabel('Rufnummer')).toHaveValue(rufnummer);
    await maske.getByRole('button', { name: 'Anlegen', exact: true }).click();
    await expect(maske).toBeHidden();

    const stelle = plan(page)
      .locator('[data-lfh="org-extern"] [data-lfh="org-stelle"]')
      .filter({ hasText: name });
    await expect(stelle).toContainText('Behörde');
    await expect(stelle.getByText(rufnummer, { exact: true })).toBeVisible();
  } finally {
    const weg = await page.request.patch(`/api/external-agencies/${katalogId}`, {
      data: { aktiv: false },
    });
    expect(weg.ok(), `Katalog deaktivieren: ${await weg.text()}`).toBeTruthy();
  }
});

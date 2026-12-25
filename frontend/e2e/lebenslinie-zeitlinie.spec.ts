import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

// Die flache Zeitlinie am Schirm: wo sie steht, wie viel Platz sie nimmt, was sie verdeckt. Was auf
// ihr steht, prüft Vitest (`src/lebenslinie/rahmen/zeitlinieKern.test.ts`, `Zeitlinie.test.tsx`).
//
// Mutationsproben, je einmal rot gesehen:
//  • `minHoehe` immer 500 → „niedriges Fenster“
//  • `ref={unten}` nur ohne Rechner → „ein Fuß der Seite“ und „ein Feld am Ende“ bei 1440
//  • `abstand: 8` mit Hand → „Ziele“ bei 1280
//  • Wort ohne `z-index` → „ein Druck auf ein Wort“

interface Fall {
  name: string;
  width: number;
  height: number;
  dichte: string;
}

const RECHNER: Fall = { name: 'Rechner, Maus', width: 1440, height: 900, dichte: 'kompakt' };
const TABLET: Fall = { name: 'Tablet, Hand', width: 1280, height: 720, dichte: 'komfortabel' };
const HANDY: Fall = { name: 'Handy, Hand', width: 390, height: 844, dichte: 'komfortabel' };
const MIT_LINIE = [RECHNER, TABLET, HANDY];
const ZIEL: Record<string, number> = { kompakt: 36, komfortabel: 48 };

let einsatzId: string;
let konto: { benutzername: string; passwort: string };

const wireAb = (minuten: number) =>
  new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

const create = async (page: Page, pfad: string, data: object) => {
  const r = await page.request.post(pfad, { data });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as { id: number };
};

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  einsatzId = String(
    (
      await create(page, '/api/incidents', {
        bezeichnung: 'Übung Zeitlinie Landkreis Musterstadt',
        einsatzart: 'uebung',
      })
    ).id,
  );
  // Zwei Minuten auseinander: eine Sammelmarke. Der dritte kommt erst mit Hand dazu, der vierte nie.
  for (const minuten of [150, 152, 165, 260])
    await create(page, `/api/incidents/${einsatzId}/tasks`, {
      auftrag_text: `Erika Mustermann abholen ${minuten}`,
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'EA Nord' }],
      frist_at: wireAb(minuten),
    });
  const termin = await page.request.put(`/api/incidents/${einsatzId}/briefing/schedule`, {
    data: { naechste_at: wireAb(60) },
  });
  expect(termin.ok(), await termin.text()).toBe(true);
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  await mitgliedEintragen(page, einsatzId, neu.id, 'fuehrungspersonal');
  const schalter = await page.request.patch(`/api/users/${neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  konto = neu;
  await benachrichtigungenQuittieren(konto);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
  const rufname = await page.request.put('/api/user-settings/etb_standard_rufname', {
    data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
  });
  expect(rufname.ok(), await rufname.text()).toBe(true);
  await page.close();
});

test.beforeEach(({ page }) =>
  anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false }),
);

const linie = (page: Page) => page.getByRole('region', { name: 'Zeitlinie' });

async function open(page: Page, modul: string, fall: Fall) {
  await page.setViewportSize({ width: fall.width, height: fall.height });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/${modul}`, fall.dichte);
  await expect(page.locator('[data-lfh="ll-rahmen-kopf"] .ll-rahmen-einsatz')).toContainText(
    'Zeitlinie',
  );
}
const openMitLinie = async (page: Page, modul: string, fall: Fall) => {
  await open(page, modul, fall);
  await expect(linie(page)).toContainText('Lagebesprechung');
};

const box = async (ziel: Locator) => {
  const b = await ziel.boundingBox();
  if (!b) throw new Error('ohne Kasten');
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/** Was am Rand steht und nie rollt: Übungsband, Kopf mit Alarmzeile, Linie und Bereiche. */
const measureFestes = (page: Page) =>
  page.evaluate(() =>
    ['[data-lfh="uebung-band"]', '.ll-rahmen-oben', '.ll-rahmen-unten']
      .map((s) => document.querySelector(s)?.getBoundingClientRect().height ?? 0)
      .reduce((a, b) => a + b),
  );

for (const fall of MIT_LINIE)
  test.describe(fall.name, () => {
    test('Festes nimmt mit Linie ein Viertel, mit Alarm ein Drittel, und nichts rollt quer', async ({
      page,
    }) => {
      await openMitLinie(page, 'einsatzdaten', fall);
      expect((await box(linie(page))).height).toBe(48);
      expect.soft(await measureFestes(page), 'ruhig').toBeLessThanOrEqual(fall.height / 4);
      const quer = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect.soft(quer, 'rollt quer').toBeLessThanOrEqual(0);

      await page.route(`**/api/incidents/${einsatzId}/alarms`, (route) =>
        route.fulfill({
          json: {
            entries: [
              {
                notification: {
                  id: 1,
                  einsatz_id: Number(einsatzId),
                  art: 'sofortmeldung',
                  stufe: 'alarm',
                  bezug_typ: 'meldung',
                  bezug_id: 9001,
                  erstellt_at: '2026-01-01 08:00:00',
                  titel: 'Sofortmeldung',
                  detail: 'UHS Turnhalle: Material kritisch',
                  pfad: `/einsaetze/${einsatzId}/meldungen/9001`,
                },
                older_unseen_ids: [],
                takeover_references: [],
              },
            ],
            total: 1,
            unseen: 1,
          },
        }),
      );
      await openMitLinie(page, 'einsatzdaten', fall);
      await expect(page.locator('.ll-alarmzeile')).toBeVisible();
      const fest = await measureFestes(page);
      expect.soft(fest, 'mit Alarm').toBeLessThanOrEqual(fall.height / 3);
    });

    test('ein Fuß der Seite steht über der Linie, nicht dahinter', async ({ page }) => {
      await openMitLinie(page, 'etb', fall);
      const fuss = page.locator('.etb-erfassung-sticky');
      await expect(fuss).toBeVisible();
      await expect
        .poll(async () => (await box(fuss)).unten - (await box(linie(page))).y)
        .toBeLessThanOrEqual(0.5);
      // Die Karte füllt den Platz bis zur Linie.
      await openMitLinie(page, 'lagekarte', fall);
      const karte = page.locator('.maplibregl-canvas, .maplibregl-map').first();
      await expect(karte).toBeVisible();
      await expect
        .poll(async () => (await box(karte)).unten - (await box(linie(page))).y)
        .toBeLessThanOrEqual(0.5);
    });

    test('ein Feld am Ende des Fensters rückt mit dem Fokus über die Linie', async ({ page }) => {
      await openMitLinie(page, 'einsatzdaten', fall);
      const feld = page.getByLabel('Feld am Rand');
      // Es steht im Fenster, aber hinter der Linie: Der Browser hielte es für sichtbar.
      await page.evaluate(() => {
        const main = document.querySelector('main')!;
        main.insertAdjacentHTML(
          'afterbegin',
          '<button>Davor</button><div style="height:1500px"></div>' +
            '<input aria-label="Feld am Rand" style="display:block;height:20px">' +
            '<div style="height:1500px"></div>',
        );
        main.querySelector('button')!.focus();
      });
      const linieOben = (await box(linie(page))).y;
      await page.evaluate((ziel) => {
        const e = document.querySelector('[aria-label="Feld am Rand"]')!;
        window.scrollBy(0, e.getBoundingClientRect().top - ziel);
      }, linieOben + 10);
      expect((await box(feld)).unten, 'steht nicht hinter der Linie').toBeGreaterThan(linieOben);
      await page.keyboard.press('Tab');
      await expect(feld).toBeFocused();
      expect((await box(feld)).unten).toBeLessThanOrEqual((await box(linie(page))).y);
    });
  });

for (const fall of [RECHNER, TABLET])
  test(`Ziele liegen nicht übereinander und sind groß genug: ${fall.name}`, async ({ page }) => {
    await openMitLinie(page, 'einsatzdaten', fall);
    const marken = linie(page).locator('.ll-marke');
    const sammel = linie(page).getByRole('button', { name: /Marken ab/ });
    await expect(sammel).toBeVisible();
    const kaesten: Awaited<ReturnType<typeof box>>[] = [];
    for (const marke of await marken.all()) kaesten.push(await box(marke));
    kaesten.forEach((k, i) => {
      expect.soft(k.height, `Höhe ${i}`).toBeGreaterThanOrEqual(ZIEL[fall.dichte]);
      expect.soft(k.width, `Breite ${i}`).toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      if (i > 0) expect.soft(k.x, `Lage ${i}`).toBeGreaterThanOrEqual(kaesten[i - 1].rechts - 0.5);
    });
    // Kein Wort liegt über einem anderen.
    const worte: typeof kaesten = [];
    for (const wort of await linie(page).locator('.ll-marke-wort').all())
      worte.push(await box(wort));
    worte.sort((a, b) => a.x - b.x);
    expect(worte.length).toBeGreaterThan(0);
    worte.forEach((w, i) => {
      if (i > 0) expect.soft(w.x, `Wort ${i}`).toBeGreaterThanOrEqual(worte[i - 1].rechts - 0.5);
    });

    // Hinter der Sammelmarke liegt eine Liste, über der Linie und ganz im Bild.
    await sammel.click();
    const blatt = page.locator('[data-ll-blatt="marken"]');
    await expect(blatt).toContainText('Auftrag');
    await expect(blatt).toBeInViewport({ ratio: 1 });
    // Es geht an seiner Marke auf.
    expect((await box(blatt)).x).toBeCloseTo((await box(sammel)).x, 0);
    expect((await box(blatt)).unten).toBeLessThanOrEqual((await box(linie(page))).y + 0.5);
    await page.keyboard.press('Escape');
    await expect(blatt).toHaveCount(0);
    await expect(sammel).toBeFocused();
    await expect(page.locator('body')).not.toContainText('Mustermann abholen');
  });

test('ein Druck auf ein Wort gilt seiner Marke, auch wo die nächste dicht dahinter liegt', async ({
  page,
}) => {
  await page.route(`**/api/incidents/${einsatzId}/tasks*`, (route) =>
    route.fulfill({
      json: [{ id: 1, auftrag_text: 'x', bearbeitungsstatus: 'offen', frist_at: wireAb(66) }],
    }),
  );
  // Ihre Quittierfristen stünden sonst ohne den Auftrag da.
  await page.route(`**/api/incidents/${einsatzId}/reminders*`, (route) =>
    route.fulfill({ json: [] }),
  );
  await openMitLinie(page, 'einsatzdaten', RECHNER);
  await expect(linie(page).locator('.ll-marke')).toHaveCount(2);
  const wort = await box(linie(page).locator('.ll-marke-wort'));
  await page.mouse.click(wort.x + 20, wort.y + 6);
  await expect(page).toHaveURL(/\/lagebesprechung$/);
});

test('am Handy steht eine Zeile, ganz und als Ziel', async ({ page }) => {
  await openMitLinie(page, 'einsatzdaten', HANDY);
  const zeile = linie(page).getByRole('link');
  await expect(zeile).toHaveCount(1);
  await expect(zeile).toContainText(/^Als Nächstes \d{4,6} Lagebesprechung/);
  const [z, l] = [await box(zeile), await box(linie(page))];
  expect(z.height).toBe(l.height);
  // Daneben steht „Eintragen“; zusammen füllen sie die Zeile.
  const eintragen = await box(page.getByRole('button', { name: 'Eintragen', exact: true }));
  expect(z.width).toBe(l.width);
  expect(z.width + eintragen.width).toBeCloseTo(390, 0);
  const isGanz = await zeile
    .locator('.ll-zeitlinie-naechste')
    .evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight);
  expect(isGanz).toBe(true);
  await zeile.click();
  await expect(page).toHaveURL(/\/lagebesprechung$/);
});

for (const fall of [
  { ...TABLET, name: 'Tablet, Handschuh', dichte: 'handschuh' },
  { ...TABLET, name: 'niedriges Fenster', height: 700 },
  { ...HANDY, name: 'Handy, Handschuh', dichte: 'handschuh' },
])
  test(`keine Linie: ${fall.name}`, async ({ page }) => {
    await open(page, 'einsatzdaten', fall);
    await expect(page.locator('.ll-rahmen-unten')).toBeVisible();
    await expect(linie(page)).toHaveCount(0);
    expect(await measureFestes(page)).toBeLessThanOrEqual(fall.height / 4);
  });

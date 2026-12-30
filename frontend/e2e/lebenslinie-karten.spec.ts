import { expect, test, type Page } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { saeLage, SEITEN, seitenPfad, type Lage } from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { alleHaltenStufe, ladeInDichte, SUBPIXEL } from './trefflaeche-kern';

/**
 * Am Handy im neuen Rahmen steht nichts als Tabelle in Rechnerbreite (nj8658vv): Betreuungsstellen und
 * Bezirke sind Karten, die Gefahrenmatrix ist eine Liste mit einem Blatt von unten. Inhalt und Griffe
 * prüft Vitest; hier stehen Bildlauf, Zielmaß und die Folge der Hüllen.
 */
let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${lage.einsatzId}/${pfad}`, { data });
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  const stelle = await sende('care/positions', {
    bezeichnung: 'Gesamtschule Musterstadt-Unterstadt',
    art: 'notunterkunft',
    kapazitaet_personen: 80,
  });
  await sende(`care/positions/${stelle}/occupancies`, { belegt: 84 });
  await sende('evacuation/districts', {
    bezeichnung: 'Uferstraße 12–40',
    plan_personen: 640,
    plan_erhebung: 'geschaetzt',
  });
  await sende('zones', {
    typ: 'gefahrengebiet',
    geometrie_typ: 'Polygon',
    geometrie: JSON.stringify({
      type: 'Polygon',
      coordinates: [
        [
          [10.0, 50.0],
          [10.01, 50.0],
          [10.01, 50.01],
          [10.0, 50.0],
        ],
      ],
    }),
    label: 'Sektor Deich',
  });
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

const pfad = (name: string) =>
  seitenPfad(
    SEITEN.find((s) => s.name === name)!,
    lage,
  );
const ueberlauf = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

// `hoch`: Kennung, Zahlen, Angaben und Tasten je in einer Reihe; mit Handschuh bricht das Menü bei 360 px um.
for (const { width, height, dichte, soll, hoch } of [
  { width: 360, height: 800, dichte: 'komfortabel', soll: 48, hoch: 200 },
  { width: 360, height: 800, dichte: 'handschuh', soll: 72, hoch: 375 },
  { width: 844, height: 390, dichte: 'komfortabel', soll: 48, hoch: 180 },
] as const)
  test.describe(`${width}×${height}, ${dichte}`, () => {
    test.use({ viewport: { width, height } });

    test('Betreuung und Evakuierung stehen als Karten', async ({ page }) => {
      for (const [name, gruss, aktion] of [
        ['Betreuung', 'Gesamtschule Musterstadt-Unterstadt', /Belegung melden/],
        ['Evakuierung', 'Uferstraße 12–40', /Stand melden/],
      ] as const)
        await test.step(name, async () => {
          await ladeInDichte(page, pfad(name), dichte);
          const karte = page.locator('[data-lfh="datensicht-karte"]').first();
          await expect(karte).toContainText(gruss);
          await expect(page.locator('main table')).toHaveCount(0);
          await alleHaltenStufe(
            karte.getByRole('button', { name: aktion }),
            soll,
            `${name}: Tasten`,
            1,
          );
          const karteHoch = (await karte.boundingBox())!.height;
          expect(karteHoch, `${name}: Höhe der Karte`).toBeLessThanOrEqual(hoch);
          expect(await ueberlauf(page)).toBeLessThanOrEqual(0);
        });
    });

    test('Gefahren: Liste, Blatt, Dialog darüber, Zielmaße', async ({ page }) => {
      await ladeInDichte(page, pfad('Gefahren'), dichte);
      const zeilen = page.locator('[data-lfh="gefahren-zeile"]');
      await expect(zeilen).toHaveCount(13);
      await expect(page.locator('main table')).toHaveCount(0);
      await alleHaltenStufe(zeilen, soll, 'Gefahrenzeilen', 13);
      expect(await ueberlauf(page)).toBeLessThanOrEqual(0);

      const zeile = page.locator('[data-gefahr="brand"]');
      await zeile.click();
      const blatt = page.getByRole('dialog', { name: 'Bewertung Brand' });
      await expect(blatt).toBeVisible();
      const stufen = blatt.getByRole('radio');
      await expect(stufen).toHaveCount(25);
      await alleHaltenStufe(stufen, soll, 'Stufen', 25);
      const breiten = await stufen.evaluateAll((e) => e.map((x) => x.getBoundingClientRect()));
      for (const r of breiten) {
        expect.soft(r.width).toBeGreaterThanOrEqual(soll - SUBPIXEL);
        expect.soft(r.right).toBeLessThanOrEqual(width);
      }
      await alleHaltenStufe(
        blatt.getByRole('button', { name: /^Erläuterung/ }),
        soll,
        'Erläuterung',
        5,
      );

      await blatt
        .getByRole('radiogroup', { name: 'Brand × Menschen' })
        .getByRole('radio', { name: 'Akut' })
        .click();
      await expect(zeile).toContainText('Mensch akut');

      // Zweimal: Beim zweiten Öffnen läge ein Dialog außerhalb des Blatts darunter.
      const oeffner = blatt.getByRole('button', { name: 'Erläuterung … zu Brand × Menschen' });
      const dialog = page.getByRole('dialog', { name: 'Erläuterung Brand × Menschen' });
      for (const lauf of [1, 2]) {
        await oeffner.click();
        await expect(dialog, `Lauf ${lauf}`).toBeVisible();
        await dialog.getByLabel('Erläuterung').click();
        await page.keyboard.press('Escape');
        await expect(dialog, `Lauf ${lauf}`).toHaveCount(0);
        await expect(blatt, `Lauf ${lauf}: das Blatt bleibt`).toBeVisible();
        await expect(oeffner, `Lauf ${lauf}: Fokus zurück`).toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(blatt).toHaveCount(0);
      await expect(zeile).toBeFocused();
      // Zurück auf „keine“ für den nächsten Lauf.
      await zeile.click();
      await blatt
        .getByRole('radiogroup', { name: 'Brand × Menschen' })
        .getByRole('radio', { name: 'Keine' })
        .click();
      await expect(zeile).not.toContainText('Mensch');
    });
  });

test('die Druckansicht einer breiten Liste rollt in der Tabelle, nicht die Seite', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await ladeInDichte(page, `${pfad('Schäden')}/druck`, 'komfortabel');
  await expect(page.locator('[data-lfh="schaeden-druck-tabelle"]')).toContainText('Markt 1');
  expect(await ueberlauf(page)).toBeLessThanOrEqual(0);
});

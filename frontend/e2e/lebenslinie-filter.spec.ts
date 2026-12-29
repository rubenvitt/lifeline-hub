import { expect, test, type Page } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import {
  saeLage,
  SEITEN,
  seiteSteht,
  seitenPfad,
  type Lage,
  type Seite,
} from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { ladeInDichte, SUBPIXEL } from './trefflaeche-kern';

/**
 * Eine Taste „Filter“ am Handy im neuen Rahmen (nj8658vv, `components/FilterBereich.tsx`). Aufbau und Text
 * prüft Vitest; hier stehen Lage, Maß, Drehen und der Weg zurück auf die Seite.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

const seite = (name: string): Seite => SEITEN.find((s) => s.name === name)!;
/** Seiten, deren Liste eine `Datensicht` ist und in der Lage Einträge hat. */
const LISTEN = ['Betroffene', 'Tiere', 'Schäden'].map(seite);
/** Mit Wahlen, damit auch ihre Tasten zum Aufheben gemessen werden. */
const WAHL: Record<string, string> = {
  Betroffene: 'filter=erfasst&luecken=1',
  Schäden: 'q=e&f.verortet=ja',
};

const SCHIRME = [
  { width: 390, height: 844, dichte: 'komfortabel', soll: 48 },
  { width: 360, height: 800, dichte: 'komfortabel', soll: 48 },
  { width: 390, height: 844, dichte: 'handschuh', soll: 72 },
  { width: 360, height: 800, dichte: 'handschuh', soll: 72 },
  { width: 844, height: 390, dichte: 'komfortabel', soll: 48 },
  { width: 667, height: 375, dichte: 'handschuh', soll: 72 },
] as const;

const filter = (page: Page) =>
  page.locator('main').getByRole('button', { name: /^Filter( \(\d+\))?$/ });
const suche = (page: Page) => page.locator('main').getByRole('searchbox');
const gesetzt = (page: Page) => page.getByRole('group', { name: 'Gesetzte Filter' });

/** Ziele der Leiste unter der Stufe und was seitwärts übersteht. */
const measure = (page: Page, soll: number) =>
  page.evaluate(
    ({ min, rand }) => {
      const leiste = document.querySelector('.lfh-filterbereich')!;
      const ziele = [...leiste.querySelectorAll('button, input[type="search"], .ant-select')];
      return {
        zahl: ziele.length,
        zuKlein: ziele
          .map((e) => ({ e, r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.height < min - rand || r.width < min - rand)
          .map(({ e, r }) => `${e.getAttribute('aria-label')} ${r.width}×${r.height}`),
        ueber: document.documentElement.scrollWidth - innerWidth,
      };
    },
    { min: soll, rand: SUBPIXEL },
  );

for (const { width, height, dichte, soll } of SCHIRME)
  test(`Suche steht, höchstens eine Taste „Filter“, Ziele halten die Stufe: ${width}×${height}, ${dichte}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    for (const s of LISTEN)
      await test.step(s.name, async () => {
        const pfad = `${seitenPfad(s, lage)}?${WAHL[s.name] ?? 'q=e'}`;
        await ladeInDichte(page, pfad, dichte);
        await expect(suche(page)).toBeVisible();
        await expect(gesetzt(page)).toBeVisible();
        const zahl = await filter(page).count();
        // Quer steht die Tabelle mit Sortieren und Filter im Kopf: Dort kann die Taste fehlen.
        expect(zahl, s.name).toBeLessThanOrEqual(1);
        if (width < 768 && height > 500) expect(zahl, s.name).toBe(1);
        const zu = await measure(page, soll);
        expect.soft(zu, `${s.name} zu`).toMatchObject({ zuKlein: [], ueber: 0 });
        if (zahl === 0) return;
        await filter(page).click();
        await expect(filter(page)).toHaveAttribute('aria-expanded', 'true');
        const offen = await measure(page, soll);
        expect.soft(offen, `${s.name} offen`).toMatchObject({ zuKlein: [], ueber: 0 });
        if (width < 768 && height > 500) expect.soft(offen.zahl).toBeGreaterThan(zu.zahl);
      });
  });

test('Drehen mit offenem Filter behält die halb getippte Suche, den Fokus und die Wahlen', async ({
  page,
}) => {
  const schaeden = seite('Schäden');
  await page.setViewportSize({ width: 390, height: 844 });
  await ladeInDichte(page, seitenPfad(schaeden, lage), 'komfortabel');
  await seiteSteht(page, schaeden, 'neu');
  await filter(page).click();
  await expect(page.getByRole('combobox', { name: 'Sortieren' })).toBeVisible();
  await suche(page).fill('Mar');
  await expect(suche(page)).toBeFocused();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('main table').first()).toBeVisible();
  await expect(suche(page)).toHaveValue('Mar');
  await expect(suche(page)).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('combobox', { name: 'Sortieren' })).toBeVisible();
  await expect(filter(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(suche(page)).toHaveValue('Mar');
  await expect(suche(page)).toBeFocused();
});

test('ein gesetzter Filter steht nach Weg und Zurück zugeklappt als Text da und hebt sich auf', async ({
  page,
}) => {
  const schaeden = seite('Schäden');
  await page.setViewportSize({ width: 360, height: 800 });
  await ladeInDichte(page, seitenPfad(schaeden, lage), 'komfortabel');
  await seiteSteht(page, schaeden, 'neu');
  await filter(page).click();
  await page.getByRole('combobox', { name: 'Verortet' }).click();
  await page.locator('.ant-select-item-option', { hasText: 'nicht verortet' }).click();
  await page.keyboard.press('Escape');
  await filter(page).click();
  await expect(gesetzt(page)).toContainText('Verortet: nicht verortet');
  // Die Adresse folgt entprellt; erst sie trägt den Stand über den Seitenwechsel.
  await expect(page).toHaveURL(/f\.[^=]+=nein/);

  await ladeInDichte(page, seitenPfad(seite('Tiere'), lage), 'komfortabel');
  await seiteSteht(page, seite('Tiere'), 'neu');
  await expect(gesetzt(page)).toHaveCount(0);
  await ladeInDichte(page, seitenPfad(schaeden, lage), 'komfortabel');
  await expect(filter(page)).toHaveText('Filter (1)');
  await expect(filter(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(gesetzt(page)).toContainText('Verortet: nicht verortet');
  await page.getByRole('button', { name: 'Verortet: nicht verortet aufheben' }).click();
  await expect(gesetzt(page)).toHaveCount(0);
  await expect(filter(page)).toHaveText('Filter');
});

import { expect, test, type Locator, type Page } from '@playwright/test';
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
  // Ein Entwurf: Dann zeigt die Liste der Befehle von selbst die Entwürfe.
  const befehl = await page.request.post(`/api/incidents/${lage.einsatzId}/orders`, {
    data: { vorlage: 'befehl_lad', titel: 'Befehl an Abschnitt Unterstadt' },
  });
  expect(befehl.ok(), await befehl.text()).toBe(true);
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
  // Die alte Liste, im neuen Rahmen für Abgleich und Export noch da.
  Betroffene: 'liste=bisher&filter=erfasst&luecken=1',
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
      // Ein Feld mit Rahmen misst sich am Rahmen; sein Leeren-Zeichen ist Zusatz, ohne Text unsichtbar.
      const ziele = [
        ...leiste.querySelectorAll(
          'button:not(.ant-input-clear-icon), input[type="search"], .ant-select, .ant-input-affix-wrapper',
        ),
      ].filter((e) => !(e.matches('input') && e.closest('.ant-input-affix-wrapper')));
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

/**
 * Seiten, die ihre Leiste selbst bauen oder eine Statusleiste mitbringen: je eine
 * Einschränkung in der Adresse, ihr Text am Handy. Aufträge und Meldungen haben im neuen Rahmen eine
 * Fragenleiste; ihre Einschränkungen messen `lebenslinie-auftraege.spec.ts` und
 * `lebenslinie-meldungen.spec.ts`.
 */
const EIGENE = [
  { name: 'Schäden', wahl: 'sicht=alle', text: 'Status: Alle', zaehltNicht: true },
  { name: 'Einsatztagebuch', wahl: 'typ=meldung', text: 'Typ: Meldung' },
];
const textsuche = (page: Page) =>
  page.locator('main .lfh-filterbereich').locator('input[type="text"], input[type="search"]');

for (const { width, height, dichte, soll } of SCHIRME)
  test(`eigene Leisten: eine Zeile aus Suche und „Filter“, Gesetztes als Text: ${width}×${height}, ${dichte}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    for (const { name, wahl, text, zaehltNicht } of EIGENE)
      await test.step(name, async () => {
        const s = seite(name);
        await ladeInDichte(page, `${seitenPfad(s, lage)}?${wahl}`, dichte);
        await expect(filter(page)).toHaveText(zaehltNicht ? 'Filter' : 'Filter (1)');
        await expect(textsuche(page)).toHaveCount(1);
        await expect(gesetzt(page)).toContainText(text);
        await expect(page.locator('[data-lfh="filterhinweis"]')).toHaveCount(0);
        const kasten = async (ziel: Locator) => (await ziel.boundingBox())!;
        const [feld, taste] = [await kasten(textsuche(page)), await kasten(filter(page))];
        const mitte = (k: { y: number; height: number }) => k.y + k.height / 2;
        expect(Math.abs(mitte(feld) - mitte(taste)), `${name}: eine Zeile`).toBeLessThan(2);
        expect
          .soft(await measure(page, soll), `${name} zu`)
          .toMatchObject({ zuKlein: [], ueber: 0 });
        await filter(page).click();
        await expect(filter(page)).toHaveAttribute('aria-expanded', 'true');
        expect
          .soft(await measure(page, soll), `${name} offen`)
          .toMatchObject({ zuKlein: [], ueber: 0 });
        await page.getByRole('button', { name: `${text} aufheben` }).click();
        await expect(gesetzt(page)).toHaveCount(0);
        await expect(filter(page)).toHaveText('Filter');
        await expect(filter(page)).toBeFocused();
      });
  });

for (const [width, height] of [
  [390, 844],
  [360, 800],
])
  test(`der erste Eintrag steht am Handy bei höchstens 300 px: ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const name of ['Lagemeldungen', 'Aufträge', 'Schäden', 'Tiere']) {
      const s = seite(name);
      const alle = page.locator('main li');
      await ladeInDichte(page, seitenPfad(s, lage), 'komfortabel');
      await seiteSteht(page, s, 'neu');
      // Über „Deich sichern“ steht die Sofortmeldung, zu der noch ein Auftrag fehlt.
      const isAuftraege = name === 'Aufträge';
      const eintrag = alle
        .filter(isAuftraege ? { has: page.locator('.ll-zeilen-zeile') } : { hasText: s.anker })
        .first();
      const oben = (await eintrag.boundingBox())!.y;
      expect.soft(oben, name).toBeLessThanOrEqual(300);
    }
  });

test('ein anderer Status baut die Liste neu auf: „Filter“ bleibt offen, der Fokus auf der Wahl', async ({
  page,
}) => {
  const schaeden = seite('Schäden');
  await page.setViewportSize({ width: 390, height: 844 });
  await ladeInDichte(page, seitenPfad(schaeden, lage), 'komfortabel');
  await seiteSteht(page, schaeden, 'neu');
  await filter(page).click();
  await page.getByRole('radio', { name: 'Abgeschlossen' }).click();
  await expect(gesetzt(page)).toContainText('Status: Abgeschlossen');
  await expect(filter(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('radio', { name: 'Abgeschlossen' })).toBeFocused();
  // Drehen: Quer steht eine Tabelle, die Wahl bleibt samt Text.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(gesetzt(page)).toContainText('Status: Abgeschlossen');
  await expect(filter(page)).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Status: Abgeschlossen aufheben' }).click();
  await expect(gesetzt(page)).toHaveCount(0);
});

test('am Tablet quer behält das Feld Text und Fokus, wenn die Tastatur das Fenster niedrig macht', async ({
  page,
}) => {
  const schaeden = seite('Schäden');
  await page.setViewportSize({ width: 1280, height: 800 });
  await ladeInDichte(page, seitenPfad(schaeden, lage), 'komfortabel');
  await seiteSteht(page, schaeden, 'neu');
  const status = page.getByRole('radio', { name: 'Abgeschlossen' });
  await expect(status).toBeVisible();
  await suche(page).fill('Markt');
  await page.setViewportSize({ width: 1280, height: 400 });
  // Der Rahmen folgt der Höhe, die Seite nicht: kein „Filter“, und die Wahl steht weiter offen da.
  await expect(filter(page)).toHaveCount(0);
  await expect(status).toBeVisible();
  await expect(suche(page)).toBeFocused();
  await page.keyboard.type(' 1');
  await expect(suche(page)).toHaveValue('Markt 1');
});

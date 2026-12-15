import { expect, test, type Page } from '@playwright/test';
import {
  A4_DRUCKBREITE,
  SG_HINWEIS,
  SUBPIXEL,
  TELEFON,
  anmelden,
  einsatzAnlegen,
  oeffne,
  seede,
  seedeSprechgruppen,
  tabelle,
  ueberstaende,
} from './funkplan-kern';
import { waehleDruckweg } from './druckweg-kern';

/**
 * Druck des Funkplans S6 (LFH-548; seit LLH-2602 eine Tabelle je Sprechgruppe, A4 hoch): was nur
 * der Browser zeigt. Chromium, Firefox und WebKit prüfen die Mechanik unter Druckmedium
 * (`DRUCK_SPECS`, LFH-915); ein PDF erzeugt diese Spec nicht, sie braucht deshalb keinen
 * Chromium-Zweig.
 *
 * - DRUCKPFAD bei A4-Breite (680 px, unter `xl`): das Telefon (LLH-1134) steht trotzdem da
 *   (`beforeprint` selbst ausgelöst, `emulateMedia` feuert es nicht), die Aktionen nicht, nichts
 *   ragt rechts aus der Druckwurzel.
 * - UMBRUCH (LLH-2602, `pages/funkplanPrint.css`): der Tabellenkopf wiederholt sich auf jeder
 *   Seite, ein Block und eine Zeile brechen nicht in sich, ein Blockkopf bleibt bei seiner ersten
 *   Zeile — gemessen am berechneten Stil unter Druckmedium.
 * - LANGE WERTE im Druck: Druckkopf „Funkplan“ (keine Darstellung „Sprechgruppen“ mehr), Reiter
 *   und Werkzeuge aus, Zweck, Netz und Sicherheit brechen in der Druckwurzel um.
 *
 * Der Druckschritt der Führungsstelle bleibt in `funkplan.spec.ts` (Erfassung und Übernahme).
 *
 * Mutationsproben: `abBreite: 'xl'` am Telefon auch im Druck (Prüfliste LFH-548) → der Druckpfad
 * wird rot; `break-inside: avoid` an den Zeilen per Stil aufgehoben → die Umbruchprobe wird rot.
 */

/** Druck wie die Person: der Knopf ruft `window.print`, der Stub feuert synchron `beforeprint`. */
async function drucke(page: Page) {
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Fernmeldewesen' });
  await page.emulateMedia({ media: 'print' });
}

test('Druckpfad bei A4-Breite: Telefon da, Aktionen aus, kein Block und keine Zeile bricht, nichts ragt heraus', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Druck ${Date.now()}`);
  await seede(page, einsatzId);
  await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
  await oeffne(page, einsatzId);

  // Vorbedingung: unter `xl` fehlt die personenbezogene Spalte am Schirm, die Aktionen stehen da.
  await expect(
    tabelle(page).getByRole('columnheader', { name: 'Telefon', exact: true }),
  ).toHaveCount(0);
  await expect(tabelle(page).getByRole('columnheader', { name: 'Aktionen' })).toHaveCount(1);

  await drucke(page);

  await expect(
    tabelle(page).getByRole('columnheader', { name: 'Telefon', exact: true }),
  ).toHaveCount(1);
  await expect(tabelle(page).getByText(TELEFON)).toHaveCount(1);
  await expect(tabelle(page).getByRole('columnheader', { name: 'Aktionen' })).toHaveCount(0);

  const lage = await page.evaluate(() => {
    const tab = document.querySelector('.funkplan-print-root [data-lfh="funkplan-tabelle"]')!;
    const bloecke = Array.from(tab.querySelectorAll('tbody[data-block]'));
    const zeilen = Array.from(tab.querySelectorAll('tbody[data-block] > tr'));
    return {
      werkzeuge: getComputedStyle(document.querySelector('.funkplan-no-print')!).display,
      kopf: getComputedStyle(tab.querySelector('thead')!).display,
      bloecke: bloecke.length,
      blockBricht: bloecke.filter((b) => getComputedStyle(b).breakInside !== 'avoid').length,
      zeileBricht: zeilen.filter((z) => getComputedStyle(z).breakInside !== 'avoid').length,
      kopfAllein: bloecke.filter(
        (b) => getComputedStyle(b.querySelector(':scope > tr')!).breakAfter !== 'avoid',
      ).length,
    };
  });
  expect(lage.werkzeuge, 'Werkzeugzeile im Druck aus').toBe('none');
  expect(lage.kopf, 'Tabellenkopf wiederholt sich je Seite').toBe('table-header-group');
  expect(lage.bloecke, 'Vorbedingung: Blöcke gedruckt').toBeGreaterThanOrEqual(3);
  expect(lage.blockBricht, 'kein Block bricht in sich').toBe(0);
  expect(lage.zeileBricht, 'keine Zeile bricht in sich').toBe(0);
  expect(lage.kopfAllein, 'kein Blockkopf allein am Seitenende').toBe(0);
  expect(await ueberstaende(page, '.funkplan-print-root'), 'nichts ragt heraus').toEqual([]);
  await page.emulateMedia({ media: null });
});

test('Lange Werte im Druck bei A4-Breite: Druckkopf „Funkplan“, Bedienung aus, nichts ragt heraus', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Druck lang ${Date.now()}`);
  await seedeSprechgruppen(page, einsatzId);
  await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
  await oeffne(page, einsatzId);
  await expect(tabelle(page).getByText(SG_HINWEIS)).toBeVisible();

  await drucke(page);

  const lage = await page.evaluate(() => {
    const wurzel = document.querySelector('.funkplan-print-root')!.getBoundingClientRect();
    const tab = document.querySelector('.funkplan-print-root [data-lfh="funkplan-tabelle"]')!;
    return {
      wurzelRechts: wurzel.right,
      tabelleRechts: tab.getBoundingClientRect().right,
      werkzeuge: getComputedStyle(document.querySelector('.funkplan-no-print')!).display,
      // Die Reiter des Fernmeldewesens (LLH-1180) sind Bedienung, kein Papier.
      umschalterKaesten: document.querySelector('[role="tablist"]')!.getClientRects().length,
      // ⋮ an Blockkopf und Zeile (LLH-2413) entfallen im Druck.
      menues: tab.querySelectorAll('button[aria-label^="Aktionen zu "]').length,
      kopf: document.querySelector('[data-lfh="druckkopf"]')!.textContent!,
    };
  });
  expect(lage.werkzeuge, 'Werkzeugzeile im Druck aus').toBe('none');
  expect(lage.umschalterKaesten, 'Reiter im Druck aus').toBe(0);
  expect(lage.menues, 'keine Menüs im Druck').toBe(0);
  expect(lage.kopf, 'Druckkopf nennt den Funkplan').toContain('Funkplan');
  expect(lage.kopf, 'keine Darstellung „Sprechgruppen“ mehr').not.toContain(
    'Funkplan – Sprechgruppen',
  );
  expect(
    lage.tabelleRechts,
    `Tabelle in der Druckwurzel (Tabelle ${lage.tabelleRechts}px, Wurzel ${lage.wurzelRechts}px)`,
  ).toBeLessThanOrEqual(lage.wurzelRechts + SUBPIXEL);
  expect(await ueberstaende(page, '.funkplan-print-root'), 'nichts ragt heraus').toEqual([]);
  await page.emulateMedia({ media: null });
});

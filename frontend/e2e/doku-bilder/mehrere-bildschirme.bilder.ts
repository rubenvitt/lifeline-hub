import type { Locator, Page } from '@playwright/test';
import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from '../kartenFixture';
import {
  KONTEXTE,
  anmelden,
  demoEinsatz,
  einsatzortDerLage,
  expect,
  fotografiere,
  skizze,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Mehrere Bildschirme“ (`docs/anwender/kapitel/mehrere-bildschirme.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep mehrere-bildschirme`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   im-anderen-fenster.png  frontend/src/components/Datensicht.tsx (Kontextmenü mit „Im anderen
 *                           Fenster öffnen“), frontend/src/pages/PersonenPage.tsx
 *   wand.png                frontend/src/arbeitsplatz/WandPage.tsx,
 *                           frontend/src/geraet/LagemonitorPage.tsx (`LagemonitorFlaeche`)
 *   skizze-arbeitsplatz.png docs/anwender/skizzen/mehrere-bildschirme/arbeitsplatz.svg
 *
 * Die Wand steht im Kontext Lagemonitor (1920 × 1080), wie am Fernseher.
 */

const KAPITEL = 'mehrere-bildschirme';
const STIL_PFAD = '/api/map/proxy/9/style.json';
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';

/** Kartengrundlage ohne Netz aus `e2e/kartenFixture.ts` (wie `lagemonitor.bilder.ts`). */
async function kartengrundlage(seite: Page) {
  await kartenConfigBeantworten(seite, {
    online_styles: [{ name: 'Kachel-Fixture', typ: 'vektor', url: STIL_PFAD }],
  });
  await vektorStilBeantworten(seite, STIL_PFAD, {
    id: 'fixture',
    kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
    layer: 'strassen',
  });
  await kachelnBeantworten(seite, KACHEL_PRAEFIX, 'strassen');
}

/**
 * Ein unsichtbarer Rahmen um mehrere Elemente, damit ein Ausschnitt Zeile und Menü zusammen zeigt:
 * Playwright fotografiert ein Element als Ausschnitt der Seite, also mit allem, was dort liegt.
 */
async function rahmenUm(page: Page, teile: Locator[], rand = 12): Promise<Locator> {
  const kaesten = await Promise.all(teile.map((t) => t.boundingBox()));
  expect(kaesten.every(Boolean), 'alle Teile sichtbar').toBe(true);
  const k = kaesten as { x: number; y: number; width: number; height: number }[];
  const links = Math.max(0, Math.min(...k.map((b) => b.x)) - rand);
  const oben = Math.max(0, Math.min(...k.map((b) => b.y)) - rand);
  const rechts = Math.max(...k.map((b) => b.x + b.width)) + rand;
  const unten = Math.max(...k.map((b) => b.y + b.height)) + rand;
  await page.evaluate(
    ({ links, oben, breite, hoehe }) => {
      const rahmen = document.createElement('div');
      rahmen.dataset.lfh = 'doku-ausschnitt';
      rahmen.style.cssText =
        `position:fixed;left:${links}px;top:${oben}px;width:${breite}px;height:${hoehe}px;` +
        'pointer-events:none;background:transparent;z-index:-1';
      document.body.append(rahmen);
    },
    { links, oben, breite: rechts - links, hoehe: unten - oben },
  );
  return page.locator('[data-lfh="doku-ausschnitt"]');
}

test.describe(KAPITEL, () => {
  test('Skizze Arbeitsplatz', async ({ page }) => {
    await skizze(page, KAPITEL, 'arbeitsplatz');
  });

  test('Im anderen Fenster öffnen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/personen`);
    const zeile = page
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: /^R-\d+$/ }) })
      .first();
    await expect(zeile).toBeVisible();
    // Neben den Titel: Der Titel ist ein Link, dort gilt das Menü des Browsers.
    await zeile.getByRole('cell').nth(1).click({ button: 'right' });
    const menue = page.getByRole('menu').filter({
      has: page.getByRole('menuitem', { name: 'Im anderen Fenster öffnen' }),
    });
    await expect(menue).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(await rahmenUm(page, [zeile, menue]), KAPITEL, 'im-anderen-fenster');
  });

  test('Wand', async ({ browser }) => {
    const kontext = await browser.newContext({ viewport: KONTEXTE.lagemonitor });
    try {
      const wand = await kontext.newPage();
      await anmelden(wand);
      const demo = await demoEinsatz(wand);
      await einsatzortDerLage(wand, demo.id);
      await uhrAnhalten(wand);
      await kartengrundlage(wand);
      await wand.goto(`/einsaetze/${demo.id}/wand`);
      await expect(wand.getByRole('button', { name: 'Wand schließen' })).toBeVisible();
      await expect(wand.locator('[data-lfh="monitor-verbindung"]')).toHaveAttribute(
        'data-zustand',
        'open',
      );
      await expect(wand.locator('[data-lfh="monitor-uhs"]').first()).toBeVisible();
      await wand.mouse.move(0, 0);
      await fotografiere(wand, KAPITEL, 'wand');
    } finally {
      await kontext.close();
    }
  });
});

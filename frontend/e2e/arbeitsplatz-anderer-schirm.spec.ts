import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

/**
 * Auf anderem Schirm öffnen (LLH-2732, Epic LLH-2726 „Mehrere Bildschirme“): Chromium mit zwei
 * Schirmen (`--screen-info`, links 1600×900 als Arbeitsschirm, rechts 1920×1080) und erteilter
 * Fensterverwaltung. Die Wand und ein Nebenfenster öffnen auf dem rechten Schirm. Ohne
 * Schnittstelle, mit einem Schirm, ohne Freigabe oder in der Desktop-App bleibt alles wie heute;
 * das prüft Vitest (`src/arbeitsplatz/andererSchirm.test.ts`).
 *
 * Mutationsproben, je einmal rot gesehen:
 *  • `oeffneWand` wieder mit `window.open(pfad, WAND_FENSTER)` → „Wand liegt rechts“
 *  • `waehleSchirm` gibt `currentScreen` zurück → „Wand liegt rechts“
 */

const SCHIRME = '--screen-info={0,0 1600x900}{1600,0 1920x1080}';
const RECHTS = { x: 1600, breite: 1920 };

test.skip(({ browserName }) => browserName !== 'chromium', 'Window Management API nur in Chromium');
test.setTimeout(120_000);

/** Ein eigener Browser mit zwei Schirmen; die Fensterverwaltung erteilt CDP (Playwright kennt sie nicht). */
async function mitZweiSchirmen(
  browserType: { launch: (o: object) => Promise<Browser> },
  launchOptions: { args?: string[] },
  baseURL: string,
): Promise<{ browser: Browser; context: BrowserContext; page: Page }> {
  const browser = await browserType.launch({
    ...launchOptions,
    args: [...(launchOptions.args ?? []), SCHIRME],
  });
  const context = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 800 },
  });
  const page = await context.newPage();
  const { targetInfo } = await (await context.newCDPSession(page)).send('Target.getTargetInfo');
  await (
    await browser.newBrowserCDPSession()
  ).send('Browser.grantPermissions', {
    permissions: ['windowManagement'],
    origin: new URL(baseURL).origin,
    browserContextId: targetInfo.browserContextId,
  });
  return { browser, context, page };
}

/** Lage des Fensters auf dem Gesamtbild aller Schirme. */
const lage = (page: Page) =>
  page.evaluate(() => ({ x: window.screenX, breite: window.outerWidth }));

test('Wand und Nebenfenster öffnen auf dem anderen Schirm', async ({
  playwright,
  launchOptions,
  baseURL,
}) => {
  const { browser, context, page } = await mitZweiSchirmen(
    playwright.chromium,
    launchOptions,
    baseURL!,
  );
  try {
    // Eine Führungskraft mit neuem Rahmen (dort steht „Wand öffnen“ im Einsatzmenü).
    await anmeldenAlsAdmin(page, { startseite: false });
    // Der neue Rahmen gilt nur in Übungen (Spec Lebenslinie, 9).
    const angelegt = await page.request.post('/api/incidents', {
      data: { bezeichnung: `E2E Anderer Schirm ${Date.now()}`, einsatzart: 'uebung' },
    });
    expect(angelegt.ok(), await angelegt.text()).toBe(true);
    const einsatz = String(((await angelegt.json()) as { id: number }).id);
    const konto = await benutzerAnlegen(page, 'fuehrungspersonal');
    await mitgliedEintragen(page, einsatz, konto.id, 'fuehrungspersonal');
    const schalter = await page.request.patch(`/api/users/${konto.id}`, {
      data: { neue_oberflaeche: true },
    });
    expect(schalter.ok(), await schalter.text()).toBe(true);
    await benachrichtigungenQuittieren(konto);
    await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
    await page.goto(`/einsaetze/${einsatz}/etb`);
    expect((await lage(page)).x).toBeLessThan(RECHTS.x);
    expect(
      await page.evaluate(async () => {
        const w = window as Window & { getScreenDetails?: () => Promise<{ screens: unknown[] }> };
        return [
          (screen as Screen & { isExtended?: boolean }).isExtended,
          (await w.getScreenDetails!()).screens.length,
        ];
      }),
    ).toEqual([true, 2]);

    // Wand aus dem Einsatzmenü des neuen Rahmens: rechts, so groß wie der Schirm.
    const kopf = page.locator('[data-lfh="ll-rahmen-kopf"]');
    await kopf.getByRole('button', { name: /^Einsatz / }).click();
    const wandKommt = context.waitForEvent('page');
    await page.getByRole('link', { name: 'Wand öffnen' }).click();
    const wand = await wandKommt;
    await expect(wand).toHaveURL(new RegExp(`/einsaetze/${einsatz}/wand`));
    await expect
      .poll(() => lage(wand), { message: 'Wand liegt rechts' })
      .toEqual({ x: RECHTS.x, breite: RECHTS.breite });
    await wand.close();

    // Nebenfenster über Strg+↵ der Sprungpalette: ebenfalls rechts, das eigene bleibt stehen.
    const vorher = page.url();
    await page.keyboard.press('Control+k');
    const eingabe = page.getByPlaceholder(/Suchen: Module/);
    await expect(eingabe).toBeVisible();
    await eingabe.fill('Lagekarte');
    await expect(page.getByRole('option', { name: /Lagekarte/ }).first()).toBeVisible();
    const nebenKommt = context.waitForEvent('page');
    await page.keyboard.press('Control+Enter');
    const neben = await nebenKommt;
    await expect(neben).toHaveURL(/\/lagekarte/);
    await expect
      .poll(() => lage(neben), { message: 'Nebenfenster liegt rechts' })
      .toEqual({
        x: RECHTS.x,
        breite: RECHTS.breite,
      });
    expect(page.url()).toBe(vorher);
  } finally {
    await browser.close();
  }
});

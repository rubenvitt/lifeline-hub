import { expect, test } from '@playwright/test';
import { beobachteShifts, bericht, ruheShifts, setzeShiftsZurueck } from './cls-kern';
import { SUBPIXEL, anmelden, einsatzAnlegen, seedKraeftebaum, tafelKarte } from './meldebild-kern';

/**
 * Die Zuflussschleuse der Kräfte-Tafel (LLH-2540, Entwurf LLH-2294, Prüfliste 12; Spec
 * `datensicht-zufluss`). Solange der Zeiger auf der Tafel steht, rückt keine Karte von selbst:
 * eine neue Einheit, die ein anderer anlegt, wartet hinter dem Sammelbanner. Der Banner schwebt
 * als Pille über den Spaltenköpfen und verschiebt selbst nichts (WCAG 3.2.5):
 *
 *  1. Erscheint der Banner, verschiebt sich nichts: CLS 0, und der Spaltenkopf bleibt, wo er war.
 *  2. Die Pille liegt über den Köpfen und ist obenauf (der klebende Kopf deckt sie nicht).
 *  3. Ein Klick gibt frei: die neue Karte steht da, der Banner ist weg.
 *
 * Die neue Einheit kommt per API und erreicht die Seite über den Live-Strom.
 */

/** Fükw-Hauptgerät und Desktop. */
const BREITEN = [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
] as const;

for (const viewport of BREITEN) {
  test(`Kräfte-Tafel ${viewport.width} px: neue Einheit wartet hinter dem Banner, nichts verschiebt sich`, async ({
    page,
  }) => {
    await beobachteShifts(page);
    await page.setViewportSize(viewport);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Tafel Banner ${Date.now()}`);
    const b = await seedKraeftebaum(page, einsatzId);
    // Der Server abonniert erst mit der Antwort auf `/live` (LLH-1317, `e2e/AGENTS.md`): vorher
    // geschrieben, bliebe der Banner aus.
    const strom = page.waitForResponse(
      (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
    );
    await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
    await strom;
    const tafel = page.locator('[data-lfh="kraefte-tafel"]');
    await expect(tafelKarte(page, `eh-${b.zug}`)).toBeVisible();
    const kopf = tafel.locator('[data-lfh="tafel-spaltenkopf"]').first();
    const kopfVorher = (await kopf.boundingBox())!;

    // ── Halten: der Zeiger steht auf der Karte des Zugs.
    const karte = (await tafelKarte(page, `eh-${b.zug}`).boundingBox())!;
    await page.mouse.move(karte.x + karte.width / 2, karte.y + 10);
    await ruheShifts(page);
    await setzeShiftsZurueck(page);

    const antwort = await page.request.post(`/api/incidents/${einsatzId}/units`, {
      data: { name: '2. Zug Musterstadt-Südost' },
    });
    expect(antwort.ok(), `Seeding Einheit: ${antwort.status()}`).toBeTruthy();
    const neu = ((await antwort.json()) as { id: number }).id;

    const banner = page.getByRole('button', { name: /1 neuer Eintrag/ });
    await expect(banner).toBeVisible();
    await expect(tafelKarte(page, `eh-${neu}`)).toHaveCount(0);

    // ── 1. Nichts verschiebt sich.
    const messung = await ruheShifts(page);
    expect(messung.summe, `der Banner verschiebt Inhalt: ${bericht(messung)}`).toBeLessThanOrEqual(
      0.001,
    );
    const kopfDanach = (await kopf.boundingBox())!;
    expect(Math.abs(kopfDanach.y - kopfVorher.y), 'der Spaltenkopf rückt').toBeLessThanOrEqual(
      SUBPIXEL,
    );

    // ── 2. Die Pille liegt über den Köpfen und obenauf.
    const pille = (await banner.boundingBox())!;
    expect(pille.y, 'die Pille beginnt über der Tafel').toBeGreaterThanOrEqual(
      kopfDanach.y - SUBPIXEL,
    );
    expect(pille.y, 'die Pille beginnt nicht unter dem Kopf').toBeLessThan(
      kopfDanach.y + kopfDanach.height,
    );
    const obenauf = await page.evaluate(() => {
      const knopf = document.querySelector('[data-lfh="tafel-banner-pille"] button')!;
      const r = knopf.getBoundingClientRect();
      return knopf.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    expect(obenauf, 'der Spaltenkopf deckt die Pille').toBe(true);

    // ── 3. Klick gibt frei.
    await banner.click();
    await expect(tafelKarte(page, `eh-${neu}`)).toBeVisible();
    await expect(banner).toHaveCount(0);
  });
}

import { anmelden, demoEinsatz, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Zeiten und Kürzel“ (`docs/anwender/kapitel/zeiten-und-kuerzel.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep zeiten-und-kuerzel`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   staerke.png  frontend/src/kraefte/Verdichtungszeile.tsx (Form `meta` im Kopf von pages/FahrzeugePage.tsx),
 *                frontend/src/anzeige/staerke.ts
 */

const KAPITEL = 'zeiten-und-kuerzel';

test.describe(KAPITEL, () => {
  test('Stärke mit Schreibweise', async ({ page }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    const demo = await demoEinsatz(page);
    // Die Seite „Einheiten“ ist seit LLH-2542 die Tafel; die Fahrzeugseite trägt dieselbe Meta.
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge`);
    // Die Stärke steht seit LLH-1786 als Meta im Seitenkopf; fotografiert wird die Meta-Gruppe.
    const zeile = page.locator('[data-lfh="seitenkopf"] .lfh-seitenkopf__meta');
    await expect(zeile).toContainText('Stärke F/UF/M//Σ');
    await expect(zeile.locator('strong')).toHaveText(/^\d+\/\d+\/\d+\/\/\d+$/);
    await fotografiere(zeile, KAPITEL, 'staerke');
  });
});

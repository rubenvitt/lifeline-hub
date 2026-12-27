import { anmelden, expect, fotografiere, skizze, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Instanzkopplung“ (`docs/anwender/kapitel/instanzkopplung.md`): ein Foto
 * und vier Skizzen (LLH-2273, LLH-2490). Eine zweite Installation gibt es im Bildlauf nicht; Spiegel,
 * Anträge und Führungswechsel zeigen darum die Skizzen, nicht Fotos.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/instanzkopplung.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   code-einloesen.png     frontend/src/instanz/InstanzkopplungSeite.tsx (Dialog „Code einlösen“)
 *
 * Skizzen (Quelle `docs/anwender/skizzen/instanzkopplung/<name>.svg`) — wer das beschriebene
 * Verhalten ändert, zieht Kapitel und Skizze nach:
 *   skizze-wer-fuehrt-wann.png  Hintergrund „Wer führt wann“ (src/instanz/fuehrung/,
 *                          crates/lifeline-fachmodule/src/instanz/spiegel/lebensende.rs, crates/lifeline-fachmodule/src/einsatz/abraeumen.rs)
 *   skizze-kopplung.png    Hintergrund „Wer sich bei wem meldet“ (crates/lifeline-fachmodule/src/instanz/melden.rs)
 *   skizze-spiegel.png     Hintergrund „Spiegel“ (src/instanz/spiegel/)
 *   skizze-fuehrung.png    Hintergrund „Führung je Einsatz“ (src/instanz/fuehrung/)
 */

const KAPITEL = 'instanzkopplung';

test.describe(KAPITEL, () => {
  test('Code einlösen', async ({ page }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    await page.goto('/admin/einstellungen/instanzkopplung');
    await expect(page.locator('[data-lfh="instanz-fingerabdruck"]')).toBeVisible();
    await page.locator('[data-lfh="instanz-code-einloesen"]').click();
    const dialog = page.getByRole('dialog', { name: 'Code einlösen' });
    await dialog.getByLabel('Adresse der anderen Instanz').fill('https://hub.example.org');
    await dialog.getByLabel('Kopplungscode').fill('K7QM-2XPA-9DRT-4HWN');
    await fotografiere(dialog, KAPITEL, 'code-einloesen');
  });

  test('Skizze Wer führt wann', async ({ page }) => {
    await skizze(page, KAPITEL, 'wer-fuehrt-wann');
  });

  test('Skizze Kopplung und Melden', async ({ page }) => {
    await skizze(page, KAPITEL, 'kopplung');
  });

  test('Skizze Spiegel und Antrag', async ({ page }) => {
    await skizze(page, KAPITEL, 'spiegel');
  });

  test('Skizze Führungswechsel mit Notübernahme', async ({ page }) => {
    await skizze(page, KAPITEL, 'fuehrung');
  });
});

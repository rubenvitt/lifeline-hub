import { request, type Page } from '@playwright/test';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Helfer anmelden“ (`docs/anwender/kapitel/helfer-anmelden.md`), nur die
 * Abläufe der Einsatzleitung im Web; die Bilder der Helfer-App entstehen nicht hier. Die Spec
 * schaltet die Ortung der Organisation über die API ein (D3); ohne sie ist „Helfer einladen“
 * gesperrt. Den wartenden Helfer meldet sie wie die App an: Einladung als Einsatzleitung, Einlösen
 * ohne Sitzung über `POST /api/devices/helpers/redeem` (wie `tests/helfer.rs`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/helfer-anmelden.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   einladung.png        frontend/src/pages/einstellungen/EinsatzHelfer.tsx (Dialog „Helfer anmelden“)
 *   wartende-helfer.png  frontend/src/pages/einstellungen/EinsatzHelfer.tsx,
 *                        frontend/src/pages/einstellungen/helferKern.ts
 */

const KAPITEL = 'helfer-anmelden';
const HELFER = 'Max M.';
const ZIEL = 'Logistiktrupp';

/** „Ortung im Einsatz“ der Organisation einschalten (Verwaltung, „Einsatz-Vorgaben“). */
async function ortungEinschalten(page: Page) {
  await fuelle(page, 'put', '/api/org-settings', { ortung_im_einsatz: true });
}

/** Bereich „Helfer“ in den Einstellungen des Einsatzes, unter „Geräte“. */
async function helferBereich(page: Page, einsatz: number) {
  await page.goto(`/einsaetze/${einsatz}/einstellungen/geraete`);
  const bereich = page.locator('section#helfer');
  await expect(bereich.getByRole('button', { name: 'Helfer einladen' })).toBeEnabled();
  return bereich;
}

test.describe(KAPITEL, () => {
  test('Dialog „Helfer anmelden“ mit QR-Code', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await ortungEinschalten(page);
    await uhrAnhalten(page);
    const bereich = await helferBereich(page, demo.id);
    await bereich.getByRole('button', { name: 'Helfer einladen' }).click();
    const einladen = page.getByRole('dialog', { name: 'Helfer einladen' });
    await expect(einladen.getByTitle('4 Stunden')).toBeVisible();
    await einladen.getByRole('button', { name: 'Einladen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Helfer anmelden' });
    await expect(dialog.locator('[data-lfh="helfer-code"]')).toBeVisible();
    await expect(dialog.locator('svg').first()).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'einladung');

    // Nachgeklickt: danach zeigt der Bereich nur noch „Einladung gültig bis …“.
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(bereich.getByText(/^Einladung gültig bis/)).toBeVisible();
  });

  test('Wartender Helfer, bestätigen oder ablehnen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await ortungEinschalten(page);
    const einheiten = (await (
      await page.request.get(`/api/incidents/${demo.id}/units`)
    ).json()) as { id: number; name: string }[];
    const ziel = einheiten.find((e) => e.name === ZIEL);
    expect(ziel, `${ZIEL} im Demo-Einsatz`).toBeDefined();
    const einladung = await fuelle<{ code: string }>(
      page,
      'post',
      `/api/incidents/${demo.id}/helpers/invitations`,
      {},
    );
    // Die App meldet sich ohne Sitzung an; mit der des Admins lehnte der Server ab (409).
    const app = await request.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      await fuelle(app, 'post', '/api/devices/helpers/redeem', {
        code: einladung.code,
        display_name: HELFER,
        target: { kind: 'unit', id: ziel!.id },
      });
    } finally {
      await app.dispose();
    }

    await uhrAnhalten(page);
    const bereich = await helferBereich(page, demo.id);
    const wartend = bereich.locator('[data-lfh="helfer-gruppe-wartet"]');
    await expect(wartend.locator('[data-lfh="helfer-name"]')).toHaveText([HELFER]);
    await expect(wartend.getByRole('button', { name: 'Bestätigen …' })).toBeVisible();
    await expect(wartend.getByRole('button', { name: 'Ablehnen' })).toBeVisible();
    await expect(page.getByText('1 Helfer wartet auf Bestätigung')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(bereich, KAPITEL, 'wartende-helfer');

    // Nachgeklickt: „Bestätigen …“ öffnet die Maske mit dem Ziel des Helfers.
    await wartend.getByRole('button', { name: 'Bestätigen …' }).click();
    const maske = page.getByRole('dialog', { name: `Helfer bestätigen — ${HELFER}` });
    await expect(maske.getByTitle(ZIEL)).toBeVisible();
  });
});

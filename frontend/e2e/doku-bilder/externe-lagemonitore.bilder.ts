import type { APIRequestContext, Page } from '@playwright/test';
import {
  finishRedeem,
  generateKey,
  prepareRedeem,
  signRequest,
} from '../../../docs/api/clients/typescript/machineClient';
import {
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  skizze,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Externe Lagemonitore“ (`docs/anwender/kapitel/externe-lagemonitore.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/externe-lagemonitore.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   anbindung-anlegen.png  frontend/src/pages/einstellungen/Anbindungen.tsx,
 *                          frontend/src/pages/einstellungen/AnbindungDialoge.tsx (Dialog
 *                          „Anbindung anlegen“ mit „Lage lesen“)
 *   freigabe.png           frontend/src/pages/einstellungen/EinsatzAnbindungen.tsx (Paneel
 *                          „Anbindungen“ der Seite „Geräte“, Schalter an)
 *
 * Skizzen (Quelle `docs/anwender/skizzen/externe-lagemonitore/<name>.svg`, LLH-2388) — wer das
 * beschriebene Verhalten ändert, zieht Kapitel und Skizze nach:
 *   skizze-einsatz.png     Hintergrund „Ein Monitor, ein Einsatz“ (src/routes/einsatz_anbindungen.rs)
 *   skizze-inhalt.png      Hintergrund „Was der Monitor erhält“ (crates/lifeline-fachmodule/src/public_api/lage.rs)
 *   skizze-spiegel.png     Hintergrund „Einsatz, den eine andere Instanz führt“
 *                          (src/routes/einsatz_anbindungen.rs, crates/lifeline-fachmodule/src/public_api/lage.rs)
 *
 * Der Monitor ist eine Anbindung, die der Spec über die API anlegt und mit dem
 * TypeScript-Referenz-Client einlöst (wie `e2e/anbindungen.spec.ts`); ein signierter Abruf der
 * Lage zeigt danach „zuletzt …“ an der Zeile.
 */

const KAPITEL = 'externe-lagemonitore';
const MONITOR = 'FüKW Monitor';

/**
 * Legt die Anbindung „FüKW Monitor“ an und löst ihren Code als Monitor ein (`monitor`: Kontext ohne
 * Sitzung); gibt die Einlösung zurück.
 */
async function monitorAnbinden(page: Page, monitor: APIRequestContext) {
  const neu = await fuelle<{ code: string }>(page, 'post', '/api/admin/integrations', {
    name: MONITOR,
    scopes: ['lage:read'],
    gueltig_bis: null,
  });
  const schluessel = await generateKey();
  const { derivation, request: einloesen } = await prepareRedeem(neu.code, schluessel);
  const antwort = await monitor.post('/api/v1/access/redeem', { data: einloesen });
  expect(antwort.status(), 'Code eingelöst').toBe(200);
  const basis = test.info().project.use.baseURL!;
  return finishRedeem(derivation, schluessel, basis, await antwort.json());
}

test.describe(KAPITEL, () => {
  test('Dialog „Anbindung anlegen“', async ({ page }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    await page.goto('/admin/einstellungen/anbindungen');
    await page.getByRole('button', { name: 'Anbindung anlegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Anbindung anlegen' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill(MONITOR);
    const lageLesen = dialog.getByRole('checkbox', { name: /Lage lesen/ });
    await lageLesen.click();
    await expect(lageLesen).toBeChecked();
    await fotografiere(dialog, KAPITEL, 'anbindung-anlegen');
  });

  test('Paneel „Anbindungen“ mit eingeschaltetem Monitor', async ({ page, request }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const cred = await monitorAnbinden(page, request);

    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/geraete`);
    const paneel = page.getByRole('region', { name: 'Anbindungen', exact: true });
    const schalter = paneel.getByRole('switch', {
      name: `Anbindung ${MONITOR} liest diesen Einsatz`,
    });
    await expect(schalter).not.toBeChecked();
    await schalter.click();
    await expect(schalter).toBeChecked();

    // Der Monitor liest einmal, wie im Betrieb; danach nennt die Zeile „zuletzt …“.
    const pfad = '/api/v1/situation?karte=none';
    const auth = await signRequest(
      cred,
      'GET',
      pfad,
      new TextEncoder().encode(''),
      Math.floor(Date.now() / 1000),
      `doku-lage-${Date.now()}`,
    );
    const lage = await request.get(pfad, { headers: { authorization: auth } });
    expect(lage.status(), 'Monitor liest die Lage').toBe(200);
    expect(((await lage.json()) as { einsatz: { id: number } | null }).einsatz?.id).toBe(demo.id);

    await page.reload();
    const zustand = paneel.locator('[data-lfh="einsatz-anbindung-zustand"]');
    await expect(zustand).toContainText('liest diesen Einsatz');
    await expect(zustand).toContainText('zuletzt');
    await fotografiere(paneel, KAPITEL, 'freigabe');
  });

  test('Skizze ein Monitor, ein Einsatz', async ({ page }) => {
    await skizze(page, KAPITEL, 'einsatz');
  });

  test('Skizze was der Monitor erhält', async ({ page }) => {
    await skizze(page, KAPITEL, 'inhalt');
  });

  test('Skizze Monitor an einem Spiegel', async ({ page }) => {
    await skizze(page, KAPITEL, 'spiegel');
  });
});

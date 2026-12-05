import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { anmelden, apiAlsAdmin, demoEinsatz, expect, fuelle, test, uhrAnhalten } from './kern';

/** Wegwerf-Spec: Bilder der Änderung für den PR von LLH-2412, wird nach dem Lauf gelöscht. */

const ZIEL = fileURLToPath(new URL('../../../pr-bilder/sw2emihg/', import.meta.url));
const DEMO_BR = 'Parkplatz Stadion Nord';

async function bild(ziel: Locator | Page, name: string) {
  mkdirSync(ZIEL, { recursive: true });
  await ziel.screenshot({ path: join(ZIEL, `${name}.png`), animations: 'disabled' });
}

async function demoBrId(page: Page, einsatzId: number): Promise<number> {
  const antwort = await page.request.get(`/api/incidents/${einsatzId}/staging-areas`);
  const raeume = (await antwort.json()) as { id: number; bezeichnung: string }[];
  const br = raeume.find((r) => r.bezeichnung === DEMO_BR);
  expect(br).toBeDefined();
  return br!.id;
}

test.describe('zz-sw2emihg', () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const raeume = (await (
        await api.get(`/api/incidents/${demo.id}/staging-areas`)
      ).json()) as { id: number; bezeichnung: string }[];
      const br = raeume.find((r) => r.bezeichnung === DEMO_BR)!;
      if (raeume.some((r) => r.bezeichnung === 'BR Ost')) return;
      await fuelle(api, 'post', `/api/incidents/${demo.id}/staging-areas`, {
        bezeichnung: 'BR Ost',
        standort: 'Sportplatz Ost',
      });
      const basis = `/api/incidents/${demo.id}/resource-requests`;
      const rtw = await fuelle<{ id: number }>(api, 'post', basis, {
        art: 'RTW',
        anzahl: 2,
        bezeichnung: 'Verstärkung Deich Nord',
        ziel_br_id: br.id,
        adressat_kategorie: 'leitstelle',
        adressat_bezeichnung: 'Leitstelle Musterstadt',
        prioritaet: 'dringend',
      });
      await fuelle(api, 'post', `${basis}/${rtw.id}/commitment`, {
        anzahl: 2,
        rufnamen: ['Rotkreuz Musterstadt 83-2', 'Rotkreuz Musterstadt 83-3'],
        eintreffen_erwartet_at: new Date(Date.now() + 25 * 60_000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' '),
      });
      await fuelle(api, 'post', basis, {
        art: 'Tauchpumpen',
        anzahl: 4,
        bezeichnung: 'Pumpen für den Keller Lindenstraße',
        ziel_br_id: br.id,
        adressat_kategorie: 'uebergeordnet',
        adressat_bezeichnung: 'Kreisbereitschaftsleitung',
        prioritaet: 'normal',
      });
    } finally {
      await api.dispose();
    }
  });

  test('BR-Detail mit erwarteten Nachforderungen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const brId = await demoBrId(page, demo.id);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${brId}`);
    const sektion = page.getByTestId('br-nachforderungen');
    await expect(sektion).toContainText('Verstärkung Deich Nord');
    await page.mouse.move(0, 0);
    await bild(sektion, 'br-erwartet');
    await bild(page, 'br-detail');
  });

  test('Liste mit Spalte Erwartet', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.setViewportSize({ width: 1800, height: 700 });
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/liste`);
    await expect(page.getByRole('columnheader', { name: /Erwartet/ })).toBeVisible();
    await page.mouse.move(0, 0);
    await bild(page.locator('.ant-table-wrapper').first(), 'liste-erwartet');
  });

  test('Sprung in die Nachforderung mit vorbelegtem Wohin', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const brId = await demoBrId(page, demo.id);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/bereitstellungsraeume/${brId}`);
    await page.getByText('Nachforderung für diesen BR').click();
    await expect(page.getByLabel('Wohin')).toHaveValue(DEMO_BR);
    await page.mouse.move(0, 0);
    await bild(page, 'formular-vorbelegt');
  });

  test('Wohin bietet „als Bereitstellungsraum anlegen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/nachforderungen?neu=1`);
    const wohin = page.getByLabel('Wohin');
    await wohin.fill('BR Feuerwache Süd');
    const eintrag = page.getByText('„BR Feuerwache Süd“ als Bereitstellungsraum anlegen');
    await expect(eintrag).toBeVisible();
    // Einblendung der Auswahl abwarten (rc-motion), sonst steht sie noch auf scale(0).
    await page.waitForFunction(
      () => !document.querySelector('[class*="-appear"], [class*="-enter"]'),
    );
    await page.waitForTimeout(300);
    await bild(page, 'wohin-anlegen');
  });
});

import type { Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Tiere“ (`docs/anwender/kapitel/tiere.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep tiere`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   liste.png         frontend/src/pages/TierePage.tsx
 *   erfassen.png      frontend/src/pages/TierePage.tsx
 *   verbleib.png      frontend/src/pages/TiereDetailPage.tsx
 *
 * Daten: die Übungslage bringt eine aufgenommene Katze („Minka“, Halter eine betroffene Person)
 * und einen vermissten Hund („Bello“) mit. Es fehlt nur ein abgeschlossenes Tier; das Kaninchen
 * „Hoppel“ kommt per API dazu (D3), je Name geprüft. Der Verbleib zeigt „Minka“, damit „an Halter
 * übergeben“ den bekannten Halter vorbelegt.
 */

const KAPITEL = 'tiere';

interface Tier {
  id: number;
  rufname: string | null;
  status: string;
}

async function tiereLesen(page: Page, basis: string): Promise<Tier[]> {
  return (await (await page.request.get(basis)).json()) as Tier[];
}

/**
 * Ergänzt, was der Übungslage für die Bilder fehlt, je Rufname und nur einmal je Lauf (die
 * Datenbank gilt für alle Tests eines Laufs). Prüft, dass die Tiere der Lage da sind.
 */
async function tiereErgaenzen(page: Page, einsatzId: number): Promise<Tier[]> {
  const basis = `/api/incidents/${einsatzId}/animals`;
  const vorhanden = await tiereLesen(page, basis);
  const minka = vorhanden.find((t) => t.rufname === 'Minka');
  const bello = vorhanden.find((t) => t.rufname === 'Bello');
  expect(minka?.status, 'Katze „Minka“ der Übungslage').toBe('aktiv');
  expect(bello?.status, 'Hund „Bello“ der Übungslage').toBe('vermisst');
  let hoppel = vorhanden.find((t) => t.rufname === 'Hoppel');
  hoppel ??= await fuelle<Tier>(page, 'post', basis, {
    spezies: 'kleintier',
    rufname: 'Hoppel',
    rasse_beschreibung: 'Zwergkaninchen',
    antreff_ort: 'Mühlbachweg 7, Keller',
  });
  if (hoppel.status !== 'abgeschlossen') {
    await fuelle(page, 'post', `${basis}/${hoppel.id}/status`, {
      status: 'abgeschlossen',
      abschluss_grund: 'uebergabe_tierheim',
      abschluss_ziel: 'Tierheim Musterstadt',
    });
  }
  return tiereLesen(page, basis);
}

test.describe(KAPITEL, () => {
  test('Liste der Tiere in der Sicht „Alle“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await tiereErgaenzen(page, demo.id);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/tiere`);
    await page.getByRole('radio', { name: 'Alle', exact: true }).click();
    for (const rufname of ['Minka', 'Bello', 'Hoppel']) {
      await expect(page.getByText(rufname).first()).toBeVisible();
    }
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'liste');
  });

  test('Dialog „Tier erfassen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/tiere`);
    await page.getByRole('button', { name: 'Tier erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Tier erfassen' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Spezies' }), 'Katze');
    await dialog.getByLabel('Rufname').fill('Felix');
    await dialog.getByLabel('Fundort').fill('Mühlbachweg 14, Dachboden');
    await dialog.getByRole('button', { name: 'Weitere Angaben' }).click();
    await dialog.getByLabel('Rasse / Beschreibung').fill('Hauskatze');
    await dialog.getByLabel('Notiz').fill('verängstigt, Transportbox nötig');
    await dialog.getByLabel('Notiz').blur();
    await fotografiere(dialog, KAPITEL, 'erfassen');
  });

  test('Dialog „Verbleib von T-…“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const tiere = await tiereErgaenzen(page, demo.id);
    const minka = tiere.find((t) => t.rufname === 'Minka')!;
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/tiere/${minka.id}`);
    await page.getByRole('button', { name: 'Verbleib erfassen' }).click();
    const dialog = page.getByRole('dialog', { name: /^Verbleib von T-/ });
    await waehleIn(dialog.getByRole('combobox', { name: 'Verbleib' }), 'an Halter übergeben');
    // Der bekannte Halter steht schon darin (Kapitel, „Den Verbleib eines Tiers erfassen“).
    await expect(dialog.getByLabel('Übergeben an / Ort')).toHaveValue(/^R-\d+$/);
    await dialog.getByLabel('Übergeben an / Ort').blur();
    await fotografiere(dialog, KAPITEL, 'verbleib');
  });
});

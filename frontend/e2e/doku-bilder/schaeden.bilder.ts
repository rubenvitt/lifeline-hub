import type { Page } from '@playwright/test';
import { waehleIn, waehleStehend, zeigtWahl } from '../auswahl-kern';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Schäden“ (`docs/anwender/kapitel/schaeden.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep schaeden`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   liste.png       frontend/src/pages/SchaedenPage.tsx
 *   erfassen.png    frontend/src/pages/schaeden/SchadenErfassenModal.tsx, GefahrAuswahl.tsx
 *   uebergeben.png  frontend/src/pages/SchaedenDetailPage.tsx
 *
 * Daten: die Übungslage bringt einen offenen, verorteten Schaden mit Gefahr („Mühlbachweg 31,
 * Keller“, Heizöl) und einen übergebenen („Mühlbachweg zwischen Brücke und Wehr“) mit. Es fehlt
 * nur ein abgeschlossener Schaden; die Gartenmauer „Uferstraße 6“ kommt per API dazu (D3), je Ort
 * geprüft. Übergeben wird der Heizölschaden der Lage.
 */

const KAPITEL = 'schaeden';

interface Schaden {
  id: number;
  ort: string;
  status: string;
}

const OEL = 'Mühlbachweg 31, Keller';
const STRASSE = 'Mühlbachweg zwischen Brücke und Wehr';
const MAUER = 'Uferstraße 6';

async function schaedenLesen(page: Page, basis: string): Promise<Schaden[]> {
  return (await (await page.request.get(basis)).json()) as Schaden[];
}

/**
 * Ergänzt, was der Übungslage für die Bilder fehlt, je Ort und nur einmal je Lauf (die Datenbank
 * gilt für alle Tests eines Laufs). Prüft, dass die Schäden der Lage da sind.
 */
async function schaedenErgaenzen(page: Page, einsatzId: number): Promise<Schaden[]> {
  const basis = `/api/incidents/${einsatzId}/damages`;
  const vorhanden = await schaedenLesen(page, basis);
  expect(vorhanden.find((s) => s.ort === OEL)?.status, `Schaden „${OEL}“ der Übungslage`).toBe(
    'offen',
  );
  expect(
    vorhanden.find((s) => s.ort === STRASSE)?.status,
    `Schaden „${STRASSE}“ der Übungslage`,
  ).toBe('uebergeben');
  let mauer = vorhanden.find((s) => s.ort === MAUER);
  mauer ??= await fuelle<Schaden>(page, 'post', basis, {
    typ: 'sachschaden',
    ausmass: 'gering',
    ort: MAUER,
    beschreibung: 'Gartenmauer teilweise eingestürzt, keine Gefahr für Passanten',
  });
  if (mauer.status !== 'abgeschlossen') {
    await fuelle(page, 'post', `${basis}/${mauer.id}/close`, {
      abschluss_grund: 'kein_handlungsbedarf',
    });
  }
  return schaedenLesen(page, basis);
}

test.describe(KAPITEL, () => {
  test('Liste der Schäden in der Sicht „Alle“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await schaedenErgaenzen(page, demo.id);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/schaeden`);
    await page.getByRole('radio', { name: 'Alle', exact: true }).click();
    for (const ort of [OEL, STRASSE, MAUER]) {
      await expect(page.getByText(ort).first()).toBeVisible();
    }
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'liste');
  });

  test('Dialog „Schaden erfassen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/schaeden`);
    await page.getByRole('button', { name: 'Schaden erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Schaden erfassen' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Typ' }), 'Sachschaden');
    await waehleIn(dialog.getByRole('combobox', { name: 'Ausmaß' }), 'mittel');
    await dialog.getByLabel('Ort').fill('Mühlbachweg 18');
    // Gesucht statt geblättert: unter dem Ortsfeld (LLH-1121) bleibt der Liste weniger Höhe, und
    // die virtuelle Liste rendert „Elektrizität“ erst nach dem Scrollen.
    const gefahr = dialog.getByRole('combobox', { name: 'Gefahr' });
    await gefahr.click();
    await gefahr.fill('Elektri');
    await waehleStehend(page, 'Elektrizität');
    await zeigtWahl(gefahr, 'Elektrizität');
    await dialog.getByLabel('Ort').blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'erfassen');
  });

  test('Dialog „Schaden übergeben“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const schaeden = await schaedenErgaenzen(page, demo.id);
    const oel = schaeden.find((s) => s.ort === OEL)!;
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/schaeden/${oel.id}`);
    await page.getByRole('button', { name: 'Schaden übergeben', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Schaden übergeben' });
    await dialog.getByLabel('Übergeben an').fill('Untere Wasserbehörde');
    await dialog.getByLabel('Übergeben an').blur();
    await fotografiere(dialog, KAPITEL, 'uebergeben');
  });
});

import type { Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Lagemeldungen“ (`docs/anwender/kapitel/lagemeldungen.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep lagemeldungen`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   in-die-lage-uebernehmen.png  frontend/src/meldungen/LagerelevantModal.tsx
 *   lagemeldungen.png            frontend/src/pages/LagemeldungenPage.tsx
 *   lagemeldung-erfassen.png     frontend/src/pages/LagemeldungenPage.tsx (Dialog „Lagemeldung
 *                                erfassen“, frontend/src/meldungen/MeldungFormular.tsx)
 *
 * Die Demo enthält drei Meldungen der Art Lagemeldung; sie stehen ab der Anlage in der Lage. Der
 * Dialog-Test übernimmt eine weitere, verortete über die Oberfläche, der Zeitleisten-Test drei
 * weitere über `POST …/reports/{mid}/situation-relevant`, eine davon verortet. Die verortete zeigt
 * keinen Ortsnamen, nur die Peilung: der Geocoder zeigt im Bildlauf auf Loopback (LLH-2063).
 */

const KAPITEL = 'lagemeldungen';

interface Meldung {
  id: number;
  lfd_nr: number;
  inhalt: string;
  lagerelevant: boolean;
  meldungsart: string;
}

/**
 * Offene Meldungen der Demo, die noch nicht in der Lage stehen: Lagemeldungen zuerst, dann
 * nach laufender Nummer.
 */
async function offeneMeldungen(page: Page, einsatzId: number): Promise<Meldung[]> {
  const antwort = await page.request.get(`/api/incidents/${einsatzId}/reports`);
  expect(antwort.ok()).toBe(true);
  const liste = (await antwort.json()) as Meldung[];
  const offen = liste
    .filter((m) => !m.lagerelevant)
    .sort(
      (a, b) =>
        Number(b.meldungsart === 'lagemeldung') - Number(a.meldungsart === 'lagemeldung') ||
        a.lfd_nr - b.lfd_nr,
    );
  expect(offen.length, 'Demo mit zu wenigen offenen Meldungen').toBeGreaterThanOrEqual(3);
  return offen;
}

test.describe(KAPITEL, () => {
  test('Dialog „In die Lage übernehmen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    // Eine noch nicht übernommene: die Lagemeldungen der Demo stehen schon in der Lage.
    const [ziel] = await offeneMeldungen(page, demo.id);
    await page.goto(`/einsaetze/${demo.id}/meldungen`);
    // Ab drei Aktionen bündelt die Karte sie in einem Menü; eine neue Meldung hat mehr als drei.
    await page.getByRole('button', { name: `Aktionen zu Meldung ${ziel.lfd_nr}` }).click();
    await page.getByRole('menuitem', { name: 'In die Lage übernehmen' }).click();
    const dialog = page.getByRole('dialog', { name: 'In die Lage übernehmen' });
    // Vorbelegt mit dem Inhalt der Meldung.
    await expect(dialog.getByLabel('Lage-Text')).not.toHaveValue('');
    await dialog.getByLabel('Lage-Text').blur();
    await fotografiere(dialog, KAPITEL, 'in-die-lage-uebernehmen');
    // Ablauf weiter: verorten (im Gebiet des Demo-Szenarios) und übernehmen.
    await dialog.getByLabel('Ort (optional)').fill('50.9558, 10.2497');
    await dialog.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.ant-message').getByText('In die Lage übernommen')).toBeVisible();
  });

  test('Zeitleiste der Lagemeldungen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const offen = await offeneMeldungen(page, demo.id);
    // Eine verortet (in der Unterstadt des Demo-Szenarios), eine mit eigenem Lage-Text.
    await fuelle(
      page,
      'post',
      `/api/incidents/${demo.id}/reports/${offen[0].id}/situation-relevant`,
      {
        lat: 50.952,
        lon: 10.246,
      },
    );
    await fuelle(
      page,
      'post',
      `/api/incidents/${demo.id}/reports/${offen[1].id}/situation-relevant`,
      {},
    );
    await fuelle(
      page,
      'post',
      `/api/incidents/${demo.id}/reports/${offen[2].id}/situation-relevant`,
      {
        text: offen[2].inhalt,
      },
    );
    // Das Bild zeigt nur, was der Server selbst rechnet (die Peilung, sofern ein verorteter Bezug
    // in der Nähe ist): der Geocoder zeigt im Bildlauf auf Loopback (`e2e/geocoder-kern.ts`).
    await uhrAnhalten(page);
    const ortVorschau = page.waitForResponse((r) => r.url().includes('/place-preview'));
    await page.goto(`/einsaetze/${demo.id}/lagemeldungen`);
    // Dazu kommen die Übergabe aus dem Dialog-Test davor (dieselbe Datenbank) und die
    // drei Lagemeldungen der Demo (seit der Rettungshundegruppe, 5727890fb).
    const eintraege = page.getByRole('region', { name: 'Lagemeldungen' }).getByRole('listitem');
    await expect(eintraege).toHaveCount(7);
    await expect(page.getByText('7 Lagemeldungen')).toBeVisible();
    await ortVorschau;
    await expect(page.getByText('Ort wird ermittelt …')).toHaveCount(0);
    await fotografiere(page, KAPITEL, 'lagemeldungen');
    // Ablauf weiter: suchen, Ort, Herkunft, Sprung zur Quellmeldung.
    const suche = page.getByPlaceholder('Meldungstext, Absender oder Nr.');
    await suche.fill('Kellerabgang');
    await expect(eintraege).toHaveCount(1);
    await suche.fill('');
    await waehleIn(page.getByRole('combobox', { name: 'Ort' }), 'Mit Koordinaten');
    await expect(eintraege).toHaveCount(2);
    await expect(page.getByText('2 von 7 Lagemeldungen')).toBeVisible();
    await waehleIn(page.getByRole('combobox', { name: 'Ort' }), 'Alle Orte');
    await waehleIn(page.getByRole('combobox', { name: 'Herkunft' }), 'Übernommen');
    await expect(eintraege).toHaveCount(4);
    await eintraege
      .first()
      .getByRole('link', { name: /^Meldung #\d+/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`/einsaetze/${demo.id}/meldungen`));
  });

  test('Lagemeldung erfassen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/lagemeldungen`);
    await page.getByRole('button', { name: 'Lagemeldung erfassen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Lagemeldung erfassen' });
    await dialog
      .getByRole('textbox', { name: 'Inhalt / Wortlaut' })
      .fill('Pegel Mühlbach 2,40 m, steigt weiter. Deich an der Unterstadt hält.');
    await dialog.getByRole('combobox', { name: 'Absender' }).fill('EA Unterstadt');
    await dialog.getByRole('combobox', { name: 'Absender' }).blur();
    await fotografiere(dialog, KAPITEL, 'lagemeldung-erfassen');
    // Ablauf weiter: erfassen; die neue steht in der Zeitachse.
    await dialog.getByRole('button', { name: 'Erfassen', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page
        .getByRole('region', { name: 'Lagemeldungen' })
        .getByText('Pegel Mühlbach 2,40 m', { exact: false }),
    ).toBeVisible();
  });
});

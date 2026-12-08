import { offeneAuswahl, stehendeAuswahl } from '../auswahl-kern';
import {
  anmelden,
  apiAlsAdmin,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Einsatzrollen“ (`docs/anwender/kapitel/einsatzrollen.md`, LLH-2282).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep einsatzrollen`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   rolle-anlegen.png  frontend/src/admin/einsatzrollen/RechteMatrix.tsx,
 *                      frontend/src/admin/einsatzrollen/rechteMenge.ts (Kategorien, Teilzustand),
 *                      frontend/src/einsatz/modulRegistry.ts (Kategorien und Module)
 *   rolle-zuweisen.png frontend/src/pages/MitgliederAbschnitt.tsx (Rollenauswahl),
 *                      frontend/src/einsatz/rollenOption.tsx, frontend/src/einsatz/rollenVokabular.ts
 *
 * Die Demo-Daten bringen keine eigene Rolle mit. Das erste Bild zeigt eine neue Rolle vor dem
 * Speichern; das zweite legt die Rolle „S2 Lage“ über die API an und löscht sie danach wieder.
 */

const KAPITEL = 'einsatzrollen';

/** Die Rolle der Bilder: schreibt in der Lagekarte, erfasst Meldungen, gehört zur Führung. */
const S2_LAGE = {
  name: 'S2 Lage',
  description: 'Lage führen, den Rest lesen',
  permissions: [
    'module:lagekarte:write',
    'module:meldungen:record',
    'module:meldungen:write',
    'incident:leadership',
  ],
};

test.describe(KAPITEL, () => {
  test('Neue Rolle mit Rechtematrix', async ({ page }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    await page.goto('/admin/stammdaten/einsatzrollen');
    await expect(page.getByRole('list', { name: 'Einsatzrollen' })).toBeVisible();
    await page.getByRole('button', { name: 'Neue Rolle' }).click();
    const editor = page.getByRole('region', { name: 'Neue Rolle' });
    await editor.getByLabel('Name').fill(S2_LAGE.name);
    await editor.getByLabel('Kurzbeschreibung').fill(S2_LAGE.description);
    const matrix = editor.getByRole('table', { name: 'Rechte in Modulen' });
    // Klicken und dann prüfen: die Matrix setzt ihre Kästchen erst nach dem Formularwert, und
    // `check()` sähe den Wechsel zu früh.
    for (const kaestchen of [
      matrix.getByRole('checkbox', { name: 'Lagekarte · Schreiben', exact: true }),
      matrix.getByRole('checkbox', { name: 'Meldungen · Schreiben', exact: true }),
      editor.getByRole('checkbox', { name: 'Zur Führung gehören' }),
    ]) {
      await kaestchen.click();
      await expect(kaestchen).toBeChecked();
    }
    await expect(
      editor.getByText('schreibt in 2 Modulen; gehört zur Führung', { exact: false }),
    ).toBeVisible();
    // Die ganze Tabelle ist höher als der Schirm: drei Kategorien zu, Lage und Kommunikation
    // bleiben offen. Fotografiert wird die Tabelle, nicht der Editor.
    for (const kategorie of ['Führung', 'Kräfte & Mittel', 'Betroffene & Schäden']) {
      const knopf = matrix.getByRole('button', { name: kategorie, exact: true });
      await knopf.click();
      await expect(knopf).toHaveAttribute('aria-expanded', 'false');
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(0, 0);
    await fotografiere(matrix, KAPITEL, 'rolle-anlegen');
  });

  test('Eigene Rolle im Reiter „Zugriff“ wählen', async ({ page }) => {
    const api = await apiAlsAdmin();
    // „den Rest lesen“: Lesen in allen Modulen des Katalogs (LLH-2526).
    const katalog = JSON.stringify(await (await api.get('/api/incident-roles/catalog')).json());
    const lesen = [...new Set(katalog.match(/module:[a-z-]+:read/g) ?? [])];
    const rolle = await fuelle<{ id: number }>(api, 'post', '/api/incident-roles', {
      ...S2_LAGE,
      permissions: [...lesen, ...S2_LAGE.permissions],
    });
    try {
      await anmelden(page);
      const demo = await demoEinsatz(page);
      await uhrAnhalten(page);
      await page.goto(`/einsaetze/${demo.id}/einstellungen/zugriff`);
      const zugriff = page.getByRole('region', { name: 'Zugriff' });
      // Die Rollenauswahl der Zeile zum Aufnehmen (die zweite Auswahl, nach „Benutzer …“).
      await zugriff.getByRole('combobox').nth(1).click();
      const liste = await stehendeAuswahl(page);
      await expect(liste.getByText(S2_LAGE.name)).toBeVisible();
      await page.mouse.move(0, 0);
      await fotografiere(liste, KAPITEL, 'rolle-zuweisen');
      await page.keyboard.press('Escape');
      await expect(offeneAuswahl(page)).toHaveCount(0);
    } finally {
      await fuelle(api, 'delete', `/api/incident-roles/${rolle.id}`);
      await api.dispose();
    }
  });
});

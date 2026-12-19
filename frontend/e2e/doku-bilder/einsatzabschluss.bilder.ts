import {
  KONTEXTE,
  anmelden,
  demoEinsatz,
  eintreffenVor,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Einsatz abschließen und Einsatzbericht“
 * (`docs/anwender/kapitel/einsatzabschluss.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep einsatzabschluss`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   bericht-bloecke.png   frontend/src/druck/einsatzbericht/Auswahlleiste.tsx
 *   bericht-kraefteverlauf.png  frontend/src/druck/einsatzbericht/Bloecke.tsx (Block
 *                         „Kräfteverlauf“, Bild aus frontend/src/kraefte/verlauf/VerlaufBild.tsx)
 *   abschluss-dialog.png  frontend/src/pages/einsatzdaten/EinsatzAbschlussDialog.tsx
 *                         (ListenAbschnitt aus components/instrument/ListenPaneel.tsx)
 *   wieder-oeffnen.png    frontend/src/pages/einsatzdaten/EinsatzWiedereroeffnenDialog.tsx
 *
 * Der Demo-Einsatz wird nie abgeschlossen: der Abschlussdialog bleibt offen, andere Kapitel
 * brauchen ihn laufend. Das Wiederöffnen zeigt ein eigener, über die API angelegter und
 * abgeschlossener Einsatz.
 */

const KAPITEL = 'einsatzabschluss';

test.describe(KAPITEL, () => {
  test('Einsatzbericht mit der Auswahl der Blöcke', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/bericht`);
    const bloecke = page.getByRole('region', { name: 'Blöcke' });
    await expect(bloecke.getByRole('checkbox', { name: 'Stammdaten' })).toBeChecked();
    await bloecke.getByText('Anlage Einheiten mit Einsatzzeiten').click();
    await expect(
      bloecke.getByRole('checkbox', { name: 'Anlage Einheiten mit Einsatzzeiten' }),
    ).toBeChecked();
    await expect(page.getByRole('heading', { name: 'Einsatzbericht', exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(bloecke, KAPITEL, 'bericht-bloecke');
  });

  test('Block „Kräfteverlauf“ im Einsatzbericht', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Demo-Lücke (D3): die Demo-Daten tragen keine Kräfte-Zeitachse. Wie im Kapitel „meldebild“
    // Alarmierung und Eintreffen für drei Einheiten nachtragen; der Lauf hat eine eigene Temp-DB.
    const jetzt = new Date();
    const draht = (zeit: Date) => zeit.toISOString().slice(0, 19).replace('T', ' ');
    const liste = await page.request.get(`/api/incidents/${demo.id}/units`);
    expect(liste.ok(), `Einheiten: ${liste.status()}`).toBe(true);
    const einheiten = (await liste.json()) as { id: number; name: string }[];
    const nachtrag = async (name: string, art: string, zeit: Date) => {
      const einheit = einheiten.find((e) => e.name === name);
      expect(einheit, `Einheit „${name}“ im Demo-Einsatz`).toBeDefined();
      await fuelle(page, 'post', `/api/incidents/${demo.id}/units/${einheit!.id}/timeline`, {
        art,
        zeitpunkt_at: draht(zeit),
      });
    };
    await nachtrag(
      'Sanitätszug Musterstadt',
      'alarmierung',
      new Date(jetzt.getTime() - 288 * 60_000),
    );
    await nachtrag('Sanitätszug Musterstadt', 'eintreffen', eintreffenVor(jetzt, 178));
    await nachtrag('Rettungsstaffel', 'alarmierung', new Date(jetzt.getTime() - 287 * 60_000));
    await nachtrag('Rettungsstaffel', 'eintreffen', eintreffenVor(jetzt, 179));
    await nachtrag('Sanitätsgruppe UHS', 'eintreffen', eintreffenVor(jetzt, 175));
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten/bericht?bloecke=kraefteverlauf`);
    await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
      timeout: 30_000,
    });
    const block = page.locator('[data-lfh="einsatzbericht-block-kraefteverlauf"]');
    const ueberblick = block.locator(':scope > section').first();
    await expect(
      ueberblick.locator('[data-lfh="bericht-kraefteverlauf-bild"]').first(),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(ueberblick, KAPITEL, 'bericht-kraefteverlauf');
  });

  test('Dialog „Einsatz abschließen“ mit den offenen Punkten', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    // Der Dialog ist mit den offenen Punkten der Übungslage höher als der Fükw-Schirm; ein
    // höherer Schirm zeigt ihn ganz, statt dass die Aufnahme die Seite dahinter mitnimmt.
    await page.setViewportSize({ width: KONTEXTE.fuekw.width, height: 1400 });
    await page.goto(`/einsaetze/${demo.id}/einsatzdaten`);
    const abschluss = page.getByRole('region', { name: 'Einsatzabschluss' });
    await abschluss.getByRole('button', { name: 'Einsatz abschließen…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Einsatz abschließen' });
    await expect(dialog.getByRole('region', { name: 'Kräfte' })).toBeVisible();
    await dialog.getByRole('textbox', { name: /Zur Bestätigung/ }).fill(demo.bezeichnung);
    await expect(
      dialog.getByRole('button', { name: 'Einsatz abschließen', exact: true }),
    ).toBeEnabled();
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(dialog, KAPITEL, 'abschluss-dialog');
  });

  test('Dialog „Einsatz wieder öffnen“', async ({ page }) => {
    await anmelden(page);
    const einsatz = await fuelle<{ id: number }>(page, 'post', '/api/incidents', {
      bezeichnung: 'Ölspur B 27',
    });
    await fuelle(page, 'post', `/api/incidents/${einsatz.id}/close`);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${einsatz.id}/einsatzdaten`);
    const abschluss = page.getByRole('region', { name: 'Einsatzabschluss' });
    await abschluss.getByRole('button', { name: 'Einsatz wieder öffnen…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Einsatz wieder öffnen' });
    await dialog
      .getByRole('textbox', { name: 'Grund' })
      .fill('Versehentlich abgeschlossen, Nachalarmierung läuft noch');
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(dialog, KAPITEL, 'wieder-oeffnen');
  });
});

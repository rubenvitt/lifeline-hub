import { anmelden, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Rückmeldung geben“ (`docs/anwender/kapitel/rueckmeldung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep rueckmeldung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   hilfe-rueckmeldung.png  frontend/src/hilfe/HilfePage.tsx (Abschnitt „Rückmeldung und
 *                           Lizenzen“), frontend/src/hilfe/Hilfe.css
 *
 * Angemeldet wie eine Person im Browser: am gekoppelten Gerät fehlt der Rückmeldeweg, und solange
 * die Sitzung lädt, auch. Die Versionsnummer im Fuß ist die des Checkouts.
 */

const KAPITEL = 'rueckmeldung';

test.describe(KAPITEL, () => {
  test('Abschnitt „Fehler gefunden oder eine Idee?“ in der Übersicht der Hilfe', async ({
    page,
  }) => {
    await anmelden(page);
    await uhrAnhalten(page);
    await page.goto('/hilfe');
    const abschnitt = page.locator('[data-lfh="hilfe-rueckmeldung"]');
    await expect(abschnitt.getByRole('button', { name: /Rückmeldung geben/ })).toBeVisible();
    await expect(abschnitt.getByText('Fehler gefunden oder eine Idee?')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(abschnitt, KAPITEL, 'hilfe-rueckmeldung');
  });
});

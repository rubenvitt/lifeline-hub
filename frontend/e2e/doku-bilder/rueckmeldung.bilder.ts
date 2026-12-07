import { anmelden, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Rückmeldung geben“ (`docs/anwender/kapitel/rueckmeldung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep rueckmeldung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   hilfe-rueckmeldung.png  frontend/src/hilfe/HilfePage.tsx (Abschnitt „Rückmeldung und
 *                           Lizenzen“), frontend/src/hilfe/Hilfe.css
 *
 * Angemeldet wie eine Person im Browser; solange die Sitzung lädt, fehlt der Rückmeldeweg. Die
 * Versionsnummer in den Angaben und im Fuß ist die des Checkouts (LLH-2285: E-Mail statt Formular).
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
    await expect(abschnitt.getByRole('link', { name: 'E-Mail schreiben' })).toBeVisible();
    await expect(abschnitt.getByText('Fehler gefunden oder eine Idee?')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(abschnitt, KAPITEL, 'hilfe-rueckmeldung');
  });
});

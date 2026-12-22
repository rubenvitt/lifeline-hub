import type { Page } from '@playwright/test';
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
 * Bilder des Kapitels „Erinnerungen“ (`docs/anwender/kapitel/erinnerungen.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep erinnerungen`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   erinnerungen-liste.png   frontend/src/pages/ErinnerungenPage.tsx, frontend/src/erinnerung/ErinnerungKarte.tsx
 *   erinnerung-anlegen.png   frontend/src/erinnerung/ErinnerungFormular.tsx
 */

const KAPITEL = 'erinnerungen';
/** Die wiederkehrende Erinnerung im Bild; die Lage bringt keine mit. */
const WIEDERKEHRENDE = 'Lagemeldung aller Einsatzabschnitte';

/** Zeitpunkt `minuten` ab jetzt in der Form des Servers ('YYYY-MM-DD HH:MM', UTC). */
function inMinuten(minuten: number): string {
  return new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}

/** Öffnet die Erinnerungen des Demo-Einsatzes. */
async function erinnerungenOeffnen(page: Page) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  await uhrAnhalten(page);
  await page.goto(`/einsaetze/${demo.id}/erinnerungen`);
  await expect(page.getByRole('button', { name: 'Erinnerung anlegen', exact: true })).toBeVisible();
  await expect(page.getByText(WIEDERKEHRENDE)).toBeVisible();
}

test.describe(KAPITEL, () => {
  // Demo-Lücke (D3): die Lage trägt Erinnerungen, aber keine wiederkehrende. Nur anlegen, wenn
  // sie fehlt (je Titel geprüft): die Datenbank teilen alle Tests, und ein wiederholter Lauf
  // zeigte sie sonst doppelt (LLH-2513).
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    const demo = await demoEinsatz(api);
    const antwort = await api.get(`/api/incidents/${demo.id}/reminders`);
    expect(antwort.ok(), `Erinnerungen: ${antwort.status()}`).toBe(true);
    const vorhanden = (await antwort.json()) as { titel: string }[];
    if (vorhanden.some((e) => e.titel === WIEDERKEHRENDE)) {
      await api.dispose();
      return;
    }
    await fuelle(api, 'post', `/api/incidents/${demo.id}/reminders`, {
      titel: WIEDERKEHRENDE,
      beschreibung: 'Stand Kräfte, Betroffene und Schäden je Abschnitt abfragen.',
      faellig_at: inMinuten(45),
      intervall_minuten: 60,
      empfaenger_funktion: 'S2',
    });
    await api.dispose();
  });

  test('Offene Erinnerungen mit Fälligkeit und Intervall', async ({ page }) => {
    await erinnerungenOeffnen(page);
    await fotografiere(page, KAPITEL, 'erinnerungen-liste');
  });

  test('Formular „Neue Erinnerung“', async ({ page }) => {
    await erinnerungenOeffnen(page);
    await page.getByRole('button', { name: 'Erinnerung anlegen', exact: true }).click();
    const paneel = page.getByRole('region', { name: 'Neue Erinnerung' });
    await paneel.getByLabel('Titel').fill('Ablösung Rettungsstaffel vorbereiten');
    await paneel
      .getByLabel('Beschreibung')
      .fill('Ersatzkräfte bei der Leitstelle anfragen, Übergabeort Turnhalle.');
    await paneel.getByLabel('Intervall').fill('30');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await fotografiere(paneel, KAPITEL, 'erinnerung-anlegen');
  });
});

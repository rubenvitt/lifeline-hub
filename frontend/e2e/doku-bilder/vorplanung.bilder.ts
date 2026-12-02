import type { Page } from '@playwright/test';
import { oeffneMenue } from '../menue-kern';
import { anmelden, expect, fotografiere, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Vorplanung“ (`docs/anwender/kapitel/vorplanung.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep vorplanung`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   posten.png      frontend/src/planung/PlanungPage.tsx, frontend/src/planung/PlanungPostenListe.tsx,
 *                   frontend/src/components/MenueAusloeser.tsx
 *   plan.png        frontend/src/planung/PlanungSchichtplan.tsx,
 *                   frontend/src/abloesung/schichtplan/SchichtplanEditor.tsx,
 *                   frontend/src/abloesung/schichtplan/SchichtplanRaster.tsx,
 *                   frontend/src/abloesung/schichtplan/SchichtplanPersonen.tsx
 *
 * Füllung (D3): die Demo-Planung „Stadtfest Musterstadt“ der Übungslage „Sanitätsdienst
 * Stadtfest“ (`src/demo/szenario_stadtfest.rs`, LLH-1585): fünf Posten, Schichten, Demo-Personal
 * und zwei Helfer. Die Vorbereitung spielt nur die Starkregen-Lage ein; die Spec spielt die
 * Stadtfest-Lage nach, in der eigenen Temp-DB dieses Kapitels.
 */

const KAPITEL = 'vorplanung';
const PLANUNG = 'Stadtfest Musterstadt';

/** Spielt die Stadtfest-Lage ein, falls sie fehlt, und gibt die Id ihrer Planung zurück. */
async function demoPlanung(page: Page): Promise<number> {
  const stand = await page.request.get('/api/demo-data');
  expect(stand.ok(), `Demo-Daten: ${stand.status()}`).toBe(true);
  const { lagen } = (await stand.json()) as { lagen: { lage: string; importiert: boolean }[] };
  if (!lagen.find((l) => l.lage === 'stadtfest')?.importiert) {
    const neu = await page.request.post('/api/demo-data/stadtfest');
    expect(neu.status(), `Stadtfest-Lage: ${neu.status()} ${await neu.text()}`).toBe(201);
  }
  const liste = await page.request.get('/api/plans');
  expect(liste.ok(), `Planungen: ${liste.status()}`).toBe(true);
  const planung = ((await liste.json()) as { id: number; bezeichnung: string }[]).find(
    (p) => p.bezeichnung === PLANUNG,
  );
  expect(planung, `Demo-Planung „${PLANUNG}“`).toBeDefined();
  return planung!.id;
}

test.describe(KAPITEL, () => {
  test('Reiter „Posten“ einer Planung', async ({ page }) => {
    await anmelden(page);
    const id = await demoPlanung(page);
    await uhrAnhalten(page);
    await page.goto(`/planungen/${id}?reiter=posten`);
    const posten = page.locator('[data-lfh="planung-posten"]');
    await expect(posten.getByText('KTW Musterstadt 87-85')).toBeVisible();
    // Das Menü ⋮ einer Zeile mit „Nach oben“ und „Nach unten“: so ordnet man die Posten. Die
    // zweite Zeile, damit das Menü über den Zeilen darunter im Ausschnitt liegt.
    const menue = await oeffneMenue(
      page,
      posten.getByRole('button', { name: 'Aktionen zu Streife 1' }),
    );
    await expect(menue.getByRole('menuitem', { name: 'Nach unten' })).toBeVisible();
    await fotografiere(posten, KAPITEL, 'posten');
  });

  test('Reiter „Plan“ mit eingeteilten Personen', async ({ page }) => {
    await anmelden(page);
    const id = await demoPlanung(page);
    await uhrAnhalten(page);
    await page.goto(`/planungen/${id}`);
    const plan = page.locator('[data-lfh="planung-plan"]');
    // „Ganze Planung“ statt des vorgewählten Tages: die Achse reicht dann von Beginn bis Ende der
    // Planung (10 bis 24 Uhr), und jeder Block steht breit genug für seine Namen.
    await plan.getByRole('radio', { name: 'Ganze Planung' }).click();
    await expect(plan.locator('[data-lfh="schichtplan-block"]').first()).toBeVisible();
    await expect(plan.locator('[data-lfh="schichtplan-person"]').first()).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(plan, KAPITEL, 'plan');
  });
});

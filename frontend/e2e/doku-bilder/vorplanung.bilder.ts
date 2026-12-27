import type { Page } from '@playwright/test';
import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from '../kartenFixture';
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
 *   karte.png       frontend/src/karte/KartePage.tsx, frontend/src/karte/KartenZeichnen.tsx,
 *                   frontend/src/pages/lagekarte/Werkzeugmenue.tsx
 *
 * Füllung (D3): die Demo-Planung „Stadtfest Musterstadt“ der Übungslage „Sanitätsdienst
 * Stadtfest“ (`crates/lifeline-fachmodule/src/demo/szenario_stadtfest.rs`, LLH-1585): fünf Posten, Schichten, Demo-Personal
 * und zwei Helfer. Die Vorbereitung spielt nur die Starkregen-Lage ein; die Spec spielt die
 * Stadtfest-Lage nach, in der eigenen Temp-DB dieses Kapitels.
 */

const KAPITEL = 'vorplanung';
const PLANUNG = 'Stadtfest Musterstadt';

/** Kartengrundlage aus `e2e/kartenFixture.ts` (kein Netz), wie in `lagekarte-kern.ts`. */
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';
const KACHEL_LAYER = 'strassen';
const GRUNDKARTE = { name: 'Grundkarte', stil: '/api/map/proxy/9/a/style.json', quelle: 'grund' };

/** Mitte der Zeichnungen (lon, lat), im Gebiet der Übungslagen. */
const MITTE: [number, number] = [10.2525, 50.9571];

/** Zeichnet über die API, was die Karte der Planung zeigt; nur wenn sie noch leer ist. */
async function planungZeichnen(page: Page, id: number) {
  const vorhanden = (await (await page.request.get(`/api/plans/${id}/zones`)).json()) as unknown[];
  if (vorhanden.length > 0) return;
  const [lon, lat] = MITTE;
  const flaeche = {
    type: 'Polygon',
    coordinates: [
      [
        [lon - 0.004, lat - 0.0015],
        [lon + 0.004, lat - 0.0015],
        [lon + 0.004, lat + 0.0015],
        [lon - 0.004, lat + 0.0015],
        [lon - 0.004, lat - 0.0015],
      ],
    ],
  };
  const senden = async (pfad: string, data: unknown) => {
    const r = await page.request.post(`/api/plans/${id}/${pfad}`, { data });
    expect(r.status(), `${pfad}: ${await r.text()}`).toBe(201);
  };
  await senden('zones', {
    kind: 'absperrbereich',
    geometry_type: 'Polygon',
    geometry: JSON.stringify(flaeche),
    label: 'Festmeile',
  });
  await senden('zones', {
    kind: 'sperrgebiet',
    circle: { center_lat: lat - 0.0025, center_lon: lon + 0.0065, radius_m: 120 },
    label: 'Feuerwerk',
  });
  await senden('zones', {
    kind: 'absperrgrenze',
    geometry_type: 'LineString',
    geometry: JSON.stringify({
      type: 'LineString',
      coordinates: [
        [lon - 0.006, lat - 0.003],
        [lon - 0.006, lat + 0.003],
      ],
    }),
    label: 'Zufahrt',
  });
}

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

  test('Karte der Planung mit Zonen', async ({ page }) => {
    await kartenConfigBeantworten(page, {
      online_styles: [{ name: GRUNDKARTE.name, typ: 'vektor', url: GRUNDKARTE.stil }],
    });
    await vektorStilBeantworten(page, GRUNDKARTE.stil, {
      id: GRUNDKARTE.quelle,
      kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
      layer: KACHEL_LAYER,
    });
    await kachelnBeantworten(page, KACHEL_PRAEFIX, KACHEL_LAYER);
    await anmelden(page);
    const id = await demoPlanung(page);
    await planungZeichnen(page, id);
    await uhrAnhalten(page);
    await page.goto(`/planungen/${id}/karte`);
    const canvas = page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas');
    await expect(canvas).toHaveCount(1);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as unknown as { __lfhKarte?: { isStyleLoaded(): boolean } }
            ).__lfhKarte?.isStyleLoaded() ?? false,
        ),
      )
      .toBe(true);
    await page.evaluate(
      ([lon, lat]) =>
        (
          window as unknown as {
            __lfhKarte: { jumpTo(o: { center: [number, number]; zoom: number }): void };
          }
        ).__lfhKarte.jumpTo({ center: [lon + 0.001, lat], zoom: 15 }),
      MITTE,
    );
    // Das Werkzeugmenü offen: so sieht man, was eine Planung zeichnen kann.
    await page.getByRole('button', { name: 'Zeichenwerkzeuge' }).click();
    await expect(page.locator('[data-lfh="werkzeugmenue"]')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('[data-lfh="karte-flaeche"]'), KAPITEL, 'karte');
  });
});

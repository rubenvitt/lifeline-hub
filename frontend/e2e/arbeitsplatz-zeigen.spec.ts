import { expect, test, type Page } from '@playwright/test';
import { einsatzdatenPfad } from '../src/routing/deeplinks';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Zeigen im anderen Fenster (LLH-2729, Epic LLH-2726 „Mehrere Bildschirme“): Zeigt ein zweites
 * Fenster derselben Anmeldung die Lagekarte des Einsatzes, springt dort die Karte, und das eigene
 * Fenster bleibt stehen. Ein Punkt auf der Karte nebenan füllt das Ortsfeld. Zwei Seiten in einem
 * Kontext stehen für zwei Fenster am Doppelmonitor; die Logik (Ziele, Abbruch, Rückfall ohne
 * Karte) prüft Vitest in `src/arbeitsplatz/fensterZiele.test.tsx`.
 */

test.setTimeout(120_000);

/** Die Stelle, auf die gezeigt wird, weit weg vom Einsatzort, damit der Sprung messbar ist. */
const ZIEL = { lat: 52.52194, lon: 13.41321 };
const ORT = { lat: 48.13743, lon: 11.57549 };

type MapHaken = { getCenter(): { lng: number; lat: number } };

function kartenmitte(page: Page) {
  return page.evaluate(() => {
    const map = (window as unknown as { __lfhKarte?: MapHaken }).__lfhKarte;
    if (!map) return null;
    const c = map.getCenter();
    return { lat: c.lat, lon: c.lng };
  });
}

async function einsatzMitOrt(page: Page, name: string): Promise<string> {
  const id = await einsatzPerApi(page, name);
  const patch = await page.request.patch(`/api/incidents/${id}`, {
    data: { einsatzort: 'München', einsatzort_lat: ORT.lat, einsatzort_lon: ORT.lon },
  });
  expect(patch.ok(), await patch.text()).toBeTruthy();
  return id;
}

/** Öffnet rechts die Lagekarte des Einsatzes und wartet, bis die Karte steht. */
async function karteRechts(page: Page, einsatzId: string): Promise<Page> {
  const rechts = await page.context().newPage();
  await rechts.goto(`/einsaetze/${einsatzId}/lagekarte`);
  await expect(rechts.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas')).toHaveCount(
    1,
  );
  await expect.poll(() => kartenmitte(rechts)).not.toBeNull();
  return rechts;
}

test('„Auf Lagekarte zeigen“ bewegt die Karte im anderen Fenster, das eigene bleibt stehen', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const id = await einsatzMitOrt(page, `E2E Zeigen nebenan ${Date.now()}`);
  const rechts = await karteRechts(page, id);

  await page.goto(`/einsaetze/${id}/etb`);
  await expect(page.locator('header').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const eingabe = page.getByPlaceholder(/Suchen: Module/);
  await expect(eingabe).toBeVisible();
  await eingabe.fill(`${ZIEL.lat}, ${ZIEL.lon}`);
  await expect(page.getByRole('option').first()).toContainText('Auf Lagekarte zeigen');
  await page.keyboard.press('Enter');

  // Rechts fliegt die Karte an; links bleibt das Tagebuch offen.
  await expect
    .poll(() => kartenmitte(rechts), {
      timeout: 20_000,
      message: 'Karte im anderen Fenster steht nicht auf der Koordinate',
    })
    .toEqual({ lat: expect.closeTo(ZIEL.lat, 3), lon: expect.closeTo(ZIEL.lon, 3) });
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${id}/etb$`));
  // Der Auftrag ist verbraucht: rechts steht keine Zeigeangabe mehr in der Adresse.
  await expect(rechts).toHaveURL(new RegExp(`/einsaetze/${id}/lagekarte$`));
});

test('ein Tipp in die Karte des anderen Fensters füllt das Ortsfeld', async ({ page }) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  // Ohne Einsatzort: der Punkt landet als Koordinatentext im leeren Feld.
  const id = await einsatzPerApi(page, `E2E Ort nebenan ${Date.now()}`);
  const rechts = await karteRechts(page, id);

  await page.goto(einsatzdatenPfad(Number(id)));
  const paneel = page.getByRole('region', { name: 'Einsatzort' });
  await paneel.getByRole('button', { name: 'Adresse eintragen' }).click();
  const feld = paneel.getByRole('textbox', { name: 'Adresse' });
  await expect(feld).toHaveValue('');

  const waehlen = paneel.getByRole('button', { name: 'Auf Karte wählen' });
  await waehlen.click();
  // Kein Dialog links: gewählt wird rechts, dort steht der Modus im Band.
  await expect(waehlen).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(rechts.getByText('Ort wählen', { exact: true })).toBeVisible();

  await rechts.getByTestId('kartenflaeche').click({ position: { x: 300, y: 200 } });

  await expect(feld).toHaveValue(/^\d{1,2}\.\d{5}, \d{1,3}\.\d{5}$/);
  await expect(waehlen).not.toHaveAttribute('aria-pressed', 'true');
  await expect(rechts.getByText('Ort wählen', { exact: true })).toHaveCount(0);
});

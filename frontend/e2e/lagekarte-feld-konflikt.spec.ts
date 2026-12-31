import { expect, test, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { einsatzPerApi } from './einsatz-kern';

/**
 * Kein stilles Überschreiben an der Lagekarte (LLH-2745): B hat eine Fläche gewählt und tippt eine
 * Bezeichnung, A benennt dieselbe Fläche inzwischen um. B's Speichern endet in der Rückfrage
 * „Zwischenzeitlich geändert“; Esc lässt B's Eingabe stehen, „Verwerfen und neu laden“ zeigt A's
 * Stand, und nichts von A geht verloren.
 *
 * Diskriminierend: ohne Altwert (`erwartet`) schriebe B's PATCH mit 200 durch, und am Ende stünde
 * B's Bezeichnung statt A's.
 */
const ADMIN = 'admin';
const ADMIN_PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

test.use({ viewport: { width: 1440, height: 900 } });

interface MapHaken {
  isMoving(): boolean;
  jumpTo(o: { center: readonly [number, number]; zoom: number }): void;
  getContainer(): HTMLElement;
  getCenter(): { lng: number; lat: number };
}

const MITTE = { lat: 52.37, lon: 9.73 };

/** Wartet, bis die Karte steht und ihre Mitte zweimal gleich gemeldet hat. */
async function kartenRuhe(page: Page) {
  let vorher = '';
  await expect
    .poll(
      async () => {
        const jetzt = await page.evaluate(() => {
          const k = (window as unknown as { __lfhKarte?: MapHaken }).__lfhKarte;
          if (!k) return 'fehlt';
          return k.isMoving() ? 'bewegt' : JSON.stringify(k.getCenter());
        });
        const ruhig = jetzt !== 'bewegt' && jetzt !== 'fehlt' && jetzt === vorher;
        vorher = jetzt;
        return ruhig;
      },
      { intervals: [250] },
    )
    .toBe(true);
}

/** Holt die Kreisfläche groß in die Mitte und tippt hinein: der Inspector öffnet. */
async function waehleFlaeche(page: Page) {
  await kartenRuhe(page);
  await page.evaluate(
    ([lon, lat]) =>
      (window as unknown as { __lfhKarte: MapHaken }).__lfhKarte.jumpTo({
        center: [lon, lat],
        zoom: 15,
      }),
    [MITTE.lon, MITTE.lat] as const,
  );
  await kartenRuhe(page);
  const mitte = await page.evaluate(() => {
    const r = (window as unknown as { __lfhKarte: MapHaken }).__lfhKarte
      .getContainer()
      .getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(mitte.x, mitte.y);
  const inspector = page.locator('[data-lfh="auswahl"]');
  await expect(inspector.getByRole('textbox', { name: 'Label' })).toBeVisible();
  return inspector;
}

test('Fläche: B wird gefragt, Esc lässt die Eingabe stehen, Verwerfen zeigt A', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await anmeldenPerApi(page, ADMIN, ADMIN_PW, { startseite: false });
  const eid = await einsatzPerApi(page, `E2E Karten-CAS ${Date.now()}`);
  const angelegt = await page.request.post(`/api/incidents/${eid}/zones`, {
    data: {
      typ: 'absperrbereich',
      label: 'Sperrbereich Nord',
      kreis: { mitte_lat: MITTE.lat, mitte_lon: MITTE.lon, radius_m: 300 },
    },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  const zone = (await angelegt.json()) as { id: number };
  const zoneUri = `/api/incidents/${eid}/zones/${zone.id}`;

  const kontext = await browser.newContext();
  const b = await kontext.newPage();
  try {
    await anmeldenPerApi(b, ADMIN, ADMIN_PW, { startseite: false });
    await b.goto(`/einsaetze/${eid}/lagekarte`);
    await expect(b.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas')).toBeVisible();
    const inspector = await waehleFlaeche(b);
    const label = inspector.getByRole('textbox', { name: 'Label' });
    await expect(label).toHaveValue('Sperrbereich Nord');
    await label.fill('Sperrbereich B');

    // A benennt dieselbe Fläche inzwischen um (zweites Fenster, eigener Altwert).
    const a = await page.request.patch(zoneUri, {
      data: { label: 'Sperrbereich A', erwartet: { label: 'Sperrbereich Nord' } },
    });
    expect(a.ok(), await a.text()).toBe(true);

    // B verlässt das Feld: Rückfrage statt stillem Überschreiben.
    await label.press('Tab');
    const dialog = b.getByRole('dialog');
    await expect(dialog).toContainText('Zwischenzeitlich geändert');
    await expect(dialog).toContainText(
      'Bezeichnung von „Sperrbereich Nord“ inzwischen: „Sperrbereich A“',
    );

    // Esc entscheidet nichts: B's Eingabe bleibt, am Server steht A.
    await b.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(label).toHaveValue('Sperrbereich B');
    const zwischen = (await (await page.request.get(`/api/incidents/${eid}/zones`)).json()) as {
      id: number;
      label: string;
    }[];
    expect(zwischen.find((z) => z.id === zone.id)?.label).toBe('Sperrbereich A');

    // Nochmals verlassen: wieder gefragt; „Verwerfen und neu laden“ zeigt A's Bezeichnung.
    await label.focus();
    await label.press('Tab');
    await expect(dialog).toContainText('Zwischenzeitlich geändert');
    await b.getByRole('button', { name: 'Verwerfen und neu laden' }).click();
    await expect(label).toHaveValue('Sperrbereich A');
    const ende = (await (await page.request.get(`/api/incidents/${eid}/zones`)).json()) as {
      id: number;
      label: string;
    }[];
    expect(ende.find((z) => z.id === zone.id)?.label).toBe('Sperrbereich A');
  } finally {
    await kontext.close();
  }
});

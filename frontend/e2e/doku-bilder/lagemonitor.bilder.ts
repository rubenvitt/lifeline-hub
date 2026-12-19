import type { Browser, Page } from '@playwright/test';
import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from '../kartenFixture';
import {
  KONTEXTE,
  anmelden,
  demoEinsatz,
  einsatzortDerLage,
  expect,
  fotografiere,
  fuelle,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Lagemonitor“ (`docs/anwender/kapitel/lagemonitor.md`): ein Großbildschirm
 * im Kontext Lagemonitor (1920 × 1080), gekoppelt an den Demo-Einsatz in einem eigenen
 * Browserkontext wie in `e2e/geraet-kopplung.spec.ts`.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep lagemonitor`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   lagemonitor.png    frontend/src/geraet/LagemonitorPage.tsx, frontend/src/geraet/LagemonitorKarte.tsx
 *   geraetemenue.png   frontend/src/geraet/LagemonitorPage.tsx (Gerätemenü nach langem Drücken)
 *   abmelden.png       frontend/src/geraet/LagemonitorPage.tsx (Rückfrage „Gerät abmelden?“)
 *   livebild.png       frontend/src/geraet/LagemonitorPage.tsx, frontend/src/geraet/LagemonitorLivebild.tsx
 *   livebild-schalter.png  frontend/src/pages/lagekarte/DrohnenQuelle.tsx (Gruppe „Drohne“ der Lagekarte)
 *
 * Die Demo-Daten tragen keinen Drohnen-Adapter: Quelle und Block `drohne` kommen aus
 * `page.route`, der Videoabruf antwortet 503 (die Kachel zeigt „Kein Livebild“).
 */

const KAPITEL = 'lagemonitor';
/** Die Turnhalle, ein Stück nordöstlich des Einsatzorts der Lage (Mühlbachweg). */
const UHS_ORT = { lat: 50.957, lon: 10.252 };
/**
 * Fläche des ersten Demo-Abschnitts um Einsatzort und Turnhalle (die Demo-Abschnitte tragen keine
 * Fläche). Die beiden Gefahrengebiete bringt der Demo-Einsatz mit.
 */
const ABSCHNITT_FLAECHE = JSON.stringify({
  type: 'Polygon',
  coordinates: [
    [
      [10.236, 50.951],
      [10.258, 50.951],
      [10.258, 50.961],
      [10.236, 50.961],
      [10.236, 50.951],
    ],
  ],
});
const STIL_PFAD = '/api/map/proxy/9/style.json';
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';

/** Kartengrundlage ohne Netz aus `e2e/kartenFixture.ts` (docs/anwender/AGENTS.md, „Bilder“). */
async function kartengrundlage(geraet: Page) {
  await kartenConfigBeantworten(geraet, {
    online_styles: [{ name: 'Kachel-Fixture', typ: 'vektor', url: STIL_PFAD }],
  });
  await vektorStilBeantworten(geraet, STIL_PFAD, {
    id: 'fixture',
    kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
    layer: 'strassen',
  });
  await kachelnBeantworten(geraet, KACHEL_PRAEFIX, 'strassen');
}

/**
 * Koppelt den Monitor, eigener Browserkontext, Uhr angehalten, Anzeige gestartet. Mit
 * `sofortmeldung` liegt vorher eine unbestätigte Sofortmeldung an (die Demo-Sofortmeldung ist
 * bestätigt), damit die Kachel „Meldungen“ eine Zahl zeigt; sie bleibt in der Temp-DB des Laufs.
 */
async function monitor(
  page: Page,
  browser: Browser,
  { sofortmeldung = false, livebild = false } = {},
) {
  await anmelden(page);
  const demo = await demoEinsatz(page);
  if (sofortmeldung) {
    await fuelle(page, 'post', `/api/incidents/${demo.id}/reports`, {
      absender: 'EA Nord',
      meldeweg: 'funk',
      inhalt: 'Person unter Trümmern, Rettung läuft',
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      ereigniszeit: new Date().toISOString(),
    });
  }
  // Den Einsatzort bringt die Lage mit (LLH-2316); ohne ihn bliebe die Kartenkachel leer („Kein
  // Einsatzort verortet“). UHS-Ort und Abschnittsfläche fehlen der Lage: der Lauf füllt sie nur,
  // wenn sie fehlen, und `orteZuruecksetzen` nimmt genau das wieder heraus, damit kein anderes
  // Kapitel es sieht.
  await einsatzortDerLage(page, demo.id);
  const uhs = await ersteUhs(page, demo.id);
  const abschnitt = await ersterAbschnitt(page, demo.id);
  const gefuellt = { uhs: null as number | null, abschnitt: null as number | null };
  if (uhs.lat == null || uhs.lon == null) {
    await fuelle(page, 'patch', `/api/incidents/${demo.id}/uhs/${uhs.id}`, UHS_ORT);
    gefuellt.uhs = uhs.id;
  }
  if (!abschnitt.flaeche_geojson) {
    await fuelle(page, 'patch', `/api/incidents/${demo.id}/sectors/${abschnitt.id}/area`, {
      flaeche_geojson: ABSCHNITT_FLAECHE,
    });
    gefuellt.abschnitt = abschnitt.id;
  }
  const k = await fuelle<{ code: { code: string } }>(
    page,
    'post',
    `/api/incidents/${demo.id}/devices`,
    { ansicht: 'lagemonitor', bezeichnung: 'Monitor Stab' },
  );
  const kontext = await browser.newContext({ viewport: KONTEXTE.lagemonitor });
  const geraet = await kontext.newPage();
  await uhrAnhalten(geraet);
  await kartengrundlage(geraet);
  if (livebild) await livebildBeantworten(geraet, demo.id);
  await geraet.goto(`/koppeln#${k.code.code}`);
  await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
  await expect(geraet).toHaveURL(new RegExp(`/geraet/${demo.id}/monitor$`));
  await geraet.getByRole('button', { name: 'Anzeige starten' }).click();
  await expect(geraet.getByRole('button', { name: 'Anzeige starten' })).toHaveCount(0);
  await expect(geraet.locator('[data-lfh="monitor-verbindung"]')).toHaveAttribute(
    'data-zustand',
    'open',
  );
  await expect(geraet.locator('[data-lfh="monitor-uhs"]').first()).toBeVisible();
  return { kontext, geraet, einsatz: demo.id, gefuellt };
}

/**
 * Block `drohne` im Lagebild, wie ihn der Server bei eingeschaltetem Schalter liefert, und ein
 * Videoabruf ohne Stream (LLH-2109).
 */
async function livebildBeantworten(geraet: Page, einsatz: number) {
  await geraet.route(`**/api/incidents/${einsatz}/situation-monitor`, async (route) => {
    const antwort = await route.fetch();
    const lage = (await antwort.json()) as { stand_at: string };
    await route.fulfill({
      response: antwort,
      json: { ...lage, drohne: { videos: ['v1'], stand_at: lage.stand_at } },
    });
  });
  await geraet.route('**/drone/video/**', (route) => route.fulfill({ status: 503, body: '' }));
}

/** Der erste Abschnitt des Demo-Einsatzes. */
async function ersterAbschnitt(
  page: Page,
  einsatz: number,
): Promise<{ id: number; flaeche_geojson?: string | null }> {
  const antwort = await page.request.get(`/api/incidents/${einsatz}/sectors`);
  expect(antwort.ok(), `Abschnitte: ${antwort.status()}`).toBe(true);
  const [erster] = (await antwort.json()) as { id: number; flaeche_geojson?: string | null }[];
  expect(erster, 'der Demo-Einsatz hat einen Abschnitt').toBeDefined();
  return erster;
}

/** Die UHS des Demo-Einsatzes. */
async function ersteUhs(
  page: Page,
  einsatz: number,
): Promise<{ id: number; lat?: number | null; lon?: number | null }> {
  const antwort = await page.request.get(`/api/incidents/${einsatz}/uhs`);
  expect(antwort.ok(), `UHS: ${antwort.status()}`).toBe(true);
  const [erste] = (await antwort.json()) as {
    id: number;
    lat?: number | null;
    lon?: number | null;
  }[];
  expect(erste, 'der Demo-Einsatz hat eine UHS').toBeDefined();
  return erste;
}

/**
 * Nimmt UHS-Ort und Abschnittsfläche wieder heraus, soweit der Lauf sie gesetzt hat (Teil-PATCH
 * mit `null`). Den Einsatzort der Lage lässt er stehen.
 */
async function orteZuruecksetzen(
  page: Page,
  einsatz: number,
  gefuellt: { uhs: number | null; abschnitt: number | null },
) {
  if (gefuellt.abschnitt !== null) {
    await fuelle(page, 'patch', `/api/incidents/${einsatz}/sectors/${gefuellt.abschnitt}/area`, {
      flaeche_geojson: null,
    });
  }
  if (gefuellt.uhs !== null) {
    await fuelle(page, 'patch', `/api/incidents/${einsatz}/uhs/${gefuellt.uhs}`, {
      lat: null,
      lon: null,
    });
  }
}

test.describe(KAPITEL, () => {
  test('Großbild mit Karte, Kacheln und Statusleiste', async ({ page, browser }) => {
    const { kontext, geraet, einsatz, gefuellt } = await monitor(page, browser, {
      sofortmeldung: true,
    });
    try {
      await expect(
        geraet.getByRole('region', { name: 'Meldungen' }).locator('[data-lfh="monitor-zahl"]'),
      ).toContainText('1');
      // Gerendert heißt: Einsatzort, UHS, die Abschnittsfläche und je Gefahrenzone ihre
      // Beschriftung (LLH-1746) stehen als Marken auf der Karte.
      const zonen = await page.request.get(`/api/incidents/${einsatz}/zones`);
      expect(zonen.ok(), `Zonen: ${zonen.status()}`).toBe(true);
      const gefahrenzonen = ((await zonen.json()) as { typ: string }[]).filter((z) =>
        ['gefahrengebiet', 'absperrbereich', 'absperrgrenze', 'sperrgebiet'].includes(z.typ),
      ).length;
      expect(gefahrenzonen, 'der Demo-Einsatz hat Gefahrenzonen').toBeGreaterThan(0);
      await expect(geraet.locator('[data-lfh="monitor-zone"]')).toHaveCount(gefahrenzonen);
      await expect(geraet.locator('.maplibregl-marker')).toHaveCount(3 + gefahrenzonen);
      // Die Marken stehen vor den Flächen: erst wenn Gefahrengebiete und Abschnittsfläche
      // gezeichnet sind, ist die Karte fertig (wie in `e2e/geraet-lagemonitor.spec.ts`).
      await expect
        .poll(() =>
          geraet.evaluate(() => {
            const map = (
              window as unknown as {
                __lfhKarte?: {
                  isStyleLoaded(): boolean;
                  queryRenderedFeatures(o: { layers: string[] }): unknown[];
                };
              }
            ).__lfhKarte;
            if (!map?.isStyleLoaded()) return false;
            return (
              map.queryRenderedFeatures({ layers: ['zonen-fill'] }).length > 0 &&
              map.queryRenderedFeatures({ layers: ['abschnitte-fill'] }).length > 0
            );
          }),
        )
        .toBe(true);
      // LLH-1933: der Einsatzort-Punkt bleibt frei und keine Marke überdeckt eine andere. Die
      // Marken weichen nach dem Aufbau aus (`idle`), deshalb abwarten statt einmal messen.
      await expect
        .poll(() =>
          geraet.evaluate(() => {
            const marken = [...document.querySelectorAll<HTMLElement>('.maplibregl-marker')];
            const name = (m: HTMLElement) =>
              m.getAttribute('aria-label') ?? m.textContent ?? m.dataset.lfh ?? '?';
            const boxen = marken.map((m) => ({ name: name(m), r: m.getBoundingClientRect() }));
            const befunde: string[] = [];
            for (const [i, a] of boxen.entries()) {
              for (const b of boxen.slice(i + 1)) {
                if (
                  a.r.left < b.r.right &&
                  b.r.left < a.r.right &&
                  a.r.top < b.r.bottom &&
                  b.r.top < a.r.bottom
                )
                  befunde.push(`${a.name} ↔ ${b.name}`);
              }
            }
            return befunde;
          }),
        )
        .toEqual([]);
      await geraet.mouse.move(0, 0);
      await expect(geraet.locator('[data-lfh="alarm-zeile"]')).toHaveAttribute(
        'data-stand',
        'vollstaendig',
      );
      await fotografiere(geraet, KAPITEL, 'lagemonitor');
    } finally {
      await kontext.close();
      await orteZuruecksetzen(page, einsatz, gefuellt);
    }
  });

  test('Livebild der Drohne neben Meldungen und Ablauf', async ({ page, browser }) => {
    const { kontext, geraet, einsatz, gefuellt } = await monitor(page, browser, {
      sofortmeldung: true,
      livebild: true,
    });
    try {
      const livebild = geraet.getByRole('region', { name: 'Livebild' });
      await expect(livebild.getByText('Kein Livebild')).toBeVisible({ timeout: 30_000 });
      await expect(geraet.locator('[data-lfh="monitor-uhs"]').first()).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'livebild');
    } finally {
      await kontext.close();
      await orteZuruecksetzen(page, einsatz, gefuellt);
    }
  });

  test('Schalter „Livebild auf dem Lagemonitor“ an der Lagekarte', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await page.route(`**/api/incidents/${demo.id}/drone/sources`, (route) =>
      route.fulfill({
        json: [
          {
            adapter_id: 'suchlage-1',
            label: 'Suchlage Staffel Nord',
            connected: true,
            held_by_other_hidden: false,
            lagemonitor: true,
            state: 'aktiv',
            mission_name: 'Waldsuche Ost',
            video_keys: ['v1'],
          },
        ],
      }),
    );
    await page.goto(`/einsaetze/${demo.id}/lagekarte`);
    await page.getByRole('button', { name: /^Fachebenen/ }).click();
    // Die Gruppe „Drohne“ steht per Vorgabe offen (`BAUM_KLAPP_VORGABE`).
    const gruppe = page.getByRole('group', { name: 'Drohne' });
    await expect(
      gruppe.getByRole('switch', { name: /Livebild auf dem Lagemonitor/ }),
    ).toBeVisible();
    await gruppe.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await fotografiere(gruppe, KAPITEL, 'livebild-schalter');
  });

  test('Gerätemenü nach langem Drücken auf die Statusleiste', async ({ page, browser }) => {
    const { kontext, geraet, einsatz, gefuellt } = await monitor(page, browser);
    try {
      const leiste = geraet.locator('[data-lfh="monitor-statusleiste"]');
      const box = await leiste.boundingBox();
      expect(box, 'Statusleiste sichtbar').not.toBeNull();
      await geraet.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await geraet.mouse.down();
      const menue = geraet.getByRole('dialog', { name: 'Gerätemenü' });
      await expect(menue).toBeVisible({ timeout: 10_000 });
      await geraet.mouse.up();
      await expect(menue.getByRole('group', { name: 'Helligkeit' })).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'geraetemenue');
      // Die Rückfrage nur zeigen, nicht bestätigen: der Monitor bleibt für die übrigen Bilder.
      await menue.getByRole('button', { name: 'Gerät abmelden …' }).click();
      const frage = menue.getByRole('alertdialog', { name: 'Gerät abmelden?' });
      await expect(frage).toBeVisible();
      await geraet.mouse.move(0, 0);
      await fotografiere(geraet, KAPITEL, 'abmelden');
      await frage.getByRole('button', { name: 'Abbrechen' }).click();
      await menue.getByRole('button', { name: 'Schließen' }).click();
      await expect(menue).toHaveCount(0);
    } finally {
      await kontext.close();
      await orteZuruecksetzen(page, einsatz, gefuellt);
    }
  });
});

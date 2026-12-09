import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  SUBPIXEL,
  anmelden,
  einsatzAnlegen,
  kartenMenue,
  seedeKraefte,
  seedKraeftebaum,
  tafelKarte,
} from './meldebild-kern';
import { waehleImMenue } from './menue-kern';
import { wechsleZuRolle } from './rollen-kern';

/**
 * Die Nachweise des Meldebilds am Bildschirm, die NUR im Browser gehen (jsdom rechnet kein
 * Layout).
 *
 * Seit LLH-2540 ist die Seite „Kräfte“ eine Tafel: eine Spalte je Einsatzabschnitt, eine Karte je
 * Einheit, Untereinheiten in der Karte ihrer Einheit, darüber die Fragezeile. Ein Klick auf den
 * Namen öffnet den Seitenblick. Der Kräftebaum bleibt als Meldeblatt nur auf Papier. Spalten,
 * Querrollen und „kein Sprung“ der Fragen weist `kraefte-abschnitte.spec.ts` nach.
 *
 * NACHWEIS 2 und 2b (Druckpfad durch den Bildlaufcontainer, Kopf und Körper in EINER Tabelle)
 * stehen in `meldebild-druck.spec.ts` und laufen dort auch in Firefox und WebKit (`DRUCK_SPECS`,
 * LFH-915).
 *
 * Seeding per `page.request`: ein Meldebild ohne Zeilen hat keinen Baum und keinen
 * Bildlaufweg, jede Messung wäre grün durch Nichtstun.
 */

/** Handschirm aus A1, Gate 1. Per `setViewportSize`: ein Device-Descriptor zöge webkit nach. */
const HANDSCHIRM = { width: 390, height: 844 };

/** Der offene Seitenblick (Drawer). */
const seitenblick = (page: Page) =>
  page.locator('.ant-drawer-open [data-lfh="einheit-seitenblick"]');

/** Inhalt breiter als die Fläche, in Pixeln. */
const ueberlauf = (el: Locator) => el.evaluate((e) => e.scrollWidth - e.clientWidth);

/**
 * NACHWEIS 1 — am Handschirm öffnet eine Person unter „Nicht eingeteilt“ über „Ansehen“ den Seitenblick über die
 * ganze Breite und zeigt die Kräfte ohne Einheit; die Seite selbst scrollt nicht quer.
 */
test('Kräfte bei 390 px: „Nicht eingeteilt“ öffnet den Seitenblick über die ganze Breite', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Meldebild ${Date.now()}`);
  await seedeKraefte(page, einsatzId, 8);

  await page.setViewportSize(HANDSCHIRM);
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);

  const frei = page.locator('[data-lfh="kraefte-tafel"] [data-lfh="tafel-person-frei"]');
  await expect(frei).toHaveCount(8);
  // Das Meldeblatt steht im DOM, aber nicht am Schirm.
  await expect(page.locator('[data-lfh="meldeblatt-druck"]')).toBeHidden();

  const rest = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(rest, `die Seite scrollt waagerecht (${rest}px)`).toBeLessThanOrEqual(SUBPIXEL);

  // Der Name ist ein Menü (LLH-2541); `click()` prüft das Trefferziel.
  await waehleImMenue(page, frei.first().getByRole('button').first(), 'Ansehen');
  const blick = seitenblick(page);
  await expect(blick).toBeVisible();
  await expect(blick.locator('[data-lfh="seitenblick-mittel"]')).toHaveCount(8);
  const breite = await page
    .locator('.ant-drawer-open .ant-drawer-content-wrapper')
    .evaluate((el) => el.getBoundingClientRect().width);
  expect(Math.abs(breite - HANDSCHIRM.width), `Seitenblick ${breite}px breit`).toBeLessThanOrEqual(
    1,
  );
});

/**
 * NACHWEIS 2 — die Fragezeile bricht um, statt waagerecht zu scrollen (1024 px). Gesät werden
 * Personal und vier Einheiten mit je einem Fahrzeug; keine hat je zurückgemeldet.
 */
test('Fragezeile bricht bei 1024 px um statt waagerecht zu scrollen', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `LFH-338 Kopf ${Date.now()}`);
  await seedeKraefte(page, einsatzId, 4);
  for (let i = 0; i < 4; i += 1) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/vehicles`, {
      data: { adhoc: { funkrufname: `Florian Musterstadt-Nordwest 3/44-${i}` } },
    });
    expect(antwort.ok(), `Seeding Fahrzeug ${i}: ${antwort.status()}`).toBeTruthy();
    const ef = ((await antwort.json()) as { id: number }).id;
    const einheit = await page.request.post(`/api/incidents/${einsatzId}/units`, {
      data: { name: `Einsatzeinheit Musterstadt-Nordwest ${i}` },
    });
    expect(einheit.ok(), `Seeding Einheit ${i}: ${einheit.status()}`).toBeTruthy();
    const eid = ((await einheit.json()) as { id: number }).id;
    const zu = await page.request.put(`/api/incidents/${einsatzId}/units/${eid}/vehicles/${ef}`);
    expect(zu.ok(), `Zuordnung ${i}: ${zu.status()}`).toBeTruthy();
  }
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);

  const zeile = page.getByRole('group', { name: 'Fragen zur Lage der Kräfte' });
  const zahl = (frage: string) =>
    zeile.locator(`[data-lfh="frage"][data-frage="${frage}"] [data-lfh="frage-zahl"]`);
  await expect(zahl('rueckmeldung')).toHaveText('4');
  const mass = await zeile.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  expect(
    mass.scroll,
    `die Fragezeile scrollt waagerecht: ${mass.scroll}px Inhalt in ${mass.client}px Fläche`,
  ).toBeLessThanOrEqual(mass.client + SUBPIXEL);
  for (const frage of ['da', 'frei', 'rueckmeldung', 'abloesung', 'ausfall', 'erwartet']) {
    await expect(zeile.locator(`[data-lfh="frage"][data-frage="${frage}"]`)).toBeInViewport({
      ratio: 1,
    });
  }
});

/**
 * NACHWEIS 3 — lange Namen brechen in der Karte um, statt sie aufzuweiten (LFH-973), als Admin und
 * als Führungspersonal (LFH-435); ohne Leserecht auf Meldungen (403 per `page.route`) steht im Fuß
 * keine Rückmeldung, nirgends „Keine Rückmeldung“. Bei 1440 (Desktop), 1366 (Fükw-Hauptgerät) und
 * 1180 (Tablet quer).
 */
const SCHIRME = [1440, 1366, 1180];

test('Karten: lange Namen ohne Überlauf, Rückmeldung je Rolle und Leserecht', async ({ page }) => {
  // Drei Durchgänge zu je drei Schirmen, jeder mit frischem `goto`.
  test.setTimeout(120_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Meldebild Karten ${Date.now()}`);
  await seedeKraefte(page, einsatzId, 2);
  for (let i = 0; i < 3; i += 1) {
    const fahrzeug = await page.request.post(`/api/incidents/${einsatzId}/vehicles`, {
      data: { adhoc: { funkrufname: `Florian Musterstadt-Nordwest 3/44-${i}` } },
    });
    expect(fahrzeug.ok(), `Seeding Fahrzeug ${i}: ${fahrzeug.status()}`).toBeTruthy();
    const ef = ((await fahrzeug.json()) as { id: number }).id;
    const einheit = await page.request.post(`/api/incidents/${einsatzId}/units`, {
      data: { name: `Sanitätsgruppe Musterstadt-Nordwest ${i}` },
    });
    expect(einheit.ok(), `Seeding Einheit ${i}: ${einheit.status()}`).toBeTruthy();
    const eid = ((await einheit.json()) as { id: number }).id;
    const zu = await page.request.put(`/api/incidents/${einsatzId}/units/${eid}/vehicles/${ef}`);
    expect(zu.ok(), `Zuordnung ${i}: ${zu.status()}`).toBeTruthy();
  }

  const pruefe = async (wer: string, rueckmeldungLesbar: boolean) => {
    for (const breite of SCHIRME) {
      await page.setViewportSize({ width: breite, height: 900 });
      await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
      const karten = page.locator('[data-lfh="kraefte-tafel"] [data-lfh="tafel-karte"]');
      await expect(karten).toHaveCount(3);
      const ort = `${wer} ${breite}px`;
      for (let i = 0; i < 3; i += 1) {
        const rest = await ueberlauf(karten.nth(i));
        expect(rest, `${ort}: Karte ${i} läuft über (${rest}px)`).toBeLessThanOrEqual(SUBPIXEL);
      }
      const rueckmeldung = karten.locator('[data-lfh="einheit-rueckmeldung"]');
      if (rueckmeldungLesbar) {
        await expect(rueckmeldung).toHaveText(Array(3).fill('Keine Rückmeldung'));
      } else {
        // Gepollt: erst die 403 nimmt die Angabe.
        await expect(rueckmeldung).toHaveCount(0);
        await expect(karten.getByText('Keine Rückmeldung')).toHaveCount(0);
      }
    }
  };

  await pruefe('Admin', true);
  await wechsleZuRolle(page, 'fuehrungspersonal', einsatzId);
  await pruefe('Führungspersonal', true);
  await page.route('**/reports/check-ins', (route) =>
    route.fulfill({ status: 403, json: { fehler: 'keine Berechtigung' } }),
  );
  await pruefe('Führungspersonal ohne Leserecht auf Meldungen', false);
});

/**
 * NACHWEIS 4 — Zug und Gruppe auf der Tafel, der Rest im Seitenblick (LLH-2241 D6, LLH-2540).
 * Am Fükw-Hauptgerät (1366) und am Desktop (1440): die Gruppe steht eingerückt in der Karte des
 * Zugs, die Karte nennt Fahrzeug und Besatzung; der Name öffnet den Seitenblick mit Fahrzeug und
 * Besatzung („F“), von dort führt die Untereinheit weiter, und ihre Karte ist markiert.
 */
test('Tafel und Seitenblick: Zug → Gruppe, Fahrzeug mit Besatzung, 1366 und 1440 px', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kräftebaum ${Date.now()}`);
  const b = await seedKraeftebaum(page, einsatzId);
  for (const breite of [1366, 1440]) {
    await page.setViewportSize({ width: breite, height: 900 });
    await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
    const zug = tafelKarte(page, `eh-${b.zug}`);
    const gruppe = tafelKarte(page, `eh-${b.gruppe}`);

    await expect(zug).toBeVisible();
    await expect(gruppe).toBeVisible();
    await expect(gruppe).toHaveAttribute('data-tiefe', '1');
    // Die Gruppe ist eingerückt: ihr Zeichen beginnt rechts von dem des Zugs.
    const zeichenX = (karte: Locator) =>
      karte
        .locator('[data-lfh="einheit-zeichen"]')
        .first()
        .evaluate((el) => el.getBoundingClientRect().x);
    expect(await zeichenX(gruppe)).toBeGreaterThan((await zeichenX(zug)) + 8);
    // Die Karte des Zugs nennt das Fahrzeug mit seinem Status.
    await expect(
      zug.locator('[data-lfh="tafel-mittel"]').first().locator('[data-lfh="status"]'),
    ).toHaveCount(1);
    const rest = await ueberlauf(zug);
    expect(rest, `${breite}px: die Karte läuft über (${rest}px)`).toBeLessThanOrEqual(SUBPIXEL);

    // Der Name öffnet den Arbeitsplatz (LLH-2542); der Seitenblick steht im ⋮ unter „Ansehen“.
    await waehleImMenue(page, kartenMenue(zug), 'Ansehen');
    const blick = seitenblick(page);
    await expect(blick).toBeVisible();
    await expect(zug).toHaveAttribute('data-gewaehlt', 'true');
    const mittel = (key: string) =>
      blick.locator(`[data-lfh="seitenblick-mittel"][data-key="${key}"]`);
    await expect(mittel(`ef-${b.fahrzeug}`)).toBeVisible();
    await expect(mittel(`ef-${b.fahrzeug}`).locator('[data-lfh="fahrzeug-zeichen"]')).toHaveCount(
      1,
    );
    await expect(mittel(`ep-${b.fuehrer}`)).toBeVisible();
    await expect(mittel(`ep-${b.fuehrer}`).locator('[data-lfh="kraeftebaum-marke"]')).toHaveText([
      'F',
    ]);
    // Die Kraft der Gruppe gehört der Gruppe: erst über die Untereinheit.
    await expect(mittel(`ep-${b.helfer}`)).toHaveCount(0);
    await blick.getByRole('button', { name: '1. Gruppe Musterstadt-Nordwest' }).click();
    await expect(mittel(`ep-${b.helfer}`)).toBeVisible();
    await expect(gruppe).toHaveAttribute('data-gewaehlt', 'true');
  }
});

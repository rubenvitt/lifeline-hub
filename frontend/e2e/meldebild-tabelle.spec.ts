import { expect, test, type Page } from '@playwright/test';
import {
  SUBPIXEL,
  anmelden,
  einsatzAnlegen,
  seedeKraefte,
  seedKraeftebaum,
} from './meldebild-kern';
import { wechsleZuRolle } from './rollen-kern';

/**
 * Die Nachweise des Meldebilds am Bildschirm, die NUR im Browser gehen (jsdom rechnet kein
 * Layout).
 *
 * Seit LLH-2241 ist die Kräfteübersicht eine Einheitenliste (eine Zeile je Einheit, flach,
 * Untereinheiten eingerückt) mit einem Seitenblick je Einheit; am Handy steht sie als Karten.
 * Der Kräftebaum bleibt als Meldeblatt nur auf Papier.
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

/**
 * NACHWEIS 1 — am Handschirm Karten, „Ansehen“ öffnet den Seitenblick über die ganze Breite und
 * zeigt die Kräfte ohne Einheit. Ohne Querscrollen.
 */
test('Kräfteübersicht bei 390 px: Karten, „Ansehen“ öffnet den Seitenblick über die ganze Breite', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Meldebild ${Date.now()}`);
  await seedeKraefte(page, einsatzId, 8);

  await page.setViewportSize(HANDSCHIRM);
  await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);

  const bereich = page.getByRole('region', { name: 'Kräfteübersicht' });
  await expect(bereich).toHaveCount(1);
  await expect(bereich.locator('[data-lfh="datensicht-karte"]')).toHaveCount(1);
  await expect(bereich.locator('.ant-table')).toHaveCount(0);
  // Das Meldeblatt steht im DOM, aber nicht am Schirm.
  await expect(page.locator('[data-lfh="meldeblatt-druck"]')).toBeHidden();

  const rest = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(rest, `die Seite scrollt waagerecht (${rest}px)`).toBeLessThanOrEqual(SUBPIXEL);

  // `click()` prüft das Trefferziel.
  await bereich.getByRole('button', { name: 'Ohne Einheit ansehen' }).click();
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
 * NACHWEIS 2 — Kennzahlen und „Braucht Aufmerksamkeit“ brechen um, statt waagerecht zu scrollen
 * (1024 px, Inhaltsbreite unter 950 px). Gesät werden Personal und vier Einheiten mit je einem
 * Fahrzeug; keine hat je zurückgemeldet, also stehen vier Einträge im Paneel.
 */
test('Kennzahlen und „Braucht Aufmerksamkeit“ brechen um statt waagerecht zu scrollen', async ({
  page,
}) => {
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

  const zahlen = page.locator('[data-lfh="kraefte-kennzahlen"]');
  const kennzahl = (titel: string) =>
    zahlen.locator('[data-lfh="kennzahl"]').filter({ hasText: titel });
  await expect(kennzahl('Einheiten').locator('[data-lfh="kennzahl-wert"]')).toHaveText('4');
  await expect(kennzahl('Kräfte').locator('[data-lfh="kennzahl-wert"]')).toHaveText('4');
  await expect(kennzahl('Fahrzeuge').locator('[data-lfh="kennzahl-wert"]')).toHaveText('4');
  const paneel = page.locator('[data-lfh="kraefte-aufmerksamkeit"]');
  await expect(paneel.locator('[data-lfh="aufmerksamkeit-eintrag"]')).toHaveCount(4);

  for (const [name, el] of [
    ['Kennzahlen', zahlen],
    ['Aufmerksamkeit', paneel],
  ] as const) {
    const mass = await el.evaluate((e) => ({
      scrollWidth: e.scrollWidth,
      clientWidth: e.clientWidth,
    }));
    expect(
      mass.clientWidth,
      `${name}: Messung soll auf höchstens 950 px Inhaltsbreite laufen (gemessen ${mass.clientWidth}px)`,
    ).toBeLessThanOrEqual(950);
    expect(
      mass.scrollWidth,
      `${name} scrollt waagerecht: ${mass.scrollWidth}px Inhalt in ${mass.clientWidth}px Fläche`,
    ).toBeLessThanOrEqual(mass.clientWidth + SUBPIXEL);
  }
  for (const titel of ['Einheiten', 'Kräfte', 'Fahrzeuge']) {
    await expect(kennzahl(titel)).toBeInViewport();
  }
});

/**
 * NACHWEIS 3 — alle fünf Spalten ohne Querscrollen im Bild (LFH-973, LLH-2241 D5), als Admin und
 * als Führungspersonal (LFH-435); ohne Leserecht auf Meldungen (403 per `page.route`) steht die
 * Spalte „Rückmeldung“ mit „—“, nirgends „Keine Rückmeldung“. Bei 1440 (Desktop), 1366
 * (Fükw-Hauptgerät) und 1180 (Tablet quer).
 */
const SPALTEN_SCHIRME = [1440, 1366, 1180];

test('Einheitenliste: alle Spalten ohne Querscrollen im Bild, Admin und Führungspersonal', async ({
  page,
}) => {
  // Drei Durchgänge zu je drei Schirmen, jeder mit frischem `goto`.
  test.setTimeout(120_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Meldebild Spalten ${Date.now()}`);
  await seedeKraefte(page, einsatzId, 2);
  // Lange Einheitennamen: die Einheit ist die Fließspalte und darf die Tabelle nicht aufweiten.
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
    for (const breite of SPALTEN_SCHIRME) {
      await page.setViewportSize({ width: breite, height: 900 });
      await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
      const bereich = page.getByRole('region', { name: 'Kräfteübersicht' });
      // Drei Einheiten und „Ohne Einheit“.
      await expect(bereich.locator('tr.ant-table-row')).toHaveCount(4);
      const ort = `${wer} ${breite}px`;
      const rest = await bereich
        .locator('.ant-table-body, .ant-table-content')
        .first()
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(rest, `${ort}: die Tabelle scrollt waagerecht (${rest}px)`).toBeLessThanOrEqual(
        SUBPIXEL,
      );
      for (const name of ['Einheit', 'Lage', 'Fahrzeuge', 'Kräfte', 'Rückmeldung']) {
        await expect(
          bereich.getByRole('columnheader', { name, exact: true }),
          `${ort}: Kopf „${name}“`,
        ).toBeInViewport({ ratio: 1 });
      }
      const rueckmeldung = bereich.locator('[data-lfh="einheit-rueckmeldung"]');
      if (rueckmeldungLesbar) {
        await expect(rueckmeldung).toHaveText(Array(3).fill('Keine Rückmeldung'));
      } else {
        // Gepollt: erst die 403 nimmt die Zellen.
        await expect(rueckmeldung).toHaveCount(0);
        await expect(bereich.getByText('Keine Rückmeldung')).toHaveCount(0);
      }
      test.info().annotations.push({
        type: 'messwert',
        description: `${ort}: Restweg ${rest}px`,
      });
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
 * NACHWEIS 4 — Einheit und Untereinheit in der Liste, der Rest im Seitenblick (LLH-2241 D5, D6).
 * Am Fükw-Hauptgerät (1366) und am Desktop (1440): die Gruppe steht eingerückt unter dem Zug, ein
 * Klick in die Zeile öffnet den Seitenblick mit Fahrzeug und Besatzung („F“), von dort führt die
 * Untereinheit weiter. Weder Liste noch Werkzeugzeile laufen über, die Werkzeugzeile steht in
 * EINER Zeile.
 */
test('Einheitenliste und Seitenblick: Zug → Gruppe, Fahrzeug mit Besatzung, 1366 und 1440 px', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Kräftebaum ${Date.now()}`);
  const b = await seedKraeftebaum(page, einsatzId);
  for (const breite of [1366, 1440]) {
    await page.setViewportSize({ width: breite, height: 900 });
    await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
    const bereich = page.getByRole('region', { name: 'Kräfteübersicht' });
    const zeile = (key: string) => bereich.locator(`tr[data-row-key="${key}"]`);

    await expect(zeile(`eh-${b.zug}`)).toBeVisible();
    await expect(zeile(`eh-${b.gruppe}`)).toBeVisible();
    // Mittel sind keine Zeilen der Liste.
    await expect(zeile(`ef-${b.fahrzeug}`)).toHaveCount(0);
    await expect(zeile(`ep-${b.fuehrer}`)).toHaveCount(0);
    // Die Gruppe ist eingerückt: ihr Zeichen beginnt rechts von dem des Zugs.
    const zeichenX = (key: string) =>
      zeile(key)
        .locator('[data-lfh="einheit-zeichen"]')
        .evaluate((el) => el.getBoundingClientRect().x);
    expect(await zeichenX(`eh-${b.gruppe}`)).toBeGreaterThan((await zeichenX(`eh-${b.zug}`)) + 8);
    // Die Elternzeile kumuliert die Stärke, das Fahrzeug steht als Chip.
    await expect(zeile(`eh-${b.zug}`).locator('[data-lfh="einheit-kraefte"]')).toContainText(
      '1/0/1//2',
    );
    await expect(
      zeile(`eh-${b.zug}`).locator('[data-lfh="einheit-fahrzeuge"] [data-lfh="status"]'),
    ).toHaveCount(1);

    // Ohne Querscrollen: Tabelle und Werkzeugzeile.
    const rest = await bereich
      .locator('.ant-table-body, .ant-table-content')
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(rest, `${breite}px: die Tabelle scrollt waagerecht (${rest}px)`).toBeLessThanOrEqual(
      SUBPIXEL,
    );
    const werkzeuge = page.locator('[data-lfh="meldebild-werkzeuge"]');
    // Eine Zeile: jedes Kind beginnt, bevor das niedrigste endet.
    const kanten = await werkzeuge.evaluate((el) =>
      [...el.children].map((k) => {
        const r = k.getBoundingClientRect();
        return { oben: r.top, unten: r.bottom };
      }),
    );
    const tiefsteOberkante = Math.max(...kanten.map((k) => k.oben));
    const hoechsteUnterkante = Math.min(...kanten.map((k) => k.unten));
    expect(
      tiefsteOberkante,
      `${breite}px: die Werkzeugzeile bricht um (${JSON.stringify(kanten)})`,
    ).toBeLessThan(hoechsteUnterkante);

    // Ein Klick in die Zeile (nicht auf den Namen, der ist ein Link) öffnet den Seitenblick.
    await zeile(`eh-${b.zug}`).locator('[data-lfh="einheit-kraefte"]').click();
    const blick = seitenblick(page);
    await expect(blick).toBeVisible();
    await expect(zeile(`eh-${b.zug}`)).toHaveClass(/zeile-hervorgehoben/);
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
    await expect(zeile(`eh-${b.gruppe}`)).toHaveClass(/zeile-hervorgehoben/);
  }
});

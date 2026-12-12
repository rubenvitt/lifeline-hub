import { expect, test, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { pruefeFokusVerdeckung } from './fokus-kern';
import { anmelden, oeffneArbeitsplatz, tafelKarte } from './meldebild-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Die Tafel der Seite Kräfte (LLH-2540, Entwurf LLH-2294): je Einsatzabschnitt eine Spalte mit
 * einer Karte je Einheit, die Untereinheit eingerückt in ihrer Obereinheit, Einheiten ohne
 * Abschnitt vorn unter „Ohne Abschnitt“. Eine Karte öffnet den Arbeitsplatz. Am Handy rollt die
 * Tafel in sich quer, die Seite nicht; der Spaltenkopf bleibt beim Rollen stehen.
 */

async function seede(page: Page) {
  const einsatz = await einsatzPerApi(page, 'Abschnitte Musterstadt');
  const basis = `/api/incidents/${einsatz}`;
  const neu = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  const nord = await neu('/sectors', { name: 'Abschnitt Nord' });
  await neu('/sectors', { name: 'Abschnitt Süd' });
  const zug = await neu('/units', { name: '1. Zug Nordwest', abschnitt_id: nord });
  const gruppe = await neu('/units', { name: '1. Gruppe Nordwest', ueber_einheit_id: zug });
  const trupp = await neu('/units', { name: 'Trupp Logistik' });
  return { einsatz, zug, gruppe, trupp };
}

async function zeigeTafel(page: Page, einsatz: string) {
  await page.goto(`/einsaetze/${einsatz}/kraefteuebersicht`);
  const tafel = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
  await expect(tafel.getByText('1. Gruppe Nordwest')).toBeVisible();
  return tafel;
}

test('Tafel: Spalte je Abschnitt, „Ohne Abschnitt“ vorn, Untereinheit in der Obereinheit, Karte öffnet den Arbeitsplatz', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  const tafel = await zeigeTafel(page, s.einsatz);

  const spalten = tafel.locator('[data-lfh="tafel-spalte"]');
  await expect(spalten).toHaveCount(3);
  await expect(spalten.nth(0).locator('h3')).toHaveText('Ohne Abschnitt');
  await expect(spalten.nth(1).locator('[data-lfh="tafel-spaltenkopf"]')).toContainText(
    'Abschnitt Nord',
  );
  // Ein leerer Abschnitt ist eine Aussage: die Spalte steht, „keine Einheit“.
  await expect(spalten.nth(2)).toContainText('keine Einheit');
  await expect(spalten.nth(0).getByText('Trupp Logistik', { exact: true })).toBeVisible();

  const zug = tafelKarte(page, `eh-${s.zug}`);
  const gruppe = tafelKarte(page, `eh-${s.gruppe}`);
  await expect(gruppe).toHaveAttribute('data-tiefe', '1');
  await expect(zug.locator(`[data-key="eh-${s.gruppe}"]`)).toHaveCount(1);

  // Der Name öffnet den Arbeitsplatz der Untereinheit (LLH-2542, LLH-2559).
  await oeffneArbeitsplatz(page, `eh-${s.gruppe}`);
  await expect(
    page.getByRole('heading', { name: '1. Gruppe Nordwest', exact: true }),
  ).toBeVisible();
});

test('„Wer ist frei“ hebt hervor und dämpft, ohne dass eine Karte springt; ein zweiter Klick hebt auf', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const s = await seede(page);
  await zeigeTafel(page, s.einsatz);
  const trupp = tafelKarte(page, `eh-${s.trupp}`);
  const vorher = await trupp.boundingBox();

  const frei = page.getByRole('button', { name: /^Wer ist frei/ });
  await frei.click();
  await expect(frei).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/frage=frei/);
  // Ohne Status ist keine Einheit frei: alles gedämpft, nichts ausgeblendet.
  await expect(trupp).toHaveAttribute('data-gedaempft', 'true');
  await expect(trupp).toBeVisible();
  expect(await trupp.boundingBox(), 'die Karte bleibt, wo sie war (Prüfliste 12)').toEqual(vorher);

  await frei.click();
  await expect(frei).toHaveAttribute('aria-pressed', 'false');
  await expect(trupp).not.toHaveAttribute('data-gedaempft', /.*/);
});

test.describe('Handy', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('die Tafel rollt in sich quer, die Seite nicht; der Spaltenkopf bleibt stehen', async ({
    page,
  }) => {
    await anmelden(page, { startseite: false });
    const s = await seede(page);
    const tafel = await zeigeTafel(page, s.einsatz);
    const quer = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(quer, 'kein waagerechter Bildlauf der Seite').toBeLessThanOrEqual(0);
    const breite = await tafel.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(breite, 'drei Spalten zu je 280 px rollen in der Tafel').toBeGreaterThan(0);
    const spalte = tafel.locator('[data-lfh="tafel-spalte"]').nth(1);
    const box = await spalte.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(280 - 0.5);
  });
});

/*
 * Prüfliste 13 (WCAG 2.4.11): der Spaltenkopf klebt im eigenen Bildlauf der Tafel. Rückwärts
 * getabbt rollt die Tafel jede Karte unter den Kopf (`scroll-padding`), keine verschwindet
 * dahinter. Eine Spalte mit zwölf Einheiten macht die Tafel senkrecht rollbar.
 *
 * Ob der Lauf am Kopf war, zeigt die Tafel selbst: die letzte Karte rollt sie ans Ende, rückwärts
 * muss sie wieder ganz oben stehen. Das Berühren des Kopfes taugt dafür nicht: `scroll-padding`
 * lässt mit Absicht `2 × paddingXS` Luft unter dem Spaltenkopf, berührt wird dann nur der
 * Seitenkopf, wenn das Fenster mitrollt, und das hing an der Startlage (alpha rot 12.12.2026).
 */
test('Tafel: kein Fokusziel verschwindet beim Tabben hinter dem klebenden Spaltenkopf', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await anmelden(page, { startseite: false });
  const einsatz = await einsatzPerApi(page, 'Fokus Tafel');
  const basis = `/api/incidents/${einsatz}`;
  const abschnitt = await page.request.post(`${basis}/sectors`, {
    data: { name: 'Abschnitt Nord' },
  });
  expect(abschnitt.ok(), await abschnitt.text()).toBe(true);
  const abschnittId = ((await abschnitt.json()) as { id: number }).id;
  const ANZAHL = 12;
  for (let n = 1; n <= ANZAHL; n += 1) {
    const r = await page.request.post(`${basis}/units`, {
      data: { name: `Trupp ${String(n).padStart(2, '0')}`, abschnitt_id: abschnittId },
    });
    expect(r.ok(), await r.text()).toBe(true);
  }

  const gemessen: string[] = [];
  for (const flaeche of [
    { width: 1024, height: 600 },
    { width: 1366, height: 520 },
  ]) {
    await page.setViewportSize(flaeche);
    for (const dichte of ['kompakt', 'handschuh']) {
      const lauf = `${flaeche.width}×${flaeche.height}/${dichte}`;
      // Dieselbe Adresse neu geladen stellt die Rollposition des vorigen Durchgangs wieder her
      // (`RollWiederherstellung`, LLH-1826), unter Last erst nach dem Fokus. Jeder Durchgang
      // beginnt deshalb oben: das Fenster vor dem Verlassen nach oben, gemerkt wird dann 0.
      await page.evaluate(
        () =>
          new Promise<void>((fertig) => {
            if (window.scrollY === 0) {
              fertig();
              return;
            }
            window.addEventListener('scroll', () => fertig(), { once: true });
            window.scrollTo(0, 0);
          }),
      );
      await ladeInDichte(page, `/einsaetze/${einsatz}/kraefteuebersicht`, dichte);
      const tafel = page.getByRole('region', { name: 'Tafel nach Abschnitten' });
      await expect(tafel.getByText(`Trupp ${ANZAHL}`, { exact: true })).toBeVisible();
      const reserve = await tafel.evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(reserve, `${lauf}: Vorbedingung — die Tafel muss senkrecht rollen`).toBeGreaterThan(0);
      const kopf = tafel.locator('[data-lfh="tafel-spaltenkopf"]').first();
      await expect(kopf).toHaveCSS('position', 'sticky');

      const karten = tafel.locator('[data-lfh="tafel-karte"]');
      const tafelRolle = () => tafel.evaluate((el) => el.scrollTop);
      await karten.last().getByRole('button').last().focus();
      expect(
        await tafelRolle(),
        `${lauf}: Vorbedingung — die letzte Karte rollt die Tafel ans Ende`,
      ).toBeGreaterThan(0);
      const rueck = await pruefeFokusVerdeckung(page, ANZAHL * 4, 'Shift+Tab', {
        region: '[data-lfh="kraefte-tafel"]',
        beschnitt: true,
      });
      expect(rueck.stoppsInRegion, `${lauf}: rückwärts durch die Tafel`).toBeGreaterThanOrEqual(
        ANZAHL,
      );
      expect(
        await tafelRolle(),
        `${lauf}: Vorbedingung — rückwärts rollt der Lauf jede Karte unter den Spaltenkopf, bis die Tafel oben steht`,
      ).toBe(0);
      expect(rueck.verdeckt, `${lauf} rückwärts:\n${rueck.verdeckt.join('\n')}`).toEqual([]);

      await karten.first().getByRole('button').first().focus();
      const vor = await pruefeFokusVerdeckung(page, ANZAHL * 4, 'Tab', {
        region: '[data-lfh="kraefte-tafel"]',
        beschnitt: true,
      });
      expect(vor.verdeckt, `${lauf} vorwärts:\n${vor.verdeckt.join('\n')}`).toEqual([]);
      gemessen.push(
        `${lauf}: ${rueck.stoppsInRegion} Stopps rückwärts, ${rueck.stoppsBeruehrt} an Klebendem`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

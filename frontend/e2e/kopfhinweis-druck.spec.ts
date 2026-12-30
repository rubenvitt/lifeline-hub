import { expect, test, type Page } from '@playwright/test';
import { pdfAuszug } from './pdf-kern';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * Der Kopfhinweis „Aktualisierung fehlgeschlagen · Stand womöglich veraltet“ (`EinsatzSeite`) steht
 * nie auf Papier: Er gilt irgendeiner Abfrage des Einsatzes, nicht dem Blatt, und der Empfänger
 * eines freigegebenen Befehls müsste ihn anzweifeln. Die Regel steht einmal in `druck/druck.css`,
 * samt Hülle: Auch leer erzwänge sie vor dem quer benannten Blatt des Kommunikationsplans eine
 * eigene Seite im Hochformat (LFH-893).
 *
 * Der Hinweis entsteht wie im Feld: Die Seite steht, danach scheitert jeder Abruf, und ein Ereignis
 * von einem anderen Gerät lässt nachfragen.
 */

const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const HINWEIS = 'Aktualisierung fehlgeschlagen · Stand womöglich veraltet';
const HUELLE = '[data-lfh="seiten-beschreibung"]';

/** Ab hier kommt kein Abruf der Seite mehr durch, der Live-Strom schon. */
async function lassStandVeralten(page: Page, einsatzId: string) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) =>
      route.request().headers()['accept']?.includes('text/event-stream')
        ? route.continue()
        : route.abort('connectionreset'),
  );
  // `page.request` läuft an der Sperre vorbei, wie ein anderes Gerät.
  const antwort = await page.request.patch(`/api/incidents/${einsatzId}`, {
    data: { stichwort: 'Hochwasser' },
  });
  expect(antwort.ok(), await antwort.text()).toBe(true);
  await expect(page.locator(HUELLE).getByText(HINWEIS), 'Vorbedingung: am Schirm').toBeVisible({
    timeout: 20_000,
  });
}

/** Unter Druckmedium ohne Hinweis und Hülle; in Chromium auch im PDF, dessen Seiten zurückkommen. */
async function druckeOhneHinweis(page: Page) {
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator(HUELLE), 'die Hülle belegt keinen Platz').toBeHidden();
  await expect(page.getByText(HINWEIS)).toBeHidden();
  if (page.context().browser()?.browserType().name() !== 'chromium') return undefined;
  const seiten = await pdfAuszug(await page.pdf({ format: 'A4', preferCSSPageSize: true }));
  for (const seite of seiten) {
    expect(seite.text).not.toContain('Aktualisierung fehlgeschlagen');
    expect(seite.text).not.toContain('Erneut abrufen');
  }
  return seiten;
}

test('Befehl: der Kopfhinweis steht am Schirm, nicht auf dem Blatt', async ({ page }) => {
  await anmeldenPerApi(page, 'admin', PW, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Kopfhinweis Befehl ${Date.now()}`);
  const pfad = `/api/incidents/${einsatzId}/orders`;
  const neu = await page.request.post(pfad, {
    data: { vorlage: 'befehl_lad', titel: 'Befehl Kopfhinweis' },
  });
  expect(neu.ok(), await neu.text()).toBe(true);
  const id = ((await neu.json()) as { id: number }).id;
  const inhalt = await page.request.patch(`${pfad}/${id}`, {
    data: {
      abschnitte: [
        { schluessel: 'lage', text: 'Der Pegel steigt weiter.' },
        { schluessel: 'auftrag', text: 'Deich sichern.' },
        { schluessel: 'durchfuehrung', text: 'Abschnitt Nord beginnt.' },
      ],
    },
  });
  expect(inhalt.ok(), await inhalt.text()).toBe(true);
  const frei = await page.request.post(`${pfad}/${id}/release`);
  expect(frei.ok(), await frei.text()).toBe(true);

  await page.goto(`/einsaetze/${einsatzId}/auftraege/befehle/${id}`);
  await expect(page.locator('.markdown p', { hasText: 'Der Pegel steigt weiter.' })).toBeVisible();
  await lassStandVeralten(page, einsatzId);

  const seiten = await druckeOhneHinweis(page);
  if (seiten) expect(seiten[0].text).toContain('Der Pegel steigt weiter.');
});

test('Kommunikationsplan: mit Kopfhinweis ein Blatt quer, keine Seite davor', async ({ page }) => {
  await anmeldenPerApi(page, 'admin', PW, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Kopfhinweis Plan ${Date.now()}`);
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen`);
  await expect(page.locator('.kommunikationsplan-blatt')).toBeVisible();
  await lassStandVeralten(page, einsatzId);

  const seiten = await druckeOhneHinweis(page);
  if (seiten) {
    expect(seiten, 'keine fast leere Seite vor dem Plan').toHaveLength(1);
    expect(seiten[0].breite, 'quer').toBeGreaterThan(seiten[0].hoehe);
  }
});

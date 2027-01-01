import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  KOPF_BEI_360,
  ladeInUmstaenden,
  liesKurz,
  sammle,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// „Auftrag erteilen“ am Tagebucheintrag und an der Meldung (LLH-2773): der Sprung ins Formular der
// Aufträge, wie viele Griffe er kostet, und der Rückweg an dieselbe Stelle. Was hinausgeht, prüft Vitest.

/** `BILDER=<Ordner>` legt von jedem Schritt ein Bild ab. */
const BILDER = process.env.BILDER;
const EINHEITEN = ['Florian Nord 41-1', 'Rotkreuz Nord 83-1', 'Wasserwacht 5'];
const GROESSEN = [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
] satisfies Umstaende[];

let konto: { benutzername: string; passwort: string };
/** Je Test ein Einsatz: Erteiltes des einen stünde sonst im anderen. */
const einsaetze: string[] = [];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  for (let n = 1; n <= GROESSEN.length * 2; n++) {
    const einsatz = await sende(page, '/api/incidents', {
      bezeichnung: `Übung Auftrag daraus ${n}`,
      einsatzart: 'uebung',
    });
    const id = String(einsatz.id);
    einsaetze.push(id);
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    for (const name of EINHEITEN) await sende(page, `/api/incidents/${id}/units`, { name });
    for (let i = 1; i <= 24; i++) {
      await sende(page, `/api/incidents/${id}/etb`, {
        typ: 'meldung',
        inhalt: `Deich Abschnitt ${i} weicht auf, Sandsäcke fehlen.`,
        von: 'Deichwache Nord',
        an: 'Einsatzleitung',
        meldeweg: 'funk',
      });
      await sende(page, `/api/incidents/${id}/reports`, {
        absender: `Trupp ${i}`,
        inhalt: `Brauchen Sandsäcke an Abschnitt ${i}.`,
        meldeweg: 'funk',
        ereigniszeit: wireVor(30 - i),
        meldungsart: 'anfrage',
      });
    }
  }
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const formular = (page: Page) => page.getByRole('complementary', { name: 'Neuer Auftrag' });
const auftragstext = (page: Page) =>
  formular(page).getByRole('textbox', { name: 'Auftrag', exact: true });
const auftrag = (page: Page) => page.getByRole('complementary', { name: 'Auftrag 1' });
const schliesse = async (akte: Locator) => {
  const taste = akte.getByRole('button', { name: /^(Schließen|zurück)$/ });
  await liesKurz(taste);
  await taste.click();
};

/** Zählt die Griffe und hält von jedem Schritt ein Bild. */
const begleite = (page: Page, umstaende: Umstaende, art: string) => {
  let griffe = 0;
  return {
    druecke: async (ziel: Locator) => {
      await ziel.click();
      griffe++;
    },
    getGriffe: () => griffe,
    bild: async (name: string) => {
      if (BILDER)
        await page.screenshot({ path: `${BILDER}/${art}-${umstaende.breite}-${name}.png` });
    },
    messe: () =>
      expect
        .poll(async () =>
          (await sammle(page, umstaende)).befunde.filter((b) => !KOPF_BEI_360.test(b)),
        )
        .toEqual([]),
  };
};
const top = async (ziel: Locator) => Math.round((await ziel.boundingBox())!.y);

for (const [i, umstaende] of GROESSEN.entries()) {
  const { breite, hand } = umstaende;

  test(`aus dem Tagebucheintrag und zurück an dieselbe Stelle: ${breite}, ${hand}`, async ({
    page,
  }) => {
    const id = einsaetze[i];
    const { druecke, getGriffe, bild, messe } = begleite(page, umstaende, 'eintrag');
    await ladeInUmstaenden(page, `/einsaetze/${id}/etb?q=Deich`, umstaende);
    const zeile = page
      .locator('[data-zeile]', { hasText: 'Deich Abschnitt 12 weicht auf' })
      .getByRole('button')
      .first();
    await zeile.scrollIntoViewIfNeeded();
    // 1
    await druecke(zeile);
    const taste = page.getByRole('button', { name: 'Auftrag erteilen', exact: true });
    await expectGanzImBild(taste);
    await liesKurz(taste);
    const vorher = await top(zeile);
    // 2
    await druecke(taste);
    await expect(page).toHaveURL(/\/auftraege\?erteilen=etb-\d+$/);
    await expect(auftragstext(page)).toHaveValue(
      'Deich Abschnitt 12 weicht auf, Sandsäcke fehlen.',
    );
    await expect(
      formular(page).getByRole('link', { name: /^Aus Nr\. \d+ im Tagebuch$/ }),
    ).toBeVisible();
    const einheit = formular(page).getByRole('checkbox', { name: EINHEITEN[0], exact: true });
    await expectGanzImBild(einheit);
    await bild('formular');
    await messe();

    const isWieder = async () => {
      await expect(page).toHaveURL(/\/etb\?q=Deich$/);
      await expect(zeile).toHaveAttribute('aria-expanded', 'true');
      await expect.poll(async () => Math.abs((await top(zeile)) - vorher)).toBeLessThanOrEqual(2);
    };
    await schliesse(formular(page));
    await isWieder();
    await liesKurz(taste);
    // Ein Doppeltipp ist ein Schritt, und er erteilt nichts.
    await taste.dblclick();
    await expect(auftragstext(page)).toHaveValue(/Abschnitt 12/);
    await page.goBack();
    await isWieder();
    await page.goForward();

    // 3, den Text vorher geändert: Der Wortlaut bleibt lesbar.
    await liesKurz(einheit);
    await druecke(einheit);
    await auftragstext(page).fill('500 Sandsäcke an Abschnitt 12 bringen');
    await expect(formular(page).getByText(/^Wortlaut: Deich Abschnitt 12/)).toBeVisible();
    await bild('geaendert');
    await messe();
    // 4
    const erteilen = formular(page).getByRole('button', { name: `An ${EINHEITEN[0]} erteilen` });
    await liesKurz(erteilen);
    await druecke(erteilen);
    await expect(auftrag(page)).toContainText('500 Sandsäcke an Abschnitt 12 bringen');
    expect(getGriffe()).toBe(4);
    await expect(auftrag(page).getByRole('link', { name: 'Aus dem Tagebuch' })).toBeVisible();
    await bild('erteilt');

    await schliesse(auftrag(page));
    await isWieder();
    await expect(page.getByRole('link', { name: /^Folgeauftrag/ })).toBeVisible();
    await bild('zurueck');
    const alle = await page.request.get(`/api/incidents/${id}/tasks`);
    expect(await alle.json()).toHaveLength(1);
  });

  test(`aus der Meldung und zurück zu ihrer Akte: ${breite}, ${hand}`, async ({ page }) => {
    const id = einsaetze[GROESSEN.length + i];
    const { druecke, getGriffe, bild, messe } = begleite(page, umstaende, 'meldung');
    await ladeInUmstaenden(page, `/einsaetze/${id}/meldungen?richtung=intern`, umstaende);
    const zeile = page.getByRole('button', { name: /Trupp 7\b/ });
    await zeile.scrollIntoViewIfNeeded();
    // 1
    await druecke(zeile);
    const akte = page.getByRole('complementary', { name: 'Trupp 7', exact: true });
    const taste = akte.getByRole('button', { name: 'Auftrag erteilen' });
    await liesKurz(taste);
    // 2
    await druecke(taste);
    await expect(page).toHaveURL(/\/auftraege\?erteilen=\d+$/);
    await expect(auftragstext(page)).toHaveValue('Trupp 7: Brauchen Sandsäcke an Abschnitt 7.');
    const einheit = formular(page).getByRole('checkbox', { name: EINHEITEN[0], exact: true });
    await expectGanzImBild(einheit);
    await bild('formular');
    await messe();

    await schliesse(formular(page));
    await expect(page).toHaveURL(/\/meldungen\?richtung=intern&meldung=\d+$/);
    await expect(akte).toBeVisible();
    await liesKurz(taste);
    await taste.click();

    // 3
    await liesKurz(einheit);
    await druecke(einheit);
    const erteilen = formular(page).getByRole('button', { name: `An ${EINHEITEN[0]} erteilen` });
    await liesKurz(erteilen);
    // 4
    await druecke(erteilen);
    await expect(auftrag(page)).toContainText('Brauchen Sandsäcke an Abschnitt 7.');
    expect(getGriffe()).toBe(4);
    await bild('erteilt');

    await schliesse(auftrag(page));
    await expect(akte.getByRole('region', { name: 'Daraus wurde' })).toContainText('ein Auftrag');
    const nummer = new URL(page.url()).searchParams.get('meldung');
    await expect
      .poll(async () => {
        const antwort = await page.request.get(`/api/incidents/${id}/reports/${nummer}`);
        return ((await antwort.json()) as { status: string }).status;
      })
      .toBe('in_bearbeitung');
    await bild('zurueck');
    // Dahinter liegt die Liste, mit Filter und an derselben Stelle.
    await page.goBack();
    await expect(akte).toHaveCount(0);
    await expect(page).toHaveURL(/\/meldungen\?richtung=intern$/);
    await expect(zeile).toBeInViewport();
  });
}

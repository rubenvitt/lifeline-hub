import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  KOPF_BEI_360,
  ladeInUmstaenden,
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

// „Neuer Auftrag“ im echten Browser: Maße in jedem Zustand, Griffe, Bildschirmtastatur, erstes Zeichen.
// Was hinausgeht und wann es nicht hinausgeht, prüft Vitest.

/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;
const TEXT = 'Zufahrt zur Verletztensammelstelle über die Nordseite freiräumen und offen halten.';
const EINHEITEN = [
  'Florian Nord 41-1',
  'Florian Nord 41-2',
  'Rotkreuz Nord 83-1',
  'Wasserwacht 5',
  'Bergungsgruppe Hafen',
  'San-Trupp 6',
  'Fachgruppe Räumen',
];

let konto: { benutzername: string; passwort: string };
/** Je Test ein Einsatz mit denselben Einheiten und einer Sofortmeldung. */
const einsaetze: { id: string; meldung: number }[] = [];
const UMSTAENDE = [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'hand', licht: 'tag', breite: 360 },
  { hand: 'handschuh', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  for (let n = 1; n <= UMSTAENDE.length + 3; n++) {
    const einsatz = await sende(page, '/api/incidents', {
      bezeichnung: `Übung Erteilen ${n}`,
      einsatzart: 'uebung',
    });
    const id = String(einsatz.id);
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    for (const name of EINHEITEN) await sende(page, `/api/incidents/${id}/units`, { name });
    await sende(page, `/api/incidents/${id}/sectors`, { name: 'Hafen' });
    const meldung = await sende(page, `/api/incidents/${id}/reports`, {
      absender: 'Trupp Süd',
      inhalt: 'Person im Wasser an der Nordmole.',
      meldeweg: 'funk',
      ereigniszeit: wireVor(2),
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      // Länger als der Lauf: Danach käme ein Alarm ins Bild.
      bestaetigung_frist_min: 240,
    });
    einsaetze.push({ id, meldung: meldung.id });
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

const seite = (id: string, ziel = '') => `/einsaetze/${id}/auftraege${ziel}`;
const formular = (page: Page) => page.getByRole('complementary', { name: 'Neuer Auftrag' });
const fuss = (page: Page) => formular(page).locator('.ll-akte-fuss');
const text = (page: Page) => formular(page).getByRole('textbox', { name: 'Auftrag', exact: true });
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
/** Eben geöffnet nimmt das Formular noch keinen Druck an: So lange braucht der erste Blick. */
// oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
const liesKurz = (page: Page) => page.waitForTimeout(600);
const waehle = (page: Page, name: string) =>
  formular(page).getByRole('checkbox', { name, exact: true }).click();

for (const [i, umstaende] of UMSTAENDE.entries()) {
  const { hand, licht, breite } = umstaende;
  test(`Formular in jedem Zustand: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { id, meldung } = einsaetze[i];
    const handy = breite === 360 || breite === 390 || breite === 844;
    const pruefe = async (name: string) => {
      const datei = `${name}-${breite}-${hand}-${licht}`;
      await bild(page, datei);
      await expect
        .poll(
          async () => (await sammle(page, umstaende)).befunde.filter((b) => !KOPF_BEI_360.test(b)),
          { message: name },
        )
        .toEqual([]);
      if (!BILDER) return;
      const roll = (y: number) =>
        page.evaluate((ziel) => {
          document.querySelector('[data-vorn] .ll-akte-inhalt')?.scrollTo(0, ziel);
          window.scrollTo(0, ziel);
        }, y);
      await roll(99_999);
      await bild(page, `${datei}-unten`);
      await roll(0);
    };

    await ladeInUmstaenden(page, seite(id), umstaende);
    await expect(page.locator('.ll-zeilen-zeile')).toHaveCount(1);
    // Die Leiste der Bereiche misst bei 360 px der Rahmen selbst.
    if (breite !== 360) await pruefe('liste');
    await page.getByRole('button', { name: 'Auftrag erteilen', exact: true }).click();
    await expect(formular(page).getByRole('checkbox').first()).toBeVisible();
    await liesKurz(page);
    await pruefe('leer');

    await fuss(page).getByRole('button').first().click();
    await expect(
      formular(page).getByText('Mindestens eine Stelle ist nötig.').first(),
    ).toBeVisible();
    await pruefe('fehlt');

    for (const name of EINHEITEN.slice(0, 3)) await waehle(page, name);
    await text(page).fill(TEXT);
    await formular(page).getByRole('radio', { name: '30 min' }).click();
    await expect(fuss(page).getByRole('button').first()).toContainText('An 3 Stellen erteilen');
    await pruefe('ausgefuellt');
    if (handy) {
      // So hoch ist der Rest über einer offenen Bildschirmtastatur.
      const vorher = page.viewportSize()!;
      await text(page).focus();
      await page.setViewportSize({ width: breite, height: breite === 844 ? 200 : 480 });
      await expectGanzImBild(fuss(page).getByRole('button').first(), 1);
      await bild(page, `tastatur-${breite}-${hand}-${licht}`);
      await page.setViewportSize(vorher);
    }

    await formular(page).getByRole('button', { name: 'Weitere Angaben' }).click();
    for (const name of [
      'Quittieren bis',
      'Dringlichkeit',
      'Zielort',
      'Mittel',
      'Verbindung',
      'Sicherheit',
      'Weg',
      'Zeit',
      'Lage',
      'Absicht',
      'Externe Stelle',
      'Erteilt am',
    ]) {
      const taste = formular(page).getByRole('button', { name, exact: true });
      if (await taste.count()) await taste.click();
    }
    await pruefe('alles');

    await page.context().setOffline(true);
    await expect(
      formular(page).getByRole('button', { name: 'Als Tagebucheintrag vormerken' }),
    ).toBeVisible();
    await pruefe('ohne-netz');
    await page.context().setOffline(false);
    await expect(
      formular(page).getByRole('button', { name: 'Als Tagebucheintrag vormerken' }),
    ).toHaveCount(0);

    await page.route('**/tasks', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'Der Einsatz ist abgeschlossen' } })
        : route.fallback(),
    );
    await fuss(page).getByRole('button', { name: 'An 3 Stellen erteilen' }).click();
    await expect(formular(page).locator('.ll-akte-ablehnung').first()).toBeVisible();
    await pruefe('abgelehnt');
    await page.unroute('**/tasks');
    await fuss(page).getByRole('button', { name: 'An 3 Stellen erteilen' }).click();
    const akte = page.getByRole('complementary', { name: 'Auftrag 1' });
    await expect(akte).toContainText(TEXT);
    await liesKurz(page);
    await pruefe('erteilt');

    await ladeInUmstaenden(page, seite(id, `?erteilen=${meldung}`), umstaende);
    await expect(text(page)).toHaveValue(/Person im Wasser/);
    await pruefe('sofortmeldung');
  });
}

test('vier Griffe und der Text, mit dem Finger ohne Umweg', async ({ page }) => {
  const { id } = einsaetze[UMSTAENDE.length];
  await ladeInUmstaenden(page, seite(id), { hand: 'hand', licht: 'tag', breite: 390 });
  // 1
  await page.getByRole('button', { name: 'Auftrag erteilen', exact: true }).click();
  await expect(formular(page).getByRole('checkbox').first()).toBeVisible();
  // Ohne Rollen: Die eigenen Einheiten stehen schon im Bild.
  await expectGanzImBild(
    formular(page).getByRole('checkbox', { name: 'Florian Nord 41-1', exact: true }),
  );
  // 2
  await waehle(page, 'Florian Nord 41-1');
  // 3
  await text(page).click();
  await text(page).pressSequentially('Zufahrt räumen');
  await expect(text(page)).toHaveValue('Zufahrt räumen');
  await liesKurz(page);
  // 4, und gleich doppelt
  await fuss(page).getByRole('button', { name: 'An Florian Nord 41-1 erteilen' }).dblclick();
  await expect(page.getByRole('complementary', { name: 'Auftrag 1' })).toBeVisible();
  await liesKurz(page);
  const alle = await page.request.get(`/api/incidents/${id}/tasks`);
  expect(await alle.json()).toHaveLength(1);
});

test('schon das erste Zeichen und der erste Druck stehen da', async ({ page }) => {
  const { id } = einsaetze[UMSTAENDE.length + 1];
  const umstaende = { hand: 'maus', licht: 'tag', breite: 1440 } as const;
  const lade = async () => {
    await ladeInUmstaenden(page, seite(id, '?erteilen=frei'), umstaende);
    await expect(formular(page).getByRole('checkbox').first()).toBeVisible();
  };
  await lade();
  await text(page).pressSequentially('Deich');
  await expect(text(page)).toHaveValue('Deich');
  await lade();
  await page.keyboard.type('San');
  const suche = formular(page).getByRole('textbox', { name: /^Andere Stelle/ });
  await expect(suche).toHaveValue('San');
  await lade();
  await waehle(page, 'Wasserwacht 5');
  await expect(
    formular(page).getByRole('checkbox', { name: 'Wasserwacht 5', exact: true }),
  ).toBeChecked();
  for (const [angabe, feld] of [
    ['Mittel', 'Mittel'],
    ['Zielort', 'Zielort'],
  ]) {
    await formular(page).getByRole('button', { name: angabe, exact: true }).click();
    await page.keyboard.type('Pier');
    await expect(formular(page).getByRole('textbox', { name: feld }).first()).toHaveValue('Pier');
  }
});

test('das Angefangene hält einen Wechsel der Frage und der Seite aus', async ({ page }) => {
  const { id } = einsaetze[UMSTAENDE.length + 2];
  await ladeInUmstaenden(page, seite(id, '?erteilen=frei'), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  await text(page).fill('Halle beheizen');
  await page.getByRole('button', { name: /^Quittung fehlt/ }).click();
  await expect(page).toHaveURL(/frage=quittung/);
  await expect(text(page)).toHaveValue('Halle beheizen');
  await page.getByRole('link', { name: 'ETB', exact: true }).click();
  await expect(formular(page)).toHaveCount(0);
  await page.goBack();
  await expect(text(page)).toHaveValue('Halle beheizen');
});

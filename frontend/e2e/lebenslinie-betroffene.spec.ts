import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { sende } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  liesKurz,
  messeSeite,
  messeStand,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Die Liste der Betroffenen im neuen Rahmen (`src/lebenslinie/betroffene/`) im echten Browser: Maße in
// jeder Hand, erste Person hoch im Bild, tausend Personen, kein Abruf einer einzelnen Person. Was in
// welcher Gruppe steht und wie jeder Zustand heißt, prüft Vitest.

/** Die erste Zeile steht höchstens so weit unter dem oberen Rand (Handy, Finger, ohne Alarm). */
const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

interface Angelegt {
  id: number;
  registrier_nr: number;
}

let konto: { benutzername: string; passwort: string };
let einsatzId: string;
let leer: string;

const LANG =
  'Klemmt mit dem linken Unterschenkel unter der Ladebordwand, ansprechbar, klagt über starke Schmerzen und friert, Decke ist da.';
const PERSONEN: object[] = [
  { zustand: LANG, geschlecht: 'maennlich', alter_geschaetzt: 41, antreff_ort: 'Hafenstraße 12' },
  { name: 'Beispiel', vorname: 'Kim', geschlecht: 'weiblich', geburtsdatum: '1984-03-09' },
  {
    name: 'Mustermann-Beispielhausen',
    vorname: 'Alexandra Maria',
    sichtung: 'sk1',
    zustand: 'Atemnot, Rauchgas',
    antreff_ort: 'Halle 3, Tor Nord, hinter dem Gabelstapler',
  },
  {
    sichtung: 'sk2',
    zustand: 'Unterarm offen gebrochen',
    geschlecht: 'divers',
    antreff_ort: 'Kai 4',
  },
  { sichtung: 'sk3', name: 'Probe', zustand: 'Schürfwunden', geschlecht: 'maennlich' },
  { sichtung: 'sk4', antreff_ort: 'Halle 3' },
  { sichtung: 'tot', antreff_ort: 'Halle 3' },
  { sichtung: 'unverletzt', name: 'Übung', vorname: 'Jo' },
  { status: 'vermisst', name: 'Gesucht', vorname: 'Toni', alter_geschaetzt: 9 },
];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  const addUebung = async (bezeichnung: string) => {
    const { id } = await sende(page, '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    await mitgliedEintragen(page, String(id), neu.id, 'fuehrungspersonal');
    return String(id);
  };
  einsatzId = await addUebung('Übung Betroffene');
  for (const person of PERSONEN)
    await sende<Angelegt>(page, `/api/incidents/${einsatzId}/persons`, person);
  leer = await addUebung('Übung ohne Betroffene');
  // Gemessen wird ohne Alarmzeile: Sie gehört dem Rahmen.
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (ziel = '', id = einsatzId) => `/einsaetze/${id}/personen${ziel}`;
const zeilen = (page: Page) => page.locator('.ll-zeilen-zeile');
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const messeZeile = (page: Page) =>
  page.evaluate(() => ({
    oben: Math.round(
      document.querySelector('.ll-zeilen-zeile')?.getBoundingClientRect().top ?? Infinity,
    ),
    ueber: document.documentElement.scrollWidth - innerWidth,
  }));
const HAND: Umstaende = { hand: 'hand', licht: 'tag', breite: 390 };

for (const { hand, licht, breite } of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'handschuh', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[])
  test(`Maße der Liste: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const umstaende = { hand, licht, breite } as const;
    await ladeInUmstaenden(page, seite(), umstaende);
    await expect(zeilen(page)).toHaveCount(PERSONEN.length);
    await bild(page, `liste-${breite}-${hand}-${licht}`);
    const { oben } = await messeZeile(page);
    if (BILDER) console.log(`${breite} ${hand} ${licht}: erste Zeile ${oben} px`);
    await messeSeite(page, umstaende, 'Betroffene');
  });

test('die erste Zeile steht hoch im Bild, und nichts rollt seitwärts', async ({ page }) => {
  for (const [breite, hoehe] of [
    [390, 844],
    [360, 800],
  ])
    for (const ziel of ['', '?filter=vermisst', '?sichtung=unverletzt', '?ansicht=raster'])
      await test.step(`${breite}, ${ziel}`, async () => {
        await ladeInUmstaenden(page, seite(ziel), HAND);
        await page.setViewportSize({ width: breite, height: hoehe });
        await expect(zeilen(page).first()).toBeVisible();
        const { oben, ueber } = await messeZeile(page);
        const wo = `${breite} personen${ziel}`;
        if (BILDER) console.log(`${wo}: erste Zeile ${oben} px, seitwärts ${ueber} px`);
        expect.soft(ueber, `${wo} rollt seitwärts`).toBeLessThanOrEqual(0);
        // Was ein Link eingrenzt, ist eine Zeile mehr, und nur über den Link da.
        if (!ziel.includes('filter')) expect.soft(oben, wo).toBeLessThanOrEqual(HOECHSTENS);
        await bild(page, `erste-${breite}-${ziel.replace(/\W/g, '-')}`);
      });
});

test('mit Handschuh sind Zeilen 72 px hoch, auch am queren Handy', async ({ page }) => {
  for (const breite of [390, 844]) {
    await ladeInUmstaenden(page, seite(), { hand: 'handschuh', licht: 'tag', breite });
    await expect(zeilen(page)).toHaveCount(PERSONEN.length);
    expect((await messeZeile(page)).ueber).toBeLessThanOrEqual(0);
    for (const hoehe of await zeilen(page).evaluateAll((alle) =>
      alle.map((z) => z.getBoundingClientRect().height),
    ))
      expect(hoehe).toBeGreaterThanOrEqual(71.5);
  }
});

test('am Rechner steht „Verbleib offen“ auf der Grundlinie des Textes daneben', async ({
  page,
}) => {
  await ladeInUmstaenden(page, seite(), { hand: 'maus', licht: 'tag', breite: 1440 });
  const unten = (wo: string) =>
    zeilen(page)
      .filter({ hasText: 'Kai 4' })
      .locator(wo)
      .evaluate((e) => {
        const text = document.createRange();
        text.selectNodeContents(e.lastChild!);
        return text.getBoundingClientRect().bottom;
      });
  const versatz = (await unten('.ll-stand')) - (await unten('.ll-person-seit'));
  expect(Math.abs(versatz)).toBeLessThan(1.5);
});

test('am Handy stehen drei Kategorien da und hinter „Filter“ alle', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  const leiste = page.getByRole('group', { name: 'Filter' });
  const sichtbar = () =>
    leiste
      .getByRole('button')
      .evaluateAll((alle) => alle.filter((e) => e.checkVisibility()).map((e) => e.textContent));
  await expect(zeilen(page).first()).toBeVisible();
  expect(await sichtbar()).toEqual(['nicht gesichtet 2', 'SK I akut 1', 'SK II schwer 1']);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect.poll(async () => (await sichtbar()).length).toBe(7);
  await bild(page, 'filter-390');
  // Gewählt bleibt eine Kategorie auch zugeklappt zu sehen.
  await leiste.getByRole('button', { name: /^SK IV/ }).click();
  await expect(zeilen(page)).toHaveCount(1);
  await expect(leiste.getByRole('button', { name: /^SK IV/ })).toBeVisible();
});

test('nichts lädt eine einzelne Person, bis jemand ihre Akte öffnet', async ({ page }) => {
  const einzeln: string[] = [];
  page.on('request', (r) => {
    if (/\/persons\/\d+/.test(r.url())) einzeln.push(r.url());
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await expect(zeilen(page)).toHaveCount(PERSONEN.length);
  await zeilen(page).first().hover();
  await page.getByRole('textbox', { name: /Suche/ }).fill('Beispiel');
  await expect(zeilen(page)).toHaveCount(2);
  expect(einzeln).toEqual([]);
  expect(page.url()).not.toContain('Beispiel');
  await expect(page).toHaveTitle(/Betroffene/);
  expect(await page.title()).not.toContain('Beispiel');
  await zeilen(page).first().click();
  await expect(page).toHaveURL(/blick=\d+$/);
  const akte = page.locator('.ll-akte').getByRole('button', { name: 'Akte öffnen' });
  await liesKurz(akte);
  expect(einzeln).toEqual([]);
  await akte.click();
  await expect(page).toHaveURL(/\/personen\/\d+$/);
  await expect.poll(() => einzeln.length).toBeGreaterThan(0);
});

const messeStill = async (page: Page, name: string) => {
  await bild(page, name);
  await messeSeite(page, HAND, name);
};

test('nach Ort gegliedert passt alles ins Bild', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  await page.getByRole('button', { name: 'Mehr' }).click();
  const nachOrt = page.getByRole('menuitem', { name: 'Nach Ort gliedern' });
  await liesKurz(nachOrt);
  await nachOrt.click();
  await expect(page.getByRole('heading', { name: /^Verbleib offen/ })).toBeVisible();
  await messeStill(page, 'ort-390');
});

test('noch ohne Betroffene passt alles ins Bild', async ({ page }) => {
  await ladeInUmstaenden(page, seite('', leer), HAND);
  const erfassen = page.locator('.ll-listenseite').getByRole('button', { name: 'Vermisst melden' });
  await expectGanzImBild(erfassen);
  await messeStill(page, 'leer-390');
});

test('geschwärzt passt alles ins Bild', async ({ page }) => {
  await page.route(/\/api\/incidents\/\d+$/, async (route) => {
    const antwort = await route.fetch();
    await route.fulfill({
      response: antwort,
      json: { ...(await antwort.json()), teilschwaerzungen: 1 },
    });
  });
  await page.route(/\/persons$/, async (route) => {
    const antwort = await route.fetch();
    const [erste, ...rest] = await antwort.json();
    const weg = { name: null, vorname: null, geschlecht: null, alter_geschaetzt: null };
    await route.fulfill({
      response: antwort,
      json: [{ ...erste, ...weg, zustand: null, antreff_ort: null }, ...rest],
    });
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await expect(page.getByText('Unbekannt oder geschwärzt').first()).toBeVisible();
  await messeStill(page, 'geschwaerzt-390');
});

test('ohne Netz passt alles ins Bild', async ({ page, context }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  await expect(zeilen(page)).toHaveCount(PERSONEN.length);
  await context.setOffline(true);
  await expect(page.getByText(/^Stand .*ohne Netz/)).toBeVisible();
  // Das Band „Offline“ schiebt den ganzen Rahmen; gemessen wird der Stand danach.
  await bild(page, 'ohne-netz-390');
  await messeStand(page, HAND, 'ohne Netz');
  await context.setOffline(false);
});

test('tausend Personen: Die Suche antwortet, ohne dass das Tippen hakt', async ({ page }) => {
  await page.route(/\/persons$/, async (route) => {
    const antwort = await route.fetch();
    const [vorlage] = await antwort.json();
    const sichtungen = [null, 'sk1', 'sk2', 'sk3', 'sk4'];
    await route.fulfill({
      response: antwort,
      json: Array.from({ length: 1000 }, (_, i) => ({
        ...vorlage,
        id: 10_000 + i,
        registrier_nr: i + 1,
        name: `Person ${i + 1}`,
        aktuelle_sichtung: sichtungen[i % 5],
      })),
    });
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await expect(zeilen(page)).toHaveCount(1000);
  // Dreistellige Zahlen passen auch bei 360 px in eine Reihe.
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.getByRole('button', { name: 'nicht gesichtet 200' })).toBeVisible();
  expect((await messeZeile(page)).oben).toBeLessThanOrEqual(HOECHSTENS);
  await bild(page, 'tausend-360');
  const beginn = Date.now();
  await page.getByRole('textbox', { name: /Suche/ }).fill('Person 777');
  await expect(zeilen(page)).toHaveCount(1);
  const dauer = Date.now() - beginn;
  if (BILDER) console.log(`Suche in 1000: ${dauer} ms`);
  expect(dauer).toBeLessThan(3000);
});

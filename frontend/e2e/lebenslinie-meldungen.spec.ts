import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  ladeInUmstaenden,
  messeSeite,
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

// Meldungen und Lagemeldungen des neuen Rahmens (`src/lebenslinie/meldungen/`) im echten Browser: Maße
// in jeder Hand, erste Zeile hoch im Bild, die Akte aus der Adresse. Was in welcher Gruppe steht und wie
// jeder Zustand heißt, prüft Vitest.

/** Die erste Zeile steht höchstens so weit unter dem oberen Rand (Handy, Finger, ohne Alarm). */
const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

const LANG =
  'Straße am Hafen ist auf rund 200 m überflutet, Zufahrt zur Verletztensammelstelle nur noch über die Nordseite. Zwei Fahrzeuge stehen fest, Besatzung ist wohlauf. Brauchen einen Schlepper und eine Umleitung für den Nachschub.';

let einsatzId: string;
/** Nur Erledigtes, nichts offen. */
let ruhig: string;
let konto: { benutzername: string; passwort: string };
let erledigte: number;
let lange: number;

const wireVor = (minuten: number) =>
  new Date(Date.now() - minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  const post = async (pfad: string, data: object = {}) => {
    const r = await page.request.post(pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return ((await r.json()) as { id: number }).id;
  };
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  const geschaltet = await page.request.patch(`/api/users/${neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(geschaltet.ok(), await geschaltet.text()).toBe(true);
  const addUebung = async (bezeichnung: string) => {
    const id = String(await post('/api/incidents', { bezeichnung, einsatzart: 'uebung' }));
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    return id;
  };
  const melde = (id: string, vor: number, absender: string, inhalt: string, mehr: object = {}) =>
    post(`/api/incidents/${id}/reports`, {
      absender,
      inhalt,
      meldeweg: 'funk',
      ereigniszeit: wireVor(vor),
      ...mehr,
    });
  const setze = (id: string, meldung: number, status: string) =>
    post(`/api/incidents/${id}/reports/${meldung}/status`, { status });

  einsatzId = await addUebung('Übung Meldungen');
  lange = await melde(einsatzId, 42, 'Florian Nord 11-1', LANG);
  await melde(einsatzId, 35, 'Leitstelle Musterstadt', 'Zwei weitere RTW sind auf dem Weg.', {
    richtung: 'extern',
  });
  await melde(einsatzId, 20, 'San-Zug 6', 'Brauchen Sauerstoff für vier Personen.', {
    prioritaet: 'dringend',
    empfaenger: 'S4',
  });
  await melde(einsatzId, 12, 'Betreuungsgruppe', 'Halle ist bezogen, 34 Personen registriert.', {
    meldungsart: 'lagemeldung',
  });
  const gelesen = await melde(einsatzId, 50, 'Logistiktrupp', 'Aggregat läuft wieder.');
  await setze(einsatzId, gelesen, 'gesichtet');
  const arbeit = await melde(einsatzId, 55, 'Abschnitt Süd', 'Sandsäcke gehen zur Neige.');
  await setze(einsatzId, arbeit, 'in_bearbeitung');
  erledigte = await melde(einsatzId, 70, 'Trupp Süd', 'Pumpe steht.');
  await setze(einsatzId, erledigte, 'erledigt');
  await melde(einsatzId, 5, 'Abschnitt Hafen', 'Kaimauer gibt nach, ziehen alle Kräfte zurück.', {
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
  });
  ruhig = await addUebung('Übung alles erledigt');
  await setze(ruhig, await melde(ruhig, 30, 'Trupp Süd', 'Pumpe steht.'), 'erledigt');
  // Gemessen wird ohne Alarmzeile: Sie gehört dem Rahmen und kommt nach dem ersten Bild
  // (`lebenslinie-messung.spec.ts`).
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (ziel = 'meldungen', id = einsatzId) => `/einsaetze/${id}/${ziel}`;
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

for (const { hand, licht, breite } of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'nacht', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'daemmerung', breite: 1440 },
] satisfies Umstaende[])
  test(`Maße der Liste und der Akte: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const umstaende = { hand, licht, breite } as const;
    await ladeInUmstaenden(page, seite(), umstaende);
    await expect(zeilen(page)).toHaveCount(7);
    await bild(page, `liste-${breite}-${hand}-${licht}`);
    await messeSeite(page, umstaende, 'Meldungen');
    await ladeInUmstaenden(page, seite(`meldungen?meldung=${lange}`), umstaende);
    const akte = page.getByRole('complementary', { name: 'Florian Nord 11-1' });
    await expect(akte).toContainText(LANG);
    await bild(page, `akte-${breite}-${hand}-${licht}`);
    // Am Handy weicht der untere Rand der Akte: Ohne Fuß bleiben vier Ziele, `messeSeite` will mehr.
    if (breite === 390)
      await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
    else await messeSeite(page, umstaende, 'Akte');
  });

test('die erste Zeile steht hoch im Bild, und nichts rollt seitwärts', async ({ page }) => {
  for (const [breite, hoehe] of [
    [390, 844],
    [360, 800],
  ])
    for (const ziel of ['meldungen', 'lagemeldungen', 'meldungen?frage=erledigt'])
      await test.step(`${breite}, ${ziel}`, async () => {
        await ladeInUmstaenden(page, seite(ziel), { hand: 'hand', licht: 'tag', breite: 390 });
        await page.setViewportSize({ width: breite, height: hoehe });
        await expect(zeilen(page).first()).toBeVisible();
        const { oben, ueber } = await messeZeile(page);
        test
          .info()
          .annotations.push({ type: 'gemessen', description: `${breite} ${ziel}: ${oben}` });
        if (BILDER) console.log(`erste Zeile ${breite} ${ziel}: ${oben} px`);
        expect.soft(oben, `${breite} ${ziel}`).toBeLessThanOrEqual(HOECHSTENS);
        expect.soft(ueber, `${breite} ${ziel} rollt seitwärts`).toBeLessThanOrEqual(0);
        await bild(page, `erste-${breite}-${ziel.replace(/\W/g, '-')}`);
      });
});

test('mit Handschuh sind Zeilen 72 px hoch, auch am queren Handy', async ({ page }) => {
  for (const breite of [390, 844]) {
    await ladeInUmstaenden(page, seite(), { hand: 'handschuh', licht: 'tag', breite });
    await expect(zeilen(page)).toHaveCount(7);
    const { oben, ueber } = await messeZeile(page);
    if (BILDER) console.log(`erste Zeile Handschuh ${breite}: ${oben} px`);
    expect(ueber).toBeLessThanOrEqual(0);
    for (const kasten of await zeilen(page).evaluateAll((alle) =>
      alle.map((z) => z.getBoundingClientRect().height),
    ))
      expect(kasten).toBeGreaterThanOrEqual(71.5);
  }
});

test('eine Akte geht auf und zu, die Liste bleibt, wo sie war', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), { hand: 'hand', licht: 'tag', breite: 390 });
  const zeile = page.getByRole('button', { name: /Abschnitt Süd/ });
  await zeile.scrollIntoViewIfNeeded();
  const vorher = (await zeile.boundingBox())!.y;
  await zeile.click();
  await expect(page.getByRole('complementary', { name: 'Abschnitt Süd' })).toBeVisible();
  await expect(page).toHaveURL(/meldung=\d+$/);
  await page.getByRole('button', { name: 'zurück' }).click();
  await expect(zeile).toBeFocused();
  expect(Math.abs((await zeile.boundingBox())!.y - vorher)).toBeLessThanOrEqual(1);
});

test('ein Link führt zur erledigten Meldung; einer ins Leere sagt es', async ({ page }) => {
  await ladeInUmstaenden(page, seite(`lagemeldungen?meldung=${erledigte}`), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  await expect(page.getByRole('complementary', { name: 'Trupp Süd' })).toContainText(
    'Pumpe steht.',
  );
  await page.goto(seite('meldungen?meldung=999999'));
  await expect(page.getByText('Diese Meldung gibt es in diesem Einsatz nicht.')).toBeVisible();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(zeilen(page)).toHaveCount(7);
  await bild(page, 'nicht-gefunden');
});

test('ist alles erledigt, steht da, wann zuletzt', async ({ page }) => {
  await ladeInUmstaenden(page, seite('meldungen', ruhig), {
    hand: 'hand',
    licht: 'tag',
    breite: 390,
  });
  await expect(page.getByText(/^Nichts offen, zuletzt erledigt \d/)).toBeVisible();
  await bild(page, 'alles-erledigt');
  await page.getByRole('button', { name: 'Erledigte zeigen' }).click();
  await expect(zeilen(page)).toHaveCount(1);
});

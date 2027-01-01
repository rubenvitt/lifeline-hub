import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { erteile, sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  messeSeite,
  messeStand,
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

// Aufträge und Befehle des neuen Rahmens (`src/lebenslinie/auftraege/`) im echten Browser: Maße in jeder
// Hand, erste Zeile hoch im Bild, die Akte aus der Adresse, eine Liste, die unter dem Finger stillhält.
// Was in welcher Gruppe steht und wie jeder Zustand heißt, prüft Vitest.

/** Die erste Zeile steht höchstens so weit unter dem oberen Rand (Handy, Finger, ohne Alarm). */
const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

const LANG =
  'Zufahrt zur Verletztensammelstelle über die Nordseite freiräumen und offen halten, zwei liegengebliebene Fahrzeuge bergen, danach Einweiser an der Hafenstraße stellen.';

let konto: { benutzername: string; passwort: string };
/** Liest alles, schreibt nichts. */
let beobachter: { benutzername: string; passwort: string };
/** Alle Gruppen besetzt, keine Frist überschritten: kein Alarm über der Liste. */
let einsatzId: string;
/** Beide Fristen überschritten. */
let ueberfaellig: string;
/** Nur Abgeschlossenes. */
let ruhig: string;
let live: string;
/** Mehr Aufträge, als ins Bild passen. */
const rollen = {} as Record<390 | 844 | 1440, string>;
let lang: number;
let aufgehoben: number;
let quittierfrist: number;
let befehl: number;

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
  const setze = (einsatz: string, id: number, schritt: string, data?: object) =>
    sende(page, `/api/incidents/${einsatz}/tasks/${id}/${schritt}`, data);
  const schliesse = async (einsatz: string, id: number) => {
    await setze(einsatz, id, 'execution', { status: 'vollzogen', vollzugsmeldung: 'Steht.' });
    await setze(einsatz, id, 'accept');
  };
  /** Alle Gruppen der Liste. */
  const fuelle = async (einsatz: string) => {
    lang = await erteile(page, einsatz, 12, LANG, {
      an: ['Florian Nord 41-1', 'Florian Nord 41-2', 'Polizei Hafenwache'],
      quittiert: 1,
      prioritaet: 'dringend',
      frist_at: wireVor(-240),
      erledigungsfrist_at: wireVor(-300),
      lage: 'Wasser steht 40 cm in der Unterführung.',
      mittel: '2 Kettensägen, Seilwinde',
      sicherheit: 'Einsturzgefahr an der Kaimauer.',
    });
    await erteile(page, einsatz, 3, 'Kaimauer räumen, alle Kräfte zurück bis zur Bahnlinie.', {
      an: ['Abschnitt Hafen'],
      prioritaet: 'sofort',
      frist_at: wireVor(-240),
    });
    await erteile(page, einsatz, 50, 'Sandsäcke an der Brückenstraße auffüllen.', {
      an: ['Bauhof'],
      quittiert: 1,
      richtung: 'extern',
    });
    const vollzogen = await erteile(page, einsatz, 70, 'Notstrom für die Turnhalle stellen.', {
      an: ['Logistiktrupp'],
      quittiert: 1,
    });
    await setze(einsatz, vollzogen, 'execution', {
      status: 'vollzogen',
      vollzugsmeldung: 'Aggregat läuft, Tank reicht bis 2200.',
    });
    const alt = await erteile(page, einsatz, 90, 'Halle beheizen.', {
      an: ['Bauhof'],
      quittiert: 1,
    });
    await schliesse(einsatz, alt);
    aufgehoben = await erteile(page, einsatz, 80, 'Sammelstelle am Markt einrichten.', {
      an: ['San-Zug 6'],
    });
    await setze(einsatz, aufgehoben, 'void', { grund: 'Markt ist überflutet, neuer Ort folgt.' });
    const legeAn = (titel: string) =>
      sende(page, `/api/incidents/${einsatz}/orders`, {
        vorlage: 'befehl_lad',
        titel,
        abschnitte: [{ schluessel: 'auftrag', text: 'Deich sichern' }],
      });
    await legeAn('Einsatzbefehl Nr. 2, Entwurf für die Nacht');
    befehl = (await legeAn('Einsatzbefehl Nr. 1')).id;
    const verteiler = [
      {
        empfaenger_typ: 'extern',
        extern_kategorie: 'andere_bos',
        extern_bezeichnung: 'Polizei Hafenwache',
      },
    ];
    await sende(page, `/api/incidents/${einsatz}/orders/${befehl}`, { verteiler }, 'PATCH');
    await sende(page, `/api/incidents/${einsatz}/orders/${befehl}/release`);
    await sende(page, `/api/incidents/${einsatz}/reports`, {
      absender: 'Trupp Süd',
      inhalt: 'Person im Wasser an der Nordmole.',
      meldeweg: 'funk',
      ereigniszeit: wireVor(2),
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      // Länger als der Lauf: Danach käme ein Alarm ins Bild und nähme jeder Messung 72 px.
      bestaetigung_frist_min: 240,
    });
  };

  einsatzId = await addUebung('Übung Aufträge');
  await fuelle(einsatzId);
  const liest = await benutzerAnlegen(page, 'beobachter');
  await sende(page, `/api/users/${liest.id}`, { neue_oberflaeche: true }, 'PATCH');
  await mitgliedEintragen(page, einsatzId, liest.id, 'beobachter');
  const links = { lang, aufgehoben, befehl };
  ueberfaellig = await addUebung('Übung überfällig');
  await fuelle(ueberfaellig);
  ({ lang, aufgehoben, befehl } = links);
  quittierfrist = await erteile(
    page,
    ueberfaellig,
    40,
    'Pumpen am Umspannwerk in Betrieb nehmen.',
    {
      an: ['Florian Nord 41-1', 'Florian Nord 41-2'],
      frist_at: wireVor(20),
      erledigungsfrist_at: wireVor(-120),
    },
  );
  await erteile(page, ueberfaellig, 60, 'Straßensperre Hafenstraße aufbauen.', {
    an: ['Polizei Hafenwache'],
    quittiert: 1,
    frist_at: wireVor(50),
    erledigungsfrist_at: wireVor(15),
  });
  await erteile(page, ueberfaellig, 35, 'Lautsprecherdurchsage in der Unterstadt.', {
    an: ['Ordnungsamt'],
  });
  ruhig = await addUebung('Übung alles abgeschlossen');
  await schliesse(
    ruhig,
    await erteile(page, ruhig, 30, 'Halle beheizen.', { an: ['Bauhof'], quittiert: 1 }),
  );
  live = await addUebung('Übung läuft');
  await erteile(page, live, 20, 'Erster Auftrag.', { an: ['Trupp Eins'] });
  await erteile(page, live, 10, 'Zweiter Auftrag.', { an: ['Trupp Zwei'] });
  for (const breite of [390, 844, 1440] as const) {
    rollen[breite] = await addUebung(`Übung Rollen ${breite}`);
    for (let n = 1; n <= 12; n++)
      await erteile(page, rollen[breite], 60 - n, `Auftrag an Trupp ${n}.`, { an: [`Trupp ${n}`] });
  }

  // Gemessen wird ohne Alarmzeile: Sie gehört dem Rahmen und kommt nach dem ersten Bild
  // (`lebenslinie-messung.spec.ts`).
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await benachrichtigungenQuittieren(liest);
  beobachter = liest;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (ziel = '', id = einsatzId) => `/einsaetze/${id}/auftraege${ziel}`;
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
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[])
  test(`Maße der Liste und der Akte: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const umstaende = { hand, licht, breite } as const;
    await ladeInUmstaenden(page, seite(), umstaende);
    await expect(zeilen(page)).toHaveCount(7);
    await bild(page, `liste-${breite}-${hand}-${licht}`);
    await messeSeite(page, umstaende, 'Aufträge');
    await ladeInUmstaenden(page, seite(`?auftrag=${lang}`), umstaende);
    const akte = page.getByRole('complementary', { name: 'Auftrag 1' });
    await expect(akte).toContainText(LANG);
    await expect(akte.getByRole('list', { name: 'Verlauf' })).toBeAttached();
    await bild(page, `akte-${breite}-${hand}-${licht}`);
    await messeSeite(page, umstaende, 'Akte');
  });

for (const { hand, licht, breite } of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 844 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
] satisfies Umstaende[])
  test(`wer nur liest, sieht dasselbe ohne Schritte und mit Grund: ${breite}, ${hand}`, async ({
    page,
  }) => {
    const umstaende = { hand, licht, breite } as const;
    await anmeldenAls(page, beobachter.benutzername, beobachter.passwort, { startseite: false });
    await ladeInUmstaenden(page, seite(), umstaende);
    await expect(zeilen(page)).toHaveCount(7);
    // Am Handy steht die gesperrte Haupttaste nicht beim Daumen, sondern unter „Mehr“.
    if (breite === 1440) {
      const erteilen = page.getByRole('button', { name: 'Auftrag erteilen', exact: true });
      await expect(erteilen).toHaveAttribute('aria-disabled', 'true');
      await expect(erteilen).toHaveAccessibleDescription(/ohne Schreibrecht/);
    } else {
      await expect(page.locator('.ll-rahmen-haupt')).toBeEmpty();
      await page.getByRole('button', { name: 'Mehr' }).click();
      const punkt = page.getByRole('menuitem', { name: /^Auftrag erteilen/ });
      await expect(punkt).toHaveAttribute('aria-disabled', 'true');
      await expect(punkt).toContainText(/ohne Schreibrecht/);
      await page.keyboard.press('Escape');
    }
    // Was „Öffnen“ heißt, führt nur hin.
    await expect(
      page.locator('.ll-zeilen-neben').getByRole('button', { name: /eintragen|Abnehmen|erteilen/ }),
    ).toHaveCount(0);
    await bild(page, `beobachter-liste-${breite}-${hand}`);
    await messeSeite(page, umstaende, 'Liste, nur lesen');
    for (const [ziel, name] of [
      [`?auftrag=${lang}`, 'Auftrag 1'],
      [`?befehl=${befehl}`, 'Befehl, Fassung 1'],
    ] as const) {
      await ladeInUmstaenden(page, seite(ziel), umstaende);
      const akte = page.getByRole('complementary', { name, exact: true });
      await expect(akte.getByText(/^Nur lesen, /)).toBeVisible();
      await bild(page, `beobachter-${name.slice(0, 6)}-${breite}-${hand}`);
      await messeStand(page, umstaende, `${name}, nur lesen`);
    }
  });

test('die erste Zeile steht hoch im Bild, und nichts rollt seitwärts', async ({ page }) => {
  for (const [breite, hoehe] of [
    [390, 844],
    [360, 800],
  ])
    for (const ziel of [
      '',
      '?frage=abgeschlossen',
      '?reiter=befehle',
      '?nur=ueberfaellig',
      `?auftrag=${lang}`,
    ])
      await test.step(`${breite}, ${ziel}`, async () => {
        await ladeInUmstaenden(page, seite(ziel, ziel.includes('nur') ? ueberfaellig : einsatzId), {
          hand: 'hand',
          licht: 'tag',
          breite: 390,
        });
        await page.setViewportSize({ width: breite, height: hoehe });
        const isAkte = ziel.includes('auftrag=');
        await expect(
          isAkte ? page.getByRole('complementary', { name: 'Auftrag 1' }) : zeilen(page).first(),
        ).toBeVisible();
        const { oben, ueber } = await messeZeile(page);
        const wo = `${breite} auftraege${ziel}`;
        if (BILDER) console.log(`${wo}: erste Zeile ${oben} px, seitwärts ${ueber} px`);
        expect.soft(ueber, `${wo} rollt seitwärts`).toBeLessThanOrEqual(0);
        // Der Alarm über der überfälligen Liste gehört dem Rahmen.
        if (!isAkte && !ziel.includes('nur')) expect.soft(oben, wo).toBeLessThanOrEqual(HOECHSTENS);
        await bild(page, `erste-${breite}-${ziel.replace(/\W/g, '-')}`);
      });
});

test('mit Handschuh sind Zeilen 72 px hoch, auch am queren Handy', async ({ page }) => {
  for (const breite of [390, 844]) {
    await ladeInUmstaenden(page, seite(), { hand: 'handschuh', licht: 'tag', breite });
    await expect(zeilen(page)).toHaveCount(7);
    const { oben, ueber } = await messeZeile(page);
    if (BILDER) console.log(`Handschuh ${breite}: erste Zeile ${oben} px`);
    expect(ueber).toBeLessThanOrEqual(0);
    for (const hoehe of await zeilen(page).evaluateAll((alle) =>
      alle.map((z) => z.getBoundingClientRect().height),
    ))
      expect(hoehe).toBeGreaterThanOrEqual(71.5);
  }
});

test('was ein Link eingrenzt, steht über der Liste und hebt sich mit einem Griff auf', async ({
  page,
}) => {
  for (const [breite, hand] of [
    [390, 'hand'],
    [390, 'handschuh'],
    [844, 'handschuh'],
    [1440, 'maus'],
  ] as const)
    for (const [ziel, text, zahl] of [
      ['?reiter=befehle', /^2 von \d+, nur Befehle$/, 2],
      ['?richtung=extern', /^1 von \d+, nur nach außen$/, 1],
    ] as const)
      await test.step(`${breite}, ${hand}, ${ziel}`, async () => {
        const umstaende = { hand, licht: 'tag', breite } as const;
        await ladeInUmstaenden(page, seite(ziel), umstaende);
        await expect(page.getByText(text)).toBeVisible();
        await expect(zeilen(page)).toHaveCount(zahl);
        const checkMasse = () =>
          expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
        await checkMasse();
        const filter = page.getByRole('button', { name: 'Filter', exact: true });
        if (breite < 1440) {
          await filter.click();
          await expect(page.getByRole('button', { name: /^Abnahme fehlt/ })).toBeVisible();
          await checkMasse();
          await bild(page, `eingegrenzt-${breite}-${hand}-${zahl}`);
        }
        await page.getByRole('button', { name: 'aufheben' }).click();
        await expect(zeilen(page)).toHaveCount(7);
        await expect(page).toHaveURL(/\/auftraege$/);
      });
});

// Je Umstand ein Test: zusammen luden sie die Seite vierzehnmal und rissen unter Last die Zeitgrenze.
for (const [breite, hand, licht] of [
  [390, 'hand', 'tag'],
  [390, 'hand', 'nacht'],
  [360, 'hand', 'tag'],
  [844, 'handschuh', 'tag'],
  [820, 'hand', 'tag'],
  [1440, 'maus', 'tag'],
  [1440, 'maus', 'nacht'],
] as const)
  test(`rot steht nur an dem, was über der Frist und noch offen ist: ${breite}, ${hand}, ${licht}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, seite('', ueberfaellig), {
      hand,
      licht,
      breite: breite === 360 ? 390 : breite,
    });
    if (breite === 360) await page.setViewportSize({ width: 360, height: 800 });
    await expect(zeilen(page)).toHaveCount(10);
    // Die Sofortmeldung ist es aus eigenem Grund.
    const rot = page.locator('.ll-auftrag:has(.ll-stand[data-art="handeln"])');
    await expect(rot).toHaveCount(2);
    await expect(rot.nth(0)).toContainText(
      'Quittung fehlt, Florian Nord 41-1 und Florian Nord 41-2',
    );
    await expect(rot.nth(1)).toContainText('Vollzug fehlt');
    expect((await messeZeile(page)).ueber).toBeLessThanOrEqual(0);
    const name = `${breite}-${hand}-${licht}`;
    await bild(page, `ueberfaellig-${name}`);
    await page.goto(seite(`?auftrag=${quittierfrist}`, ueberfaellig));
    await expect(page.getByRole('complementary', { name: /^Auftrag \d+$/ })).toContainText(
      'Pumpen am Umspannwerk',
    );
    await bild(page, `ueberfaellig-akte-${name}`);
  });

test('eine Akte geht auf und zu, die Liste bleibt, wo sie war', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), { hand: 'hand', licht: 'tag', breite: 390 });
  const zeile = page.getByRole('button', { name: /Notstrom für die Turnhalle/ });
  await zeile.scrollIntoViewIfNeeded();
  const vorher = (await zeile.boundingBox())!.y;
  await zeile.click();
  await expect(page.getByRole('complementary', { name: /^Auftrag \d+$/ })).toContainText(
    'Aggregat läuft, Tank reicht bis 2200.',
  );
  await expect(page).toHaveURL(/auftrag=\d+$/);
  await page.getByRole('button', { name: 'zurück', exact: true }).click();
  await expect(zeile).toBeFocused();
  expect(Math.abs((await zeile.boundingBox())!.y - vorher)).toBeLessThanOrEqual(1);
});

test('Links: aufgehobener Auftrag, Befehl, einer ins Leere', async ({ page }) => {
  await ladeInUmstaenden(page, seite(`?auftrag=${aufgehoben}`), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  await expect(page.getByRole('region', { name: 'Aufgehoben' })).toContainText(
    'Markt ist überflutet, neuer Ort folgt.',
  );
  await bild(page, 'aufgehoben');
  await page.goto(seite(`?reiter=befehle&befehl=${befehl}`));
  await expect(page.getByRole('complementary', { name: 'Befehl, Fassung 1' })).toContainText(
    'Deich sichern',
  );
  await expect(page).toHaveURL(new RegExp(`/auftraege\\?befehl=${befehl}$`));
  await expect(page.locator(`#befehl-${befehl}`)).toHaveAttribute('aria-current', 'true');
  await page.goto(seite('?auftrag=999999'));
  await expect(page.getByText('Diesen Auftrag gibt es in diesem Einsatz nicht.')).toBeVisible();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(zeilen(page)).toHaveCount(7);
  await bild(page, 'nicht-gefunden');
});

test('ist nichts offen, steht das da', async ({ page }) => {
  await ladeInUmstaenden(page, seite('', ruhig), { hand: 'hand', licht: 'tag', breite: 390 });
  await expect(page.getByText('Hier steht nichts offen.')).toBeVisible();
  await bild(page, 'nichts-offen');
  await page.getByRole('button', { name: 'Abgeschlossene zeigen' }).click();
  await expect(zeilen(page)).toHaveCount(1);
});

test('unter dem Zeiger bleibt die Liste stehen, und Neues kommt danach', async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  await ladeInUmstaenden(page, seite('', live), { hand: 'maus', licht: 'tag', breite: 1440 });
  const zeile = page.getByRole('button', { name: /Zweiter Auftrag/ });
  await zeile.hover();
  const vorher = (await zeile.boundingBox())!.y;
  await erteile(admin, live, 5, 'Dritter Auftrag.', { an: ['Trupp Drei'], prioritaet: 'sofort' });
  await expect(page.getByRole('button', { name: /^Quittung fehlt 3$/ })).toBeVisible();
  expect((await zeile.boundingBox())!.y).toBe(vorher);
  await expect(zeilen(page)).toHaveCount(2);
  await page.mouse.move(5, 300);
  await expect(zeilen(page).first()).toContainText('Dritter Auftrag.');
  await admin.close();
});

for (const [breite, hoehe, hand] of [
  [390, 844, 'hand'],
  [844, 390, 'handschuh'],
] as const)
  test(`Neues außerhalb des Bilds meldet sich, selbst Erteiltes nicht: ${breite}×${hoehe}, ${hand}`, async ({
    page,
    browser,
  }) => {
    const admin = await browser.newPage();
    await anmeldenAlsAdmin(admin, { startseite: false });
    const id = rollen[breite];
    const umstaende = { hand, licht: 'tag', breite } as const;
    await ladeInUmstaenden(page, seite('', id), umstaende);
    await expect(zeilen(page)).toHaveCount(12);
    // Gleich dringend steht das Älteste vorn, das Neue also unter dem Bild.
    await erteile(page, id, 3, 'Von mir erteilt.', { an: ['Bauhof'] });
    await expect(zeilen(page)).toHaveCount(13);
    const neues = page.locator('.ll-listenseite-neues button, .ll-ort-hinweis button');
    await expect(neues).toHaveCount(0);
    for (const n of [1, 2]) await erteile(admin, id, 2, `Neuer Auftrag ${n}.`, { an: ['Bauhof'] });
    await expect(neues).toHaveText('2 neue Aufträge');
    await expectGanzImBild(neues);
    // Quer ist die Höhe knapp: Dort steht sie neben dem Titel und deckt nichts zu.
    if (hoehe === 390) await expect(page.locator('.ll-ort-hinweis button')).toHaveCount(1);
    await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
    await bild(page, `neue-${breite}-${hand}`);
    // Gleich nach dem Erscheinen gilt ein Druck noch der Zeile, die dort stand.
    // oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
    await page.waitForTimeout(600);
    await neues.click();
    const erster = page.getByRole('button', { name: /Neuer Auftrag 1/ });
    await expect(erster).toBeInViewport();
    await expect(erster).toBeFocused();
    await admin.close();
  });

test('Spalten stehen, wo die Fläche breit genug ist, und die Taste in ihrer', async ({ page }) => {
  const MAUS = { hand: 'maus', licht: 'tag', breite: 1440 } as const;
  const kopf = page.locator('.ll-zeilen-spalten');
  const spalten = page.locator('.ll-auftrag-spalten');
  await ladeInUmstaenden(page, seite('', ueberfaellig), MAUS);
  await expect(zeilen(page)).toHaveCount(10);
  await expect(kopf).toHaveText('AuftragErteiltQuittiertVollzogenAbgenommen');
  await expect(kopf).toBeVisible();

  // Jeder Wert und jede Taste beginnt dort, wo der Name seiner Spalte beginnt.
  const raender = await page.evaluate(() => {
    const links = (e: Element) => Math.round(e.getBoundingClientRect().left);
    const namen = [...document.querySelectorAll('.ll-zeilen-spalten > span')].slice(1).map(links);
    const falsch = [...document.querySelectorAll('.ll-auftrag-spalten')].filter((z) =>
      [...z.children].some((s, i) => Math.abs(links(s) - namen[i]) > 1),
    ).length;
    const tasten = [...document.querySelectorAll<HTMLElement>('.ll-zeilen-neben')].map((n) =>
      namen.findIndex((x) => Math.abs(x - links(n.querySelector('button')!)) <= 1),
    );
    return { falsch, tasten: [...new Set(tasten)].sort() };
  });
  expect(raender.falsch).toBe(0);
  expect(raender.tasten).toEqual([0, 1, 2, 3]);

  const rot = page.locator('.ll-auftrag:has(.ll-stand[data-art="handeln"])');
  await expect(rot.nth(0)).toContainText('Quittung überfällig, Florian Nord 41-1');
  await expect(rot.nth(1)).toContainText('Vollzug überfällig, Polizei Hafenwache');

  // Neben der Akte ist es zu schmal; der Satz sagt, was fehlt.
  await page.getByRole('button', { name: /^Pumpen am Umspannwerk/ }).click();
  await expect(page.getByRole('complementary')).toBeVisible();
  await expect(kopf).toBeHidden();
  await expect(spalten.first()).toBeHidden();
  await expect(rot.nth(0)).toContainText('Quittung fehlt, Florian Nord 41-1');
  // Die offene Zeile ist als Ganzes hinterlegt, auch hinter ihrer Taste.
  await page.goto(seite(`?auftrag=${quittierfrist}`, ueberfaellig));
  const li = page.locator('li:has(> [aria-current])');
  const farbe = (l: typeof li) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect(li).toHaveCount(1);
  expect(await farbe(li)).not.toBe(await farbe(page.locator('.ll-zeilen-liste > li').first()));

  // Es zählt die Fläche, nicht das Fenster und nicht die Hand.
  await page.goto(seite('', ueberfaellig));
  await expect(kopf).toBeVisible();
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(kopf).toBeHidden();
  for (const breite of [390, 844] as const) {
    await ladeInUmstaenden(page, seite('', ueberfaellig), {
      hand: 'handschuh',
      licht: 'tag',
      breite,
    });
    await expect(zeilen(page)).toHaveCount(10);
    await expect(kopf).toBeHidden();
    await expect(page.getByRole('button', { name: /^Vollzug melden/ })).toHaveCount(0);
  }
});

test('am Rechner stehen mindestens zehn Aufträge im ersten Bild', async ({ page }) => {
  await ladeInUmstaenden(page, seite('', rollen[1440]), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  await expect(zeilen(page)).toHaveCount(12);
  await page.setViewportSize({ width: 1440, height: 900 });
  const zaehle = () =>
    page.evaluate(() => {
      const unten = document.querySelector('.ll-rahmen-unten')!.getBoundingClientRect().top;
      const alle = [...document.querySelectorAll('.ll-zeilen-liste > li')];
      return {
        ganz: alle.filter((z) => z.getBoundingClientRect().bottom <= unten).length,
        hoehe: Math.max(...alle.map((z) => z.getBoundingClientRect().height)),
        unten,
      };
    });
  const { ganz, hoehe, unten } = await zaehle();
  if (BILDER) console.log(`1440x900: ${ganz} Aufträge ganz im Bild, je ${hoehe} px, bis ${unten}`);
  await bild(page, 'dicht-1440');
  // Auch über mehrere Gruppen: Dort stehen sie mit allem, was in den Spalten sein kann.
  await page.goto(seite('', ueberfaellig));
  await page.mouse.move(0, 0);
  await expect(zeilen(page)).toHaveCount(10);
  if (BILDER) console.log(`1440x900, alle Gruppen: ${JSON.stringify(await zaehle())}`);
  await bild(page, 'dicht-gruppen-1440');
  expect(ganz).toBeGreaterThanOrEqual(10);
});

test('„Vollzug melden“ in der Spalte öffnet die Akte im Feld', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), { hand: 'maus', licht: 'tag', breite: 1440 });
  await page.getByRole('button', { name: /^Vollzug melden/ }).click();
  await expect(page.getByRole('textbox', { name: 'Vollzugsmeldung' })).toBeFocused();
});

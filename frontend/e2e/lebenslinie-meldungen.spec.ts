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
/** Je Zustand einer Akte eine Meldung; `durchgang` hat je Breite drei ungelesene zum Abhaken. */
let zustaende: string;
const durchgang = {} as Record<390 | 1440, string>;
/** Je Schirm eine eigene Übung, von der Sofortmeldung bis zum Auftrag. */
const ABLAUF = [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
] as const satisfies Umstaende[];
const ablauf: string[] = [];
let fenster: string;
const ZWOELF = Array.from({ length: 12 }, (_, i) => `Trupp ${String(i + 1).padStart(2, '0')}`);
const ZUSTAENDE = {
  bestaetigung: { absender: 'Abschnitt Hafen', fuss: ['Empfang bestätigen'] },
  neu: { absender: 'Florian Nord 11-1', fuss: ['Gelesen, nächste', 'Erledigt'] },
  gelesen: { absender: 'Logistiktrupp', fuss: ['Ich übernehme das', 'Erledigt'] },
  beiMir: { absender: 'Abschnitt Süd', fuss: ['Erledigt'] },
  mitAuftrag: { absender: 'Abschnitt Deich', fuss: ['Erledigt'] },
  beiAnderen: { absender: 'San-Zug 6', fuss: [/^Von .+ übernehmen$/, 'Erledigt'] },
  erledigt: { absender: 'Trupp Süd', fuss: ['Wieder öffnen'] },
} as const;
type Zustand = keyof typeof ZUSTAENDE;
const nummern = {} as Record<Zustand, number>;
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
    // Länger als der Lauf: Danach käme ein Alarm ins Bild und nähme jeder Messung 72 px.
    bestaetigung_frist_min: 240,
  });
  ruhig = await addUebung('Übung alles erledigt');
  await setze(ruhig, await melde(ruhig, 30, 'Trupp Süd', 'Pumpe steht.'), 'erledigt');
  zustaende = await addUebung('Übung Zustände');
  const addZustand = async (key: Zustand, vor: number, inhalt: string, mehr?: object) => {
    nummern[key] = await melde(zustaende, vor, ZUSTAENDE[key].absender, inhalt, mehr);
  };
  await addZustand('bestaetigung', 5, 'Kaimauer gibt nach, ziehen alle Kräfte zurück.', {
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
    bestaetigung_frist_min: 240,
  });
  await addZustand('neu', 42, LANG);
  await addZustand('gelesen', 50, 'Aggregat läuft wieder.');
  await addZustand('beiMir', 55, 'Sandsäcke gehen zur Neige.');
  await addZustand('mitAuftrag', 58, 'Zufahrt ist zugeparkt.');
  await setze(zustaende, nummern.mitAuftrag, 'gesichtet');
  await post(`/api/incidents/${zustaende}/reports/${nummern.mitAuftrag}/task`, {
    auftrag_text: 'Zufahrt räumen',
    empfaenger: [
      {
        empfaenger_typ: 'extern',
        extern_kategorie: 'andere_bos',
        extern_bezeichnung: 'Polizei Hafenwache',
      },
    ],
  });
  await setze(zustaende, nummern.mitAuftrag, 'in_bearbeitung');
  await addZustand('beiAnderen', 20, 'Brauchen Sauerstoff für vier Personen.');
  await addZustand('erledigt', 70, 'Pumpe steht.');
  await setze(zustaende, nummern.gelesen, 'gesichtet');
  await setze(zustaende, nummern.erledigt, 'erledigt');
  const uebernimm = async (wer: Page, id: number) => {
    for (const [pfad, data] of [
      ['takeovers', { reference_type: 'meldung', reference_id: id }],
      [`reports/${id}/status`, { status: 'in_bearbeitung' }],
    ] as const) {
      const r = await wer.request.post(`/api/incidents/${zustaende}/${pfad}`, { data });
      expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    }
  };
  await uebernimm(page, nummern.beiAnderen);
  const eigene = await browser.newContext();
  const ich = await eigene.newPage();
  await anmeldenAls(ich, neu.benutzername, neu.passwort, { startseite: false });
  await uebernimm(ich, nummern.beiMir);
  await eigene.close();
  for (const breite of [390, 1440] as const) {
    const id = await addUebung(`Übung Durchgang ${breite}`);
    durchgang[breite] = id;
    await melde(id, 30, 'Trupp Eins', 'Erste Meldung.');
    await melde(id, 20, 'Trupp Zwei', 'Zweite Meldung.');
    await melde(id, 10, 'Trupp Drei', 'Dritte Meldung.');
  }
  for (const { breite, hand } of ABLAUF) {
    const id = await addUebung(`Übung Ablauf ${breite} ${hand}`);
    ablauf.push(id);
    for (const [i, trupp] of ZWOELF.entries())
      await melde(id, 40 - i, trupp, `${trupp} meldet: Lage unverändert.`);
    await melde(id, 5, 'Abschnitt Hafen', 'Kaimauer gibt nach, ziehen alle Kräfte zurück.', {
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      bestaetigung_frist_min: 240,
    });
  }
  fenster = await addUebung('Übung zwei Fenster');
  await melde(fenster, 30, 'Trupp Eins', 'Erste Meldung.');
  await melde(fenster, 20, 'Trupp Zwei', 'Zweite Meldung.');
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
    await messeSeite(page, umstaende, 'Akte');
  });

const tasten = (page: Page) => page.locator('.ll-akte-fuss button');

for (const { hand, breite } of [
  { hand: 'hand', breite: 390 },
  { hand: 'handschuh', breite: 390 },
  { hand: 'handschuh', breite: 844 },
  { hand: 'maus', breite: 1440 },
] as const)
  test(`Akte in jedem Zustand: ${breite}, ${hand}`, async ({ page }) => {
    for (const [key, { absender, fuss }] of Object.entries(ZUSTAENDE))
      await test.step(key, async () => {
        const umstaende = { hand, licht: 'tag', breite } as const;
        await ladeInUmstaenden(
          page,
          seite(`meldungen?meldung=${nummern[key as Zustand]}`, zustaende),
          umstaende,
        );
        const akte = page.getByRole('complementary', { name: absender });
        await expect(akte.getByRole('list', { name: 'Verlauf' })).toBeVisible();
        await expect(tasten(page).first()).toBeVisible();
        if (breite === 390) await expect(tasten(page)).toHaveText([...fuss]);
        await bild(page, `akte-${key}-${breite}-${hand}`);
        await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
        for (const taste of await tasten(page).all())
          await expect(taste).toBeInViewport({ ratio: 1 });
        if (key === 'mitAuftrag')
          await expect(akte).toContainText('Auftrag an Polizei Hafenwache erteilt');
        if (breite !== 1440) return;
        const reihen = await tasten(page).evaluateAll(
          (alle) => new Set(alle.map((t) => Math.round(t.getBoundingClientRect().top))).size,
        );
        expect(reihen, 'Reihen im Fuß').toBe(1);
      });
  });

/** Gleich nach dem Öffnen nimmt der Fuß noch keinen Druck an: So lange braucht der erste Blick. */
// oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
const liesKurz = (page: Page) => page.waitForTimeout(600);

for (const [breite, hand] of [
  [390, 'handschuh'],
  [1440, 'maus'],
] as const)
  test(`drei Meldungen abhaken: ein Griff je Meldung, ein Doppeltipp hakt nur eine ab: ${breite}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, seite('meldungen', durchgang[breite]), {
      hand,
      licht: 'tag',
      breite,
    });
    await page.getByRole('button', { name: /Trupp Eins/ }).click();
    await liesKurz(page);
    await page.getByRole('button', { name: 'Gelesen, nächste' }).dblclick();
    await expect(page.getByRole('complementary', { name: 'Trupp Zwei' })).toBeVisible();
    await expect(page.getByText(/^Nr\. \d+ gelesen$/).first()).toBeVisible();
    await bild(page, `naechste-${breite}-${hand}`);
    await liesKurz(page);
    await expect(page).toHaveURL(/meldung=\d+$/);
    await expect(page.getByRole('complementary', { name: 'Trupp Zwei' })).toBeVisible();
    await page.getByRole('button', { name: 'Gelesen, nächste' }).click();
    await expect(page.getByRole('complementary', { name: 'Trupp Drei' })).toBeVisible();
    await liesKurz(page);
    await page.getByRole('button', { name: 'Gelesen', exact: true }).click();
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page).toHaveURL(/\/meldungen$/);
    await bild(page, `abgehakt-${breite}-${hand}`);
  });

test('die Rückfrage passt in den Fuß und unter die Zeile', async ({ page }) => {
  for (const [hand, breite] of [
    ['hand', 390],
    ['handschuh', 390],
    ['handschuh', 844],
    ['maus', 1440],
  ] as const) {
    const umstaende = { hand, licht: 'tag', breite } as const;
    for (const [wo, ziel] of [
      ['zeile', 'meldungen'],
      ['akte', `meldungen?meldung=${nummern.bestaetigung}`],
    ] as const)
      await test.step(`${breite}, ${hand}, ${wo}`, async () => {
        await ladeInUmstaenden(page, seite(ziel, zustaende), umstaende);
        const taste = page
          .locator(wo === 'akte' ? '.ll-akte-fuss' : '.ll-zeilen-neben')
          .getByRole('button', { name: 'Empfang bestätigen' });
        await taste.click();
        await expect(page.getByText('Lässt sich nicht zurücknehmen.')).toBeVisible();
        await bild(page, `frage-${wo}-${breite}-${hand}`);
        await expect(page.getByText('Lässt sich nicht zurücknehmen.')).toBeInViewport({ ratio: 1 });
        await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
        await expect(taste).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('button', { name: 'Abbrechen' })).toBeInViewport({ ratio: 1 });
        if (breite !== 844 || wo !== 'akte') return;
        // Mit einem Alarm darüber passt die Frage nicht mehr ganz: Sie muss sich heranrollen lassen.
        await page.setViewportSize({ width: 844, height: 318 });
        const frage = page.getByText('Lässt sich nicht zurücknehmen.');
        await frage.scrollIntoViewIfNeeded();
        await expect(frage).toBeInViewport({ ratio: 1 });
      });
  }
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

for (const breite of [360, 390, 844])
  test(`was aus einer Meldung wird, geht in der Akte: ${breite}`, async ({ page }) => {
    const hand = breite === 844 ? 'handschuh' : 'hand';
    const umstaende = { hand, licht: 'tag', breite: breite === 360 ? 390 : breite } as const;
    const post = await page.request.post(`/api/incidents/${zustaende}/reports`, {
      data: {
        absender: `Trupp ${breite}`,
        inhalt: LANG,
        meldeweg: 'funk',
        meldungsart: 'anfrage',
        ereigniszeit: wireVor(90),
      },
    });
    expect(post.ok(), await post.text()).toBe(true);
    const { id } = (await post.json()) as { id: number };
    await ladeInUmstaenden(page, seite(`meldungen?meldung=${id}`, zustaende), umstaende);
    if (breite === 360) await page.setViewportSize({ width: 360, height: 800 });
    const akte = page.getByRole('complementary', { name: `Trupp ${breite}` });
    const messe = async () => {
      expect((await messeZeile(page)).ueber).toBeLessThanOrEqual(0);
      if (breite !== 360)
        await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
    };

    await page.getByRole('button', { name: 'Mehr' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Ich übernehme das']);
    await liesKurz(page);
    await bild(page, `mehr-${breite}`);
    await page.keyboard.press('Escape');
    await akte.getByText('In die Lage', { exact: true }).click();
    const text = akte.getByRole('textbox', { name: 'Text für die Lage' });
    await expect(text).toBeInViewport();
    await text.fill('Zufahrt nur über die Nordseite');
    await akte.getByRole('textbox', { name: 'Ort' }).fill('Hafenstraße 5');
    await messe();
    await page.context().setOffline(true);
    const taste = akte.getByRole('button', { name: 'In die Lage übernehmen' });
    await expect(taste).toHaveAccessibleDescription('ohne Netz');
    await expect(text).toHaveValue('Zufahrt nur über die Nordseite');
    await page.context().setOffline(false);
    await expect(taste).not.toHaveAccessibleDescription('ohne Netz');
    // Geschlossen und wieder geöffnet steht es noch da.
    await page.getByRole('button', { name: 'zurück' }).click();
    await expect(akte).toHaveCount(0);
    await page.getByRole('button', { name: new RegExp(`Trupp ${breite}`) }).click();
    await expect(text).toHaveValue('Zufahrt nur über die Nordseite');
    await taste.click();
    const inDerLage = akte.getByRole('region', { name: 'In der Lage' });
    await expect(inDerLage).toContainText('Zufahrt nur über die Nordseite');
    await expect(inDerLage).toContainText('Hafenstraße 5');
    await messe();

    // Die Fenster von heute gehen aus der Akte auf und führen zu ihr zurück.
    for (const name of ['Auftrag erteilen', 'Mit Auftrag verknüpfen', 'Patient anlegen']) {
      await akte.getByRole('button', { name }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('button.ant-btn-primary')).toBeVisible();
      await bild(page, `fenster-${breite}-${name.replace(/\W/g, '-')}`);
      expect((await messeZeile(page)).ueber).toBeLessThanOrEqual(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(akte.getByRole('button', { name })).toBeFocused();
    }
  });

test('der Rahmen um die Akte steht nur bei Tastatur, auch bei den Kräften', async ({ page }) => {
  const einheit = await page.request.post(`/api/incidents/${zustaende}/units`, {
    data: { name: 'Trupp Rahmen' },
  });
  expect(einheit.ok(), await einheit.text()).toBe(true);
  for (const [ziel, name] of [
    ['meldungen', /Abschnitt Süd/],
    ['einheiten', /Trupp Rahmen/],
  ] as const)
    await test.step(ziel, async () => {
      await ladeInUmstaenden(page, seite(ziel, zustaende), {
        hand: 'hand',
        licht: 'tag',
        breite: 390,
      });
      const zeile = page.getByRole('button', { name }).first();
      const akte = page.locator('.ll-akte');
      const rahmen = () => akte.evaluate((e) => getComputedStyle(e).outlineStyle);
      await zeile.click();
      await expect(akte).toBeFocused();
      expect(await rahmen()).toBe('none');
      await bild(page, `rahmen-finger-${ziel}`);
      await page.getByRole('button', { name: 'zurück' }).click();
      await zeile.focus();
      await page.keyboard.press('Enter');
      await expect(akte).toBeFocused();
      expect(await rahmen()).toBe('solid');
      await bild(page, `rahmen-tastatur-${ziel}`);
    });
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

for (const [i, umstaende] of ABLAUF.entries())
  test(`Sofortmeldung bis zum Auftrag, dann zwölf neue in dreizehn Griffen: ${umstaende.breite}, ${umstaende.hand}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ladeInUmstaenden(page, seite('meldungen', ablauf[i]), umstaende);
    let griffe = 0;
    const druecke = async (name: string | RegExp) => {
      await page.getByRole('main').getByRole('button', { name }).first().click();
      griffe += 1;
      await liesKurz(page);
    };
    const akte = page.getByRole('complementary', { name: 'Abschnitt Hafen' });

    // Zwei Griffe: Der Empfang wird in der Zeile bestätigt, darunter steht die Rückfrage.
    await druecke('Empfang bestätigen');
    await druecke('Empfang bestätigen');
    expect(griffe).toBe(2);
    await expect(page.getByRole('button', { name: 'Empfang bestätigen' })).toHaveCount(0);

    await druecke(/Abschnitt Hafen/);
    await expect(akte).toBeVisible();
    if (await page.getByRole('main').getByRole('button', { name: 'Ich übernehme das' }).count())
      await druecke('Ich übernehme das');
    else {
      await druecke('Mehr');
      await page.getByRole('menuitem', { name: 'Ich übernehme das' }).click();
    }
    await expect(akte.getByText('bei mir', { exact: true })).toBeVisible();

    await akte.getByRole('button', { name: 'Auftrag erteilen' }).click();
    const dialog = page.getByRole('dialog');
    const empfaenger = dialog.getByRole('combobox', { name: 'Empfänger', exact: true });
    await empfaenger.fill('S3');
    await empfaenger.press('Enter');
    await dialog.getByRole('button', { name: 'Auftrag erteilen' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(akte.getByRole('region', { name: 'Daraus wurde' })).toContainText('ein Auftrag');
    await bild(page, `ablauf-auftrag-${umstaende.breite}-${umstaende.hand}`);
    await page.goBack();
    await expect(akte).toHaveCount(0);
    await expect(page.getByRole('region', { name: /^Zuerst/ })).toContainText(
      /bei mir, Auftrag an S3/,
    );

    griffe = 0;
    await druecke(/Trupp 01/);
    for (const trupp of ZWOELF) {
      await expect(page.getByRole('complementary', { name: trupp })).toBeVisible();
      // Der Fuß sperrt ab dem Erscheinen der Meldung, und die kommt erst mit der Antwort des Servers.
      await liesKurz(page);
      await druecke(/^Gelesen(, nächste)?$/);
    }
    expect(griffe).toBe(13);
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page.getByRole('region', { name: /^Neu\b/ })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: /Trupp 12/ })).toBeVisible();
  });

test('zwei Fenster: ein Link öffnet, Neuladen behält, und fremdes Erledigen steht in der offenen Akte', async ({
  page,
  context,
}) => {
  const umstaende = { hand: 'hand', licht: 'tag', breite: 390 } as const;
  await ladeInUmstaenden(page, seite('meldungen', fenster), umstaende);
  await page.getByRole('button', { name: /Trupp Eins/ }).click();
  const akte = page.getByRole('complementary', { name: 'Trupp Eins' });
  await expect(akte).toBeVisible();
  const link = page.url();
  await page.reload();
  await expect(akte).toBeVisible();

  const zweites = await context.newPage();
  await zweites.goto(link);
  const drueben = zweites.getByRole('complementary', { name: 'Trupp Eins' });
  await expect(drueben).toBeVisible();
  await liesKurz(zweites);
  await zweites.getByRole('button', { name: 'Erledigt', exact: true }).click();
  await expect(drueben).toHaveCount(0);
  await expect(zweites.getByRole('button', { name: /Trupp Zwei/ })).toBeVisible();

  // Hier bleibt sie offen und sagt es; „Zurück“ führt zur Liste, dort ist sie weg.
  await expect(akte.getByText(/erledigt/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wieder öffnen' })).toBeVisible();
  await bild(page, 'zwei-fenster');
  await page.goBack();
  await expect(akte).toHaveCount(0);
  await expect(zeilen(page)).toHaveCount(1);
});

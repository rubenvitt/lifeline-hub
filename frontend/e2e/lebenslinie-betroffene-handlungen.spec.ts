import { expect, test, type Locator, type Page } from '@playwright/test';
import { sende } from './lebenslinie-auftraege-kern';
import {
  addPerson as addPersonIn,
  bild,
  blick,
  flaeche,
  nr,
  startUebung,
  waehle,
  zeile,
  type Angelegt,
} from './lebenslinie-betroffene-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  KOPF_BEI_360,
  ladeInUmstaenden,
  messeSeite,
  messeStand,
  type Umstaende,
} from './lebenslinie-kern';
import { waehleStehend } from './auswahl-kern';
import { anmeldenAls, anmeldenAlsAdmin, type Konto } from './rollen-kern';

// Die Handlungen im Seitenblick der Betroffenen (`src/lebenslinie/betroffene/Blick*.tsx`) im echten
// Browser: Maße je Umstand, und was das echte Backend in das Protokoll der Zugriffe und ins Tagebuch
// schreibt. Zustände und Wortlaute prüft Vitest.

const HAND: Umstaende = { hand: 'hand', licht: 'tag', breite: 390 };
const MAUS: Umstaende = { hand: 'maus', licht: 'tag', breite: 1440 };

let konto: Konto;
let einsatzId: string;
let uhsId: number;
const addPerson = (page: Page, person?: object) => addPersonIn(page, einsatzId, person);

test.beforeAll(async ({ browser }) => {
  ({ konto, einsatzId } = await startUebung(browser));
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const basis = `/api/incidents/${einsatzId}`;
  ({ id: uhsId } = await sende(page, `${basis}/uhs`, {
    typ: 'behandlungsplatz',
    bezeichnung: 'UHS Nord',
  }));
  await sende(page, `${basis}/uhs/${uhsId}/status`, { status: 'aktiv' });
  await sende(page, `${basis}/uhs`, { typ: 'behandlungsplatz', bezeichnung: 'UHS Süd' });
  const plaetze = await page.request.post(`${basis}/uhs/${uhsId}/seats/bulk`, {
    data: { typ: 'bett', menge: 3 },
  });
  expect(plaetze.ok(), await plaetze.text()).toBe(true);
  await sende(page, `${basis}/vehicles`, { adhoc: { funkrufname: 'Florian Ahlen 1/83-1' } });
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const taste = (page: Page, name: string | RegExp) =>
  blick(page).getByRole('button', { name, exact: typeof name === 'string' });
const feld = (page: Page, name: string) => blick(page).getByRole('textbox', { name });
const open = async (page: Page, p: Angelegt, umstaende = HAND) => {
  await ladeInUmstaenden(page, `/einsaetze/${einsatzId}/personen`, umstaende);
  await zeile(page, p).click();
  await expect(flaeche(page, 'SK I, akut')).toBeVisible();
};
/**
 * Drückt, bis `danach` dasteht: Nach jedem Wechsel nehmen die Tasten kurz nichts an. Ein zweiter Druck
 * trifft nur, solange die Taste noch da ist.
 */
const pressBis = async (ziel: Locator, danach: Locator) => {
  await expect(async () => {
    if (await danach.isVisible()) return;
    await ziel.click({ timeout: 1000 });
    await expect(danach).toBeVisible({ timeout: 1000 });
  }).toPass();
};
const press = (page: Page, name: string | RegExp, danach: Locator) =>
  pressBis(taste(page, name), danach);
const openHandlung = (page: Page, name: string | RegExp) =>
  press(page, name, taste(page, 'Zurück zum Sichten'));
const satz = (page: Page, text: string) => page.getByText(text, { exact: true }).first();
const quittung = (page: Page, text: string) => expect(satz(page, text)).toBeVisible();

for (const umstaende of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 360, hoehe: 800 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
] satisfies Umstaende[]) {
  const wo = `${umstaende.breite}-${umstaende.hand}-${umstaende.licht}`;
  const erlaubt = umstaende.breite === 360 ? KOPF_BEI_360 : undefined;

  test(`was unter der Sichtung steht: ${wo}`, async ({ page }) => {
    await open(page, await addPerson(page, { sichtung: 'sk2' }), umstaende);
    await taste(page, /^Verbleib erfassen/).scrollIntoViewIfNeeded();
    await bild(page, `angaben-${wo}`);
    await messeSeite(page, umstaende, `Angaben ${wo}`, erlaubt);
    await feld(page, 'Notiz').fill('Angehörige verständigt');
    // Am queren Handy füllen Feld und Kopf das Bild; mit offener Tastatur weicht dort der Kopf.
    if (umstaende.breite === 844) await taste(page, 'Notiz eintragen').scrollIntoViewIfNeeded();
    await expectGanzImBild(taste(page, 'Notiz eintragen'));
    await bild(page, `notiz-${wo}`);
    await messeStand(page, umstaende, `Notiz ${wo}`, erlaubt);
  });

  test(`Verbleib: ${wo}`, async ({ page }) => {
    await open(page, await addPerson(page, { sichtung: 'sk2' }), umstaende);
    await openHandlung(page, /^Verbleib erfassen/);
    // Am queren Handy passen zwei Reihen Flächen ins Bild, der Rest liegt darunter.
    if (umstaende.breite !== 844)
      for (const f of await blick(page).getByRole('radio').all()) await expectGanzImBild(f);
    await expectGanzImBild(taste(page, /^Verbleib eintragen/));
    await bild(page, `verbleib-${wo}`);
    await waehle(page, 'Transport');
    await taste(page, /^Florian Ahlen 1\/83-1/).click();
    await expect(feld(page, 'Rettungsmittel')).toHaveValue('Florian Ahlen 1/83-1');
    await expectGanzImBild(taste(page, /auf Transport setzen$/));
    await bild(page, `transport-${wo}`);
    await messeSeite(page, umstaende, `Verbleib ${wo}`, erlaubt);
  });

  test(`Hilfsstelle: ${wo}`, async ({ page }) => {
    await open(page, await addPerson(page, { sichtung: 'sk2' }), umstaende);
    await openHandlung(page, 'In Hilfsstelle aufnehmen');
    await waehle(page, 'UHS Nord');
    await expect(flaeche(page, 'Bett 1')).toBeVisible();
    await expectGanzImBild(taste(page, /in UHS Nord aufnehmen$/));
    await bild(page, `hilfsstelle-${wo}`);
    await messeSeite(page, umstaende, `Hilfsstelle ${wo}`, erlaubt);
  });
}

/** Zählt als Leitung: Zeilen im Protokoll der Zugriffe und Sätze im Tagebuch zu dieser Person. */
const openZaehler = async (page: Page, p: Angelegt) => {
  const basis = `/api/incidents/${einsatzId}`;
  const read = async <T>(pfad: string) => {
    const r = await page.request.get(`${basis}${pfad}`);
    expect(r.ok(), `${pfad}: ${r.status()}`).toBe(true);
    return (await r.json()) as T[];
  };
  return async () => {
    const saetze = (await read<{ inhalt: string }>('/etb?limit=200')).filter((e) =>
      e.inhalt.includes(nr(p)),
    );
    // Im Tagebuch steht nie, wie jemand heißt.
    for (const { inhalt } of saetze) expect(inhalt).not.toMatch(/Muster|Ida/);
    return { zugriffe: (await read(`/persons/${p.id}/audit`)).length, tagebuch: saetze.length };
  };
};

test('Zustand, Notiz und Verbleib stehen nicht im Protokoll der Zugriffe', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = await openZaehler(leitung, p);
  const vorher = await count();
  await open(page, p, MAUS);

  await taste(page, /^Zustand/).click();
  await feld(page, 'Zustand').fill('schläfrig');
  await taste(page, 'Übernehmen').click();
  await quittung(page, `${nr(p)}: Zustand geändert`);
  await expect(taste(page, /^Zustand schläfrig/)).toBeVisible();
  expect(await count()).toEqual(vorher);

  await feld(page, 'Notiz').fill('Angehörige verständigt');
  await taste(page, 'Notiz eintragen').click();
  await quittung(page, `Notiz zu ${nr(p)} eingetragen`);
  expect(await count()).toEqual(vorher);

  await openHandlung(page, /^Verbleib erfassen/);
  await waehle(page, 'Transport');
  await taste(page, /^Florian Ahlen 1\/83-1/).click();
  await taste(page, `${nr(p)} auf Transport setzen`).click();
  await quittung(page, `${nr(p)} auf Transport gesetzt`);
  expect(await count()).toEqual({ ...vorher, tagebuch: vorher.tagebuch + 1 });

  await openHandlung(page, 'Übergabe quittieren');
  await bild(page, 'uebergabe-1440');
  await press(page, `Übergabe von ${nr(p)} quittieren`, satz(page, `${nr(p)}: Übergabe quittiert`));
  await expect(taste(page, 'Übergabe quittieren')).toHaveCount(0);
  expect(await count()).toEqual({ ...vorher, tagebuch: vorher.tagebuch + 2 });
  await leitung.close();
});

test('Aufnehmen, Verlegen, Austragen und Zurücknehmen auch nicht', async ({ page, browser }) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = await openZaehler(leitung, p);
  const vorher = await count();
  const expectTagebuch = async (mehr: number) =>
    expect(await count()).toEqual({ ...vorher, tagebuch: vorher.tagebuch + mehr });
  await open(page, p, MAUS);

  await openHandlung(page, 'In Hilfsstelle aufnehmen');
  await waehle(page, 'UHS Nord');
  await taste(page, `${nr(p)} in UHS Nord aufnehmen`).click();
  await quittung(page, `${nr(p)} in UHS Nord aufgenommen`);
  await expectTagebuch(1);

  await openHandlung(page, 'Verlegen');
  await waehle(page, 'UHS Nord');
  await waehle(page, 'Bett 3');
  await taste(page, `${nr(p)} in UHS Nord verlegen`).click();
  await quittung(page, `${nr(p)} in UHS Nord verlegt`);
  await expectTagebuch(2);

  await press(page, 'Austragen', satz(page, `${nr(p)} aus UHS Nord ausgetragen`));
  await expect(taste(page, 'Zurücknehmen')).toBeVisible();
  await taste(page, 'Zurücknehmen').scrollIntoViewIfNeeded();
  await bild(page, 'ausgetragen-1440');
  await expectTagebuch(3);
  await press(
    page,
    'Zurücknehmen',
    satz(page, `Zurückgenommen: ${nr(p)} aus UHS Nord ausgetragen`),
  );
  await expect(taste(page, 'Austragen')).toBeVisible();
  const { zugriffe } = await count();
  expect(zugriffe).toBe(vorher.zugriffe);
  await leitung.close();
});

test('vermisst: nur der Abgleich, und auch er lädt niemanden', async ({ page, browser }) => {
  const gefunden = await addPerson(page, { status: 'betroffen' });
  const p = await addPerson(page, { status: 'vermisst' });
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = await openZaehler(leitung, p);
  const vorher = await count();
  await ladeInUmstaenden(page, `/einsaetze/${einsatzId}/personen?blick=${p.id}`, HAND);
  await expect(blick(page)).toBeVisible();
  await bild(page, 'vermisst-390');
  await messeStand(page, HAND, 'vermisst');
  const dialog = page.getByRole('dialog');
  // Auch das Menü nimmt gleich nach dem Öffnen nichts an.
  await press(page, /^Mehr/, page.getByRole('menuitem'));
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByRole('menuitem').click({ timeout: 1000 });
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await dialog.getByRole('combobox').fill(nr(gefunden));
  await waehleStehend(page, nr(gefunden), { exact: false });
  await bild(page, 'abgleich-390');
  await dialog.getByRole('button', { name: 'Vorschlagen' }).click();
  await quittung(page, `${nr(p)}: Abgleich mit ${nr(gefunden)} vorgeschlagen`);
  await expect(dialog).toHaveCount(0);
  expect(await count()).toEqual(vorher);
  await leitung.close();
});

/** Setzt die Person über „Mehr“ auf die Karte; danach wartet die Karte auf den Punkt. */
const openKarte = async (page: Page) => {
  await press(page, /^Mehr/, page.getByRole('menuitem').first());
  const punkt = page.getByRole('menuitem', { name: 'Auf Lagekarte verorten' });
  await expect(async () => {
    if (await punkt.isVisible()) await punkt.click({ timeout: 1000 });
    await expect(page).toHaveURL(/\/lagekarte/, { timeout: 1000 });
  }).toPass();
  await expect(page.getByText('Platzieren · Betroffene Person').first()).toBeVisible();
  await page.waitForFunction(() =>
    (window as unknown as { __lfhKarte?: { loaded(): boolean } }).__lfhKarte?.loaded(),
  );
};

test('auf die Karte gesetzt, geht es zurück in den Seitenblick, nicht in die Akte', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = await openZaehler(leitung, p);
  const vorher = await count();
  await open(page, p, MAUS);
  await openKarte(page);
  const { x, y, width, height } = (await page.locator('.maplibregl-canvas').boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await page.getByRole('button', { name: `Zurück zu ${nr(p)}`, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/personen\\?blick=${p.id}$`));
  await expect(flaeche(page, 'SK I, akut')).toBeVisible();
  expect((await count()).zugriffe).toBe(vorher.zugriffe);
  await leitung.close();
});

test('„Abbrechen“ auf der Karte bleibt dort, und „Zurück“ führt in den Seitenblick', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = await openZaehler(leitung, p);
  const vorher = await count();
  await open(page, p);
  await openKarte(page);
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  await expect(page).toHaveURL(/\/lagekarte$/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/personen\\?blick=${p.id}$`));
  await expect(blick(page)).toBeVisible();
  expect(await count()).toEqual(vorher);
  await leitung.close();
});

test('nimmt jemand das Bett weg, steht die Ablehnung da und die Wahl bleibt', async ({
  page,
  browser,
}) => {
  const [p, andere] = [await addPerson(page), await addPerson(page)];
  await open(page, p);
  await openHandlung(page, 'In Hilfsstelle aufnehmen');
  await waehle(page, 'UHS Nord');
  await waehle(page, 'Bett 2');
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const detail = (await (
    await leitung.request.get(`/api/incidents/${einsatzId}/uhs/${uhsId}`)
  ).json()) as { plaetze: { id: number; bezeichnung: string }[] };
  // Der Seitenblick erfährt nichts davon, sonst sperrte er das Bett vorher.
  await page.route(/\/persons$/, (route) => route.abort());
  await sende(leitung, `/api/incidents/${einsatzId}/persons/${andere.id}/uhs-occupancy`, {
    art: 'eintritt',
    uhs_id: uhsId,
    platz_id: detail.plaetze.find((x) => x.bezeichnung === 'Bett 2')!.id,
  });
  await taste(page, `${nr(p)} in UHS Nord aufnehmen`).click();
  await expect(blick(page).getByRole('alert')).toContainText(`${nr(p)} nicht aufgenommen: `);
  await expect(flaeche(page, 'Bett 2')).toBeChecked();
  await bild(page, 'ablehnung-390');
  await messeStand(page, HAND, 'Ablehnung');
  await leitung.close();
});

test('ohne Netz wird der Verbleib vorgemerkt, die Hilfsstelle bleibt zu', async ({
  page,
  context,
}) => {
  const p = await addPerson(page);
  await open(page, p);
  await context.setOffline(true);
  await taste(page, /^Verbleib erfassen/).scrollIntoViewIfNeeded();
  await expect(taste(page, 'In Hilfsstelle aufnehmen')).toHaveAttribute('aria-disabled', 'true');
  await bild(page, 'ohne-netz-390');
  await messeStand(page, HAND, 'ohne Netz');
  await openHandlung(page, /^Verbleib erfassen/);
  await waehle(page, 'verbleibt vor Ort');
  await taste(page, `${nr(p)}: verbleibt vor Ort vormerken`).click();
  // An Stelle der Liste geht es dort weiter.
  await expect(blick(page)).toHaveCount(0);
  await expect(zeile(page, p)).toContainText('Verbleib vorgemerkt');
  await context.setOffline(false);
  await expect(zeile(page, p)).not.toContainText('vorgemerkt');
});

test('am Handy führt ein Doppeltipp auf „vor Ort belassen“ zur Liste und löst dort nichts aus', async ({
  page,
}) => {
  const p = await addPerson(page);
  await open(page, p);
  await openHandlung(page, /^Verbleib erfassen/);
  await waehle(page, 'verbleibt vor Ort');
  const gesendet: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/whereabouts')) gesendet.push(r.url());
  });
  await taste(page, `${nr(p)} vor Ort belassen`).dblclick({ delay: 20 });
  await quittung(page, `${nr(p)} vor Ort belassen`);
  await expect(blick(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/personen$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(gesendet).toHaveLength(1);
});

test('am Handy führt „Austragen“ zur Liste, und zurück geht es von dort', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  await sende(leitung, `/api/incidents/${einsatzId}/persons/${p.id}/uhs-occupancy`, {
    art: 'eintritt',
    uhs_id: uhsId,
  });
  await leitung.close();
  await open(page, p);
  await press(page, 'Austragen', satz(page, `${nr(p)} aus UHS Nord ausgetragen`));
  await expect(blick(page)).toHaveCount(0);
  const zurueck = page.getByRole('button', { name: 'Zurücknehmen' });
  await expectGanzImBild(zurueck);
  await bild(page, 'ausgetragen-390');
  await pressBis(zurueck, satz(page, `Zurückgenommen: ${nr(p)} aus UHS Nord ausgetragen`));
});

test('wer nur lesen darf, sieht die Angaben und keine Handlung', async ({ page, browser }) => {
  const nurLesen = await startUebung(browser, 'beobachter');
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const p = await addPersonIn(leitung, nurLesen.einsatzId);
  await leitung.close();
  await page.context().clearCookies();
  await anmeldenAls(page, nurLesen.konto.benutzername, nurLesen.konto.passwort, {
    startseite: false,
  });
  await ladeInUmstaenden(page, `/einsaetze/${nurLesen.einsatzId}/personen?blick=${p.id}`, HAND);
  await expect(taste(page, 'Akte öffnen')).toBeVisible();
  await expect(blick(page).getByRole('textbox')).toHaveCount(0);
  await expect(taste(page, /Verbleib|Hilfsstelle|Zustand|Mehr/)).toHaveCount(0);
  await bild(page, 'nur-lesen-390');
  await messeStand(page, HAND, 'nur lesen');
});

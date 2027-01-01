import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { sende } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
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

// Der Seitenblick der Betroffenen (`src/lebenslinie/betroffene/Seitenblick.tsx`) im echten Browser: Was
// beim Sichten ohne Rollen zu sehen ist, was nach einem Doppeltipp geschieht, und was das echte Backend
// ins Protokoll der Zugriffe schreibt. Zustände und Wortlaute prüft Vitest.

/** `BILDER=<Ordner>` legt Bilder ab. */
const BILDER = process.env.BILDER;
const HAND: Umstaende = { hand: 'hand', licht: 'tag', breite: 390 };

interface Angelegt {
  id: number;
  registrier_nr: number;
}

let konto: { benutzername: string; passwort: string };
let einsatzId: string;

const addPerson = (page: Page, person: object = {}) =>
  sende<Angelegt>(page, `/api/incidents/${einsatzId}/persons`, {
    name: 'Muster',
    vorname: 'Ida',
    geschlecht: 'weiblich',
    alter_geschaetzt: 41,
    zustand: 'Kopfplatzwunde, ansprechbar',
    antreff_ort: 'Halle 3, Tor Nord',
    ...person,
  });
const nr = (p: Angelegt) => `R-${String(p.registrier_nr).padStart(3, '0')}`;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  const { id } = await sende(page, '/api/incidents', {
    bezeichnung: 'Übung Sichten',
    einsatzart: 'uebung',
  });
  einsatzId = String(id);
  await mitgliedEintragen(page, einsatzId, neu.id, 'fuehrungspersonal');
  for (const sichtung of ['sk2', 'sk3', 'sk3', 'sk1', 'unverletzt'])
    await addPerson(page, { sichtung, name: 'Beispiel', vorname: 'Kim' });
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (ziel = '') => `/einsaetze/${einsatzId}/personen${ziel}`;
const zeile = (page: Page, p: Angelegt) => page.locator(`#person-${p.id}`);
const blick = (page: Page) => page.locator('.ll-akte');
const flaeche = (page: Page, name: string) => blick(page).getByRole('radio', { name, exact: true });
const sichten = (page: Page) => blick(page).getByRole('button', { name: /(sichten|vormerken)$/ });
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const open = async (page: Page, p: Angelegt, umstaende = HAND) => {
  await ladeInUmstaenden(page, seite(), umstaende);
  await zeile(page, p).click();
  await expect(sichten(page)).toBeVisible();
};
/** Gewählt, sobald die Ruhe nach dem Öffnen um ist. */
const waehle = async (page: Page, name: string) => {
  await expect(async () => {
    await flaeche(page, name).click();
    await expect(flaeche(page, name)).toBeChecked({ timeout: 100 });
  }).toPass();
};

for (const umstaende of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'hand', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[]) {
  const wo = `${umstaende.breite}-${umstaende.hand}-${umstaende.licht}`;
  test(`Sichten ohne Rollen: ${wo}`, async ({ page }) => {
    await open(page, await addPerson(page), umstaende);
    await bild(page, `offen-${wo}`);
    for (const f of await blick(page).getByRole('radio').all()) await expectGanzImBild(f);
    await expectGanzImBild(sichten(page));
    await waehle(page, 'SK III, leicht');
    await expect(sichten(page)).toHaveText(/auf SK III sichten$/);
    await expectGanzImBild(sichten(page));
    await bild(page, `gewaehlt-${wo}`);
    await messeSeite(page, umstaende, `Seitenblick ${wo}`);
  });
}

test('bei 360×800 stehen mit „tot“ Flächen, Häkchen und Taste ohne Rollen da', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  const p = await addPerson(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await zeile(page, p).click();
  await waehle(page, 'tot');
  await blick(page).getByRole('checkbox').click();
  for (const f of await blick(page).getByRole('radio').all()) await expectGanzImBild(f);
  await expectGanzImBild(blick(page).getByRole('checkbox'));
  await expectGanzImBild(sichten(page));
  expect(
    await blick(page)
      .locator('.ll-akte-inhalt')
      .evaluate((e) => e.scrollTop),
  ).toBe(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await bild(page, 'tot-360');
});

test('„tot“ mit Häkchen setzt beides', async ({ page }) => {
  const p = await addPerson(page);
  await open(page, p);
  await waehle(page, 'tot');
  await blick(page).getByRole('checkbox').click();
  await bild(page, 'tot-390');
  await messeStand(page, HAND, 'tot mit Häkchen');
  await sichten(page).click();
  await expect(page.getByText(`${nr(p)} auf tot gesichtet, Status verstorben`)).toBeVisible();
  const personen = (await (
    await page.request.get(`/api/incidents/${einsatzId}/persons`)
  ).json()) as { id: number; status: string; aktuelle_sichtung: string }[];
  expect(personen.find((x) => x.id === p.id)).toMatchObject({
    status: 'verstorben',
    aktuelle_sichtung: 'tot',
  });
});

test('am Handy trifft ein Tipp gleich nach dem Schließen nichts, was unter der Taste lag', async ({
  page,
}) => {
  const p = await addPerson(page);
  await ladeInUmstaenden(page, seite(), HAND);
  // Einmal geöffnet ist die Maske geladen und stünde danach sofort da.
  await page.getByRole('button', { name: 'Person erfassen' }).click();
  const maske = page.getByRole('dialog');
  await expect(maske.getByRole('textbox').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(maske).toHaveCount(0);
  await zeile(page, p).click();
  await waehle(page, 'SK I, akut');
  const { x, y, width, height } = (await sichten(page).boundingBox())!;
  // Der Finger tippt in dem Augenblick, in dem der Seitenblick verschwindet; von außen käme er zu spät.
  const getroffen = page.evaluate(
    ([links, oben]) =>
      new Promise<string | undefined>((fertig) => {
        new MutationObserver((_, beobachter) => {
          if (document.querySelector('.ll-akte')) return;
          beobachter.disconnect();
          const taste = document.elementFromPoint(links, oben)?.closest('button');
          taste?.click();
          fertig(taste?.textContent ?? undefined);
        }).observe(document.body, { childList: true, subtree: true });
      }),
    // Am unteren Rand der Taste: Dort liegt danach „Person erfassen“.
    [x + width / 4, y + height - 3] as const,
  );
  await sichten(page).click();
  // Liegt dort einmal etwas anderes, prüft dieser Test nichts.
  expect(await getroffen).toBe('Person erfassen');
  await expect(page.getByText(`${nr(p)} auf SK I gesichtet`)).toBeVisible();
  await expect(maske).toHaveCount(0);
  await expect(page).toHaveURL(/\/personen$/);
});

// Zeile, Fläche, Taste: Danach steht wieder die Liste da. Der zweite Tipp träfe dort, wo die Taste war,
// „Person erfassen“ oder eine Zeile.
test('am Handy führt ein Doppeltipp auf die Taste zur Liste und löst dort nichts aus', async ({
  page,
}) => {
  const p = await addPerson(page);
  await open(page, p);
  await waehle(page, 'SK I, akut');
  const gesendet: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/triage')) gesendet.push(r.url());
  });
  await sichten(page).dblclick({ delay: 20 });
  await expect(page.getByText(`${nr(p)} auf SK I gesichtet`)).toBeVisible();
  await expect(blick(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/personen$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(gesendet).toHaveLength(1);
  await bild(page, 'danach-390');
});

test('am Handy schließt eine späte Antwort nicht die nächste Person', async ({ page }) => {
  const [erste, zweite] = [await addPerson(page), await addPerson(page)];
  let frei = () => {};
  const halt = new Promise<void>((fertig) => (frei = fertig));
  await page.route(/\/triage$/, async (route) => {
    await halt;
    await route.continue();
  });
  await open(page, erste);
  await waehle(page, 'SK I, akut');
  await sichten(page).click();
  await page.getByRole('button', { name: 'zurück' }).click();
  await expect(blick(page)).toHaveCount(0);
  await zeile(page, zweite).click();
  await waehle(page, 'SK II, schwer');
  frei();
  await expect(page.getByText(`${nr(erste)} auf SK I gesichtet`)).toBeVisible();
  await expect(sichten(page)).toHaveText(`${nr(zweite)} auf SK II sichten`);
});

test('daneben bleibt der Seitenblick offen, und die Pfeile führen zur nächsten Person', async ({
  page,
}) => {
  const p = await addPerson(page);
  await open(page, p, { hand: 'maus', licht: 'tag', breite: 1440 });
  await expect(blick(page).getByRole('radiogroup')).toBeFocused();
  await expect(async () => {
    await page.keyboard.press('1');
    await expect(flaeche(page, 'SK I, akut')).toBeChecked({ timeout: 100 });
  }).toPass();
  await page.keyboard.press('Enter');
  await expect(page.getByText(`${nr(p)} auf SK I gesichtet`)).toBeVisible();
  await expect(blick(page)).toBeVisible();
  await bild(page, 'danach-1440');
  await page.keyboard.press('ArrowDown');
  await expect(page).not.toHaveURL(new RegExp(`blick=${p.id}$`));
  await expect(page).toHaveURL(/blick=\d+$/);
  await expect(blick(page).getByRole('radiogroup')).toBeFocused();
});

test('Seitenblick, Blättern und Sichten stehen nicht im Protokoll der Zugriffe, die Akte einmal', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page);
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const count = async () =>
    (
      (await (
        await leitung.request.get(`/api/incidents/${einsatzId}/persons/${p.id}/audit`)
      ).json()) as { art: string }[]
    ).length;
  const vorher = await count();

  await open(page, p, { hand: 'maus', licht: 'tag', breite: 1440 });
  expect(await count()).toBe(vorher);
  await page.keyboard.press('ArrowDown');
  await expect(blick(page)).not.toContainText(nr(p));
  await page.keyboard.press('ArrowUp');
  await expect(blick(page)).toContainText(nr(p));
  expect(await count()).toBe(vorher);

  await waehle(page, 'SK II, schwer');
  await sichten(page).click();
  await expect(page.getByText(`${nr(p)} auf SK II gesichtet`)).toBeVisible();
  // Der nächste Stand der Liste ist da, und niemand hat die Person dabei geladen.
  await expect(zeile(page, p)).toContainText('SK II');
  expect(await count()).toBe(vorher);

  await blick(page).getByRole('button', { name: 'Akte öffnen' }).click();
  await expect(page).toHaveURL(new RegExp(`/personen/${p.id}$`));
  await expect.poll(count).toBe(vorher + 1);
  await leitung.close();
});

test('eine fremde Sichtung steht über der Wahl, und nichts verrutscht', async ({
  page,
  browser,
}) => {
  const p = await addPerson(page, { sichtung: 'sk3' });
  const live = page.waitForResponse((r) => r.url().includes('/live'));
  await ladeInUmstaenden(page, seite(`?blick=${p.id}`), HAND);
  await live;
  await waehle(page, 'SK I, akut');
  const oben = () => flaeche(page, 'SK I, akut').evaluate((e) => e.getBoundingClientRect().top);
  const vorher = await oben();
  const andere = await browser.newPage();
  await anmeldenAlsAdmin(andere, { startseite: false });
  await sende(andere, `/api/incidents/${einsatzId}/persons/${p.id}/triage`, { kategorie: 'sk2' });
  await expect(blick(page).getByText(/^inzwischen SK II, /)).toBeVisible();
  expect(await oben()).toBe(vorher);
  await expect(flaeche(page, 'SK I, akut')).toBeChecked();
  await bild(page, 'fremd-390');
  await messeStand(page, HAND, 'fremde Sichtung');

  const weg = await andere.request.delete(`/api/incidents/${einsatzId}/persons/${p.id}`);
  expect(weg.ok()).toBe(true);
  await expect(blick(page).getByText(`${nr(p)} steht nicht mehr in der Liste`)).toBeVisible();
  await bild(page, 'storniert-390');
  await messeStand(page, HAND, 'storniert');
  await andere.close();
});

test('ohne Netz merkt der Seitenblick vor', async ({ page, context }) => {
  const p = await addPerson(page);
  await open(page, p);
  await context.setOffline(true);
  await waehle(page, 'tot');
  await expect(sichten(page)).toHaveText(`${nr(p)} auf tot vormerken`);
  await bild(page, 'blick-ohne-netz-390');
  await messeStand(page, HAND, 'ohne Netz');
  await sichten(page).click();
  await expect(zeile(page, p)).toContainText('tot vorgemerkt');
  await bild(page, 'vorgemerkt-390');
  await context.setOffline(false);
  await expect(zeile(page, p)).not.toContainText('vorgemerkt');
});

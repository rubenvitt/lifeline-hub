import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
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
  type Konto,
} from './rollen-kern';

// Der Überblick im neuen Rahmen (`src/lebenslinie/ueberblick/`) im echten Browser: Maße in jeder Hand,
// erste Zeile hoch im Bild, zwei Fenster, kein Abruf einer einzelnen Person. Was wann dasteht und wie es
// heißt, prüft Vitest.

const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;
const LANG =
  'Wasser läuft in den Keller des Umspannwerks an der Hafenstraße, Betreiber ist vor Ort und fragt, wann abgeschaltet werden darf.';
const HAND: Umstaende = { hand: 'hand', licht: 'tag', breite: 390 };

let konten: [Konto, Konto];
let voll: string;
let neu: string;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const anlegen = async () => {
    const konto = await benutzerAnlegen(page, 'fuehrungskraft');
    await sende(page, `/api/users/${konto.id}`, { neue_oberflaeche: true }, 'PATCH');
    return konto;
  };
  konten = [await anlegen(), await anlegen()];
  const addUebung = async (bezeichnung: string) => {
    const { id } = await sende(page, '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    for (const konto of konten)
      await mitgliedEintragen(page, String(id), konto.id, 'einsatzleitung');
    return String(id);
  };
  neu = await addUebung('Übung eben begonnen');
  voll = await addUebung('Übung Überblick');
  const api = `/api/incidents/${voll}`;
  for (const [name, lagezustand] of [
    ['Abschnitt Nord', 'kritisch'],
    ['Abschnitt Süd', 'angespannt'],
    ['Abschnitt Hafen und Umspannwerk', 'planmaessig'],
  ])
    await sende(page, `${api}/sectors`, { name, lagezustand });
  for (const inhalt of [LANG, 'Trupp im Keller meldet sich nicht'])
    await sende(page, `${api}/reports`, {
      absender: 'Florian Nord 1',
      meldeweg: 'funk',
      ereigniszeit: wireVor(4),
      meldungsart: 'sofortmeldung',
      prioritaet: 'sofort',
      bestaetigung_pflicht: true,
      inhalt,
    });
  for (const vorname of ['Toni', 'Kim'])
    await sende(page, `${api}/persons`, { status: 'vermisst', name: 'Gesucht', vorname });
  await sende(page, `${api}/reminders`, {
    titel: 'Lagemeldung an die Leitstelle',
    faellig_at: wireVor(-60),
  });
  await sende(page, `${api}/etb`, {
    typ: 'entscheidung',
    inhalt: 'Räumung der Uferstraße bis 18:00 Uhr',
    von: 'ELW 1',
    an: 'alle',
  });
  for (const konto of konten) await benachrichtigungenQuittieren(konto);
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konten[0].benutzername, konten[0].passwort, { startseite: false });
});

const seite = (id = voll, zusatz = '') => `/einsaetze/${id}/ueberblick${zusatz}`;
const inhalt = (page: Page) => page.locator('.ll-ueberblick');
const zeile = (page: Page, text: string) =>
  inhalt(page).getByRole('listitem').filter({ hasText: text });
const steht = async (page: Page) => {
  await expect(inhalt(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(inhalt(page).locator('.ll-zeilen-zeile').first()).toBeVisible();
};
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const messeOben = (page: Page) =>
  page.evaluate(() => ({
    oben: Math.round(
      document.querySelector('.ll-ueberblick .ll-zeilen-zeile')!.getBoundingClientRect().top,
    ),
    ueber: document.documentElement.scrollWidth - innerWidth,
  }));

for (const { hand, licht, breite } of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'nacht', breite: 390 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'daemmerung', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'nacht', breite: 1440 },
] satisfies Umstaende[])
  test(`Maße: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const umstaende = { hand, licht, breite } as const;
    await ladeInUmstaenden(page, seite(), umstaende);
    await steht(page);
    await bild(page, `voll-${breite}-${hand}-${licht}`);
    await messeSeite(page, umstaende, 'Überblick');
  });

test('ein neuer Einsatz passt mit und ohne „Einsatz starten“ ins Bild', async ({ page }) => {
  await ladeInUmstaenden(page, seite(neu), HAND);
  await steht(page);
  await bild(page, 'neu-390');
  await messeSeite(page, HAND, 'neuer Einsatz');
  await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
  await expect(page.getByText(/^Nichts wartet, Stand/)).toBeVisible();
  await bild(page, 'neu-ausgeblendet-390');
  await messeStand(page, HAND, 'ohne Startliste');
});

for (const [breite, hoehe] of [
  [390, 844],
  [360, 800],
])
  test(`die erste Zeile steht hoch im Bild, nichts rollt seitwärts: ${breite}`, async ({
    page,
  }) => {
    for (const id of [voll, neu]) {
      await ladeInUmstaenden(page, seite(id), HAND);
      await page.setViewportSize({ width: breite, height: hoehe });
      await steht(page);
      const { oben, ueber } = await messeOben(page);
      if (BILDER) console.log(`${breite} ${id === neu ? 'neu' : 'voll'}: erste Zeile ${oben} px`);
      expect.soft(oben).toBeLessThanOrEqual(HOECHSTENS);
      expect.soft(ueber).toBeLessThanOrEqual(0);
    }
  });

test('zwei Fenster: Was eine Person übernimmt, zeigt das andere, bis sie es abgibt', async ({
  page,
  browser,
}) => {
  const einzeln: string[] = [];
  page.on('request', (r) => {
    // Die Zeile für den Live-Abgleich (`/row`) schreibt nichts ins Protokoll, die Akte schon.
    if (/\/persons\/\d+$/.test(r.url())) einzeln.push(r.url());
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  const anderes = await browser.newContext();
  try {
    const dort = await anderes.newPage();
    await anmeldenAls(dort, konten[1].benutzername, konten[1].passwort, { startseite: false });
    await dort.goto(seite());
    await steht(dort);
    const erste = (p: Page) => zeile(p, 'wird vermisst').first();
    await erste(page)
      .getByRole('button', { name: /^Ich übernehme das/ })
      .click();
    await expect(erste(page).getByRole('button', { name: /^Abgeben/ })).toBeVisible();
    await expect(dort.getByText(/^bei .+ seit \d{4}/)).toBeVisible();
    await expect(
      dort.getByRole('button', { name: /^Ich übernehme das.*wird vermisst/ }),
    ).toHaveCount(1);
    await bild(page, 'uebernommen-390');
    await messeStand(page, HAND, 'übernommen');
    await page.getByRole('button', { name: /^Abgeben/ }).click();
    await expect(dort.getByText(/^bei .+ seit \d{4}/)).toHaveCount(0);
  } finally {
    await anderes.close();
  }
  expect(einzeln).toEqual([]);
});

for (const [spaet, da] of [
  ['reminders', 'Trupp im Keller meldet sich nicht'],
  ['etb*', 'Trupp im Keller meldet sich nicht'],
  ['reports*', 'R-002 wird vermisst'],
  ['persons', 'Trupp im Keller meldet sich nicht'],
  ['sectors', 'R-002 wird vermisst'],
])
  test(`kommt eine Quelle spät, steht der Alarm schon da und bleibt an seiner Stelle: ${spaet}`, async ({
    page,
  }) => {
    let release = () => {};
    const warten = new Promise<void>((r) => (release = r));
    await page.route(`**/api/incidents/${voll}/${spaet}`, async (route) => {
      await warten;
      await route.continue();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(seite());
    const alarm = zeile(page, da);
    await expect(alarm).toBeVisible();
    // Was sonst noch kommt, soll da sein: Gemessen wird nur, was die späte Quelle verschiebt.
    // oxlint-disable-next-line lfh/e2e-wartezeit -- geprüft wird, dass der Alarm stehen bleibt
    await page.waitForTimeout(1000);
    await expect(inhalt(page)).toHaveAttribute('aria-busy', 'true');
    await expect(inhalt(page).getByRole('heading', { level: 2 })).toHaveText([/^Offen/]);
    await expect(inhalt(page).getByText('Abschnitt Süd')).toHaveCount(0);
    const readOben = () => alarm.evaluate((e) => e.getBoundingClientRect().top);
    const vorher = await readOben();
    release();
    await steht(page);
    await expect(inhalt(page).getByRole('heading', { name: /^Nächste Termine/ })).toBeVisible();
    expect(await readOben()).toBe(vorher);
  });

test('Überblick und der Tipp auf eine vermisste Person stehen nicht im Protokoll der Zugriffe', async ({
  page,
  browser,
}) => {
  const leitung = await browser.newPage();
  await anmeldenAlsAdmin(leitung, { startseite: false });
  const api = `/api/incidents/${voll}/persons`;
  const personen = (await (await leitung.request.get(api)).json()) as { id: number }[];
  expect(personen.length).toBeGreaterThan(0);
  const count = async () => {
    let summe = 0;
    for (const { id } of personen) {
      const r = await leitung.request.get(`${api}/${id}/audit`);
      expect(r.ok()).toBe(true);
      summe += ((await r.json()) as unknown[]).length;
    }
    return summe;
  };
  const vorher = await count();
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  await zeile(page, 'wird vermisst')
    .first()
    .getByRole('button', { name: /wird vermisst Vermisst$/ })
    .click();
  await expect(page).toHaveURL(/blick=\d+$/);
  await expect(page.getByRole('button', { name: 'Akte öffnen' })).toBeVisible();
  expect(await count()).toBe(vorher);
  await leitung.close();
});

test('die Sofortmeldung steht oben, gleich welche Antwort zuerst kommt', async ({ page }) => {
  await page.route(`**/api/incidents/${voll}/reports*`, async (route) => {
    await new Promise((r) => setTimeout(r, 300));
    await route.continue();
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  await expect(inhalt(page).getByRole('listitem').first()).toContainText('Sofort');
});

test('eine Sofortmeldung wird bestätigt, ohne die Seite zu verlassen', async ({ page }) => {
  const text = `Brücke gesperrt ${Date.now()}`;
  const api = `/api/incidents/${voll}`;
  await sende(page, `${api}/reports`, {
    absender: 'Florian Nord 2',
    meldeweg: 'funk',
    ereigniszeit: wireVor(1),
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
    bestaetigung_pflicht: true,
    inhalt: text,
  });
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  await zeile(page, text)
    .getByRole('button', { name: /^Empfang bestätigen/ })
    .click();
  const ja = zeile(page, text)
    .getByRole('button', { name: /bestätigen/ })
    .last();
  await bild(page, 'bestaetigen-390');
  await expect(async () => {
    await ja.click({ timeout: 1000 });
    await expect(
      zeile(page, text).getByRole('button', { name: /^Empfang bestätigen/ }),
    ).toHaveCount(0, {
      timeout: 1500,
    });
  }).toPass();
  await expect(zeile(page, text).getByRole('button', { name: /^Ich übernehme das/ })).toBeVisible();
  await expect(page).toHaveURL(/\/ueberblick$/);
});

test('„Meine Stelle“ steht nach dem Neuladen noch da', async ({ page }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  await page.getByText('Meine Stelle', { exact: true }).click();
  await expect(page).toHaveURL(/vorgaenge=meine/);
  await page.reload();
  await steht(page);
  await expect(page.getByRole('radio', { name: 'Meine Stelle' })).toBeChecked();
});

test('ohne Netz passt alles ins Bild', async ({ page, context }) => {
  await ladeInUmstaenden(page, seite(), HAND);
  await steht(page);
  await context.setOffline(true);
  await expect(inhalt(page).getByText(/^Stand .*ohne Netz/)).toBeVisible();
  await bild(page, 'ohne-netz-390');
  await messeStand(page, HAND, 'ohne Netz');
  await context.setOffline(false);
});

import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  expectGanzImBild,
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

// Die Seite der Meldungen, während etwas eintrifft, und das Erfassen in ihrem Platz: was nur der echte
// Browser zeigt, also Finger, Zeiger, Rollstand und Maße. Die Regeln prüft Vitest
// (`src/lebenslinie/meldungen/{Halten,Erfassen,Kuerzel}.test.tsx`).

/** `BILDER=<Ordner>` legt von jedem Zustand ein Bild ab. */
const BILDER = process.env.BILDER;

let konto: { id: number; benutzername: string; passwort: string };
let anlegen: (bezeichnung: string) => Promise<string>;
let admin: Page;

const vorMinuten = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const melde = async (id: string, vor: number, absender: string, mehr: object = {}) => {
  const r = await admin.request.post(`/api/incidents/${id}/reports`, {
    data: {
      absender,
      inhalt: `${absender} meldet: Lage unverändert, alle wohlauf.`,
      meldeweg: 'funk',
      ereigniszeit: vorMinuten(vor),
      ...mehr,
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { id: number }).id;
};

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const r = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(r.ok(), await r.text()).toBe(true);
  anlegen = async (bezeichnung) => {
    const neu = await admin.request.post('/api/incidents', {
      data: { bezeichnung, einsatzart: 'uebung' },
    });
    const { id } = (await neu.json()) as { id: number };
    await mitgliedEintragen(admin, String(id), konto.id, 'fuehrungspersonal');
    return String(id);
  };
  await benachrichtigungenQuittieren(konto);
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});
test.afterAll(() => admin.close());

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const seite = (id: string, ziel = 'meldungen') => `/einsaetze/${id}/${ziel}`;
const zeilen = (page: Page) => page.locator('.ll-zeilen-zeile');
const neues = (page: Page) => page.locator('.ll-listenseite-neues button, .ll-ort-hinweis button');
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const obenVon = async (ziel: Locator) => (await ziel.boundingBox())!.y;
/** Was an dieser Stelle des Schirms liegt, als `id` der Zeile. */
const zeileAn = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) => document.elementFromPoint(px, py)?.closest('li')?.querySelector('button')?.id,
    [x, y],
  );
/** Hält jeden Abruf der offenen Meldungen auf, bis `los` ihn weiterlässt. */
const halteAbrufAuf = async (page: Page) => {
  let los = () => {};
  const frei = new Promise<void>((r) => (los = r));
  let da = () => {};
  const angefragt = new Promise<void>((r) => (da = r));
  await page.route(/\/reports\?phase=offen/, async (route) => {
    da();
    await frei;
    await route.continue();
  });
  return { los, angefragt };
};

test.describe('mit dem Finger', () => {
  test.use({ hasTouch: true });

  test('ein Druck während des Eintreffens öffnet die Zeile, die da stand', async ({ page }) => {
    const id = await anlegen('Übung Druck');
    for (const [i, name] of ['Trupp A', 'Trupp B', 'Trupp C'].entries())
      await melde(id, 40 - i, name);
    await ladeInUmstaenden(page, seite(id), { hand: 'hand', licht: 'tag', breite: 390 });
    const ziel = page.getByRole('button', { name: /Trupp B/ });
    await expect(ziel).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const { los, angefragt } = await halteAbrufAuf(page);
    // Eine ältere dringende käme über Trupp B, die mit offener Bestätigung ganz nach oben.
    await melde(id, 60, 'Trupp Dringend', { prioritaet: 'dringend' });
    await melde(id, 1, 'Trupp Sofort', { meldungsart: 'sofortmeldung', prioritaet: 'sofort' });
    await angefragt;
    const kasten = (await ziel.boundingBox())!;
    const [x, y] = [kasten.x + kasten.width / 2, kasten.y + kasten.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    los();
    await expect(page.getByRole('heading', { name: 'Zuerst 1' })).toBeAttached();
    expect(await zeileAn(page, x, y)).toBe(await ziel.getAttribute('id'));
    await expect(page.getByRole('button', { name: /Trupp Dringend/ })).toHaveCount(0);
    await bild(page, 'finger-390x844');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('complementary', { name: 'Trupp B' })).toBeVisible();
    await page.getByRole('button', { name: 'zurück' }).click();
    await expect(page.getByRole('button', { name: /Trupp Dringend/ })).toBeVisible();
  });
});

test('unter dem Zeiger bleibt die Liste stehen, und Neues steht am unteren Rand', async ({
  page,
}) => {
  const id = await anlegen('Übung Zeiger');
  await melde(id, 40, 'Trupp A');
  const b = await melde(id, 39, 'Trupp B');
  await ladeInUmstaenden(page, seite(id), { hand: 'maus', licht: 'tag', breite: 1440 });
  const ziel = page.getByRole('button', { name: /Trupp B/ });
  await ziel.hover();
  const vorher = await obenVon(ziel);
  for (const n of [1, 2, 3]) await melde(id, 60 + n, `Trupp Neu ${n}`, { prioritaet: 'dringend' });
  await expect(neues(page)).toHaveText('3 neue Meldungen');
  await expect(page.getByRole('heading', { name: 'Neu 5' })).toBeVisible();
  await expect(zeilen(page)).toHaveCount(2);
  await bild(page, 'neue-1440x900');
  await melde(id, 1, 'Trupp Sofort', { meldungsart: 'sofortmeldung', prioritaet: 'sofort' });
  await expect(zeilen(page)).toHaveCount(3);
  expect(Math.abs((await obenVon(ziel)) - vorher), 'Trupp B').toBeLessThanOrEqual(1);
  // Jemand anders erledigt sie: Sie bleibt unter dem Zeiger und sagt es.
  const r = await admin.request.post(`/api/incidents/${id}/reports/${b}/status`, {
    data: { status: 'erledigt' },
  });
  expect(r.ok()).toBe(true);
  await expect(ziel).toContainText('erledigt');
  expect(Math.abs((await obenVon(ziel)) - vorher), 'Trupp B').toBeLessThanOrEqual(1);
  await page.mouse.move(5, 5);
  await expect(zeilen(page)).toHaveCount(5);
  await expect(ziel).toHaveCount(0);
});

for (const [hand, breite, hoehe, licht] of [
  ['hand', 390, 844, 'tag'],
  ['hand', 390, 844, 'daemmerung'],
  ['hand', 390, 800, 'tag'],
  ['handschuh', 390, 844, 'tag'],
  ['handschuh', 844, 390, 'tag'],
] as const)
  test(`Neues außerhalb des Bilds: ${breite}×${hoehe}, ${hand}, ${licht}`, async ({ page }) => {
    const id = await anlegen('Übung Rollen');
    for (let n = 1; n <= 16; n++) await melde(id, 200 - n, `Trupp ${n}`);
    const umstaende = { hand, licht, breite } as Umstaende;
    await ladeInUmstaenden(page, seite(id), umstaende);
    if (hoehe === 800) await page.setViewportSize({ width: 360, height: 800 });
    await expect(zeilen(page)).toHaveCount(16);
    for (const n of [1, 2, 3]) await melde(id, 3 - n, `Trupp Neu ${n}`);
    await expect(neues(page)).toHaveText('3 neue Meldungen');
    await expectGanzImBild(neues(page));
    await bild(page, `neue-${hoehe === 800 ? 360 : breite}x${hoehe}-${hand}-${licht}`);
    // Quer ist die Höhe knapp: Dort steht sie neben dem Titel und deckt nichts zu.
    if (hoehe === 390) {
      await expect(page.locator('.ll-ort').getByRole('button')).toContainText([
        'Meldungen',
        '3 neue Meldungen',
      ]);
      const suche = page.getByRole('textbox', { name: 'Suche' });
      // Zwischen beiden steht die Suche, noch breit genug für ein Wort.
      const [feld, taste] = [(await suche.boundingBox())!, (await neues(page).boundingBox())!];
      expect(feld.x + feld.width).toBeLessThanOrEqual(taste.x);
      expect(feld.width).toBeGreaterThanOrEqual(120);
      // Auch gerollt bleibt sie da.
      await page.mouse.wheel(0, 400);
      await expect(zeilen(page).first()).not.toBeInViewport();
      await expect(neues(page)).toBeInViewport({ ratio: 0.99 });
      await page.mouse.wheel(0, -400);
    }
    if (hoehe !== 800)
      await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
    // Gleich nach dem Erscheinen gilt ein Druck noch der Zeile, die dort stand.
    // oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
    await page.waitForTimeout(600);
    await neues(page).click();
    const erste = page.getByRole('button', { name: /Trupp Neu 1/ });
    await expect(erste).toBeInViewport();
    await expect(erste).toBeFocused();
  });

const formular = (page: Page) =>
  page.getByRole('complementary', { name: /^(Meldung|Lagemeldung) erfassen$/ });
const wortlaut = (page: Page) => formular(page).getByRole('textbox', { name: 'Inhalt / Wortlaut' });

for (const [hand, breite, licht] of [
  ['hand', 390, 'tag'],
  ['hand', 390, 'daemmerung'],
  ['handschuh', 390, 'tag'],
  ['handschuh', 844, 'tag'],
  ['maus', 1440, 'tag'],
] as const)
  test(`erfassen: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const id = await anlegen('Übung Erfassen');
    await melde(id, 40, 'Trupp A');
    const umstaende = { hand, licht, breite } as const;
    const name = `${breite}-${hand}-${licht}`;
    for (const [ziel, art] of [
      ['lagemeldungen', 'Lagemeldung erfassen'],
      ['meldungen', 'Meldung erfassen'],
    ] as const) {
      await ladeInUmstaenden(page, seite(id, ziel), umstaende);
      const taste = page.getByRole('button', { name: art, exact: true });
      await expect(taste).toHaveCount(1);
      await expectGanzImBild(taste);
      if (breite !== 1440) {
        await expect(page.locator('.ll-rahmen-haupt').getByRole('button')).toHaveText([art]);
        await expect(page.getByText('Als Nächstes')).toHaveCount(0);
      }
      await bild(page, `haupttaste-${ziel}-${name}`);
      await messeSeite(page, umstaende, art);
      await taste.click();
      await expect(formular(page)).toBeVisible();
      await expect(taste).toHaveCount(0);
      await expect(wortlaut(page)).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await bild(page, `formular-leer-${ziel}-${name}`);
    }
    await wortlaut(page).fill('Deich hält, Pumpe läuft.');
    await formular(page).getByRole('combobox', { name: 'Absender' }).fill('Florian Nord 11-1');
    await bild(page, `formular-voll-${name}`);
    const rechts = await formular(page)
      .locator('button, input, textarea')
      .evaluateAll((alle) => Math.max(...alle.map((e) => e.scrollWidth - e.clientWidth)));
    expect(rechts, 'Felder und Tasten ohne Überstand').toBeLessThanOrEqual(1);
    if (breite === 390) {
      await page.setViewportSize({ width: 390, height: 500 });
      await wortlaut(page).focus();
      await expect(wortlaut(page)).toBeInViewport();
      await bild(page, `formular-tastatur-${name}`);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    // Zu und wieder auf: Getipptes steht noch da.
    await formular(page)
      .getByRole('button', { name: breite === 1440 ? 'Schließen' : 'zurück' })
      .click();
    await expect(formular(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Meldung erfassen', exact: true }).click();
    await expect(wortlaut(page)).toHaveValue('Deich hält, Pumpe läuft.');
    await formular(page).getByRole('button', { name: 'Erfassen', exact: true }).click();
    const quittung = page.locator('.ll-rahmen-quittung').getByText(/^Nr\. \d+ erfasst$/);
    await expect(quittung).toBeVisible();
    // Die nächste beginnt beim Wortlaut.
    await expect(wortlaut(page)).toBeInViewport({ ratio: 1 });
    if (breite !== 1440) {
      const speichern = formular(page).getByRole('button', { name: 'Erfassen', exact: true });
      // Quer klebt der Fuß nicht: Die Quittung kürzt die Akte, und die Taste rollt darunter mit.
      await speichern.scrollIntoViewIfNeeded();
      const { y, height } = (await speichern.boundingBox())!;
      expect(await obenVon(page.locator('.ll-rahmen-quittung'))).toBeGreaterThanOrEqual(y + height);
    }
    await expect(wortlaut(page)).toHaveValue('');
    await bild(page, `formular-erfasst-${name}`);
    await formular(page)
      .getByRole('button', { name: breite === 1440 ? 'Schließen' : 'zurück' })
      .click();
    await expect(page.getByRole('button', { name: /Florian Nord 11-1/ })).toBeVisible();
    await expect(neues(page)).toHaveCount(0);
  });

/** Der klebende Fuß des Formulars im rollenden Inhalt: sein Anteil daran und was unter ihm steht. */
const lesFuss = (page: Page) =>
  formular(page)
    .locator('[data-lfh="erfassung-fuss-seite"]')
    .evaluate((fuss) => {
      const inhalt = fuss.closest('.ll-akte-inhalt')!;
      const [f, i] = [fuss.getBoundingClientRect(), inhalt.getBoundingClientRect()];
      const gezeigt = Math.max(0, Math.min(f.bottom, i.bottom) - Math.max(f.top, i.top));
      const isGerollt = inhalt.scrollTop + inhalt.clientHeight >= inhalt.scrollHeight - 1;
      return {
        anteil: gezeigt / i.height,
        // Ganz unten steht unter ihm nur der Rand der Akte.
        darunter: gezeigt > 0 && !isGerollt ? i.bottom - f.bottom : 0,
      };
    });
/** Welche Felder und Tasten beim Durchgehen mit Tab nicht ganz im Bild standen. */
const findVerdeckte = (page: Page) =>
  formular(page).evaluate((akte) => {
    const fuss = akte.querySelector<HTMLElement>('[data-lfh="erfassung-fuss-seite"]')!;
    const inhalt = akte.querySelector<HTMLElement>('.ll-akte-inhalt')!;
    inhalt.scrollTop = 0;
    const verdeckt: string[] = [];
    for (const e of inhalt.querySelectorAll<HTMLElement>(
      'input, textarea, button, [tabindex="0"]',
    )) {
      if (e.offsetParent === null || fuss.contains(e)) continue;
      e.focus();
      if (document.activeElement !== e) continue;
      const unten = Math.min(
        inhalt.getBoundingClientRect().bottom,
        getComputedStyle(fuss).position === 'sticky' ? fuss.getBoundingClientRect().top : Infinity,
      );
      const kasten = e.getBoundingClientRect();
      // Zu einem mehrzeiligen Feld rollt der Browser nur, bis die Schreibmarke im Bild steht.
      const ende = e.tagName === 'TEXTAREA' ? kasten.top + 48 : kasten.bottom;
      if (ende > unten + 1) verdeckt.push(e.getAttribute('aria-label') ?? e.outerHTML);
    }
    return verdeckt;
  });

for (const [hand, breite, hoehe] of [
  ['handschuh', 844, 390],
  ['hand', 844, 390],
  ['handschuh', 390, 500],
  ['hand', 390, 500],
  ['handschuh', 390, 844],
  ['maus', 1440, 900],
] as const)
  test(`der Fuß lässt dem Formular Platz: ${breite}×${hoehe}, ${hand}`, async ({ page }) => {
    const id = await anlegen('Übung Fuß');
    const umstaende = { hand, licht: 'tag', breite } as const;
    await ladeInUmstaenden(page, seite(id, 'meldungen?erfassen=meldung'), umstaende);
    await page.setViewportSize({ width: breite, height: hoehe });
    await formular(page)
      .getByRole('button', { name: /Weitere Angaben/ })
      .click();
    // Beim Aufklappen ist die Fläche zuerst 0 px hoch: Ihre Felder zählen dann schon, stehen aber
    // abgeschnitten hinter dem Fuß, und zu rollen gibt es noch nichts.
    await expect(
      formular(page).locator('.ant-collapse-panel-active:not(.ant-motion-collapse)'),
    ).toBeVisible();
    expect(await findVerdeckte(page), 'nicht ganz im Bild').toEqual([]);
    await wortlaut(page).focus();
    await bild(page, `formular-fuss-${breite}x${hoehe}-${hand}`);
    const { anteil, darunter } = await lesFuss(page);
    expect(anteil, 'Anteil des Fußes am Formular').toBeLessThanOrEqual(0.4);
    expect(darunter, 'Lücke unter dem Fuß, in der Felder durchscheinen').toBeLessThanOrEqual(1);
    await formular(page).getByRole('button', { name: 'Erfassen', exact: true }).click();
    await expect(formular(page).locator('.ant-form-item-explain-error').first()).toBeVisible();
  });

test('über der Bildschirmtastatur steht der Fuß gleich über ihr, nicht mitten im Formular', async ({
  page,
}) => {
  const id = await anlegen('Übung Tastatur');
  // Chromium zeigt hier keine: Sie verkleinert nur den sichtbaren Ausschnitt.
  await page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: vv });
  });
  const umstaende = { hand: 'hand', licht: 'tag', breite: 390 } as const;
  await ladeInUmstaenden(page, seite(id, 'meldungen?erfassen=meldung'), umstaende);
  await wortlaut(page).focus();
  await page.evaluate(() => {
    const vv = window.visualViewport as unknown as { height: number } & EventTarget;
    vv.height = innerHeight - 336;
    vv.dispatchEvent(new Event('resize'));
  });
  const fuss = formular(page).locator('[data-lfh="erfassung-fuss-seite"]');
  await expect
    .poll(async () => {
      const { y, height } = (await fuss.boundingBox())!;
      return Math.round(844 - 336 - (y + height));
    })
    .toBe(0);
  await expect(wortlaut(page)).toBeInViewport({ ratio: 1 });
});

test('?neu=1 öffnet das Formular; zurück führt zur Liste', async ({ page }) => {
  const id = await anlegen('Übung Link');
  await melde(id, 40, 'Trupp A');
  await ladeInUmstaenden(page, seite(id, 'meldungen?neu=1'), {
    hand: 'hand',
    licht: 'tag',
    breite: 390,
  });
  await expect(formular(page)).toBeVisible();
  await expect(page).toHaveURL(/\/meldungen\?erfassen=meldung$/);
  await formular(page).getByRole('button', { name: 'zurück' }).click();
  await expect(page).toHaveURL(/\/meldungen$/);
  await expect(zeilen(page)).toHaveCount(1);
});

test('schon die erste Eingabe steht da, ob Text oder Häkchen', async ({ page }) => {
  const id = await anlegen('Übung erste Eingabe');
  const umstaende = { hand: 'maus', licht: 'tag', breite: 1440 } as const;
  await ladeInUmstaenden(page, seite(id, 'meldungen?erfassen=meldung'), umstaende);
  await wortlaut(page).pressSequentially('Deich hält');
  await expect(wortlaut(page)).toHaveValue('Deich hält');
  await ladeInUmstaenden(page, seite(id, 'meldungen?erfassen=meldung'), umstaende);
  const behalten = formular(page).getByRole('checkbox', { name: 'Werte behalten' });
  await behalten.click();
  await expect(behalten).toBeChecked();
});

test('ohne Netz erfasst steht es über der Liste, bis es gesendet ist', async ({ page }) => {
  const id = await anlegen('Übung ohne Netz');
  await melde(id, 40, 'Trupp A');
  const umstaende = { hand: 'hand', licht: 'tag', breite: 390 } as const;
  await ladeInUmstaenden(page, seite(id), umstaende);
  await page.getByRole('button', { name: 'Meldung erfassen', exact: true }).click();
  await wortlaut(page).fill('Deich hält, Pumpe läuft.');
  await formular(page).getByRole('combobox', { name: 'Absender' }).fill('Florian Nord 11-1');
  await page.context().setOffline(true);
  await formular(page).getByRole('button', { name: 'Erfassen', exact: true }).click();
  await expect(wortlaut(page)).toHaveValue('');
  await formular(page).getByRole('button', { name: 'zurück' }).click();
  await expect(page.getByRole('heading', { name: 'Nicht gesendet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Neu 1' })).toBeVisible();
  await bild(page, 'nicht-gesendet-390x844');
  await page.context().setOffline(false);
  await expect(page.getByRole('heading', { name: 'Neu 2' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Nicht gesendet' })).toHaveCount(0);
});

test('geht etwas nicht Gesendetes hinaus, rutscht der Liste nichts unter dem Zeiger weg', async ({
  page,
}) => {
  const id = await anlegen('Übung Nachreichen');
  for (const [i, name] of ['A', 'B', 'C', 'D', 'E', 'F'].entries())
    await melde(id, 40 - i, `Trupp ${name}`);
  // Die zweite bleibt liegen: Sonst ginge zugleich die Zeile des Rahmens weg.
  let haelt = /Erste|Zweite/;
  await page.route(`**/api/incidents/${id}/reports`, (route) =>
    haelt.test(route.request().postData() ?? '') ? route.abort() : route.fallback(),
  );
  await ladeInUmstaenden(page, seite(id, 'meldungen?erfassen=meldung'), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  const nichtGesendet = page
    .getByRole('region', { name: 'Nicht gesendet' })
    .locator('.ll-ausstehend > li');
  for (const [i, inhalt] of ['Erste Meldung', 'Zweite Meldung'].entries()) {
    await wortlaut(page).fill(inhalt);
    await formular(page).getByRole('combobox', { name: 'Absender' }).fill('Florian Nord 11-1');
    await formular(page).getByRole('button', { name: 'Erfassen', exact: true }).click();
    await expect(nichtGesendet).toHaveCount(i + 1);
  }
  const ziel = page.getByRole('button', { name: /Trupp C/ });
  await ziel.hover();
  const vorher = await obenVon(ziel);
  haelt = /Zweite/;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(nichtGesendet).toHaveCount(1);
  expect(Math.abs((await obenVon(ziel)) - vorher), 'Trupp C').toBeLessThanOrEqual(1);
});

test('unter „erledigt“ bleibt beim Nachladen stehen, was im Bild war', async ({ page }) => {
  const id = await anlegen('Übung Nachladen');
  for (let n = 1; n <= 104; n++) {
    const m = await melde(id, 200 - n, `Trupp ${n}`);
    await admin.request.post(`/api/incidents/${id}/reports/${m}/status`, {
      data: { status: 'erledigt' },
    });
  }
  await ladeInUmstaenden(page, seite(id, 'meldungen?frage=erledigt'), {
    hand: 'hand',
    licht: 'tag',
    breite: 390,
  });
  await expect(zeilen(page)).toHaveCount(100);
  const taste = page.getByRole('button', { name: 'Ältere laden' });
  await taste.scrollIntoViewIfNeeded();
  await bild(page, 'erledigt-aeltere-390x844');
  const letzte = zeilen(page).nth(99);
  const vorher = await obenVon(letzte);
  await taste.click();
  await expect(zeilen(page)).toHaveCount(104);
  expect(Math.abs((await obenVon(letzte)) - vorher)).toBeLessThanOrEqual(1);
  await expect(taste).toHaveCount(0);
  await bild(page, 'erledigt-nachgeladen-390x844');
});

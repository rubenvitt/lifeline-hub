import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { erteile, sende, wireVor } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  drueckeBis,
  ladeInUmstaenden,
  messeStand,
  stelleAlarme,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Was alle Listenseiten des neuen Rahmens teilen (`bausteine/Fragenleiste`, `bausteine/Zeilen`,
// `liste/`). Was eine Seite zeigt, prüfen `lebenslinie-auftraege*` und `lebenslinie-meldungen*`.

/** `BILDER=<Ordner>` legt von jedem Stand ein Bild ab. */
const BILDER = process.env.BILDER;

let konto: { benutzername: string; passwort: string };
let einsatzId: string;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  await sende(page, `/api/users/${neu.id}`, { neue_oberflaeche: true }, 'PATCH');
  const { id } = await sende(page, '/api/incidents', {
    bezeichnung: 'Übung Liste',
    einsatzart: 'uebung',
  });
  einsatzId = String(id);
  await mitgliedEintragen(page, einsatzId, neu.id, 'fuehrungspersonal');
  const melde = (vor: number, absender: string, inhalt: string, mehr?: object) =>
    sende(page, `/api/incidents/${einsatzId}/reports`, {
      absender,
      inhalt,
      meldeweg: 'funk',
      ereigniszeit: wireVor(vor),
      ...mehr,
    });
  const lage = { meldungsart: 'lagemeldung' };
  await melde(50, 'Abschnitt Nord', 'Deich hält, Wasser steht 40 cm unter der Krone.', lage);
  await melde(30, 'Abschnitt Süd', 'Unterführung ist gesperrt.', lage);
  await melde(20, 'Trupp West', 'Aggregat läuft wieder.');
  await melde(2, 'Trupp Süd', 'Person im Wasser an der Nordmole.', {
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
    // Länger als der Lauf: Danach käme ein Alarm ins Bild.
    bestaetigung_frist_min: 240,
  });
  await erteile(page, einsatzId, 3, 'Kaimauer räumen, alle Kräfte zurück bis zur Bahnlinie.', {
    an: ['Abschnitt Hafen'],
    prioritaet: 'sofort',
  });
  for (const n of [1, 2, 3])
    await erteile(page, einsatzId, 50 + n, `Sandsäcke füllen, Platz ${n}.`, {
      an: ['Bauhof'],
      quittiert: 1,
    });
  await benachrichtigungenQuittieren(neu);
  konto = neu;
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const pfad = (ziel: string) => `/einsaetze/${einsatzId}/${ziel}`;
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const ersteSache = (page: Page) => page.locator('.ll-zeilen-liste > li').first();
const kasten = async (ziel: Locator) => {
  const { x, y, width, height } = (await ziel.boundingBox())!;
  return { links: x, oben: y, rechts: x + width, unten: y + height };
};
for (const [breite, hand] of [
  [390, 'handschuh'],
  [360, 'hand'],
] as const)
  test(`ohne Netz sagt „Zurücknehmen“ unten den Grund vor dem Druck: ${breite}, ${hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, pfad('auftraege'), { hand, licht: 'tag', breite });
    await page
      .getByRole('button', { name: /^Quittung eintragen an Auftrag/ })
      .first()
      .click();
    const quittung = page.locator('.ll-quittung');
    const zurueck = quittung.getByRole('button', { name: 'Zurücknehmen' });
    await expect(zurueck).toBeEnabled();
    await page.context().setOffline(true);
    await expect(zurueck).toHaveAccessibleDescription('ohne Netz');
    await expect(quittung.getByText('ohne Netz')).toBeInViewport({ ratio: 1 });
    await expect(zurueck).toBeInViewport({ ratio: 1 });
    await bild(page, `quittung-ohne-netz-${breite}-${hand}`);
    await page.context().setOffline(false);
    await expect(zurueck).not.toHaveAccessibleDescription('ohne Netz');
    await drueckeBis(zurueck, () =>
      expect(quittung).toContainText('Zurückgenommen', { timeout: 1000 }),
    );
  });

/** Zwei Bilder weiter: Was der Rahmen an Höhe verliert, misst er im nächsten. */
const liesRuhe = (page: Page) =>
  page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
const obenVon = async (ziel: Locator) => Math.round((await kasten(ziel)).oben);

test.describe('verschwindet oben im Rahmen eine Zeile, bleibt stehen, was unter dem Zeiger liegt', () => {
  const ziel = (page: Page) => page.getByRole('button', { name: /Trupp West/ });
  test.beforeEach(async ({ page }) => {
    await ladeInUmstaenden(page, pfad('meldungen?erfassen=meldung'), {
      hand: 'maus',
      licht: 'tag',
      breite: 1440,
    });
    await expect(ziel(page)).toBeVisible();
  });
  const KURZ = { timeout: 200 };
  /** Wartet, während jemand weiter zielt: Eine Maus, die 10 s ruht, hält nichts mehr fest. */
  const warteZielend = async (page: Page, bis: () => Promise<unknown>) => {
    const { links, oben } = await kasten(ziel(page));
    let schritt = 0;
    await expect(async () => {
      await page.mouse.move(links + 20 + (schritt++ % 2), oben + 10);
      await bis();
    }).toPass();
  };
  const bleibtStehen = async (page: Page, tu: () => Promise<unknown>) => {
    await ziel(page).hover();
    const vorher = await obenVon(ziel(page));
    await tu();
    await liesRuhe(page);
    expect(Math.abs((await obenVon(ziel(page))) - vorher)).toBeLessThanOrEqual(1);
  };

  test('„Offline“', async ({ page }) => {
    await page.context().setOffline(true);
    await expect(page.getByText(/^Offline/)).toBeVisible();
    await bleibtStehen(page, async () => {
      await page.context().setOffline(false);
      // Danach steht dort noch kurz „Live-Verbindung wird aufgebaut …“.
      await warteZielend(page, () =>
        expect(page.getByText(/^(Offline|Live-Verbindung)/)).toHaveCount(0, KURZ),
      );
    });
  });

  test('„1 nicht gesendet“', async ({ page }) => {
    const formular = page.getByRole('complementary', { name: 'Meldung erfassen' });
    let haelt = true;
    await page.route(`**/api/incidents/${einsatzId}/reports`, (route) =>
      haelt && route.request().method() === 'POST' ? route.abort() : route.fallback(),
    );
    await formular.getByRole('textbox', { name: 'Inhalt / Wortlaut' }).fill('Pumpe steht.');
    await formular.getByRole('combobox', { name: 'Absender' }).fill('Trupp Nord');
    await formular.getByRole('button', { name: 'Erfassen', exact: true }).click();
    const wartet = page.getByRole('region', { name: 'Nicht gesendet' });
    await expect(wartet).toBeVisible();
    await expect(page.getByRole('button', { name: '1 nicht gesendet' }).first()).toBeVisible();
    await bleibtStehen(page, async () => {
      haelt = false;
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await warteZielend(page, async () => {
        await expect(wartet).toHaveCount(0, KURZ);
        await expect(page.getByRole('button', { name: '1 nicht gesendet' })).toHaveCount(0, KURZ);
      });
    });
  });
});

for (const [ziel, modul] of [
  ['auftraege', 'AuftraegeSeite'],
  ['meldungen', 'MeldungenSeite'],
])
  test(`Alarme bleiben, wie sie sind, wenn die Seite dahinter fertig lädt: ${ziel}`, async ({
    page,
  }) => {
    await stelleAlarme(page, einsatzId, () => [1, 2, 3]);
    let gibFrei = () => {};
    const promise = new Promise<void>((resolve) => (gibFrei = resolve));
    await page.route(new RegExp(`/${modul}\\b`), async (route) => {
      await promise;
      await route.continue();
    });
    await ladeInUmstaenden(page, pfad(ziel), { hand: 'handschuh', licht: 'tag', breite: 820 });
    // Niedrig, damit die Alarme rollen.
    await page.setViewportSize({ width: 820, height: 720 });
    await page
      .locator('[data-lfh="ll-rahmen-kopf"]')
      .getByRole('button', { name: /^Alarme/ })
      .click();
    const platz = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
    const inhalt = platz.locator('.ll-akte-inhalt');
    const taste = platz.getByRole('listitem').nth(2).getByRole('button', { name: 'Gesehen' });
    await taste.scrollIntoViewIfNeeded();
    await taste.focus();
    const rolle = await inhalt.evaluate((e) => e.scrollTop);
    expect(rolle, 'gerollt').toBeGreaterThan(100);
    const vorher = await kasten(taste);
    const knoten = await taste.elementHandle();
    await expect(page.locator('.ll-listenseite[aria-busy="true"]')).toHaveCount(1);
    gibFrei();
    await expect(page.locator('.ll-listenseite[aria-busy="true"]')).toHaveCount(0);
    await expect(ersteSache(page)).toBeAttached();
    await expect(taste).toBeFocused();
    expect(await knoten!.evaluate((e) => e.isConnected), 'nicht neu gebaut').toBe(true);
    expect(await inhalt.evaluate((e) => e.scrollTop)).toBe(rolle);
    expect(await kasten(taste)).toEqual(vorher);
    await bild(page, `alarme-geladen-820-${ziel}`);
  });

for (const ziel of ['auftraege', 'meldungen'])
  for (const { hand, breite, isDaneben } of [
    { hand: 'hand', breite: 820, isDaneben: true },
    { hand: 'handschuh', breite: 820, isDaneben: true },
    { hand: 'handschuh', breite: 844, isDaneben: true },
    { hand: 'hand', breite: 390, isDaneben: false },
    { hand: 'handschuh', breite: 390, isDaneben: false },
  ] as const)
    test(`die Taste steht ${isDaneben ? 'rechts neben' : 'unter'} dem Text: ${ziel}, ${breite}, ${hand}`, async ({
      page,
    }) => {
      await ladeInUmstaenden(page, pfad(ziel), { hand, licht: 'tag', breite });
      const sache = ersteSache(page);
      const taste = sache.locator('.ll-zeilen-neben button');
      await expect(taste).toBeVisible();
      await bild(page, `taste-${ziel}-${breite}-${hand}`);
      const zeile = await kasten(sache.locator('.ll-zeilen-zeile'));
      const { links, oben, unten } = await kasten(taste);
      if (isDaneben) {
        expect(links).toBeGreaterThanOrEqual(zeile.rechts);
        const [mitte, vonZeile] = [(oben + unten) / 2, (zeile.oben + zeile.unten) / 2];
        expect(Math.abs(mitte - vonZeile), 'auf gleicher Höhe').toBeLessThanOrEqual(2);
      } else expect(oben).toBeGreaterThanOrEqual(zeile.unten);
    });

for (const [ziel, breite, hand] of [
  ['auftraege', 1440, 'maus'],
  ['auftraege', 844, 'hand'],
  ['meldungen', 844, 'hand'],
] as const)
  test(`die Sofortmeldung nutzt die Breite, ihr Text bricht nicht vor freiem Platz um: ${ziel}, ${breite}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, pfad(ziel), { hand, licht: 'tag', breite });
    const text = ersteSache(page).locator('.ll-meldung-text');
    await expect(text).toHaveText('Person im Wasser an der Nordmole.');
    await bild(page, `sofortmeldung-${ziel}-${breite}`);
    const zeilen = await text.evaluate((e) => {
      const alles = document.createRange();
      alles.selectNodeContents(e);
      return new Set([...alles.getClientRects()].map((r) => Math.round(r.top))).size;
    });
    expect(zeilen).toBe(1);
  });

const suche = (page: Page) => page.getByRole('textbox', { name: 'Suche' });
const filter = (page: Page) => page.getByRole('button', { name: 'Filter', exact: true });
/** Zwischen dem Kopf der Seite und der Leiste unten: Was davor liegt, verdeckt es. */
const freieFlaeche = async (page: Page) => ({
  oben: (await kasten(page.locator('.ll-ort'))).unten,
  unten: (await kasten(page.locator('.ll-rahmen-unten'))).oben,
});
const LANG =
  'Kellerabgang Mühlbachweg 34: eine schwer verletzte Person geborgen, Transport in die UHS Turnhalle, Zufahrt nur über die Nordseite.';
const expectFrei = async (page: Page, name: string, teil: Locator) => {
  const frei = await freieFlaeche(page);
  const { oben, unten } = await kasten(teil);
  expect(oben, `${name}, oben`).toBeGreaterThanOrEqual(frei.oben);
  expect(unten, `${name}, unten`).toBeLessThanOrEqual(frei.unten);
};

for (const hand of ['handschuh', 'hand'] as const)
  for (const ziel of ['auftraege', 'meldungen', 'lagemeldungen']) {
    const umstaende = { hand, licht: 'tag', breite: 844 } as const satisfies Umstaende;
    test(`quer steht die erste Sache samt Taste ganz im Bild: ${ziel}, ${hand}`, async ({
      page,
    }) => {
      await ladeInUmstaenden(page, pfad(ziel), umstaende);
      const sache = ersteSache(page);
      await expect(sache).toBeVisible();
      await bild(page, `quer-${ziel}-${hand}`);
      await expectFrei(page, 'Sache', sache);
      if (ziel !== 'lagemeldungen')
        await expectFrei(page, 'Taste', sache.locator('.ll-zeilen-neben button'));
      const kopf = await kasten(page.locator('.ll-ort'));
      for (const teil of [suche(page), filter(page)]) {
        const { oben, unten } = await kasten(teil);
        expect(oben, 'im Kopf der Seite').toBeGreaterThanOrEqual(kopf.oben);
        expect(unten, 'im Kopf der Seite').toBeLessThanOrEqual(kopf.unten + 1);
      }
      await messeStand(page, umstaende, 'Liste');
    });

    if (ziel !== 'lagemeldungen')
      test(`quer passt auch eine lange Sache samt Taste ins Bild: ${ziel}, ${hand}`, async ({
        page,
      }) => {
        await page.route(`**/api/incidents/${einsatzId}/reports?*`, async (route) => {
          const antwort = await route.fetch();
          const text = await antwort.text();
          await route.fulfill({
            response: antwort,
            body: text.replace(/Person im Wasser an der Nordmole\./g, LANG),
          });
        });
        await ladeInUmstaenden(page, pfad(ziel), umstaende);
        const sache = ersteSache(page);
        await expect(sache).toContainText(LANG);
        await bild(page, `quer-lang-${ziel}-${hand}`);
        await expectFrei(page, 'Zeile', sache);
        await expectFrei(page, 'Taste', sache.locator('.ll-zeilen-neben button'));
      });

    test(`quer liegt nichts Aufgeklapptes hinter der Leiste unten: ${ziel}, ${hand}`, async ({
      page,
    }) => {
      await ladeInUmstaenden(page, pfad(ziel), umstaende);
      await expect(ersteSache(page)).toBeVisible();
      await filter(page).click();
      const fragen = page.getByRole('group', { name: 'Filter' }).getByRole('button', {
        name: /\d$/,
      });
      await expect(fragen.last()).toBeVisible();
      expect(await fragen.count()).toBeGreaterThan(3);
      await bild(page, `quer-filter-${ziel}-${hand}`);
      for (const frage of await fragen.all())
        await expectFrei(page, (await frage.textContent())!, frage);
      await messeStand(page, umstaende, 'aufgeklappt');
    });
  }

for (const [ziel, taste, inhalt] of [
  ['auftraege', 'Filter', 'läuft 3'],
  ['lagemeldungen', 'Zeit, Ort, Quelle', 'Letzte Stunde'],
])
  test(`quer steht Aufgeklapptes auch nach dem Rollen im Bild: ${taste}`, async ({ page }) => {
    await ladeInUmstaenden(page, pfad(ziel), { hand: 'handschuh', licht: 'tag', breite: 844 });
    await expect(ersteSache(page)).toBeVisible();
    // Ganz hinunter und so weit zurück, dass der Kopf der Seite wieder dasteht.
    await page.mouse.move(400, 250);
    await page.mouse.wheel(0, 600);
    /** Wie viel vom Kopf der Seite unter dem des Rahmens hervorschaut. */
    const getSicht = async () =>
      Math.round(
        (await kasten(page.locator('.ll-ort'))).unten -
          (await kasten(page.locator('.ll-rahmen-oben'))).unten,
      );
    await expect.poll(getSicht).toBe(0);
    await page.mouse.wheel(0, -72);
    await expect.poll(getSicht).toBe(72);
    expect(await obenVon(ersteSache(page)), 'hinausgerollt').toBeLessThan(
      (await freieFlaeche(page)).oben,
    );
    await page.getByRole('button', { name: taste, exact: true }).click();
    const offen = page.getByText(inhalt, { exact: true });
    await expect(offen).toBeInViewport({ ratio: 1 });
    await expectFrei(page, taste, offen);
  });

test('beim Drehen behält die Suche Text, Schreibmarke und Fokus', async ({ page }) => {
  await ladeInUmstaenden(page, pfad('meldungen'), { hand: 'hand', licht: 'tag', breite: 844 });
  await suche(page).fill('Trupp');
  await suche(page).press('ArrowLeft');
  const feld = await suche(page).elementHandle();
  const stelle = () => suche(page).evaluate((e: HTMLInputElement) => e.selectionStart);
  for (const [breite, hoehe, wo] of [
    [390, 844, '.ll-fragen'],
    // Mit offener Bildschirmtastatur bleibt es, wo getippt wird.
    [844, 390, '.ll-fragen'],
  ] as const) {
    await page.setViewportSize({ width: breite, height: hoehe });
    await expect(page.locator(`${wo} input`)).toHaveCount(1);
    await expect(suche(page)).toBeFocused();
    await expect(suche(page)).toHaveValue('Trupp');
    expect(await stelle()).toBe(4);
    expect(await feld!.evaluate((e) => e.isConnected), 'dasselbe Feld').toBe(true);
  }
  await suche(page).blur();
  await expect(page.locator('.ll-ort input')).toHaveValue('Trupp');
  await expect(page.locator('.ll-ort').getByText(/^\d von \d$/)).toBeVisible();
  await bild(page, 'quer-suche');
});

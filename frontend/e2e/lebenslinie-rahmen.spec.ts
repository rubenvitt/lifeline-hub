import { expect, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { measureFestes, sammle, stelleAlarme, stelleKopie } from './lebenslinie-kern';
import { ladeInDichte } from './trefflaeche-kern';

// Der neue Einsatzrahmen (Lebenslinie, ADR-0196) am Schirm: was klebt, was es verdeckt, was die
// Tastatur erreicht. Die Logik seiner Teile prüft Vitest (`src/lebenslinie/rahmen/`).
//
// Mutationsproben, je einmal rot gesehen:
//  • `bottom: 0` an `.etb-erfassung-sticky` (`index.css`) → „eine alte Seite“
//  • `z-index: 2000` an `.ll-rahmen-oben` → „ein altes Fenster“
//  • `.ll-rahmen-oben :focus` aus der Ausnahme in `index.css` → „Tastatur“ (die Seite rollt)
//  • die Regel `.ll-rahmen-unten :focus` in `index.css` → „Tab durch die Bereiche“
//  • `useUnterOrtszeile` in `Blatt.tsx` → „kein Blatt schneidet die Ortszeile an“
//  • ohne `scroll` bzw. ohne `ResizeObserver` in `useLage.ts` → „ein offenes Blatt weicht“
//  • `.ll-kopf-marken` am Handy nebeneinander → „eine Kopie in einer Übung“
//  • `flex-wrap: nowrap` an `.ll-rahmen-einsatz` → „eine Kopie in einer Übung“ (nur das Ende bleibt)
//  • `<Alarmzeile>` außerhalb von `.ll-rahmen-oben` → „die Alarmzeile schiebt“
//  • ohne `useGezeigter` (immer der erste) → „kommt ein zweiter Alarm“
//  • `max-height: 86dvh` an `.ll-blatt` am Handy → „am Handy lässt ein Blatt“
//  • ohne `nach - von` in `nextWeg` (`useWeichen.ts`) → „Die Ortszeile weicht“
//  • `focusin` weg in `useWeichen.ts` → „Die Ortszeile weicht“ (Tastatur)
//  • `.ll-ort[data-klebt] :focus` aus der Ausnahme in `index.css` → ebenda (die Seite rollt)
//  • die Regel für `[data-lfh='seitenkopf']` in `Rahmen.css` → „Am queren Handy klebt der Kopf“
//  • ohne `inhalt` in `useWeichen.ts` → „Hält der Browser das Bild ruhig“
//  • `--ll-ort-weg` weg aus `scroll-padding-block-start` → „Rückwärts mit Tab“

interface Fall {
  name: string;
  width: number;
  height: number;
  dichte: string;
}

const FAELLE: Fall[] = [
  { name: 'Rechner, Maus', width: 1440, height: 900, dichte: 'kompakt' },
  { name: 'Tablet, Handschuh', width: 1280, height: 800, dichte: 'handschuh' },
  { name: 'Handy, Hand', width: 390, height: 844, dichte: 'komfortabel' },
  { name: 'Handy, Handschuh', width: 390, height: 844, dichte: 'handschuh' },
];

/** Niedrige Tablets mit Handschuh: Dort ist das Drittel am knappsten. */
const TABLETS_NIEDRIG: Fall[] = [
  { ...FAELLE[1], height: 720 },
  { ...FAELLE[1], width: 1024, height: 768 },
];

/** Unter 1366 px stehen die Bereiche unten, unter 760 px ist der Kopf flacher. */
const NIEDRIG_MIT_MAUS: Fall = { name: 'Klein, Maus', width: 1280, height: 720, dichte: 'kompakt' };

const HAND: Record<string, string> = { Maus: 'maus', Finger: 'hand', Handschuh: 'handschuh' };

let einsatzId: string;
let konto: { benutzername: string; passwort: string };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: 'Übung Starkregen Landkreis Musterstadt Nord 12', einsatzart: 'uebung' },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  einsatzId = String(((await angelegt.json()) as { id: number }).id);
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  await mitgliedEintragen(page, einsatzId, neu.id, 'fuehrungspersonal');
  const schalter = await page.request.patch(`/api/users/${neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  konto = neu;
  // Gemessen wird der Alltag: ohne den Hinweis „Aufgenommen in …“ und ohne die Frage nach dem
  // Rufnamen. Mit beiden füllen Hinweis und Erfassung den Schirm mit Handschuh allein, im alten
  // Rahmen noch mehr.
  await benachrichtigungenQuittieren(konto);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
  const rufname = await page.request.put('/api/user-settings/etb_standard_rufname', {
    data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
  });
  expect(rufname.ok(), await rufname.text()).toBe(true);
  await page.close();
});

test.beforeEach(({ page }) =>
  anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false }),
);

const kopf = (page: Page) => page.locator('[data-lfh="ll-rahmen-kopf"]');
const bereiche = (page: Page) => page.getByRole('navigation', { name: 'Bereiche' });

async function open(page: Page, modul: string, fall: Fall) {
  await page.setViewportSize({ width: fall.width, height: fall.height });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/${modul}`, fall.dichte);
  await expect(kopf(page).locator('.ll-rahmen-einsatz')).toContainText('Starkregen');
}

const box = async (ziel: Locator) => {
  const b = await ziel.boundingBox();
  if (!b) throw new Error('ohne Kasten');
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/** Trifft ein Finger in der Mitte wirklich dieses Element, oder liegt etwas darüber? */
const isFrei = (ziel: Locator) =>
  ziel.evaluate((e) => {
    const { left, top, width, height } = e.getBoundingClientRect();
    const oben = document.elementFromPoint(left + width / 2, top + height / 2);
    return oben !== null && (e.contains(oben) || oben.contains(e));
  });

/** Zwei offene Sofortmeldungen mit Absender und diesem Wortlaut. */
const langerAlarm = (satz: string) => {
  const entries = [1, 2].map((id) => ({
    notification: {
      id,
      einsatz_id: Number(einsatzId),
      art: 'sofortmeldung',
      stufe: 'alarm',
      bezug_typ: 'meldung',
      bezug_id: 9000 + id,
      erstellt_at: `2026-01-01 08:0${id}:00`,
      titel: 'Sofortmeldung · Rettungshundegruppe',
      detail: satz,
      pfad: `/einsaetze/${einsatzId}/meldungen/${9000 + id}`,
    },
    older_unseen_ids: [],
    takeover_references: [{ reference_type: 'meldung', reference_id: 9000 + id }],
  }));
  return { entries, total: 2, unseen: 2 };
};

const zeichen = (page: Page) => kopf(page).getByRole('button', { name: /^Alarme/ });
const zeile = (page: Page) => page.locator('.ll-alarmzeile');

for (const fall of FAELLE) {
  test.describe(fall.name, () => {
    for (const modul of ['etb', 'auftraege', 'einsatzdaten'])
      test(`nichts rollt quer, Festes nimmt höchstens ein Viertel, der Kopf bleibt eine Zeile: ${modul}`, async ({
        page,
      }) => {
        await open(page, modul, fall);
        const quer = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect.soft(quer, 'rollt quer').toBeLessThanOrEqual(0);
        expect.soft(await measureFestes(page), 'Festes').toBeLessThanOrEqual(fall.height / 4);
        // Jedes Teil des Kopfs liegt ganz im Fenster, keines auf einem anderen.
        const kinder = await kopf(page).evaluate((e) =>
          [...e.children]
            .map((k) => k.getBoundingClientRect())
            .map((r) => [r.left, r.right, r.top]),
        );
        const k = await box(kopf(page));
        kinder.forEach(([links, rechts, oben], i) => {
          expect.soft(rechts, `Teil ${i} ragt hinaus`).toBeLessThanOrEqual(k.rechts + 0.5);
          expect.soft(oben, `Teil ${i} bricht um`).toBeLessThan(k.y + k.height / 2);
          if (i > 0)
            expect
              .soft(links, `Teil ${i} überlappt`)
              .toBeGreaterThanOrEqual(kinder[i - 1][1] - 0.5);
        });
        await expect(kopf(page).getByText('ÜBUNG', { exact: true })).toBeInViewport({ ratio: 1 });
        await expect(kopf(page).getByLabel(/^Uhrzeit/)).toBeInViewport({ ratio: 1 });
      });

    test('eine alte Seite steht zwischen Kopf und Bereichen, nichts liegt darunter', async ({
      page,
    }) => {
      await open(page, 'etb', fall);
      const feld = page.getByPlaceholder('Inhalt …').first();
      await expect(feld).toBeVisible();
      const fuss = await box(page.locator('.etb-erfassung-sticky'));
      const leiste = page.locator('.ll-rahmen-unten');
      const grenze = (await leiste.count()) ? (await box(leiste)).y : fall.height;
      expect(fuss.unten).toBeLessThanOrEqual(grenze + 0.5);
      expect(await isFrei(feld)).toBe(true);

      // Ganz nach oben gerollt steht der Seitenkopf frei unter dem Kopf.
      await page.evaluate(() => window.scrollTo(0, 0));
      // Am Handy ist die Überschrift nur für Vorlesegeräte da; dort stehen die Tasten an ihrer Stelle.
      const istHandy = fall.width < 768 || fall.height < 500;
      const oben = istHandy
        ? page.locator('[data-lfh="seitenkopf-aktionen"]')
        : page.getByRole('heading', { name: 'ETB' }).first();
      expect((await box(oben)).y).toBeGreaterThan((await box(kopf(page))).unten);
      expect(await isFrei(oben)).toBe(true);
    });

    test('ein altes Fenster liegt ganz über Kopf und Bereichen', async ({ page }) => {
      await open(page, 'einsatzabschnitte', fall);
      await page.getByRole('button', { name: 'Abschnitt anlegen' }).first().click();
      const fenster = await dialogSteht(page, 'Abschnitt anlegen');
      const kasten = await box(fenster);
      expect(kasten.x).toBeGreaterThanOrEqual(0);
      expect(kasten.rechts).toBeLessThanOrEqual(fall.width + 0.5);
      // An den Rändern, wo Kopf und Bereiche liegen, trifft der Finger das Fenster oder seinen Grund.
      for (const teil of [kopf(page), page.locator('.ll-rahmen-unten')])
        if (await teil.count()) expect(await isFrei(teil)).toBe(false);
      await page.keyboard.press('Escape');
    });

    test('Bereich, Modulblatt und der Rückweg des Browsers', async ({ page }) => {
      await open(page, 'etb', fall);
      const istHandschuhAmHandy = fall.width < 768 && fall.dichte === 'handschuh';
      if (istHandschuhAmHandy) {
        await bereiche(page)
          .getByRole('button', { name: /^Bereiche/ })
          .click();
        await page
          .getByRole('group', { name: 'Bereich wählen' })
          .getByRole('button', { name: 'Kräfte' })
          .click();
        await page.getByRole('link', { name: 'Material', exact: true }).click();
      } else {
        await bereiche(page).getByRole('link', { name: 'Kräfte' }).click();
        await expect(page).toHaveURL(/\/kraefteuebersicht/);
        await expect(page.locator('[data-ll-blatt]')).toHaveCount(0);
        // Die Adresse wechselt, bevor die Leiste es zeigt: Ein Druck dazwischen ginge noch einmal nach
        // „Kräfte“ und legte einen zweiten Schritt für „Zurück“ an.
        await expect(bereiche(page).getByRole('link', { name: 'Kräfte' })).toHaveAttribute(
          'aria-current',
          'true',
        );
        await expect(async () => {
          await bereiche(page).getByRole('link', { name: 'Kräfte' }).click();
          await expect(page.locator('[data-ll-blatt="module"]')).toBeVisible({ timeout: 500 });
        }).toPass();
        await page
          .locator('[data-ll-blatt="module"]')
          .getByRole('link', { name: 'Material', exact: true })
          .click();
      }
      await expect(page).toHaveURL(/\/material/);
      await expect(page.locator('[data-ll-blatt]')).toHaveCount(0);
      await page.goBack();
      if (!istHandschuhAmHandy) {
        await expect(page).toHaveURL(/\/kraefteuebersicht/);
        await page.goBack();
      }
      await expect(page).toHaveURL(/\/etb/);
      await expect(page.getByRole('heading', { name: 'ETB' }).first()).toBeVisible();
    });
  });
}

for (const fall of TABLETS_NIEDRIG)
  test(`niedriges Tablet mit Handschuh: Festes bleibt ein Viertel, das Modulblatt steht zwischen Kopf und Bereichen: ${fall.width}x${fall.height}`, async ({
    page,
  }) => {
    await open(page, 'etb', fall);
    const oben = await box(kopf(page));
    const unten = await box(page.locator('.ll-rahmen-unten'));
    expect(await measureFestes(page)).toBeLessThanOrEqual(fall.height / 4);
    await bereiche(page).getByRole('link', { name: 'Führung' }).click();
    const blatt = await box(page.locator('[data-ll-blatt="module"]'));
    expect(blatt.y).toBeGreaterThanOrEqual(oben.unten - 0.5);
    expect(blatt.unten).toBeLessThanOrEqual(unten.y + 0.5);
  });

test('Tastatur: Tab, Umschalt+Tab und Esc am Blatt; die Seite bleibt, wo sie ist', async ({
  page,
}) => {
  await open(page, 'einsatzdaten', FAELLE[0]);
  await page.evaluate(() => window.scrollTo(0, 300));
  const rollstand = () => page.evaluate(() => Math.round(window.scrollY));
  const vorher = await rollstand();
  expect(vorher, 'die Seite rollt nicht, der Fall prüft nichts').toBeGreaterThan(0);

  const knopf = page.getByRole('button', { name: 'Umstände' });
  const blatt = page.locator('[data-ll-blatt="umstaende"]');
  await knopf.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('complementary', { name: 'Umstände' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(knopf).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(blatt.getByRole('button', { name: 'Schließen' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(blatt).toHaveCount(0);
  await expect(knopf).toBeFocused();
  expect(await rollstand()).toBe(vorher);

  // Hinaus aus dem Blatt: Es schließt und nimmt den Fokus nicht zurück.
  await page.keyboard.press('ArrowDown');
  await blatt.getByRole('button', { name: 'Dunkler' }).focus();
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(blatt).toHaveCount(0, { timeout: 200 });
  }).toPass();
  await expect(knopf).not.toBeFocused();
});

test('„Umstände“ ist an der Maus groß genug für Handschuhe und rückt beim Wechsel der Hand kaum', async ({
  page,
}) => {
  await open(page, 'etb', FAELLE[0]);
  const knopf = page.getByRole('button', { name: 'Umstände' });
  const griff = await box(knopf);
  expect(griff.width).toBeGreaterThanOrEqual(72);
  // Volle Höhe bis auf die Haarlinie des Kopfs.
  expect(griff.height).toBeGreaterThanOrEqual((await box(kopf(page))).height - 1);
  await knopf.click();
  const handschuh = page.getByRole('radio', { name: 'Handschuh' });
  const vorher = await box(page.locator('[data-ll-blatt="umstaende"]'));
  await page.getByText('Handschuh', { exact: true }).click();
  await expect(handschuh).toBeChecked();
  await expect(kopf(page)).toHaveAttribute('data-hand', 'handschuh');
  // An der Maus steht das Blatt unter der Ortszeile, mit Handschuh bündig unter dem höheren Kopf.
  const kaum = 10;
  const nachher = await box(page.locator('[data-ll-blatt="umstaende"]'));
  expect(Math.abs(nachher.y - vorher.y)).toBeLessThanOrEqual(kaum);
  expect(nachher.x).toBeCloseTo(vorher.x, 0);
});

// Einsatzdaten ohne Fuß; der Fuß der Aufnahme klebt über den Bereichen und hält selbst Abstand.
for (const [seite, fuss] of [
  ['einsatzdaten', 0],
  ['personen/aufnahme', 1],
] as const)
  test(`Tab durch die Bereiche am unteren Rand lässt die Seite stehen: ${seite}`, async ({
    page,
  }) => {
    const rollstand = () => page.evaluate(() => Math.round(window.scrollY));
    await open(page, seite, NIEDRIG_MIT_MAUS);
    await expect(page.locator('[data-lfh="erfassung-fuss-seite"]')).toHaveCount(fuss);
    await page.evaluate(() => {
      document.querySelector('main')!.style.paddingBlockEnd = '1500px';
    });
    // Hinein mit Tab: erst in die Reihe, zurück in die Seite, rollen, wieder hinein.
    const aktuell = bereiche(page).locator('[aria-current]');
    await aktuell.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(aktuell).not.toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 300));
    expect(await rollstand(), 'die Seite rollt nicht').toBe(300);
    await page.keyboard.press('Tab');
    await expect(aktuell).toBeFocused();
    expect(await rollstand(), 'Tab').toBe(300);
    await page.keyboard.press('ArrowRight');
    await expect(aktuell).not.toBeFocused();
    expect(await rollstand(), 'Pfeil').toBe(300);
  });

/** Bündig unter dem Kopf oder ganz unter der Ortszeile, und ganz im Fenster. */
const checkLage = async (page: Page, art: string, name: string) => {
  const lage = async () => {
    const [b, o, k] = await Promise.all(
      [page.locator(`[data-ll-blatt="${art}"]`), page.locator('.ll-ort'), kopf(page)].map(box),
    );
    return {
      imKopf: b.y < k.unten - 1.5,
      schneidet: b.y > k.unten + 1.5 && b.y < o.unten - 0.5,
      ragtHinaus: b.unten > page.viewportSize()!.height,
    };
  };
  await expect
    .poll(lage, `${name}: ${art}`)
    .toEqual({ imKopf: false, schneidet: false, ragtHinaus: false });
};

for (const fall of [
  FAELLE[0],
  NIEDRIG_MIT_MAUS,
  { ...NIEDRIG_MIT_MAUS, width: 1024, height: 768 },
  { ...NIEDRIG_MIT_MAUS, dichte: 'komfortabel' },
  FAELLE[1],
]) {
  const name = `${fall.width}x${fall.height} ${fall.dichte}`;
  test(`kein Blatt schneidet die Ortszeile an, auch nicht nach dem Wechsel der Hand: ${name}`, async ({
    page,
  }) => {
    await open(page, 'auftraege', fall);
    for (const [knopf, art] of [
      [page.getByRole('button', { name: /^Einsatz .*Starkregen/ }), 'einsatz'],
      [bereiche(page).getByRole('link', { name: 'Führung' }), 'module'],
      [page.getByRole('button', { name: 'Umstände' }), 'umstaende'],
    ] as const) {
      await knopf.click();
      await checkLage(page, art, name);
      if (art === 'umstaende') break;
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-ll-blatt]')).toHaveCount(0);
    }
    for (const hand of ['Finger', 'Handschuh', 'Maus']) {
      await page.locator('[data-ll-blatt]').getByText(hand, { exact: true }).click();
      await expect(kopf(page)).toHaveAttribute('data-hand', HAND[hand]);
      await checkLage(page, 'umstaende', `${name}, dann ${hand}`);
    }
  });
}

test('ein offenes Blatt weicht der Ortszeile auch beim Rollen und unter einem neuen Band', async ({
  page,
}) => {
  await open(page, 'einsatzdaten', FAELLE[0]);
  // Rollt erst, wenn die Seite hoch genug geladen ist.
  const rolle = (y: number) =>
    expect
      .poll(() =>
        page.evaluate((ziel) => {
          window.scrollTo(0, ziel);
          return window.scrollY;
        }, y),
      )
      .toBe(y);
  await rolle(200);
  // Mit der Maus selbst: `click()` rollte die Seite vorher nach oben.
  const knopf = await box(page.getByRole('button', { name: 'Umstände' }));
  await page.mouse.click(knopf.x + knopf.width / 2, knopf.y + knopf.height / 2);
  await checkLage(page, 'umstaende', 'gerollt');
  expect(await page.evaluate(() => window.scrollY)).toBe(200);
  await rolle(0);
  await checkLage(page, 'umstaende', 'zurückgerollt');
  await page.evaluate(() => {
    const band = document.createElement('div');
    band.style.height = '10px';
    document.querySelector('.ll-ort')!.before(band);
  });
  await checkLage(page, 'umstaende', 'neues Band');
});

const HANDYS: Fall[] = [
  FAELLE[2],
  FAELLE[3],
  { ...FAELLE[2], width: 360, height: 640 },
  { name: 'Handy quer, Hand', width: 844, height: 390, dichte: 'komfortabel' },
  { name: 'Handy quer, Handschuh', width: 844, height: 390, dichte: 'handschuh' },
];
const ort = (page: Page) => page.locator('.ll-ort');
const band = (page: Page) => page.locator('[data-lfh="uebung-band"]');

test('Das Übungsband ist nur am Handy flacher, auch quer', async ({ page }) => {
  for (const [fall, hoehe] of [
    [FAELLE[0], 24],
    [FAELLE[1], 24],
    [HANDYS[0], 18],
    [HANDYS[3], 18],
  ] as const) {
    await open(page, 'einsatzdaten', fall);
    await expect
      .poll(async () => (await box(band(page))).height, `${fall.name} ${fall.width}`)
      .toBe(hoehe);
  }
});

/** Kopf, Ortszeile und unterer Rand, und wie viel dazwischen für den Inhalt bleibt. */
const measureLeisten = (page: Page) =>
  page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const [oben, zeile, unten] = ['.ll-rahmen-oben', '.ll-ort', '.ll-rahmen-unten'].map(r);
    const ortSicht = Math.max(0, zeile.bottom - oben.bottom);
    return {
      ortHoehe: zeile.height,
      ortSicht,
      unten: unten.height,
      inhalt: (unten.top - oben.bottom - ortSicht) / innerHeight,
      rolle: window.scrollY,
    };
  });

/** Rollt mit dem Rad und wartet, bis die Seite steht. */
async function rolleUm(page: Page, um: number) {
  const vorher = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, um);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(vorher + um);
}

/** `ohne` Alarm am Anfang der Seite, gerollt, gerollt mit Alarm: so viel bleibt dem Inhalt. */
const FUER_DEN_INHALT: Record<string, [number, number, number]> = {
  'Handy, Hand 390': [0.72, 0.78, 0.67],
  'Handy, Handschuh 390': [0.71, 0.8, 0.61],
  'Handy, Hand 360': [0.68, 0.76, 0.62],
  'Handy quer, Hand 844': [0.54, 0.67, 0.52],
  'Handy quer, Handschuh 844': [0.4, 0.58, 0.4],
};

for (const fall of HANDYS) {
  const name = `${fall.name} ${fall.width}`;
  test(`Die Ortszeile weicht beim Rollen nach unten und kommt nach oben wieder: ${name}`, async ({
    page,
  }) => {
    const alarme = { offen: [] as number[] };
    await stelleAlarme(page, einsatzId, () => alarme.offen);
    for (const modul of ['kraefteuebersicht', 'einsatzdaten']) {
      await open(page, modul, fall);
      await expect(page.locator('main').getByRole('button').first()).toBeVisible();
      // Eine leere Tafel rollt nicht.
      await page.evaluate(() => {
        const lang = document.createElement('div');
        lang.style.height = '2000px';
        document.querySelector('.ll-rahmen-inhalt')!.append(lang);
      });
      const [amAnfang, gerollt, mitAlarm] = FUER_DEN_INHALT[name];
      const anfang = await measureLeisten(page);
      // Eine Zeile: Seitenname und Tasten auf einer Höhe, jedes Ziel füllt sie.
      const hoechstens = fall.dichte === 'handschuh' ? 72 : 56;
      expect.soft(anfang.ortHoehe, `${modul}: Höhe`).toBeLessThanOrEqual(hoechstens);
      for (const taste of await ort(page).getByRole('button').all())
        expect.soft((await box(taste)).height, `${modul}: Ziel`).toBe(anfang.ortHoehe);
      expect.soft(anfang.unten, `${modul}: unten`).toBeLessThanOrEqual(112);
      expect.soft(anfang.inhalt, `${modul}: am Anfang`).toBeGreaterThanOrEqual(amAnfang);

      await page.mouse.move(fall.width / 2, fall.height / 2);
      await rolleUm(page, 400);
      await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(0);
      expect
        .soft((await measureLeisten(page)).inhalt, `${modul}: gerollt`)
        .toBeGreaterThanOrEqual(gerollt);
      // Ein Stück nach oben bringt dasselbe Stück der Zeile, mehr nicht.
      await rolleUm(page, -20);
      await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(20);
      await rolleUm(page, -100);
      await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(anfang.ortHoehe);
      expect(await isFrei(ort(page).getByRole('button').first()), 'liegt oben').toBe(true);

      // Mit der Tastatur: Sie steht ganz da, und die Seite rollt dafür nicht.
      await rolleUm(page, 300);
      const vorher = (await measureLeisten(page)).rolle;
      await kopf(page).getByRole('button').last().focus();
      await page.keyboard.press('Tab');
      await expect(ort(page).locator(':focus')).toBeVisible();
      await expect
        .poll(() => measureLeisten(page))
        .toMatchObject({ ortSicht: anfang.ortHoehe, rolle: vorher });
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());

      alarme.offen = [1, 2];
      await page.evaluate(() => {
        window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen'));
      });
      await expect(zeile(page)).toBeVisible();
      await rolleUm(page, 200);
      await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(0);
      expect
        .soft((await measureLeisten(page)).inhalt, `${modul}: mit Alarm`)
        .toBeGreaterThanOrEqual(mitAlarm);
      for (const bleibt of ['[data-lfh="uebung-band"]', '.ll-alarmzeile', '.ll-kopf-uhr'])
        await expect(page.locator(bleibt).first(), bleibt).toBeInViewport({ ratio: 1 });
      alarme.offen = [];
    }
  });
}

test('Am queren Handy klebt der Kopf einer alten Seite unter der Ortszeile, wie weit sie auch weicht', async ({
  page,
}) => {
  const fall = HANDYS[3];
  await open(page, 'einsatzdaten', fall);
  const seitenkopf = page.locator('[data-lfh="seitenkopf"]');
  await expect(seitenkopf).toHaveCSS('position', 'sticky');
  await expect(seitenkopf.getByRole('button').first()).toBeVisible();
  await page.mouse.move(fall.width / 2, fall.height / 2);
  for (const [um, sicht] of [
    [400, 0],
    [-26, 26],
    [-100, 52],
    [30, 22],
    [100, 0],
  ]) {
    await rolleUm(page, um);
    await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(sicht);
    const grenze = (await box(page.locator('.ll-rahmen-oben'))).unten + sicht;
    // Er klebt: höchstens die Höhe der Ortszeile Luft, und nichts von ihm liegt unter ihr.
    await expect
      .poll(async () => (await box(seitenkopf)).y, `${sicht} px Ortszeile`)
      .toBeGreaterThanOrEqual(grenze - 0.5);
    const { x, y } = await box(seitenkopf);
    expect(y).toBeLessThanOrEqual(grenze + 52);
    // Dazwischen scheint nichts von der Seite durch.
    if (sicht > 0 && y - grenze > 1)
      expect(
        await seitenkopf.evaluate(
          (e, [links, mitte]) =>
            [0.1, 0.5, 0.9].every((teil) =>
              e.contains(document.elementFromPoint(links + e.clientWidth * teil, mitte)),
            ),
          [x, (grenze + y) / 2],
        ),
        `${sicht} px Ortszeile: Luft über dem Kopf`,
      ).toBe(true);
    for (const taste of await seitenkopf.getByRole('button').all())
      expect(await isFrei(taste), `${sicht} px Ortszeile`).toBe(true);
    const { befunde } = await sammle(page, { hand: 'hand', licht: 'tag', breite: fall.width });
    expect(
      befunde.filter((b) => b.startsWith('Abstand')),
      `${sicht} px Ortszeile`,
    ).toEqual([]);
  }
});

test('Hält der Browser das Bild ruhig, während oben etwas wächst oder geht, bleibt die Ortszeile, wie sie steht', async ({
  page,
}) => {
  const fall = HANDYS[0];
  await open(page, 'einsatzdaten', fall);
  await expect(page.locator('main').getByRole('button').first()).toBeVisible();
  await page.mouse.move(fall.width / 2, fall.height / 2);
  /** Ein Streifen am Anfang der Seite kommt oder geht; der Browser verschiebt dafür den Rollstand. */
  const verschiebe = async (hoehe: number) => {
    const { rolle } = await measureLeisten(page);
    const vorher = await page.evaluate((h) => {
      const alt = document.querySelector<HTMLElement>('[data-probe]');
      const e = alt ?? document.createElement('div');
      const war = alt?.offsetHeight ?? 0;
      e.dataset.probe = '';
      e.style.height = `${h}px`;
      if (!alt) document.querySelector('.ll-rahmen-inhalt')!.prepend(e);
      return war;
    }, hoehe);
    await expect.poll(async () => (await measureLeisten(page)).rolle).toBe(rolle + hoehe - vorher);
    // Das Ereignis dazu kommt erst im nächsten Bild.
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
  };
  await rolleUm(page, 600);
  await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(0);
  await verschiebe(100);
  expect((await measureLeisten(page)).ortSicht, 'weg, oben wächst etwas').toBe(0);
  await verschiebe(0);
  expect((await measureLeisten(page)).ortSicht, 'weg, oben geht etwas').toBe(0);
  await rolleUm(page, -20);
  await expect.poll(async () => (await measureLeisten(page)).ortSicht).toBe(20);
  await verschiebe(100);
  expect((await measureLeisten(page)).ortSicht, 'halb, oben wächst etwas').toBe(20);
  await verschiebe(0);
  expect((await measureLeisten(page)).ortSicht, 'halb, oben geht etwas').toBe(20);
});

test('Rückwärts mit Tab liegt am Handy kein Ziel unter der wiederkommenden Ortszeile', async ({
  page,
}) => {
  await open(page, 'einsatzdaten', FAELLE[2]);
  const ziele = page.locator('main').locator('button, a, input').filter({ visible: true });
  await expect.poll(() => ziele.count()).toBeGreaterThan(8);
  await ziele.last().focus();
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const lage = () =>
      page.evaluate(() => {
        const e = document.activeElement!;
        if (!e.closest('main')) return 'draußen';
        const r = e.getBoundingClientRect();
        const kante = document.querySelector('.ll-ort')!.getBoundingClientRect().bottom;
        return r.top >= kante - 1 || r.height > 300
          ? 'frei'
          : `verdeckt: ${e.outerHTML.slice(0, 80)}`;
      });
    await expect.poll(lage).toMatch(/^(frei|draußen)$/);
    if ((await lage()) === 'draußen') break;
  }
});

/** Der Name beginnt lesbar mit seinem Anfang; fehlt etwas, sagt es ein Auslassungszeichen. */
const checkName = async (page: Page, fall: string) => {
  const name = await kopf(page)
    .locator('.ll-rahmen-einsatz')
    .evaluate((e) => {
      const [anfang, ende] = [...e.children] as HTMLElement[];
      const isGekuerzt = anfang.scrollWidth > anfang.clientWidth;
      const stil = getComputedStyle(anfang);
      const stift = document.createElement('canvas').getContext('2d')!;
      stift.font = `${stil.fontWeight} ${stil.fontSize} ${stil.fontFamily}`;
      const rand =
        anfang.getBoundingClientRect().right - (isGekuerzt ? stift.measureText('…').width : 0);
      const text = anfang.firstChild as Text;
      const lesbar = [...text.data].filter((_, i) => {
        const zeichen = document.createRange();
        zeichen.setStart(text, i);
        zeichen.setEnd(text, i + 1);
        return zeichen.getBoundingClientRect().right <= rand + 0.5;
      }).length;
      const kasten = e.getBoundingClientRect();
      const e2 = ende.getBoundingClientRect();
      const hasEnde = e2.top < kasten.bottom - 1 && e2.right <= kasten.right + 0.5;
      return { anfang: text.data.slice(0, lesbar), isGanz: !isGekuerzt && hasEnde, isGekuerzt };
    });
  expect.soft(name.anfang, `${fall}: Name`).toMatch(/^Sta/);
  expect.soft(name.isGanz || name.isGekuerzt, `${fall}: Auslassungszeichen`).toBe(true);
};

const HANDY_360 = [FAELLE[2], FAELLE[3]].map((f) => ({ ...f, width: 360 }));
// Der engste Kopf: Am niedrigen Rechner steht auch „Eintragen“ darin.
const ENGER_RECHNER = { name: 'Rechner, Hand', width: 1366, height: 600, dichte: 'komfortabel' };
for (const fall of [...FAELLE, NIEDRIG_MIT_MAUS, ENGER_RECHNER, ...HANDY_360] as Fall[])
  test(`eine Kopie in einer Übung trägt beide Marken ungekürzt: ${fall.name} ${fall.width}`, async ({
    page,
  }) => {
    await stelleKopie(page, einsatzId);
    await stelleAlarme(page, einsatzId, () => [1, 2]);
    await open(page, 'auftraege', fall);
    await expect(zeichen(page)).toHaveAccessibleName('Alarme, 2 offen');
    for (const wort of ['ÜBUNG', 'Kopie']) {
      const marke = kopf(page).getByText(wort, { exact: true });
      await expect(marke).toBeInViewport({ ratio: 1 });
      expect.soft(await isFrei(marke), `${fall.name}: ${wort} verdeckt`).toBe(true);
    }
    const platz = await kopf(page).evaluate((e) => {
      const kennung = e.querySelector('.ll-kopf-kennung')!;
      return {
        kennung: kennung.scrollWidth - kennung.clientWidth,
        kopf: e.scrollWidth - e.clientWidth,
      };
    });
    expect.soft(platz, `${fall.name} ${fall.width}`).toEqual({ kennung: 0, kopf: 0 });
    await checkName(page, `${fall.name} ${fall.width}`);
  });

for (const fall of [...FAELLE, ...TABLETS_NIEDRIG, HANDY_360[1]])
  test(`die Alarmzeile schiebt die Seite und klebt mit dem Kopf: ${fall.name} ${fall.width}x${fall.height}`, async ({
    page,
  }) => {
    await stelleAlarme(page, einsatzId, () => [1, 2]);
    const ziel: Record<string, number> = { kompakt: 36, komfortabel: 48, handschuh: 72 };
    const name = `${fall.name} ${fall.width}x${fall.height}`;
    await open(page, 'einsatzdaten', fall);
    await expect(zeile(page)).toContainText('Material kritisch');
    const z = await box(zeile(page));
    expect.soft(z.y, `${name}: unter dem Kopf`).toBeCloseTo((await box(kopf(page))).unten, 0);
    expect
      .soft((await box(page.locator('.ll-ort'))).y, `${name}: verdeckt die Ortszeile`)
      .toBeGreaterThanOrEqual(z.unten - 0.5);
    for (const taste of await zeile(page).getByRole('button').all()) {
      const t = await box(taste);
      expect.soft(t.height, `${name}: Höhe`).toBeGreaterThanOrEqual(ziel[fall.dichte] - 0.5);
      expect.soft(t.rechts, `${name}: ragt hinaus`).toBeLessThanOrEqual(fall.width);
      expect.soft(await isFrei(taste), `${name}: verdeckt`).toBe(true);
    }
    const quer = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect.soft(quer, `${name}: rollt quer`).toBeLessThanOrEqual(0);
    // Regel 25: mit Alarm höchstens ein Drittel, am Handy weniger als die Hälfte.
    const fest = await measureFestes(page);
    if (fall.width < 768) expect.soft(fest, `${name}: Festes`).toBeLessThan(fall.height / 2);
    else expect.soft(fest, `${name}: Festes`).toBeLessThanOrEqual(fall.height / 3);
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect(zeile(page)).toBeInViewport({ ratio: 1 });
    await checkName(page, name);
  });

for (const fall of [
  ...FAELLE,
  ...TABLETS_NIEDRIG,
  { name: 'Tablet hoch, Hand', width: 820, height: 1180, dichte: 'komfortabel' },
  { name: 'Tablet hoch, Handschuh', width: 820, height: 1180, dichte: 'handschuh' },
  { name: 'Handy quer, Hand', width: 844, height: 390, dichte: 'komfortabel' },
])
  test(`die Alarmzeile sagt ganz, was passiert ist: ${fall.name} ${fall.width}x${fall.height}`, async ({
    page,
  }) => {
    const satz = 'Person am Wehr gefunden, nicht ansprechbar';
    // Eine echte Sofortmeldung nennt Absender und Wortlaut (`alarm/meldungInhalt.ts`).
    await page.route(`**/api/incidents/${einsatzId}/alarms`, (route) =>
      route.fulfill({ json: langerAlarm(satz) }),
    );
    await open(page, 'auftraege', fall);
    const text = zeile(page).locator('.ll-alarmzeile-text');
    await expect(text).toContainText(satz);
    const gekuerzt = await text.evaluate((e) => ({
      quer: e.scrollWidth - e.clientWidth,
      // Ein Bruchteil der Zeilenhöhe rundet auf 1 px.
      hoch: Math.max(0, e.scrollHeight - e.clientHeight - 1),
    }));
    if (fall.width < 768) {
      // Am Handy eine Zeile (Regel 12); ganz steht er nach einem Druck im Platz.
      expect.soft(gekuerzt.hoch, 'eine Zeile').toBe(0);
      await expect.soft(zeile(page).locator('.ll-alarmzeile-seit')).toBeInViewport({ ratio: 1 });
      // Der lange Text endet mit „…“, die Seite rollt nicht seitlich.
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
        .toBeLessThanOrEqual(0);
      // Gleich nach dem Erscheinen nimmt die Zeile keinen Druck an (Bestätigungsriegel).
      const blatt = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
      await expect(async () => {
        if ((await blatt.count()) === 0) await zeile(page).getByRole('button').click();
        await expect(blatt).toBeVisible({ timeout: 1000 });
      }).toPass();
      await expect(blatt.getByText(satz).first()).toBeVisible();
      return;
    }
    expect.soft(gekuerzt, 'gekürzt').toEqual({ quer: 0, hoch: 0 });
    for (const teil of ['.ll-alarmzeile-seit', '.ll-alarmzeile-weitere'])
      await expect.soft(zeile(page).locator(teil)).toBeInViewport({ ratio: 1 });
    // Regel 25; quer am Handy geht es nicht auf, dort zählt nur, dass sie so hoch bleibt wie ihre Tasten.
    const fest = await measureFestes(page);
    if (fall.width < 768) expect.soft(fest, 'Festes').toBeLessThan(fall.height / 2);
    else if (fall.height > 600) expect.soft(fest, 'Festes').toBeLessThanOrEqual(fall.height / 3);
  });

test('kommt ein zweiter Alarm, bleiben Text und Tasten der Zeile am Ort', async ({ page }) => {
  let offen = [2];
  await stelleAlarme(page, einsatzId, () => offen);
  await open(page, 'auftraege', FAELLE[1]);
  const taste = zeile(page).getByRole('button', { name: 'Gesehen' });
  const vorher = await box(taste);
  const text = await zeile(page).locator('.ll-alarmzeile-text').textContent();
  offen = [1, 2];
  await page.evaluate(() => window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
  await expect(zeile(page)).toContainText('und 1 weiterer');
  expect(await box(taste)).toEqual(vorher);
  await expect(zeile(page).locator('.ll-alarmzeile-text')).toHaveText(text!);
});

for (const fall of [FAELLE[2], FAELLE[3]])
  test(`am Handy lässt ein Blatt die Alarmzeile frei: ${fall.name}`, async ({ page }) => {
    await stelleAlarme(page, einsatzId, () => [1]);
    await open(page, 'etb', fall);
    await expect(zeile(page)).toBeVisible();
    await page.getByRole('button', { name: /^Einsatz .*Starkregen/ }).click();
    const blatt = await box(page.locator('[data-ll-blatt="einsatz"]'));
    expect(blatt.y).toBeGreaterThanOrEqual((await box(zeile(page))).unten - 0.5);
  });

const ALT_UND_NEU = ['einsatzabschnitte', 'auftraege'] as const;
// Auf einer alten Seite stellt der Rahmen den Platz selbst, auf einer neuen stehen sie in dem der Seite.
for (const modul of ALT_UND_NEU)
  for (const fall of [...FAELLE, TABLETS_NIEDRIG[0]])
    test(`Alarme und Eingänge stehen neben der Seite und rollen in sich: ${modul}, ${fall.name} ${fall.height}`, async ({
      page,
    }) => {
      await stelleAlarme(page, einsatzId, () => [1, 2, 3, 4]);
      await open(page, modul, fall);
      await zeichen(page).click();
      const platz = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
      await expect(platz).toBeFocused();
      const p = await box(platz);
      expect
        .soft(p.y, 'unter der Alarmzeile')
        .toBeGreaterThanOrEqual((await box(zeile(page))).unten - 0.5);
      expect.soft(p.rechts, 'im Fenster').toBeLessThanOrEqual(fall.width + 0.5);
      const letzte = platz.getByRole('link', { name: 'Einstellen, was sich meldet' });
      await letzte.scrollIntoViewIfNeeded();
      expect.soft(await isFrei(letzte), 'das Ende ist erreichbar').toBe(true);
      await expect(zeile(page)).toBeInViewport({ ratio: 1 });
    });

for (const modul of ALT_UND_NEU)
  test(`niedriges Tablet mit Handschuh: Der erste Alarm im Blatt steht samt Tasten ganz im Bild: ${modul}`, async ({
    page,
  }) => {
    await stelleAlarme(page, einsatzId, () => [1, 2]);
    await open(page, modul, TABLETS_NIEDRIG[0]);
    const platz = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
    const erster = platz.getByRole('listitem').first();
    const checkErster = async (tasten: string[]) => {
      await zeichen(page).click();
      for (const name of tasten) await expect(erster.getByRole('button', { name })).toBeVisible();
      // Ungerollt, zwischen Kopf und Fuß der Akte.
      const inhalt = await box(platz.locator('.ll-akte-inhalt'));
      const alarm = await box(erster);
      expect.soft(alarm.y, tasten[1]).toBeGreaterThanOrEqual(inhalt.y);
      expect.soft(alarm.unten, tasten[1]).toBeLessThanOrEqual(inhalt.unten);
    };
    await checkErster(['Öffnen', 'Ich übernehme das', 'Gesehen']);

    // Selbst übernommen und gesehen: Dann ist die Zeile weg, dafür stehen hier mehr Tasten.
    const inMinuten = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
    await page.route(`**/api/incidents/${einsatzId}/takeovers`, (route) =>
      route.fulfill({
        json: [
          {
            id: 1,
            reference_type: 'meldung',
            reference_id: 9001,
            role: 'S3',
            user_name: 'Kim',
            since: inMinuten(-2),
            until: inMinuten(13),
            mine: true,
          },
        ],
      }),
    );
    await stelleAlarme(page, einsatzId, () => [1], { isGesehen: true });
    await page.reload();
    await expect(zeichen(page)).toHaveAttribute('data-stand', 'uebernommen');
    await checkErster(['Öffnen', 'Abgeben', '15 min', '30 min', '60 min']);
  });

test('im Druck fehlen Kopf, Ortszeile und Bereiche', async ({ page }) => {
  await open(page, 'einsatzdaten', FAELLE[1]);
  const teile = ['.ll-rahmen-oben', '.ll-ort', '.ll-rahmen-unten'];
  for (const teil of teile) await expect(page.locator(teil)).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  for (const teil of teile) await expect(page.locator(teil)).toBeHidden();
});

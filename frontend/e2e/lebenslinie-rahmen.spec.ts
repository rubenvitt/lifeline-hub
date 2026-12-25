import { expect, test, type Locator, type Page } from '@playwright/test';
import { dialogSteht } from './dialog-kern';
import { durchreichen } from './netz-kern';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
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

for (const fall of FAELLE) {
  test.describe(fall.name, () => {
    test('nichts rollt quer, Festes nimmt höchstens ein Viertel, der Kopf bleibt eine Zeile', async ({
      page,
    }) => {
      for (const modul of ['etb', 'auftraege', 'einsatzdaten']) {
        await open(page, modul, fall);
        const mass = await page.evaluate(() => {
          const hoehe = (s: string) =>
            document.querySelector(s)?.getBoundingClientRect().height ?? 0;
          return {
            quer: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            fest:
              hoehe('[data-lfh="uebung-band"]') +
              hoehe('.ll-rahmen-oben') +
              hoehe('.ll-rahmen-unten'),
          };
        });
        expect.soft(mass.quer, `${modul}: rollt quer`).toBeLessThanOrEqual(0);
        expect.soft(mass.fest, `${modul}: Festes`).toBeLessThanOrEqual(fall.height / 4);
      }
      // Jedes Teil des Kopfs liegt ganz im Fenster, keines auf einem anderen.
      const kinder = await kopf(page).evaluate((e) =>
        [...e.children].map((k) => k.getBoundingClientRect()).map((r) => [r.left, r.right, r.top]),
      );
      const k = await box(kopf(page));
      kinder.forEach(([links, rechts, oben], i) => {
        expect.soft(rechts, `Teil ${i} ragt hinaus`).toBeLessThanOrEqual(k.rechts + 0.5);
        expect.soft(oben, `Teil ${i} bricht um`).toBeLessThan(k.y + k.height / 2);
        if (i > 0)
          expect.soft(links, `Teil ${i} überlappt`).toBeGreaterThanOrEqual(kinder[i - 1][1] - 0.5);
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
      const titel = page.getByRole('heading', { name: 'ETB' }).first();
      expect((await box(titel)).y).toBeGreaterThan((await box(kopf(page))).unten);
      expect(await isFrei(titel)).toBe(true);
    });

    test('ein altes Fenster liegt ganz über Kopf und Bereichen', async ({ page }) => {
      await open(page, 'auftraege', fall);
      await page.getByRole('button', { name: 'Auftrag erteilen' }).first().click();
      const fenster = await dialogSteht(page, 'Auftrag erteilen');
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

test('niedriges Tablet mit Handschuh: Festes bleibt ein Viertel, das Modulblatt steht zwischen Kopf und Bereichen', async ({
  page,
}) => {
  await open(page, 'etb', { ...FAELLE[1], height: 720 });
  const leiste = page.locator('.ll-rahmen-unten');
  const oben = await box(kopf(page));
  const unten = await box(leiste);
  expect(oben.unten + unten.height).toBeLessThanOrEqual(720 / 4);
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
  // Das Blatt rückt von Maus auf Handschuh um 4 bis 8 px: Es weicht der gewachsenen Ortszeile aus.
  const kaum = 10;
  const nachher = await box(page.locator('[data-ll-blatt="umstaende"]'));
  expect(Math.abs(nachher.y - vorher.y)).toBeLessThanOrEqual(kaum);
  expect(nachher.x).toBeCloseTo(vorher.x, 0);
});

test('Tab durch die Bereiche am unteren Rand lässt die Seite stehen, auch über einem klebenden Fuß', async ({
  page,
}) => {
  const rollstand = () => page.evaluate(() => Math.round(window.scrollY));
  // Einsatzdaten ohne Fuß; der Fuß der Aufnahme klebt über den Bereichen und hält selbst Abstand.
  for (const [seite, fuss] of [
    ['einsatzdaten', 0],
    ['personen/aufnahme', 1],
  ] as const) {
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
    expect(await rollstand(), `${seite}: die Seite rollt nicht`).toBe(300);
    await page.keyboard.press('Tab');
    await expect(aktuell).toBeFocused();
    expect(await rollstand(), `${seite}: Tab`).toBe(300);
    await page.keyboard.press('ArrowRight');
    await expect(aktuell).not.toBeFocused();
    expect(await rollstand(), `${seite}: Pfeil`).toBe(300);
  }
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

test('kein Blatt schneidet die Ortszeile an, auch nicht nach dem Wechsel der Hand', async ({
  page,
}) => {
  for (const fall of [
    FAELLE[0],
    NIEDRIG_MIT_MAUS,
    { ...NIEDRIG_MIT_MAUS, width: 1024, height: 768 },
    { ...NIEDRIG_MIT_MAUS, dichte: 'komfortabel' },
    FAELLE[1],
  ]) {
    const name = `${fall.width}x${fall.height} ${fall.dichte}`;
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
  }
});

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

test('eine Kopie in einer Übung trägt beide Marken ungekürzt, auch am Handy', async ({ page }) => {
  await page.route(`**/api/incidents/${einsatzId}`, async (route) => {
    const antwort = await durchreichen(route);
    const fuehrung = { fuehrend: false, bei: 'Hub Nord', epoche: 1, offen: false, beendet: false };
    await route.fulfill({ response: antwort, json: { ...(await antwort.json()), fuehrung } });
  });
  for (const fall of [...FAELLE, NIEDRIG_MIT_MAUS, { ...FAELLE[2], width: 360 }]) {
    await open(page, 'auftraege', fall);
    const name = kopf(page).locator('.ll-kopf-name');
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
    // Vom Namen bleibt etwas zu lesen.
    expect.soft((await box(name)).width, `${fall.name}: Name`).toBeGreaterThan(48);
  }
});

test('im Druck fehlen Kopf, Ortszeile und Bereiche', async ({ page }) => {
  await open(page, 'einsatzdaten', FAELLE[1]);
  const teile = ['.ll-rahmen-oben', '.ll-ort', '.ll-rahmen-unten'];
  for (const teil of teile) await expect(page.locator(teil)).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  for (const teil of teile) await expect(page.locator(teil)).toBeHidden();
});

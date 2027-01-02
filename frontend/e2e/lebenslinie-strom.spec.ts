import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  ladeInUmstaenden,
  messeStand,
  type HandLL,
  type LichtLL,
} from './lebenslinie-kern';
import type { Schritt } from './lebenslinie-strom-probe';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Der Baustein `Strom` (`src/lebenslinie/bausteine/Strom.tsx`) im echten Browser: wo er beginnt, was
// ihn bewegt und was nicht. Was wartet und zählt, prüft Vitest. Gemessen wird die Musterseite
// `lebenslinie-strom-probe.tsx` anstelle von „Material“, mit dem echten Rahmen und „Eintragen“.
//
// Mutationsproben (31.12.2026), je mit Rot in dieser Datei:
// - Mitlaufen: Der Lauf bekommt keinen neuen jüngsten Eintrag → „beginnt am Ende und läuft dort mit“.
// - Warten: Hochgerollt, Fokus oder offen zählt nicht → „wer hochrollt …“, „offen oder mit dem Fokus …“.
// - Nicht springen: `halte` gleicht nicht aus (bis 11155 px), das Klemmen am Seitenende bleibt (28 bis
//   43 px), ohne Zeile im Bild fehlt der Anker (9205 px) → „Ältere und Neuere laden …“, „Zurück …“.
// - Die Deckung unten ist nicht gemessen → „„Eintragen“ und Tastatur …“ (192 und 228 px verdeckt).
// - Der eigene Eintrag wartet wie fremde → „der eigene Eintrag erscheint sofort …“.
// - Die Stelle ist nicht gemerkt → „Zurück hält die Zeile“, „Neuladen …“.
// - `:has(…) > *` im Seitenkopf, `readBild` geht alle Zeilen durch, `zeile` ist je Zeichnung neu →
//   „3000 Einträge …“.

let einsatzId: string;
let konto: { benutzername: string; passwort: string };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  const angelegt = await page.request.post('/api/incidents', {
    data: { bezeichnung: 'Übung Strom', einsatzart: 'uebung' },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  einsatzId = String(((await angelegt.json()) as { id: number }).id);
  await mitgliedEintragen(page, einsatzId, neu.id, 'fuehrungspersonal');
  const schalter = await page.request.patch(`/api/users/${neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  konto = neu;
  await benachrichtigungenQuittieren(konto);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await page.route('**/src/pages/MaterialPage.tsx*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "export { default } from '/e2e/lebenslinie-strom-probe.tsx';",
    }),
  );
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const SCHIRME = [
  { name: 'Handy', breite: 390, hand: 'hand' },
  { name: 'Handy quer mit Handschuh', breite: 844, hand: 'handschuh' },
  { name: 'Führungswagen', breite: 1440, hand: 'maus' },
] as const satisfies readonly { name: string; breite: number; hand: HandLL }[];

async function open(
  page: Page,
  { breite, hand }: { breite: number; hand: HandLL },
  suche = '',
  licht: LichtLL = 'tag',
) {
  await ladeInUmstaenden(page, `/einsaetze/${einsatzId}/material${suche}`, {
    breite,
    hand,
    licht,
  });
  await expect(page.locator('.ll-strom-zeile').first()).toBeAttached();
  // Der Rahmen kommt nach: Zeitlinie, „Eintragen“, Schrift. So lange rückt das Ende noch.
  await page.evaluate(async () => {
    await document.fonts.ready;
    const bild = () => new Promise((r) => requestAnimationFrame(r));
    for (let ruhig = 0, vorher = -1; ruhig < 20; ruhig++) {
      if (window.scrollY !== vorher) ruhig = 0;
      vorher = window.scrollY;
      await bild();
    }
  });
}

const tu = (page: Page, schritt: Schritt) =>
  page.evaluate(
    (detail) => void window.dispatchEvent(new CustomEvent('probe-strom', { detail })),
    schritt,
  );
const zeilen = (page: Page) => page.locator('[data-zeile]');
const zeile = (page: Page, nr: number) => page.locator(`[data-zeile="c-${nr}"] > .ll-strom-zeile`);
const neue = (page: Page) => page.getByRole('button', { name: /neuen? zeigen$/ });

/** Wie weit die letzte Zeile über dem endet, was unten klebt; ≥ 0 heißt frei. */
const freiUnterLetzter = (page: Page) =>
  page.evaluate(() => {
    const alle = document.querySelectorAll('[data-zeile]');
    const { bottom, left, right } = alle[alle.length - 1].getBoundingClientRect();
    const feste = [
      ...document.querySelectorAll('.ll-rahmen-unten, .ll-rahmen-unten > .ll-blatt-fuss'),
    ]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.height > 0 && r.left < right && r.right > left)
      .map((r) => r.top);
    const vv = window.visualViewport!;
    return Math.min(...feste, vv.offsetTop + vv.height) - bottom;
  });

/**
 * Am Ende: die letzte Zeile ist frei, und höchstens eine Zeile Luft steht unter ihr. Gewartet wird auf
 * beides zugleich: Geht die Tastatur zu, ist die Zeile sofort frei und rückt erst danach herunter.
 */
const expectAmEnde = (page: Page) =>
  expect(async () => {
    const frei = await freiUnterLetzter(page);
    expect(frei).toBeGreaterThanOrEqual(-1);
    expect(frei).toBeLessThan(80);
  }).toPass();

/** Rollt mit dem Rad, bis die Seite so weit über dem Ende steht. */
async function rolleHoch(page: Page, um: number) {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  const von = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, -um);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeCloseTo(Math.max(0, von - um), 0);
}

/** Drückt an ihrem Ort. `click()` rollte die Seite vorher selbst, wenn die Taste nah am Rand liegt. */
async function druecke(page: Page, taste: Locator) {
  const { x, y, width, height } = (await taste.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
}
const openEintragen = (page: Page) =>
  druecke(page, page.locator('.ll-rahmen-unten').getByRole('button', { name: /^Eintragen/ }));

/** Rollt mit dem Rad bis an den Anfang oder ans Ende der Seite. */
async function rolleBis(page: Page, rand: 'anfang' | 'ende') {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, rand === 'anfang' ? -1e6 : 1e6);
  await expect
    .poll(() =>
      page.evaluate((isAnfang) => {
        const { scrollHeight } = document.documentElement;
        return isAnfang ? scrollY : scrollHeight - innerHeight - scrollY;
      }, rand === 'anfang'),
    )
    .toBeLessThanOrEqual(1);
}

/** Die erste Zeile, von der unter Kopf und Ortszeile etwas zu sehen ist: die, die jemand liest. */
const gelesene = (page: Page) =>
  page.evaluate(() => {
    const kopf = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--lfh-rahmen-oben'),
    );
    const el = [...document.querySelectorAll<HTMLElement>('[data-zeile]')].find(
      (z) => z.getBoundingClientRect().bottom > kopf + 1,
    )!;
    return { key: el.dataset.zeile!, top: el.getBoundingClientRect().top };
  });

/**
 * Tut etwas und schreibt in jedem Bild mit, wo die Zeile steht: Ein Sprung, den ein Bild später
 * jemand ausgleicht, ist trotzdem einer. Liefert die größte Abweichung in px.
 */
async function wackeln(page: Page, key: string, tuWas: () => Promise<unknown>): Promise<number> {
  await page.evaluate((k) => {
    const lies = () =>
      document.querySelector(`[data-zeile="${k}"]`)?.getBoundingClientRect().top ?? NaN;
    const w = window as unknown as { wackeln?: { von: number; max: number; bilder: number } };
    const stand = { von: lies(), max: 0, bilder: 0 };
    w.wackeln = stand;
    const schau = () => {
      if (w.wackeln !== stand) return;
      stand.max = Math.max(stand.max, Math.abs(lies() - stand.von));
      stand.bilder++;
      requestAnimationFrame(schau);
    };
    requestAnimationFrame(schau);
  }, key);
  await tuWas();
  const lies = () =>
    page.evaluate(
      () => (window as unknown as { wackeln: { max: number; bilder: number } }).wackeln,
    );
  const { bilder } = await lies();
  // Was nachrückt, etwa eine gemessene Höhe, kommt in den nächsten Bildern.
  await expect.poll(async () => (await lies()).bilder).toBeGreaterThan(bilder + 10);
  return (await lies()).max;
}

for (const schirm of SCHIRME) {
  test(`beginnt am Ende und läuft dort mit: ${schirm.name}`, async ({ page }) => {
    await open(page, schirm);
    await expectAmEnde(page);
    // Bis zur ersten Eingabe hielte die Seite ihr Ende ohnehin (`useFunkprotokollLauf`, Öffnen).
    await rolleHoch(page, 300);
    await rolleBis(page, 'ende');
    await tu(page, { art: 'fremd', zahl: 3 });
    await expect(zeilen(page)).toHaveCount(123);
    await expectAmEnde(page);
    await expect(neue(page)).toHaveCount(0);
    // Mitten hinein: nach Zeit geordnet ein Nachtrag. Die Unterkante bleibt.
    await tu(page, { art: 'nachtrag' });
    await expect(zeilen(page)).toHaveCount(124);
    await expectAmEnde(page);
  });

  test(`wer hochrollt, liest ruhig weiter; „neue zeigen“ führt zum ersten: ${schirm.name}`, async ({
    page,
  }) => {
    await open(page, schirm);
    await rolleHoch(page, 900);
    const { key } = await gelesene(page);
    expect(await wackeln(page, key, () => tu(page, { art: 'fremd', zahl: 3 }))).toBeLessThanOrEqual(
      1,
    );
    await expect(neue(page)).toHaveText('3 neue zeigen');
    await expect(neue(page)).toBeInViewport({ ratio: 1 });
    expect(await wackeln(page, key, () => tu(page, { art: 'nachtrag' }))).toBeLessThanOrEqual(1);
    await expect(neue(page)).toHaveText('4 neue zeigen');
    // Die Taste nimmt kurz nach dem Erscheinen nichts an: Der Druck galt noch der Zeile darunter.
    await expect(async () => {
      await neue(page).click({ timeout: 1000 });
      await expect(neue(page)).toHaveCount(0, { timeout: 500 });
    }).toPass();
    await expect(zeilen(page)).toHaveCount(124);
  });

  test(`Ältere und Neuere laden verschiebt die gelesene Zeile nicht: ${schirm.name}`, async ({
    page,
  }) => {
    await open(page, schirm, '?rest=200');
    // Hier läuft nichts mit: Unter der letzten Zeile kommt noch mehr.
    const aeltere = page.getByRole('button', { name: 'Ältere laden' });
    await rolleBis(page, 'anfang');
    await expect(aeltere).toBeInViewport();
    const oben = await gelesene(page);
    expect(await wackeln(page, oben.key, () => druecke(page, aeltere))).toBeLessThanOrEqual(1);
    await expect(zeilen(page)).toHaveCount(220);

    const neuere = page.getByRole('button', { name: 'Neuere laden' });
    await rolleBis(page, 'ende');
    const { key } = await gelesene(page);
    expect(await wackeln(page, key, () => druecke(page, neuere))).toBeLessThanOrEqual(1);
    await expect(zeile(page, 1220)).toBeAttached();
    await expect(neue(page)).toHaveCount(0);
    // Die letzte Seite: Danach steht das Ende im Fenster.
    await rolleBis(page, 'ende');
    const unten = await gelesene(page);
    expect(await wackeln(page, unten.key, () => druecke(page, neuere))).toBeLessThanOrEqual(1);
    await expect(neuere).toHaveCount(0);
  });

  test(`Zurück hält die Zeile: ${schirm.name}`, async ({ page }) => {
    await open(page, schirm);
    await rolleHoch(page, 1200);
    const { key } = await gelesene(page);
    const taste = page.locator(`[data-zeile="${key}"] > .ll-strom-zeile`);
    await taste.click();
    const link = page.getByRole('link', { name: 'Auftrag öffnen' });
    await link.scrollIntoViewIfNeeded();
    const vorher = (await taste.boundingBox())!.y;
    await link.click();
    await expect(page).toHaveURL(/kraefte/);
    // Die Adresse wechselt vor der Seite; solange sie lädt, steht der Strom noch.
    await expect(page.locator('.ll-strom')).toHaveCount(0);
    await tu(page, { art: 'fremd', zahl: 5 });
    await tu(page, { art: 'aeltere', zahl: 40 });
    await page.goBack();
    await expect(taste).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(async () => Math.abs((await taste.boundingBox())!.y - vorher))
      .toBeLessThanOrEqual(1);
  });
}

test('Neuladen hält die Zeile', async ({ page }) => {
  await open(page, SCHIRME[0]);
  await rolleHoch(page, 1500);
  const { key, top } = await gelesene(page);
  await page.reload();
  const el = page.locator(`[data-zeile="${key}"]`);
  await expect(el).toBeAttached();
  await expect.poll(async () => Math.abs((await el.boundingBox())!.y - top)).toBeLessThanOrEqual(1);
});

test('offen oder mit dem Fokus in einer Zeile wartet Neues auch am Ende', async ({ page }) => {
  await open(page, SCHIRME[2]);
  await zeile(page, 1120).click();
  const link = page.getByRole('link', { name: 'Auftrag öffnen' });
  await expect(link).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  expect(await wackeln(page, 'c-1120', () => tu(page, { art: 'fremd', zahl: 2 }))).toBe(0);
  await expect(neue(page)).toHaveText('2 neue zeigen');
  // Zu, aber der Fokus steht noch auf der Zeile.
  await zeile(page, 1120).click();
  await expect(link).toHaveCount(0);
  await expect(neue(page)).toHaveText('2 neue zeigen');
  await page.keyboard.press('ArrowUp');
  await expect(zeile(page, 1119)).toBeFocused();
  await expect(neue(page)).toHaveText('2 neue zeigen');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(neue(page)).toHaveCount(0);
  await expectAmEnde(page);
});

for (const schirm of SCHIRME) {
  test(`der eigene Eintrag erscheint sofort und frei, Fremdes wartet weiter: ${schirm.name}`, async ({
    page,
  }) => {
    await open(page, schirm);
    await rolleHoch(page, 900);
    await tu(page, { art: 'fremd', zahl: 3 });
    await expect(neue(page)).toHaveText('3 neue zeigen');
    await tu(page, { art: 'eigen' });
    await expect(zeile(page, 1124)).toBeInViewport({ ratio: 0.99 });
    expect(await freiUnterLetzter(page)).toBeGreaterThanOrEqual(-1);
    await expect(neue(page)).toHaveText('3 neue zeigen');
    // Auch die Taste liegt nicht auf ihm.
    const taste = (await neue(page).boundingBox())!;
    const eigen = (await zeile(page, 1124).boundingBox())!;
    expect(taste.y >= eigen.y + eigen.height || taste.y + taste.height <= eigen.y).toBe(true);
  });
}

test('Vorgemerktes steht unten; gesendet bewegt es niemanden mehr', async ({ page }) => {
  await open(page, SCHIRME[0]);
  await tu(page, { art: 'vormerken' });
  await expect(page.getByRole('region', { name: 'Vorgemerkt' })).toBeInViewport({ ratio: 0.99 });
  await expectAmEnde(page);
  await rolleHoch(page, 900);
  const { key } = await gelesene(page);
  expect(await wackeln(page, key, () => tu(page, { art: 'senden' }))).toBeLessThanOrEqual(1);
  await expect(page.getByRole('region', { name: 'Vorgemerkt' })).toHaveCount(0);
  await expect(neue(page)).toHaveCount(0);
});

/** Chromium zeigt hier keine Bildschirmtastatur: Sie verkleinert nur den sichtbaren Ausschnitt. */
const mockTastatur = (page: Page) =>
  page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: vv });
  });
const showTastatur = (page: Page, hoehe: number) =>
  page.evaluate((h) => {
    const vv = window.visualViewport as unknown as { height: number } & EventTarget;
    vv.height = innerHeight - h;
    vv.dispatchEvent(new Event('resize'));
  }, hoehe);

for (const hand of ['hand', 'handschuh'] as const) {
  test(`„Eintragen“ und Tastatur decken den letzten Eintrag nicht zu, 390 px, ${hand}`, async ({
    page,
  }) => {
    await mockTastatur(page);
    await open(page, { breite: 390, hand });
    await expectAmEnde(page);
    const vorher = await page.evaluate(() => window.scrollY);
    // Ohne Blatt, etwa für ein Feld im offenen Eintrag.
    await showTastatur(page, 300);
    await expect.poll(() => freiUnterLetzter(page)).toBeGreaterThanOrEqual(-1);
    await showTastatur(page, 0);
    await expectAmEnde(page);
    await openEintragen(page);
    const blatt = page.getByRole('complementary', { name: 'Eintragen' });
    await expect(blatt).toBeVisible();
    if (hand === 'hand') {
      await expectAmEnde(page);
      // Der Text wächst, das Blatt mit ihm.
      await blatt.getByRole('textbox').last().fill('Zeile\n'.repeat(12));
      await expectAmEnde(page);
    }
    await blatt.getByRole('textbox').last().focus();
    await showTastatur(page, 300);
    // Mit Tastatur ist das Blatt der ganze Schirm: Frei steht der Eintrag erst wieder danach.
    await showTastatur(page, 0);
    await blatt.getByRole('button', { name: 'Schließen' }).click();
    await expect(blatt).toHaveCount(0);
    await expectAmEnde(page);
    // Höchstens der Rand der Seite unter der letzten Zeile ist dazugekommen.
    await expect
      .poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - vorher))
      .toBeLessThanOrEqual(20);
  });
}

test('wer weiter oben liest, den bewegt „Eintragen“ nicht', async ({ page }) => {
  await open(page, SCHIRME[0]);
  await rolleHoch(page, 900);
  const { key } = await gelesene(page);
  expect(await wackeln(page, key, () => openEintragen(page))).toBeLessThanOrEqual(1);
  await expect(page.getByRole('complementary', { name: 'Eintragen' })).toBeVisible();
});

test('mit der Tastatur: Pfeile zeilenweise, Eingabe öffnet, nichts liegt unter Kopf oder Leiste', async ({
  page,
}) => {
  await open(page, SCHIRME[2]);
  await zeile(page, 1120).focus();
  for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowUp');
  await expect(zeile(page, 1095)).toBeFocused();
  const isFrei = () =>
    page.evaluate(() => {
      const el = document.activeElement!;
      const { left, top, bottom } = el.getBoundingClientRect();
      return [top + 2, bottom - 2].every((y) =>
        el.contains(document.elementFromPoint(left + 5, y)),
      );
    });
  await expect.poll(isFrei).toBe(true);
  await page.keyboard.press('Enter');
  await expect(zeile(page, 1095)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End');
  await expect(zeile(page, 1120)).toBeFocused();
  await expect.poll(isFrei).toBe(true);
  await page.keyboard.press('Home');
  await expect(zeile(page, 1001)).toBeFocused();
  await expect.poll(isFrei).toBe(true);
});

test('nichts bewegt sich weich, und bei 360 px rollt nichts seitwärts', async ({ page }) => {
  await open(page, SCHIRME[0], '?ungelesen=1110');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await rolleHoch(page, 900);
  await tu(page, { art: 'fremd', zahl: 3 });
  await expect(neue(page)).toBeVisible();
  const { key } = await gelesene(page);
  await page.locator(`[data-zeile="${key}"] > .ll-strom-zeile`).click();
  expect(
    await page.evaluate(() => ({
      weich: [...document.querySelectorAll('.ll-strom, .ll-strom *')].filter((e) => {
        const { transitionDuration, animationName, scrollBehavior } = getComputedStyle(e);
        return (
          parseFloat(transitionDuration) > 0.001 ||
          animationName !== 'none' ||
          scrollBehavior !== 'auto'
        );
      }).length,
      seitwaerts: document.documentElement.scrollWidth - innerWidth,
    })),
  ).toEqual({ weich: 0, seitwaerts: 0 });
});

test('ein Verweis führt zum Eintrag statt ans Ende', async ({ page }) => {
  await open(page, SCHIRME[0], '?ziel=1040');
  await expect(zeile(page, 1040)).toBeInViewport({ ratio: 1 });
  await expect(zeile(page, 1120)).not.toBeInViewport();
});

/** Was der Browser für einen Schritt tat, bis er gezeichnet war. Zeiten hingen an der Maschine. */
async function zaehleArbeit(page: Page, tuWas: () => Promise<unknown>) {
  const browser = page.context().browser()!;
  await browser.startTracing(page, { categories: ['devtools.timeline'] });
  const vorher = await page.evaluate(() => window.probeGezeichnet ?? 0);
  await tuWas();
  await page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
  });
  const gezeichnet = (await page.evaluate(() => window.probeGezeichnet ?? 0)) - vorher;
  const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: { name: string; args: { elementCount?: number } }[];
  };
  const stile = traceEvents.filter((e) => e.name === 'UpdateLayoutTree');
  // Ohne ein einziges Ereignis hätte die Aufzeichnung nichts gesehen, und jede Grenze hielte.
  expect(stile.length).toBeGreaterThan(0);
  return { gezeichnet, gestaltet: stile.reduce((n, e) => n + (e.args.elementCount ?? 0), 0) };
}

test('3000 Einträge: Rollen, Neues und Öffnen fassen nur an, was sich ändert', async ({ page }) => {
  await open(page, SCHIRME[2], '?zahl=3000');
  await expectAmEnde(page);
  await rolleHoch(page, 3000);
  const gemessen = await page.evaluate(async () => {
    const bild = () => new Promise((r) => requestAnimationFrame(r));
    const roh = Element.prototype.getBoundingClientRect;
    let zahl = 0;
    Element.prototype.getBoundingClientRect = function () {
      zahl++;
      return roh.call(this);
    };
    const je: number[] = [];
    for (let i = 0; i < 20; i++) {
      zahl = 0;
      window.scrollBy({ top: -120, behavior: 'instant' });
      await bild();
      await bild();
      je.push(zahl);
    }
    Element.prototype.getBoundingClientRect = roh;
    return je;
  });
  // Ruht das Rollen, zieht der Halt der Tabulatortaste nach (`useStromLauf.ts`): Das gehört noch dazu.
  await expect(page.locator('.ll-strom-zeile[tabindex="0"]')).toBeInViewport();
  const alle = await page.locator('*').count();
  const arbeit = {
    wartet: await zaehleArbeit(page, () => tu(page, { art: 'fremd', zahl: 1 })),
    oeffnen: await zaehleArbeit(page, () =>
      page.evaluate(() =>
        document
          .elementsFromPoint(400, 450)
          .find((e) => e.closest('.ll-strom-zeile'))!
          .closest<HTMLElement>('.ll-strom-zeile')!
          .click(),
      ),
    ),
    eigen: await zaehleArbeit(page, () => tu(page, { art: 'eigen' })),
    aeltere: await zaehleArbeit(page, () => tu(page, { art: 'aeltere', zahl: 100 })),
  };
  const werte = JSON.stringify({ alle, gemessen, arbeit });
  test.info().annotations.push({ type: '3000 Einträge', description: werte });
  // Rollen sucht die Zeilen im Bild durch Halbieren: etwa 50 Messungen je Bild, nicht eine je Eintrag.
  expect(Math.max(...gemessen), werte).toBeLessThan(200);
  const ZEILEN = { wartet: 1, oeffnen: 20, eigen: 20, aeltere: 400 };
  for (const [name, { gezeichnet, gestaltet }] of Object.entries(arbeit)) {
    expect
      .soft(gezeichnet, `${name}: gezeichnete Zeilen`)
      .toBeLessThan(ZEILEN[name as keyof typeof ZEILEN]);
    // Was wartet, gibt jedem `li` einmal einen Stil, gut ein Zehntel der Seite. Eine Regel in
    // irgendeinem CSS, die die ganze Seite trifft, brächte hier jeden Schritt auf das Ganze.
    expect.soft(gestaltet, `${name}: neu gestaltete Elemente`).toBeLessThan(alle / 4);
  }
});

for (const { hand, breite, licht } of [
  { hand: 'hand', breite: 390, licht: 'tag' },
  { hand: 'handschuh', breite: 844, licht: 'daemmerung' },
  { hand: 'maus', breite: 1440, licht: 'nacht' },
] as const)
  test(`Ziele, Abstände, Schrift und Kontrast: ${breite} px, ${hand}, ${licht}`, async ({
    page,
  }) => {
    await open(page, { breite, hand }, '?ungelesen=1118', licht);
    await tu(page, { art: 'vormerken' });
    await messeStand(page, { breite, hand, licht }, 'Strom');
    await zeile(page, 1119).click();
    await tu(page, { art: 'fremd', zahl: 3 });
    await expect(neue(page)).toBeVisible();
    await messeStand(page, { breite, hand, licht }, 'offen, Neues wartet');
  });

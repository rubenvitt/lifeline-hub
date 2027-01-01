import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { dialogSteht } from './dialog-kern';
import { ladeInDichte } from './trefflaeche-kern';

// Der Seitenplatz des neuen Rahmens (`src/lebenslinie/bausteine/Seite.tsx`) im echten Browser: ob er
// neben dem Inhalt steht oder an seiner Stelle, ob er zwischen Kopf und Bereichen Platz hat, was
// rollt. Fokus, Adresse und Eingaben prüft Vitest. Gemessen wird die Musterseite
// `lebenslinie-seite-probe.tsx` anstelle von „Material“.
//
// Mutationsproben, je einmal rot gesehen:
//  • `min-width: 1000px` auf 1060 in `Seite.css` → „580 px“
//  • ohne `--ll-platz-tiefer` in `usePlatzHoehe.ts` → „zwischen Kopf und Bereichen“
//  • ohne `isGleicheSeite` in `RollWiederherstellung.tsx` → „rollt nicht“
//  • ohne `scrollTo` in `Seite.tsx` → „Rollstand“
//  • ohne `getRollZiel` in `Seite.tsx`, ohne `isPlatzOffen` in `RollWiederherstellung.tsx` → „erst
//    nach dem Zeichnen kommen“
//  • ohne `platzHerkunft` in `isGleicheSeite` → „verlinkte Akte“
//  • ohne `scrollIntoView` in `Seite.tsx` → „Zeile im Bild“
//  • ohne `raeume` in `Seite.tsx` → „hinter den Alarmen“
//  • ohne die letzte Regel in `Seite.css` → „eine gefüllte Taste“
//  • ohne `isOhneDruck` in `useBlaetter.ts` → „Antwort hinter den Alarmen“ (schließt)
//  • `goOhneDruck` in `Seite.tsx` nur ruft → „Antwort hinter den Alarmen“ (beide)
//  • ohne `isUnterwegs` in `platzAdresse.ts` → „Seite verlassen“ (noch nicht gezeichnet), dazu ohne
//    das Aufräumen von `imBild` in `Seite.tsx` → auch gezeichnet
//  • `laeuft` am Feld, an der Wahl oder an den Tasten der Probe-Seite weg, `gesperrt` statt `laeuft`,
//    ohne `hidden` am Grund im Feld → „Solange gespeichert wird“
//  • ohne `key` am neuen Rahmen in `EinsatzRahmenWahl.tsx` → „in eine andere Übung“
//  • ohne `keepPlatzStand` in `useLinkAuftrag.ts` → „nach einem Filter neben der Akte“

const UEBUNG = 'Übung Seitenplatz';
const ANDERE = 'Übung daneben';
let einsatzId: string;
let andereId: string;
let konto: { benutzername: string; passwort: string };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  const addUebung = async (bezeichnung: string) => {
    const angelegt = await page.request.post('/api/incidents', {
      data: { bezeichnung, einsatzart: 'uebung' },
    });
    expect(angelegt.ok(), await angelegt.text()).toBe(true);
    const id = String(((await angelegt.json()) as { id: number }).id);
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    return id;
  };
  einsatzId = await addUebung(UEBUNG);
  andereId = await addUebung(ANDERE);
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
      body: "export { default } from '/e2e/lebenslinie-seite-probe.tsx';",
    }),
  );
  // Auf den Inhalt wartet die App zwei Sekunden und bleibt dann mit Absicht oben. Wie lange eine Seite
  // unter Last lädt, prüft hier keiner; die Frist selbst hält `RollWiederherstellung.test.tsx`.
  await page.route('**/src/routing/rollGedaechtnis.ts*', async (route) => {
    const antwort = await route.fetch();
    const alt = await antwort.text();
    const body = alt.replace(/(const ROLL_FRIST_MS = )[^;]+;/, '$1600000;');
    expect(body).not.toBe(alt);
    await route.fulfill({ response: antwort, body });
  });
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

async function open(page: Page, breite: number, hoehe: number, dichte: string, suche = '') {
  await page.setViewportSize({ width: breite, height: hoehe });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/material${suche}`, dichte);
  await expect(
    page.getByRole('button', { name: 'Alarme öffnen', includeHidden: true }),
  ).toBeAttached();
}

const platz = (page: Page) => page.locator('.ll-platz');
const inhalt = (page: Page) => page.locator('.ll-seite-inhalt');
const einheit = (page: Page, nr: number) =>
  page.getByRole('button', { name: `Einheit ${nr}`, exact: true });
const rollstand = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const quer = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Ab dem nächsten Einhängen kommen die Einheiten erst mit {@link releaseData}. */
const waitForData = (page: Page) =>
  page.evaluate(() => sessionStorage.setItem('probe-warten', '1'));
const releaseData = (page: Page) =>
  page.evaluate(() => void window.dispatchEvent(new Event('probe-daten')));

/** Der Filter der Liste; unter einer Akte am Handy schaltet ihn nur der Code. */
async function filter(page: Page) {
  await page.evaluate(() =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Nur offene')!.click(),
  );
  await expect(page).toHaveURL(/offen=1/);
  // Die Adresse gilt schon vor dem Zeichnen; ein Neuladen dazwischen merkte sich keinen Rollstand.
  await expect(
    page.locator('button[aria-pressed="true"]', { hasText: 'Nur offene' }),
  ).toBeAttached();
}

const box = async (ziel: Locator) => {
  const b = await ziel.boundingBox();
  if (!b) throw new Error('ohne Kasten');
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/** Der Platz beginnt unter Kopf und Ortszeile und endet über den Bereichen, samt seinem Fuß. */
async function checkHoehe(page: Page, haupttaste: string) {
  const lage = () =>
    page.evaluate((name) => {
      const r = (q: string) => document.querySelector(q)?.getBoundingClientRect();
      const taste = [...document.querySelectorAll('.ll-platz button')].find(
        (b) => (b as HTMLElement).innerText === name,
      )!;
      const { left, top, width, height } = taste.getBoundingClientRect();
      const p = r('.ll-platz')!;
      // Am Handy steht der Kopf der Akte an der Stelle der Ortszeile.
      const ort = document.querySelector('.ll-ort')!;
      const isOrtDa = getComputedStyle(ort).visibility === 'visible';
      const oben = Math.max(
        r('.ll-rahmen-oben')!.bottom,
        isOrtDa ? ort.getBoundingClientRect().bottom : 0,
      );
      const unten = r('.ll-rahmen-unten')?.top ?? innerHeight;
      return {
        oben: Math.abs(p.top - oben) <= 1,
        unten: Math.abs(p.bottom - unten) <= 1,
        fussFrei: taste.contains(document.elementFromPoint(left + width / 2, top + height / 2)),
      };
    }, haupttaste);
  await expect.poll(lage).toEqual({ oben: true, unten: true, fussFrei: true });
}

for (const [breite, dichte] of [
  [1440, 'kompakt'],
  [1280, 'handschuh'],
] as const) {
  test(`${breite} px, ${dichte}: daneben, zwischen Kopf und Bereichen, auch gerollt`, async ({
    page,
  }) => {
    await open(page, breite, 800, dichte);
    await einheit(page, 3).click();
    await expect(page.getByRole('complementary', { name: 'Einheit 3' })).toBeFocused();
    const p = await box(platz(page));
    const i = await box(inhalt(page));
    expect(p.width).toBe(420);
    expect(p.rechts).toBe(breite);
    expect(i.rechts).toBeLessThanOrEqual(p.x);
    expect(await quer(page)).toBe(0);
    await checkHoehe(page, 'Rückmeldung eintragen');
    await page.evaluate(() => window.scrollTo(0, 25));
    await checkHoehe(page, 'Rückmeldung eintragen');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await checkHoehe(page, 'Rückmeldung eintragen');
  });
}

for (const [breite, dichte] of [
  [390, 'komfortabel'],
  [390, 'handschuh'],
  [820, 'komfortabel'],
] as const) {
  test(`${breite} px, ${dichte}: an Stelle des Inhalts, dieser ist weder zu sehen noch zu erreichen`, async ({
    page,
  }) => {
    await open(page, breite, 844, dichte);
    await einheit(page, 3).click();
    const akte = page.getByRole('complementary', { name: 'Einheit 3' });
    await expect(akte).toBeFocused();
    const p = await box(platz(page));
    expect([p.x, p.width]).toEqual([0, breite]);
    await expect(inhalt(page)).toHaveAttribute('inert', '');
    await expect(inhalt(page)).toBeHidden();
    expect(await quer(page)).toBe(0);
    await expect(page.locator('.ll-ort')).toBeVisible({ visible: breite >= 768 });
    await checkHoehe(page, 'Rückmeldung eintragen');
    // Der Rückweg steht vorn.
    const zurueck = page.getByRole('button', { name: 'zurück', exact: true });
    expect((await box(zurueck)).x).toBeLessThan(
      (await box(akte.getByRole('heading', { name: 'Einheit 3' }))).x,
    );
    await zurueck.click();
    await expect(inhalt(page)).toBeVisible();
    await expect(einheit(page, 3)).toBeFocused();
  });
}

test('daneben nur, solange dem Inhalt 580 px bleiben; Bausteine messen ihre eigene Fläche', async ({
  page,
}) => {
  await open(page, 1400, 800, 'kompakt', '?einheit=2');
  await expect(platz(page)).toBeVisible();
  const messe = async (seite: number) => {
    const fenster = seite + (seite < 720 ? 24 : 48); // samt der Polsterung ringsum
    await page.setViewportSize({ width: fenster, height: 800 });
    await expect.poll(() => page.locator('.ll-seite').evaluate((e) => e.clientWidth)).toBe(seite);
    return page.evaluate(() => {
      const richtung = (q: string) => getComputedStyle(document.querySelector(q)!).flexDirection;
      const i = document.querySelector('.ll-seite-inhalt')!;
      return {
        inhalt: Math.round(i.getBoundingClientRect().width),
        sichtbar: getComputedStyle(i).visibility,
        inert: i.hasAttribute('inert'),
        tafelInhalt: richtung('.ll-seite-inhalt .ll-tafel-flaeche'),
        tafelAkte: richtung('.ll-platz .ll-tafel-flaeche'),
      };
    });
  };
  // In 580 px stehen die Spalten der Tafel nebeneinander, in den 420 px der Akte untereinander.
  await expect
    .poll(() => messe(1000))
    .toEqual({
      inhalt: 580,
      sichtbar: 'visible',
      inert: false,
      tafelInhalt: 'row',
      tafelAkte: 'column',
    });
  await expect
    .poll(() => messe(999))
    .toMatchObject({ inhalt: 999, sichtbar: 'hidden', inert: true, tafelAkte: 'row' });
  await expect
    .poll(() => messe(540))
    .toMatchObject({ sichtbar: 'hidden', inert: true, tafelInhalt: 'column', tafelAkte: 'column' });
  await expect.poll(() => messe(1000)).toMatchObject({ sichtbar: 'visible', inert: false });
});

test('Öffnen, Wechsel, Zurück und Schließen: Die Seite daneben rollt nicht', async ({ page }) => {
  await open(page, 1440, 800, 'kompakt');
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => rollstand(page)).toBe(400);
  await einheit(page, 15).click();
  await expect(page.getByRole('complementary', { name: 'Einheit 15' })).toBeFocused();
  await einheit(page, 17).click();
  await expect(page.getByRole('complementary', { name: 'Einheit 17' })).toBeFocused();
  expect(await rollstand(page)).toBe(400);
  await page.goBack();
  await expect(page.getByRole('complementary', { name: 'Einheit 15' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(platz(page)).toBeHidden();
  await expect(page).toHaveURL(/\/material$/);
  expect(await rollstand(page)).toBe(400);
  await page.goForward();
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Einheit 15' })).toBeVisible();
});

test('am Handy steht die Liste nach „zurück“ auf ihrem Rollstand, auch wenn die Akte rollte', async ({
  page,
}) => {
  await open(page, 390, 844, 'komfortabel');
  await page.evaluate(() => window.scrollTo(0, 700));
  await expect.poll(() => rollstand(page)).toBe(700);
  await einheit(page, 14).click();
  await expect(page.getByRole('complementary', { name: 'Einheit 14' })).toBeFocused();
  await page.getByText('Zeile 3', { exact: true }).hover();
  await page.mouse.wheel(0, 300);
  await expect
    .poll(() => page.locator('.ll-platz .ll-akte-inhalt').evaluate((e) => e.scrollTop))
    .toBeGreaterThan(0);
  expect(await rollstand(page)).toBe(700);
  // Über dem Kopf der Akte rollt das Fenster unter ihr weiter.
  await page.getByRole('heading', { name: 'Einheit 14' }).hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => rollstand(page)).toBeGreaterThan(700);
  await page.getByRole('button', { name: 'zurück', exact: true }).click();
  await expect(einheit(page, 14)).toBeFocused();
  expect(await rollstand(page)).toBe(700);
});

for (const weg of ['neu geladen', 'von einer anderen Seite zurück'] as const) {
  test(`am Handy hält der Rollstand auch, wenn die Daten erst nach dem Zeichnen kommen: ${weg}`, async ({
    page,
  }) => {
    await open(page, 390, 844, 'komfortabel');
    await waitForData(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => rollstand(page)).toBe(900);
    await einheit(page, 18).click();
    const akte = page.getByRole('complementary', { name: 'Einheit 18' });
    await expect(akte).toBeFocused();
    if (weg === 'neu geladen') await page.reload();
    else {
      await page.getByRole('button', { name: 'Zur anderen Seite' }).click();
      await expect(inhalt(page)).toHaveCount(0);
      await page.goBack();
    }
    await expect(inhalt(page)).toBeVisible();
    await expect(einheit(page, 18)).toHaveCount(0);
    await releaseData(page);
    await expect(akte).toBeFocused();
    await page.getByRole('button', { name: 'zurück', exact: true }).click();
    await expect(inhalt(page)).toBeVisible();
    await expect(einheit(page, 18)).toBeFocused();
    expect(await rollstand(page)).toBe(900);
  });
}

for (const [breite, dichte, weg] of [
  [1440, 'kompakt', 'von einer anderen Seite zurück'],
  [390, 'komfortabel', 'von einer anderen Seite zurück'],
  [390, 'komfortabel', 'neu geladen'],
] as const) {
  test(`${breite} px: nach einem Filter neben der Akte hält der Rollstand auch ${weg}`, async ({
    page,
  }) => {
    await open(page, breite, 844, dichte);
    await waitForData(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => rollstand(page)).toBe(900);
    await einheit(page, 22).click();
    const akte = page.getByRole('complementary', { name: 'Einheit 22' });
    await expect(akte).toBeFocused();
    await filter(page);
    if (weg === 'neu geladen') await page.reload();
    else {
      await page.getByRole('button', { name: 'Zur anderen Seite' }).click();
      await expect(inhalt(page)).toHaveCount(0);
      await page.goBack();
    }
    await expect(inhalt(page)).toBeVisible();
    await expect(einheit(page, 22)).toHaveCount(0);
    await releaseData(page);
    await expect(akte).toBeFocused();
    // Neben der Liste bräche eine frühere Taste die Wiederherstellung ab, wie auf jeder Seite.
    if (breite === 1440) await expect.poll(() => rollstand(page)).toBe(900);
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/material\?offen=1$/);
    await expect(einheit(page, 22)).toBeFocused();
    expect(await rollstand(page)).toBe(900);
  });
}

for (const [breite, dichte] of [
  [1440, 'kompakt'],
  [390, 'komfortabel'],
] as const) {
  for (const [taste, ziel, danach] of [
    ['Rückmeldung eintragen', /\/material$/, null],
    ['Eintragen und nächste', /\?einheit=15$/, 'Einheit 16'],
  ] as const) {
    test(`${breite} px, Antwort hinter den Alarmen, „${taste}“: Sie bleiben, bis jemand drückt`, async ({
      page,
    }) => {
      await open(page, breite, 844, dichte);
      await page.evaluate(() => window.scrollTo(0, 500));
      await expect.poll(() => rollstand(page)).toBe(500);
      await einheit(page, 15).click();
      await page.getByRole('textbox', { name: 'Bemerkung' }).fill('Funk gestört');
      await page.getByRole('button', { name: taste }).click();
      const zeichen = page
        .locator('[data-lfh="ll-rahmen-kopf"]')
        .getByRole('button', { name: /^Alarme/ });
      // Nicht `click()`: Playwright rollte dafür die Seite, obwohl der Kopf klebt.
      const { x, y, width, height } = await box(zeichen);
      await page.mouse.click(x + width / 2, y + height / 2);
      const alarme = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
      await expect(alarme).toBeFocused();
      await page.evaluate(() => void window.dispatchEvent(new Event('probe-gespeichert')));
      await expect(page).toHaveURL(ziel);
      await expect(page.locator('.ll-akte-titel', { hasText: /^Einheit 15$/ })).toHaveCount(0);
      await expect(alarme).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(alarme).toHaveCount(0);
      await expect(zeichen).toBeFocused();
      if (danach) {
        await expect(page.getByRole('complementary', { name: danach })).toBeVisible();
        await page
          .locator('.ll-platz')
          .getByRole('button', { name: /^(Schließen|zurück)$/ })
          .click();
        await expect(einheit(page, 16)).toBeFocused();
      }
      await expect(platz(page)).toBeHidden();
      expect(await rollstand(page)).toBe(500);
      // Das Eingetragene ist gespeichert, nicht mehr Entwurf.
      await einheit(page, 15).click();
      await expect(page.getByRole('textbox', { name: 'Bemerkung' })).toHaveValue('');
    });
  }
}

/** Jeder Kasten im Platz, der Fläche hat, in der Reihenfolge des Baums. */
const kaesten = (page: Page) =>
  platz(page).evaluate((p) =>
    [...p.querySelectorAll('*')]
      .map((e) => [e, e.getBoundingClientRect()] as const)
      .filter(([, { width, height }]) => width > 0 && height > 0)
      .map(([e, { x, y, width, height }]) => `${e.tagName} ${[x, y, width, height].join(' ')}`),
  );

for (const [breite, dichte] of [
  [1440, 'kompakt'],
  [1440, 'handschuh'],
  [390, 'handschuh'],
] as const) {
  test(`${breite} px, ${dichte}: Solange gespeichert wird, ist alles gesperrt, die Taste sagt es, und nichts rückt`, async ({
    page,
  }) => {
    await open(page, breite, 844, dichte);
    await einheit(page, 15).click();
    const feld = page.getByRole('textbox', { name: 'Bemerkung' });
    const ruhig = page.getByRole('radio', { name: 'ruhig' });
    const haupt = page.getByRole('button', { name: 'Rückmeldung eintragen' });
    const naechste = page.getByRole('button', { name: 'Eintragen und nächste' });
    const checkGesperrt = async (isGesperrt: boolean) => {
      await expect(feld).toBeEditable({ editable: !isGesperrt });
      await expect(
        platz(page).getByText('Wird gespeichert', { exact: true }).filter({ visible: true }),
      ).toHaveCount(isGesperrt ? 1 : 0);
      for (const ziel of [ruhig, haupt, naechste])
        await expect(ziel).toBeEnabled({ enabled: !isGesperrt });
      for (const ziel of [feld, ruhig, haupt])
        await expect(ziel).toHaveAccessibleDescription(
          isGesperrt ? 'Wird gespeichert' : /^(?!Wird)/,
        );
    };
    await feld.fill('Funk gestört');
    await page.getByRole('radio', { name: 'angespannt' }).click();
    await checkGesperrt(false);
    const vorher = await kaesten(page);
    await haupt.click();
    await checkGesperrt(true);
    // Weder die Taste unter dem Finger noch etwas darunter, und der Fokus bleibt an ihr.
    expect(await kaesten(page)).toEqual(vorher);
    await expect(haupt).toBeFocused();
    expect(await quer(page)).toBe(0);

    // Geschlossen und wieder geöffnet ist es dasselbe Speichern.
    await page.keyboard.press('Escape');
    await expect(platz(page)).toBeHidden();
    await einheit(page, 15).click();
    await checkGesperrt(true);
    await expect(feld).toHaveValue('Funk gestört');

    await page.evaluate(() => void window.dispatchEvent(new Event('probe-abgelehnt')));
    await expect(page.getByRole('alert')).toHaveText('Nicht gespeichert');
    await checkGesperrt(false);
    await feld.fill('Funk wieder da');
    // Die andere Taste: Dieselbe nimmt 400 ms nach ihrem letzten Druck nichts an.
    await naechste.click();
    await checkGesperrt(true);
    await page.evaluate(() => void window.dispatchEvent(new Event('probe-gespeichert')));
    await expect(page.getByRole('complementary', { name: 'Einheit 16' })).toBeFocused();
    await checkGesperrt(false);
    await page.keyboard.press('Escape');
    await expect(platz(page)).toBeHidden();
    await einheit(page, 15).click();
    await expect(feld).toHaveValue('');
    await checkGesperrt(false);
  });
}

for (const taste of ['Rückmeldung eintragen', 'Eintragen und nächste']) {
  for (const isGezeichnet of [true, false]) {
    test(`Seite verlassen, dann erst die Antwort auf „${taste}“: Niemand wird zurückgeholt (${isGezeichnet ? 'gezeichnet' : 'noch nicht gezeichnet'})`, async ({
      page,
    }) => {
      await open(page, 1440, 844, 'kompakt');
      await einheit(page, 15).click();
      const bemerkung = page.getByRole('textbox', { name: 'Bemerkung' });
      await bemerkung.fill('Funk gestört');
      await page.getByRole('button', { name: taste }).click();
      await page.evaluate(async (isWarten) => {
        const gespeichert = () => void window.dispatchEvent(new Event('probe-gespeichert'));
        const weg = [...document.querySelectorAll('button')].find(
          (b) => b.textContent === 'Zur anderen Seite',
        )!;
        weg.click();
        // Die Adresse gilt vor dem Bild.
        while (!window.location.search.includes('alt')) await Promise.resolve();
        if (!weg.isConnected) throw new Error('schon gezeichnet');
        while (isWarten && weg.isConnected) await new Promise(requestAnimationFrame);
        gespeichert();
      }, isGezeichnet);
      await expect(inhalt(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\?alt$/);
      // Zurück steht die Akte wieder offen, leer.
      await page.goBack();
      await expect(page).toHaveURL(/\?einheit=14$/);
      await expect(bemerkung).toHaveValue('');
    });
  }
}

for (const hasFrage of [false, true]) {
  test(`in eine andere Übung geht kein Entwurf mit${hasFrage ? '; vorher fragt die Akte nach' : ''}`, async ({
    page,
  }) => {
    await open(page, 1440, 844, 'kompakt');
    if (hasFrage) await page.evaluate(() => sessionStorage.setItem('probe-frage', '1'));
    const kopf = page.locator('[data-lfh="ll-rahmen-kopf"]');
    const expectUebung = async (name: string, id: string) => {
      await expect(page).toHaveURL(new RegExp(`/einsaetze/${id}/material(\\?|$)`));
      await expect(kopf.getByRole('button', { name: `Einsatz ${name}` })).toBeVisible();
      await expect(einheit(page, 15)).toBeVisible();
    };
    const choose = async (name: string, id: string) => {
      await kopf.getByRole('button', { name: /^Einsatz / }).click();
      await page
        .getByRole('navigation', { name: 'Einsatz wechseln' })
        .locator(`a[href^="/einsaetze/${id}?"]`)
        .click();
      await expectUebung(name, id);
    };
    // Beim ersten Besuch trennt ein Gerippe die beiden, danach nicht mehr.
    await choose(ANDERE, andereId);
    await choose(UEBUNG, einsatzId);
    await expect(kopf.getByRole('button', { name: `Einsatz ${UEBUNG}` })).toBeFocused();

    await einheit(page, 15).click();
    const bemerkung = page.getByRole('textbox', { name: 'Bemerkung' });
    await bemerkung.fill('Funk gestört');
    // „Zurück“ über die Akte hinweg: dieselbe Seite, nur die andere Übung. Der Weg über das Menü
    // führt über die Weiche der Module und hängt die Seite dabei ohnehin aus.
    const goZurueck = () => page.evaluate(() => window.history.go(-2));
    await goZurueck();
    if (hasFrage) {
      const frage = await dialogSteht(page, 'Ungespeicherte Änderungen');
      await frage.getByRole('button', { name: 'Bleiben' }).click();
      await expect(frage).toBeHidden();
      await expectUebung(UEBUNG, einsatzId);
      await expect(page).toHaveURL(/\?einheit=14$/);
      await expect(bemerkung).toHaveValue('Funk gestört');
      await expect(bemerkung).toBeFocused();
      await goZurueck();
      await dialogSteht(page, 'Ungespeicherte Änderungen');
      await frage.getByRole('button', { name: 'Verwerfen' }).click();
    }
    await expectUebung(ANDERE, andereId);
    await expect(platz(page)).toBeHidden();
    await einheit(page, 15).click();
    await expect(page.getByRole('complementary', { name: 'Einheit 15' })).toBeFocused();
    await expect(bemerkung).toHaveValue('');
  });
}

test('neben einer verlinkten Akte und nach einem Filter rollt die Liste beim Öffnen nicht', async ({
  page,
}) => {
  await open(page, 1440, 800, 'kompakt', '?einheit=1');
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => rollstand(page)).toBe(400);
  await einheit(page, 15).click();
  await expect(page.getByRole('complementary', { name: 'Einheit 15' })).toBeFocused();
  expect(await rollstand(page)).toBe(400);
  await filter(page);
  await einheit(page, 17).click();
  await expect(page.getByRole('complementary', { name: 'Einheit 17' })).toBeFocused();
  expect(await rollstand(page)).toBe(400);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/material\?offen=1$/);
  await expect(einheit(page, 17)).toBeFocused();
  expect(await rollstand(page)).toBe(400);
});

test('am Handy steht nach einem Link und „zurück“ die Zeile im Bild', async ({ page }) => {
  await open(page, 390, 844, 'komfortabel', '?einheit=35');
  await page.getByRole('button', { name: 'zurück', exact: true }).click();
  await expect(einheit(page, 36)).toBeFocused();
  await expect(einheit(page, 36)).toBeInViewport({ ratio: 1 });
  // Auch nicht unter der Leiste der Bereiche: Dort landete der Druck auf ihr.
  await einheit(page, 36).click({ trial: true });
});

test('eine Akte hinter den Alarmen drängt sich nicht vor; ein Druck auf ihre Zeile holt sie', async ({
  page,
}) => {
  await open(page, 1440, 800, 'kompakt');
  await waitForData(page);
  await page.goto(`/einsaetze/${einsatzId}/material?einheit=4`);
  await page.getByRole('button', { name: 'Alarme öffnen' }).click();
  const alarme = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
  await expect(alarme).toBeFocused();
  await releaseData(page);
  const akte = page.getByRole('complementary', { name: 'Einheit 5' });
  await expect(page.locator('.ll-akte-titel', { hasText: 'Einheit 5' })).toBeAttached();
  await expect(alarme).toBeFocused();
  await expect(akte).toHaveCount(0);
  await einheit(page, 5).click();
  await expect(alarme).toHaveCount(0);
  await expect(akte).toBeFocused();
});

test('Alarme verdrängen die Akte, und immer ist nur eine Taste gefüllt', async ({ page }) => {
  await open(page, 1440, 800, 'kompakt');
  const gefuellt = () =>
    page.evaluate(() => {
      const probe = document.createElement('i');
      document.querySelector('.ll-platz')!.append(probe);
      probe.style.color = 'var(--ll-taste)';
      const farbe = getComputedStyle(probe).color;
      probe.remove();
      return [...document.querySelectorAll<HTMLElement>('.ll-rahmen .ll-taste')]
        .filter((t) => t.checkVisibility({ visibilityProperty: true }))
        .filter((t) => getComputedStyle(t).backgroundColor === farbe)
        .map((t) => t.innerText);
    });
  expect(await gefuellt()).toEqual(['Einheit bilden']);
  await einheit(page, 2).click();
  await page.getByRole('textbox', { name: 'Bemerkung' }).fill('Funk gestört');
  expect(await gefuellt()).toEqual(['Rückmeldung eintragen']);
  await page.getByRole('button', { name: 'Alarme öffnen' }).click();
  await expect(page.getByRole('complementary', { name: 'Alarme und Eingänge' })).toBeFocused();
  await expect(page.getByRole('complementary', { name: 'Einheit 2' })).toHaveCount(0);
  expect(await gefuellt()).toEqual(['Alarm öffnen']);
  await checkHoehe(page, 'Alarm öffnen');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Bemerkung' })).toHaveValue('Funk gestört');
  expect(await gefuellt()).toEqual(['Rückmeldung eintragen']);
});

for (const [breite, dichte] of [
  [1440, 'kompakt'],
  [390, 'handschuh'],
] as const) {
  test(`alte Seite, ${breite} px: Alarme liegen an derselben Stelle, nichts rückt`, async ({
    page,
  }) => {
    await open(page, breite, 844, dichte, '?alt');
    const knopf = page.getByRole('button', { name: 'Alarme öffnen' });
    const vorher = await box(knopf);
    await knopf.click();
    await expect(page.getByRole('complementary', { name: 'Alarme und Eingänge' })).toBeFocused();
    const p = await box(platz(page));
    expect(p.rechts).toBe(breite);
    expect(p.width).toBe(breite < 768 ? breite : 420);
    expect(await box(page.locator('text=Alarme öffnen'))).toEqual(vorher);
    expect(await quer(page)).toBe(0);
    await checkHoehe(page, 'Alarm öffnen');
    await page.evaluate(() => window.scrollTo(0, 500));
    await checkHoehe(page, 'Alarm öffnen');
    await page.keyboard.press('Escape');
    await expect(platz(page)).toHaveCount(0);
  });
}

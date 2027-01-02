import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  drueckeBis,
  expectGanzImBild,
  ladeInUmstaenden,
  messeStand,
  type Umstaende,
} from './lebenslinie-kern';
import { durchreichen } from './netz-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

// Verschieben, Fahrzeugstatus und Entlassen auf der Kräfteseite des neuen Rahmens: was nur der echte
// Browser zeigt. Ob alles ohne Rollen zu treffen ist, ob eine Quittung etwas zudeckt, und das Ziehen.
// Was gesendet wird, Konflikte und Sperren prüft `src/lebenslinie/kraefte/Umgliedern.test.tsx`.
//
// Mutationsproben, je einmal rot gesehen:
//  • ohne `min-height` an `.ll-tafel-ziel` → „Zielhöhe … „Abschnitt 2“: 27.19 statt 72“
//  • Fuß weicht der Rückfrage nicht (`Akte.css`) → „Trupp 1 entlassen“ 0,63 im Bild (1280, Handschuh)
//  • die Akte bleibt nach der Zielwahl gerollt → „Zurücknehmen“ 0 im Bild (390 und 1280 mit Handschuh)
//  • ohne die schmaleren Ränder am Handy quer (`Akte.css`) → „Zurücknehmen“ 0,84 im Bild
//  • Tasten am Rand der Tafel ohne `wiederholbar` → der zweite schnelle Druck führt nicht weiter
//  • Fuß weicht der offenen Angabe nicht (`Akte.css`) → „Verschieben“ steht noch da
//  • `gap: 0 …` an `.ll-rueckweg` → „Zurücknehmen“ hält 1,2 statt 16 px Abstand (390, Handschuh)
//  • Fuß weicht auch mit einer Meldung → die Konfliktfrage ist verborgen
//  • Loslassen ruft nichts → keine Quittung; mit dem Riegel der Zielwahl → der Klick danach öffnet nichts

let admin: Page;
let konto: Konto;
/** Je Test ein eigener Einsatz: Hier verschiebt jeder. */
let einsatz: string;
let trupp: number;

test.beforeAll(async ({ browser }) => {
  admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
});

test.afterAll(() => admin.close());

const post = async (pfad: string, data: object) => {
  const r = await admin.request.post(pfad, { data });
  expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
  return ((await r.json()) as { id: number }).id;
};

test.beforeEach(async ({ page }) => {
  einsatz = String(
    await post('/api/incidents', { bezeichnung: 'Übung Verschieben', einsatzart: 'uebung' }),
  );
  await mitgliedEintragen(admin, einsatz, konto.id, 'fuehrungspersonal');
  const basis = `/api/incidents/${einsatz}`;
  for (const nr of [1, 2, 3, 4, 5]) {
    const abschnitt_id = await post(`${basis}/sectors`, { name: `Abschnitt ${nr}` });
    // Der letzte bleibt leer: Auch dorthin geht es.
    if (nr === 5) break;
    const id = await post(`${basis}/units`, { name: `Trupp ${nr}`, abschnitt_id });
    if (nr === 1) trupp = id;
  }
  const wagen = await post(`${basis}/vehicles`, { adhoc: { funkrufname: 'Musterstadt 83-1' } });
  const zugeordnet = await admin.request.put(`${basis}/units/${trupp}/vehicles/${wagen}`);
  expect(zugeordnet.ok(), await zugeordnet.text()).toBe(true);
  await benachrichtigungenQuittieren(konto);
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const oeffne = async (page: Page, u: Umstaende, mitAkte = true) => {
  await ladeInUmstaenden(
    page,
    `/einsaetze/${einsatz}/kraefteuebersicht${mitAkte ? `?einheit=${trupp}` : ''}`,
    u,
  );
  const akte = page.locator('[data-vorn] .ll-akte');
  const taste = (name: string | RegExp) => akte.getByRole('button', { name });
  await expect(mitAkte ? taste(/83-1/) : block(page)).toBeVisible();
  return { akte, taste };
};
const block = (page: Page) =>
  page.locator('.ll-tafel').getByRole('button', { name: 'Trupp 1', exact: true });
const kopfZiel = (page: Page, name: string) =>
  page.locator('.ll-tafel').getByRole('button', { name, exact: true });
/** Ohne dass jemand rollt: ganz im Bild, und nichts liegt darüber. */
const expectTreffbar = async (taste: Locator) => {
  await expectGanzImBild(taste, 1);
  const isFrei = await taste.evaluate((t) => {
    const { left, right, top, bottom } = t.getBoundingClientRect();
    return [top + 3, bottom - 3].every((y) =>
      t.contains(document.elementFromPoint((left + right) / 2, y)),
    );
  });
  expect(isFrei, 'Die Taste nimmt den Druck an').toBe(true);
};
const expectVerschobenNach = async (page: Page, name: string) => {
  await expect(page.getByRole('status', { name: 'Quittung' })).toContainText(`Trupp 1 → ${name}`);
  const r = await page.request.get(`/api/incidents/${einsatz}/units`);
  const sektoren = await page.request.get(`/api/incidents/${einsatz}/sectors`);
  const ziel = ((await sektoren.json()) as { id: number; name: string }[]).find(
    (s) => s.name === name,
  )!;
  const einheiten = (await r.json()) as { id: number; abschnitt_id: number }[];
  expect(einheiten.find((e) => e.id === trupp)!.abschnitt_id).toBe(ziel.id);
};

const UMSTAENDE = [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 390, hand: 'handschuh', licht: 'nacht' },
  { breite: 820, hand: 'hand', licht: 'daemmerung' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'daemmerung' },
] satisfies Umstaende[];

for (const u of UMSTAENDE)
  test(`Zielwahl: Maße, jedes Ziel erreichbar, das Ergebnis mit Rückweg im Bild: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const { akte, taste } = await oeffne(page, u);
    await expectTreffbar(taste('Verschieben'));
    await taste('Verschieben').click();
    await expectTreffbar(akte.getByRole('radio', { name: 'Abschnitt 2' }));
    await messeStand(page, u, 'Zielwahl');
    await akte.getByRole('radio', { name: 'Abschnitt 5' }).click();
    await expectVerschobenNach(page, 'Abschnitt 5');
    await expectTreffbar(taste('Zurücknehmen'));
    await expectTreffbar(taste('Verschieben'));
    // Am Rechner liegt sie auf den Feldern der Schreibzeile; ein Druck auf sie gibt sie frei.
    const quittung = page.getByRole('status', { name: 'Quittung' });
    if (u.hand === 'maus')
      await drueckeBis(quittung.getByText('Trupp 1 → Abschnitt 5'), () =>
        expect(quittung).toHaveText('', { timeout: 1000 }),
      );
    await messeStand(page, u, 'verschoben');
  });

for (const u of UMSTAENDE)
  test(`Status und Entlassen: Maße, Folge und zweite Handlung im Bild: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const { akte, taste } = await oeffne(page, u);
    await taste(/83-1/).click();
    await expect(akte.getByRole('radio').first()).toBeVisible();
    await messeStand(page, u, 'Status');
    await taste('Abbrechen').scrollIntoViewIfNeeded();
    await expectTreffbar(taste('Abbrechen'));
    await taste('Abbrechen').click();
    await taste('Trupp 1 entlassen').click();
    await expect(akte.getByRole('alert')).toContainText('83-1 verlässt den Einsatz');
    await expectTreffbar(akte.getByRole('alert'));
    await expectTreffbar(taste('Trupp 1 entlassen'));
    await expectTreffbar(taste('Behalten'));
    await messeStand(page, u, 'Entlassen');
  });

for (const { height, ...u } of [
  { breite: 844, hand: 'hand', licht: 'tag', height: 390 },
  { breite: 1280, hand: 'maus', licht: 'daemmerung', height: 480 },
] satisfies (Umstaende & { height: number })[])
  test(`Am niedrigen Schirm deckt die Quittung kein Ziel der Akte zu: ${u.breite}×${height}`, async ({
    page,
  }) => {
    const { akte, taste } = await oeffne(page, u);
    await page.setViewportSize({ width: u.breite, height });
    await taste('Verschieben').click();
    await akte.getByRole('radio', { name: 'Abschnitt 5' }).click();
    await expectVerschobenNach(page, 'Abschnitt 5');
    await expectTreffbar(taste('Zurücknehmen'));
    await expectTreffbar(taste('Verschieben'));
    await expectTreffbar(taste('Rückmeldung eintragen'));
    await taste('Zurücknehmen').click();
    await expectVerschobenZurueck(page);
  });

/** Am Handy quer und mit Handschuh am Rechner bleibt dem Inhalt der Akte am wenigsten. */
const ENG = [
  { breite: 844, hand: 'hand', licht: 'tag', height: 390, ganz: 1 },
  { breite: 1280, hand: 'handschuh', licht: 'tag', height: 720, ganz: 3 },
] satisfies (Umstaende & { height: number; ganz: number })[];

for (const { height, ganz, ...u } of ENG)
  test(`Offene Statuswahl: Der Fuß macht ihr Platz, „Abbrechen“ bleibt erreichbar: ${u.breite}×${height}`, async ({
    page,
  }) => {
    const { akte, taste } = await oeffne(page, u);
    await page.setViewportSize({ width: u.breite, height });
    await taste(/83-1/).click();
    await expect(akte.getByRole('radio').first()).toBeVisible();
    await expect(taste('Verschieben')).toBeHidden();
    // Ohne zu rollen: so viele Reihen ganz, und auch am Handy quer beginnt eine zweite.
    const reihen = await akte.getByRole('radio').evaluateAll((alle) => {
      const { top, bottom } = alle[0].closest('.ll-akte-inhalt')!.getBoundingClientRect();
      const count = (isDrin: (r: DOMRect) => boolean) =>
        new Set(
          alle
            .map((a) => a.getBoundingClientRect())
            .filter((r) => r.top >= top && isDrin(r))
            .map((r) => Math.round(r.top)),
        ).size;
      return { ganz: count((r) => r.bottom <= bottom), begonnen: count((r) => r.top + 8 < bottom) };
    });
    expect(reihen.ganz).toBeGreaterThanOrEqual(ganz);
    expect(reihen.begonnen).toBeGreaterThanOrEqual(2);
    await taste('Abbrechen').click();
    await expectTreffbar(taste('Verschieben'));
  });

for (const u of UMSTAENDE)
  test(`„Zurücknehmen“ hält Abstand, und die Konfliktfrage steht auch bei offener Statuswahl da: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const { akte, taste } = await oeffne(page, u);
    await taste('Verschieben').click();
    await akte.getByRole('radio', { name: 'Abschnitt 5' }).click();
    await expect(taste('Zurücknehmen')).toBeVisible();
    const abstand = await taste('Zurücknehmen').evaluate((knopf) => {
      const zeile = knopf.closest('.ll-rueckweg')!;
      const text = document.createRange();
      text.selectNodeContents(zeile.firstElementChild!);
      const a = text.getBoundingClientRect();
      const b = knopf.getBoundingClientRect();
      const soll = Number.parseFloat(getComputedStyle(zeile).columnGap);
      return { ist: Math.max(b.left - a.right, b.top - a.bottom), soll };
    });
    expect(abstand.soll).toBeGreaterThan(0);
    expect(abstand.ist).toBeGreaterThanOrEqual(abstand.soll - 0.5);

    // Jemand anderes war schneller, und die Person wählt gerade einen Status.
    await page.route(`**/api/incidents/${einsatz}/units/${trupp}`, async (route) => {
      const sektoren = await admin.request.get(`/api/incidents/${einsatz}/sectors`);
      const drei = ((await sektoren.json()) as { id: number; name: string }[]).find(
        (s) => s.name === 'Abschnitt 3',
      )!;
      await admin.request.patch(`/api/incidents/${einsatz}/units/${trupp}`, {
        data: { abschnitt_id: drei.id },
      });
      await route.continue();
    });
    await taste('Verschieben').click();
    await akte.getByRole('radio', { name: 'Abschnitt 2' }).click();
    await expect(akte.getByRole('alert')).toContainText('geändert: Abschnitt 3');
    // Der Rückweg galt für „Abschnitt 5“; dort steht der Trupp nicht mehr.
    await expect(taste('Zurücknehmen')).toHaveCount(0);
    await taste(/83-1/).click();
    await expect(akte.getByRole('radio').first()).toBeVisible();
    await expect(akte.getByRole('alert')).toBeVisible();
    await expectTreffbar(taste('So lassen'));
    await expectTreffbar(taste('Trotzdem nach Abschnitt 2'));
  });

const expectVerschobenZurueck = async (page: Page) => {
  await expect(page.getByRole('status', { name: 'Quittung' })).toContainText('Zurückgenommen');
  await expect(page.locator('[data-vorn] .ll-akte')).toContainText('Abschnitt 1');
};

for (const { weg, ...u } of [
  { breite: 1440, hand: 'maus', licht: 'tag', weg: 'Maus' },
  { breite: 1440, hand: 'maus', licht: 'tag', weg: 'Tastatur' },
  { breite: 1280, hand: 'handschuh', licht: 'tag', weg: 'Finger' },
] satisfies (Umstaende & { weg: string })[])
  test(`Auch ein Abschnitt hinter „noch N Abschnitte“ ist auf der Tafel ein Ziel: ${weg}`, async ({
    page,
  }) => {
    const { taste } = await oeffne(page, u);
    const tafel = page.locator('.ll-kraefte .ll-tafel');
    const oberkante = async () => (await tafel.boundingBox())!.y;
    const vorher = await oberkante();
    await taste('Verschieben').click();
    expect(await oberkante()).toBe(vorher);
    const ziel = kopfZiel(page, 'Abschnitt 5');
    const weiter = page.getByRole('button', { name: /^noch \d Abschnitte?: .*Abschnitt 5/ });
    // Mit Handschuh steht nur einer da, und die Taste führt je einen weiter.
    for (let nr = 0; nr < 5 && (await weiter.count()) > 0; nr += 1) {
      const text = await weiter.innerText();
      if (weg === 'Tastatur') {
        await weiter.focus();
        await page.keyboard.press('Enter');
      } else await weiter.click();
      await expect(
        page.getByRole('button', { name: /^noch / }).filter({ hasText: text }),
      ).toHaveCount(0);
    }
    if (weg === 'Tastatur') {
      await expectGanzImBild(ziel, 1);
      await ziel.focus();
      await page.keyboard.press('Enter');
    } else {
      await expectTreffbar(ziel);
      await ziel.click();
    }
    await expectVerschobenNach(page, 'Abschnitt 5');
  });

test('Ziehen mit der Maus verschiebt, ein kurzer Klick öffnet nur', async ({ page }) => {
  await oeffne(page, { breite: 1440, hand: 'maus', licht: 'tag' }, false);
  const von = (await block(page).boundingBox())!;
  const nach = (await page.locator('.ll-tafel').getByLabel('Abschnitt 2').boundingBox())!;
  await page.mouse.move(von.x + 20, von.y + von.height / 2);
  await page.mouse.down();
  await page.mouse.move(von.x + 40, von.y + von.height / 2 + 10, { steps: 4 });
  await expect(page.locator('.ll-ablage[data-frei]').first()).toBeVisible();
  await page.mouse.move(nach.x + nach.width / 2, nach.y + 60, { steps: 8 });
  await expect(page.locator('.ll-ablage[data-darueber]')).toHaveCount(1);
  await page.mouse.up();
  await expectVerschobenNach(page, 'Abschnitt 2');
  // Das Loslassen ist kein Klick: Es geht keine Akte auf.
  await expect(page.locator('[data-vorn] .ll-akte')).toHaveCount(0);
  await block(page).click();
  await expect(page.locator('[data-vorn] .ll-akte')).toContainText('Abschnitt 2');
});

test('Eine Ausgabe ohne Antwort bleibt ungewiss, auch wenn jemand vor der Antwort die Seite wechselt', async ({
  page,
}) => {
  const posten = await post(`/api/incidents/${einsatz}/material`, {
    adhoc: { bezeichnung: 'Wolldecke' },
    menge: 50,
    art: 'verbrauchsgut',
    einheit_id: trupp,
  });
  // Der Server bucht; die Antwort geht verloren, sobald die Seite verlassen ist.
  let verlassen!: () => void;
  const isVerlassen = new Promise<void>((r) => (verlassen = r));
  await page.route(
    `**/material/${posten}/movements`,
    async (route) => {
      expect((await durchreichen(route)).ok()).toBe(true);
      await isVerlassen;
      await route.abort('connectionreset');
    },
    { times: 1 },
  );
  const { akte, taste } = await oeffne(page, { breite: 1440, hand: 'maus', licht: 'tag' });
  await akte
    .locator('summary')
    .filter({ hasText: /^Material/ })
    .click();
  await taste(/^Wolldecke ausgeben/).click();
  await akte.getByRole('textbox', { name: 'Wolldecke ausgeben' }).fill('20');
  const gebucht = page.waitForRequest(`**/material/${posten}/movements`);
  await taste('Übernehmen').click();
  await gebucht;
  await page.getByRole('link', { name: 'Material', exact: true }).click();
  await expect(page).toHaveURL(/\/material$/);
  verlassen();
  await expect(page.locator('.ll-rahmen-ablehnung')).toContainText('Ausgabe von 20 ungewiss');
  await page.goBack();
  await expect(taste(/83-1/)).toBeVisible();
  await akte
    .locator('summary')
    .filter({ hasText: /^Material/ })
    .click();
  await expect(akte).toContainText('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben');
});

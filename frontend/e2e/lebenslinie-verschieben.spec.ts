import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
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
    if (u.hand === 'maus') await quittung.getByText('Trupp 1 → Abschnitt 5').click();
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

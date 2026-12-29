import { expect, test, type Locator, type Page } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { saeLage, SEITEN, seitenPfad, type Lage } from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { ladeInDichte, SUBPIXEL } from './trefflaeche-kern';

/**
 * Zahlen über einer Liste stehen am Handy im neuen Rahmen in einer Zeile „Zahl Wort“ (nj8658vv,
 * `components/instrument/Kennzahl.tsx`, `.lfh-zahlenzeile`). Aufbau und Reihenfolge prüft Vitest;
 * hier stehen Höhe, Bildlauf, Zielmaß und die Oberkante des ersten Eintrags.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${lage.einsatzId}/${pfad}`, { data });
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  await sende('material', { adhoc: { bezeichnung: 'Wolldecke' }, menge: 5, art: 'verbrauchsgut' });
  // Eine Marke für den Überblick.
  await sende('reminders', {
    titel: 'Lagemeldung an die Leitstelle',
    faellig_at: new Date(Date.now() + 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
  });
  await sende('personnel', { adhoc: { name: 'Mustermann, Max' } });
  await sende('care/positions', {
    bezeichnung: 'Gesamtschule',
    art: 'notunterkunft',
    kapazitaet_personen: 80,
  });
  await sende('evacuation/districts', {
    bezeichnung: 'Uferstraße 12–40',
    plan_personen: 640,
    plan_erhebung: 'geschaetzt',
  });
  const stunde = 3_600_000;
  const fenster = await sende('catering/time-slots', {
    bezeichnung: 'Mittag Deich',
    von_at: new Date(Date.now() - stunde).toISOString(),
    bis_at: new Date(Date.now() + stunde).toISOString(),
    bedarf_kraefte: 30,
    bedarf_betreute: 10,
    sonderkost: {},
  });
  await sende(`catering/time-slots/${fenster}/distributions`, { menge: 20, sonderkost: {} });
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

const pfad = (name: string) =>
  seitenPfad(
    SEITEN.find((s) => s.name === name)!,
    lage,
  );

interface Zahlen {
  name: string;
  pfad: () => string;
  zeile: (page: Page) => Locator;
}

const BAENDER: readonly Zahlen[] = [
  ['Meldungen', 'Meldungen in Zahlen'],
  ['Material', 'Material in Zahlen'],
  ['Betreuung', 'Unterbringung in Zahlen'],
  ['Evakuierung', 'Räumung in Zahlen'],
  ['Bereitstellungsraum', 'Bereitgestellte Kräfte'],
].map(([name, gruppe]) => ({
  name,
  pfad: () => pfad(name),
  zeile: (page: Page) => page.getByRole('group', { name: gruppe }),
}));
const ALLE: readonly Zahlen[] = [
  ...BAENDER,
  {
    name: 'Betroffene',
    pfad: () => pfad('Betroffene'),
    zeile: (page) => page.getByRole('list', { name: 'Sichtungszahlen' }),
  },
  {
    name: 'Kräfte, Personen',
    pfad: () => `${pfad('Kräfte')}?ansicht=personen`,
    zeile: (page) => page.getByRole('group', { name: 'Fragen zur Lage der Kräfte' }),
  },
];

for (const { width, height, dichte, soll } of [
  { width: 390, height: 844, dichte: 'komfortabel', soll: 48 },
  { width: 360, height: 800, dichte: 'komfortabel', soll: 48 },
  { width: 390, height: 844, dichte: 'handschuh', soll: 72 },
  { width: 360, height: 800, dichte: 'handschuh', soll: 72 },
  { width: 844, height: 390, dichte: 'komfortabel', soll: 48 },
] as const)
  test(`jede Zahlenzeile ist eine Zeile, nur sie rollt, Ziele halten die Stufe: ${width}×${height}, ${dichte}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    for (const z of ALLE)
      await test.step(z.name, async () => {
        await ladeInDichte(page, z.pfad(), dichte);
        const zeile = z.zeile(page);
        await expect(zeile).toBeVisible();
        const mass = await zeile.evaluate(
          (e, { min, rand }) => {
            const kinder = [...e.children].map((k) => k.getBoundingClientRect());
            const mitte = (r: DOMRect) => r.top + r.height / 2;
            // Ein erklärtes Kürzel ist Text, kein Ziel der Stufe (`KuerzelErklaerung`).
            const ziele = [...e.querySelectorAll('a, button:not(.lfh-kuerzel)')].map((k) =>
              k.getBoundingClientRect(),
            );
            return {
              kinder: kinder.length,
              versatz: Math.max(...kinder.map((r) => Math.abs(mitte(r) - mitte(kinder[0])))),
              hoehe: e.getBoundingClientRect().height,
              hasZiele: ziele.length > 0,
              zuKlein: ziele.filter((r) => r.height < min - rand || r.width < min - rand).length,
              zuNah: ziele.slice(1).filter((r, i) => r.left - ziele[i].right < 8 - rand).length,
              ueber: document.documentElement.scrollWidth - innerWidth,
              ueberRand: Math.round(e.getBoundingClientRect().right - innerWidth),
            };
          },
          { min: soll, rand: SUBPIXEL },
        );
        expect.soft(mass.kinder, z.name).toBeGreaterThan(2);
        expect.soft(mass.versatz, `${z.name}: alle auf einer Zeile`).toBeLessThan(2);
        expect.soft(mass, z.name).toMatchObject({ zuKlein: 0, zuNah: 0, ueber: 0 });
        expect.soft(mass.ueberRand, z.name).toBeLessThanOrEqual(0);
        // Ohne Ziel so hoch wie der Text; die Betreuung hält den Platz für „voll/überbelegt“ frei.
        const isHoch = mass.hasZiele || z.name === 'Betreuung' || z.name === 'Meldungen';
        expect.soft(mass.hoehe, z.name).toBeLessThanOrEqual((isHoch ? soll : 26) + SUBPIXEL);
      });
  });

test('was nicht passt, rollt in der Zeile und blendet am Rand aus, am Ende nicht mehr', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await ladeInDichte(page, pfad('Betreuung'), 'komfortabel');
  const zeile = page.getByRole('group', { name: 'Unterbringung in Zahlen' });
  await expect(zeile).toBeVisible();
  const raender = () =>
    zeile.evaluate((e) => {
      const stil = getComputedStyle(e);
      return ['--lfh-rand-links', '--lfh-rand-rechts'].map((n) => stil.getPropertyValue(n));
    });
  expect(await zeile.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(20);
  await expect.poll(raender).toEqual(['0px', '32px']);
  await zeile.evaluate((e) => e.scrollTo({ left: e.scrollWidth }));
  await expect.poll(raender).toEqual(['32px', '0px']);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  // Passt alles, steht kein Rand, der nach mehr aussähe.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(raender).toEqual(['0px', '0px']);
});

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 360, height: 800 },
])
  test(`der erste Eintrag steht hoch im Bild: ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // Personen tragen vor dem ersten Eintrag Fragen, Suche und Gruppenkopf, drei Zeilen: Das passt
    // nicht unter 300, solange zwei davon Ziele sind.
    for (const [ziel, hoechstens, eintrag] of [
      [pfad('Meldungen'), 300, 'main article'],
      [pfad('Betroffene'), 300, '[data-lfh="datensicht-karte"]'],
      [pfad('Betreuung'), 300, '[data-lfh="datensicht-karte"]'],
      [pfad('Evakuierung'), 300, '[data-lfh="datensicht-karte"]'],
      [pfad('Überblick'), 300, '[data-lfh="ueberblick-paneele"] li'],
      [pfad('Material'), 300, '[data-lfh="datensicht-karte"]'],
      [`${pfad('Kräfte')}?ansicht=personen`, 345, '[data-lfh="datensicht-karte"]'],
    ] as const)
      await test.step(ziel, async () => {
        await ladeInDichte(page, ziel, 'komfortabel');
        // „Einsatz starten“ steht nur in einem neuen Einsatz und trägt im Kopf eine Taste (313 px).
        if (ziel.endsWith('ueberblick'))
          await page.getByRole('button', { name: 'Ausblenden', exact: true }).click();
        const erster = page.locator(eintrag).first();
        await expect(erster).toBeVisible();
        await expect
          .poll(async () => (await erster.boundingBox())!.y, `${ziel}: Oberkante`)
          .toBeLessThanOrEqual(hoechstens);
      });
  });

test('eine kurze Aktion steht in der Zeitachse neben dem Text und kostet keine Zeile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ladeInDichte(page, pfad('Verpflegung'), 'komfortabel');
  await page.getByRole('button', { name: /^Ausgaben/ }).click();
  const zeile = page.locator('[data-lfh-eintrag="zeitachse"]').first();
  const aktion = zeile.getByRole('button').first();
  await expect(aktion).toBeVisible();
  const [z, a, t] = await Promise.all([
    zeile.boundingBox(),
    aktion.boundingBox(),
    zeile.locator('[data-lfh="eintrag-text"]').boundingBox(),
  ]);
  expect(a!.x).toBeGreaterThanOrEqual(t!.x + t!.width - 1);
  expect(z!.height).toBeLessThan(80);
});

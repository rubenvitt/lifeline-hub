import { expect, test, type Page } from '@playwright/test';
import {
  inTeilen,
  saeLage,
  SEITEN,
  seiteSteht,
  seitenPfad,
  type Lage,
  type Seite,
} from './handy-seiten-kern';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { anmeldenAls, anmeldenAlsAdmin, benutzerAnlegen, mitgliedEintragen } from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Am Handy steht im neuen Rahmen die Haupttaste einer Seite unten beim Daumen
 * (`components/HauptPlatz.tsx`, nj8658vv). Name, Sperre und Kopf prüft Vitest; hier stehen Lage, Höhe
 * und was sie verdeckt.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await page.close();
});

const seite = (name: string): Seite => SEITEN.find((s) => s.name === name)!;

/** Seiten, deren Taste allein, hinter und zwischen anderen Tasten steht. */
const HAUPT = [
  ['Einsatzabschnitte', 'Abschnitt anlegen'],
  ['Fahrzeuge', 'Fahrzeuge disponieren'],
  ['Betroffene', 'Betroffene erfassen'],
  ['Schäden', 'Schaden erfassen'],
  ['Unfallhilfsstelle', 'In Betrieb nehmen'],
] as const;

const SCHIRME = [
  { width: 390, height: 844, dichte: 'komfortabel' },
  { width: 360, height: 800, dichte: 'komfortabel' },
  { width: 360, height: 640, dichte: 'komfortabel' },
  { width: 844, height: 390, dichte: 'komfortabel' },
  { width: 667, height: 375, dichte: 'komfortabel' },
  { width: 390, height: 844, dichte: 'handschuh' },
  { width: 844, height: 390, dichte: 'handschuh' },
] as const;

const platz = (page: Page) => page.locator('.ll-rahmen-haupt');
const linie = (page: Page) => page.locator('.ll-zeitlinie');

async function open(page: Page, name: string, dichte = 'komfortabel') {
  await ladeInDichte(page, seitenPfad(seite(name), lage), dichte);
  await seiteSteht(page, seite(name), 'neu');
}

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

for (const { width, height, dichte } of SCHIRME)
  test(`steht unten, groß genug und frei: ${width}×${height}, ${dichte}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [name, taste] of HAUPT)
      await test.step(name, async () => {
        await open(page, name, dichte);
        const haupt = page.getByRole('button', { name: taste, exact: true });
        await expect(haupt).toHaveCount(1);
        await expect(platz(page).getByRole('button', { name: taste, exact: true })).toBeVisible();
        const mass = await haupt.evaluate((e) => {
          const { top, bottom, left, right, height, width } = e.getBoundingClientRect();
          const trifft = [left + 2, (left + right) / 2, right - 2].every((x) =>
            e.contains(document.elementFromPoint(x, (top + bottom) / 2)),
          );
          return {
            top,
            bottom,
            height,
            width,
            trifft,
            quer: document.documentElement.scrollWidth - window.innerWidth,
            text: e.scrollWidth - e.clientWidth,
          };
        });
        const mindest = dichte === 'handschuh' ? 72 : 48;
        expect(mass.top).toBeGreaterThanOrEqual((height * 2) / 3);
        expect(mass.bottom).toBeLessThanOrEqual(height);
        expect(mass.height).toBeGreaterThanOrEqual(mindest);
        expect(mass.width).toBeGreaterThanOrEqual(mindest);
        expect(mass.trifft, 'nichts liegt über der Taste').toBe(true);
        expect(mass.quer).toBeLessThanOrEqual(0);
        expect(mass.text, 'die Beschriftung passt').toBeLessThanOrEqual(0);
        await expect(linie(page).filter({ visible: true })).toHaveCount(0);
      });
  });

/** Seiten ohne Haupttaste. Auf allen anderen muss sie stehen, damit der Rundgang nicht leer misst. */
const OHNE_TASTE = [
  'Überblick',
  'Einsatztagebuch',
  'Einsatzdaten',
  // Die neue Seite liest nur; mit dem Erteilen kommt „Auftrag erteilen“ wieder in beide Listen.
  'Aufträge',
  'Kräfte',
  'Lagebild',
  'Lagekarte',
  'Gefahren',
  'Wetter und Pegel',
  'Chat',
  'Fernmeldewesen',
  'Informationstelefon',
  'Einstellungen',
  'Aufnahme',
  'Einheit',
  'Betroffener',
];

for (const { teil, titel } of inTeilen(SEITEN.filter((s) => !OHNE_TASTE.includes(s.name))))
  test(`steht auf jeder Seite ohne Zeichen und in einer Zeile: ${titel}`, async ({ page }) => {
    test.setTimeout(150_000);
    for (const s of teil)
      await test.step(s.name, async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        await ladeInDichte(page, seitenPfad(s, lage), 'komfortabel');
        await seiteSteht(page, s, 'neu');
        const taste = platz(page).locator('button').first();
        await expect(taste).toBeVisible();
        for (const { width, height } of SCHIRME.slice(0, 2)) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
          const { text, zeilen, zeichen } = await taste.evaluate((e) => {
            const texte = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            const bereich = document.createRange();
            bereich.selectNode(texte.nextNode()!);
            return {
              text: e.textContent,
              zeilen: new Set([...bereich.getClientRects()].map((r) => Math.round(r.top))).size,
              zeichen: [...e.querySelectorAll('svg')].filter((x) => x.checkVisibility()).length,
            };
          });
          // 230 px Text neben „Eintragen“ gehen bei 360 nicht.
          const passtNicht = width === 360 && text === 'Lagebesprechung abschließen';
          expect
            .soft({ width, text, zeilen, zeichen })
            .toEqual({ width, text, zeilen: passtNicht ? 2 : 1, zeichen: 0 });
        }
      });
  });

for (const { teil, titel } of inTeilen(SEITEN))
  test(`am schmalsten Handy mit Handschuh liegt keine Taste über der nächsten, und kein Wort zerfällt: ${titel}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 360, height: 800 });
    for (const s of teil)
      await test.step(s.name, async () => {
        await ladeInDichte(page, seitenPfad(s, lage), 'handschuh');
        await seiteSteht(page, s, 'neu');
        const befunde = await page.evaluate(() => {
          const tasten = [
            ...document.querySelectorAll<HTMLElement>(
              '.ll-ort :is(button, a), .ll-rahmen-unten :is(button, a)',
            ),
          ].filter((e) => e.checkVisibility({ visibilityProperty: true }));
          const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
          const r = tasten.map((e) => e.getBoundingClientRect());
          const gefunden: string[] = [];
          tasten.forEach((a, i) => {
            tasten.slice(i + 1).forEach((b, j) => {
              const [x, y] = [r[i], r[i + 1 + j]];
              const breit = Math.min(x.right, y.right) - Math.max(x.left, y.left);
              const hoch = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
              if (breit > 1 && hoch > 1)
                gefunden.push(`${name(a)} über ${name(b)} (${Math.round(breit)} px)`);
            });
            // Ein Wort in zwei Zeilen: Der Bereich um das Wort hat dann zwei Höhen.
            const texte = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
            for (let t = texte.nextNode(); t; t = texte.nextNode())
              for (const wort of (t.textContent ?? '').matchAll(/[^\s/]+/g)) {
                const um = document.createRange();
                um.setStart(t, wort.index);
                um.setEnd(t, wort.index + wort[0].length);
                if (new Set([...um.getClientRects()].map((q) => Math.round(q.top))).size > 1)
                  gefunden.push(`zerfällt: ${wort[0]}`);
              }
          });
          // Neben der Haupttaste bleibt der Abstand der Hand (`--ll-a`, 16 px).
          const haupt = [...document.querySelectorAll('.ll-rahmen-haupt button')].pop();
          const eintragen = document.querySelector('[data-ll-oeffnet="eintragen"]');
          if (haupt && eintragen) {
            const luecke =
              eintragen.getBoundingClientRect().left - haupt.getBoundingClientRect().right;
            if (luecke < 15) gefunden.push(`${Math.round(luecke)} px neben ${name(haupt)}`);
          }
          return gefunden;
        });
        expect.soft(befunde, s.name).toEqual([]);
      });
  });

test('mit Handschuh hochkant stehen Haupttaste, „Eintragen“ und „Bereiche“ in einer Reihe', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const nav = page.getByRole('navigation', { name: 'Bereiche' });
  const ueberblick = nav.getByRole('link', { name: 'Überblick' });
  const measure = async () => {
    const tasten = [
      platz(page).locator('button').first(),
      page.locator('[data-ll-oeffnet="eintragen"]'),
      nav.getByRole('button', { name: /^Bereiche/ }),
    ];
    return Promise.all(tasten.map(async (t) => (await t.boundingBox())!));
  };
  for (const [name] of HAUPT)
    await test.step(name, async () => {
      await open(page, name, 'handschuh');
      await expect(platz(page)).toBeVisible();
      const [haupt, eintragen, bereiche] = await measure();
      for (const m of [haupt, eintragen, bereiche]) {
        expect(m.height).toBe(72);
        expect(m.y).toBe(haupt.y);
        expect(m.width).toBeGreaterThanOrEqual(72);
      }
      expect(haupt.width).toBeGreaterThan(Math.max(eintragen.width, bereiche.width) * 1.5);
      expect(haupt.x, 'sie nimmt den Rest der Breite').toBe(0);
      expect(eintragen.x - haupt.width).toBeLessThanOrEqual(16);
      expect((await page.locator('.ll-rahmen-unten').boundingBox())!.height).toBe(72);
      await expect(ueberblick).toBeHidden();
    });

  // Weicht sie, rückt nichts unter dem Finger.
  const vorher = await measure();
  await page.locator('[data-ll-oeffnet="alarme"]').first().click();
  await expect(platz(page).locator('button').first()).toBeHidden();
  expect((await measure()).slice(1)).toEqual(vorher.slice(1));
  await expect(ueberblick).toBeHidden();
  await page.keyboard.press('Escape');

  // Der Überblick steht so lange unter „Bereiche“, ohne Rollen zu sehen: zwei Griffe.
  await nav.getByRole('button', { name: /^Bereiche/ }).click();
  const link = page.locator('[data-ll-blatt="module"]').getByRole('link', { name: 'Überblick' });
  await expect(link).toBeInViewport({ ratio: 1 });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(72);
  await link.click();
  await expect(page).toHaveURL(/\/ueberblick/);
  await expect(ueberblick).toBeVisible();
});

test('auf einer Seite ohne Haupttaste ist der Platz leer und „Als Nächstes“ steht da', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Schäden');
  await expect(platz(page)).toBeVisible();
  await expect(linie(page)).toBeHidden();
  await page
    .getByRole('navigation', { name: 'Bereiche' })
    .getByRole('link', { name: 'Lage' })
    .click();
  await expect(page).toHaveURL(/\/lage-dashboard/);
  await seiteSteht(page, seite('Lagebild'), 'neu');
  await expect(platz(page)).toBeHidden();
  await expect(platz(page)).toBeEmpty();
  await expect(linie(page)).toBeVisible();
});

/** Ohne Schreibrecht bleibt die Taste dort gesperrt stehen; die übrigen Seiten blenden sie aus. */
const GESPERRT = [
  ['Lagebesprechung', 'Lagebesprechung abschließen'],
  ['Dokumente', 'Dokument ablegen'],
  ['Verpflegung', 'Zeitfenster anlegen'],
  ['Ablösung', 'Schicht beginnen'],
  ['Evakuierung', 'Evakuierungsbezirk anlegen'],
  ['Betreuung', 'Betreuungsstelle anlegen'],
  ['Lageberichte', 'Neuer Lagevortrag'],
] as const;

test('ohne Schreibrecht bleibt die gesperrte Taste im Kopf, unten steht „Als Nächstes“', async ({
  page,
}) => {
  test.slow();
  await anmeldenAlsAdmin(page, { startseite: false });
  const leser = await benutzerAnlegen(page, 'fuehrungspersonal');
  await mitgliedEintragen(page, lage.einsatzId, leser.id, 'beobachter');
  const schalter = await page.request.patch(`/api/users/${leser.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  await anmeldenAls(page, leser.benutzername, leser.passwort, { startseite: false });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, taste] of GESPERRT)
    await test.step(name, async () => {
      await open(page, name);
      await expect(
        page.locator('[data-lfh="seitenkopf"]').getByRole('button', { name: taste }),
      ).toBeDisabled();
      await expect(platz(page)).toBeEmpty();
      await expect(linie(page)).toBeVisible();
    });
});

test('über den Alarmen weicht sie, danach steht sie wieder da', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Schäden');
  await page.locator('[data-ll-oeffnet="alarme"]').first().click();
  await expect(page.getByRole('button', { name: 'Ton prüfen' })).toBeVisible();
  await expect(platz(page)).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(platz(page).getByRole('button')).toBeVisible();
});

test('nach dem Dialog hat die Taste unten den Fokus wieder', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Einsatzabschnitte');
  const taste = platz(page).getByRole('button', { name: 'Abschnitt anlegen' });
  await taste.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(taste).toBeFocused();
});

for (const { width, height, dichte } of [SCHIRME[0], SCHIRME[2], SCHIRME[3], SCHIRME[5]])
  test(`verdeckt keine Quittung: ${width}×${height}, ${dichte}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, 'Schäden', dichte);
    const haupt = platz(page).locator('button');
    await expect(haupt).toBeVisible();
    await page.locator('[data-ll-oeffnet="eintragen"]').click();
    // Offen steht „Eintragen“ allein: Es gibt nur eine gefüllte Taste.
    await expect(haupt).toBeHidden();
    await page.getByLabel('Von', { exact: true }).fill('Florian Nord 1');
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Deich hält');
    const unten = page.locator('.ll-rahmen-unten');
    await unten
      .locator('.ll-taste')
      .filter({ hasText: /eintragen/i })
      .click();
    await expect(page.getByRole('status', { name: 'Quittung' })).toContainText('eingetragen');
    const quittung = page.locator('.ll-rahmen-quittung');
    await expect(haupt).toBeVisible();
    const [q, h] = [(await quittung.boundingBox())!, (await haupt.boundingBox())!];
    expect(q.y + q.height, 'die Quittung liegt über der Taste').toBeLessThanOrEqual(h.y + 0.5);
    expect(q.y).toBeGreaterThanOrEqual(0);
  });

test('schreibt jemand hochkant über der Bildschirmtastatur, weicht die Taste', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Betroffene');
  await expect(platz(page)).toBeVisible();
  await page
    .getByRole('main')
    .getByRole('searchbox')
    .or(page.getByPlaceholder(/^R-Nr/))
    .first()
    .focus();
  await expect(platz(page)).toBeVisible();
  // Android verkleinert das Fenster um die Tastatur.
  await page.setViewportSize({ width: 390, height: 470 });
  await expect(platz(page)).toBeHidden();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(platz(page)).toBeVisible();
});

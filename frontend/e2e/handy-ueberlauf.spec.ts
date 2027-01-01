import { expect, test, type Locator, type Page } from '@playwright/test';
import { anmeldenAls } from './rollen-kern';
import {
  ANRUF,
  HILFSSTELLE,
  saeLage,
  SEITEN,
  seiteSteht,
  seitenPfad,
  WORTLAUT,
  type Lage,
  type Oberflaeche,
  type Seite,
} from './handy-seiten-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Keine Seite eines Einsatzes rollt am Handy quer, und kein Bedienziel liegt über Text oder über
 * einem anderen, in der bisherigen und in der neuen Oberfläche (nj8658vv).
 */

const OBERFLAECHEN: readonly Oberflaeche[] = ['bisherig', 'neu'];
const QUER = { width: 844, height: 390 };

// Jeder Test steht für sich; je Worker eine Lage.
test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await page.close();
});

const seite = (name: string): Seite => {
  const treffer = SEITEN.find((s) => s.name === name);
  if (!treffer) throw new Error(`Seite „${name}“ fehlt in SEITEN`);
  return treffer;
};

async function open(page: Page, ziel: Seite, oberflaeche: Oberflaeche, dichte = 'komfortabel') {
  await ladeInDichte(page, seitenPfad(ziel, lage), dichte);
  await seiteSteht(page, ziel, oberflaeche);
}

/** Überstand des Dokuments und die Elemente, die ihn machen; leer heißt: nichts rollt quer. */
const ueberlauf = (page: Page) =>
  page.evaluate(() => {
    const wurzel = document.documentElement;
    const breite = wurzel.clientWidth;
    const zuViel = wurzel.scrollWidth - breite;
    if (zuViel <= 0) return [];
    const wer = [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((e) => e.getBoundingClientRect().right > breite + 0.5)
      .filter((e) => !e.querySelector(':scope > *'))
      .slice(0, 5)
      .map((e) => `${e.tagName} „${(e.textContent ?? '').slice(0, 30)}“`);
    return [`${zuViel} px zu breit`, ...wer];
  });

/** Paare aus `bereich`, deren Kästen sich schneiden; Text zählt mit seinen Zeilen. */
const ueberdeckt = (bereich: Locator, ziele: string, text?: string) =>
  bereich.evaluate(
    (wurzel, { ziele, text }) => {
      const isSichtbar = (e: Element) => e.checkVisibility({ visibilityProperty: true });
      const zeilen = (e: Element) => {
        const spanne = document.createRange();
        spanne.selectNodeContents(e);
        return [...spanne.getClientRects()];
      };
      const kaesten = [...wurzel.querySelectorAll(ziele)].filter(isSichtbar).map((e) => ({
        e,
        name: e.getAttribute('aria-label') ?? (e.textContent || e.tagName).slice(0, 40),
        rechtecke: [e.getBoundingClientRect()],
      }));
      const texte = text
        ? [...wurzel.querySelectorAll(text)].filter(isSichtbar).map((e) => ({
            e,
            name: `Text „${(e.textContent ?? '').slice(0, 40)}“`,
            rechtecke: zeilen(e),
          }))
        : [];
      const alle = [...kaesten, ...texte];
      const befunde: string[] = [];
      alle.forEach((a, i) =>
        alle.slice(i + 1).forEach((b) => {
          if (a.e.contains(b.e) || b.e.contains(a.e)) return;
          const tiefe = Math.max(
            ...a.rechtecke.flatMap((r) =>
              b.rechtecke.map((q) =>
                Math.min(
                  Math.min(r.right, q.right) - Math.max(r.left, q.left),
                  Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top),
                ),
              ),
            ),
          );
          if (tiefe > 0.5) befunde.push(`${a.name} × ${b.name}: ${Math.round(tiefe)} px`);
        }),
      );
      return { befunde, gemessen: alle.length };
    },
    { ziele, text },
  );

for (const oberflaeche of OBERFLAECHEN) {
  test.describe(`Handy, ${oberflaeche}e Oberfläche`, () => {
    test.beforeEach(async ({ page }) => {
      const { benutzername, passwort } = lage.konten[oberflaeche];
      await anmeldenAls(page, benutzername, passwort, { startseite: false });
    });

    for (const ziel of SEITEN) {
      test(`${ziel.name}: kein Querrollen bei 360 und 390 px`, async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await open(page, ziel, oberflaeche);
        await expect.soft.poll(() => ueberlauf(page), '360 px').toEqual([]);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect.soft.poll(() => ueberlauf(page), '390 px').toEqual([]);
        await open(page, ziel, oberflaeche, 'handschuh');
        await expect.soft.poll(() => ueberlauf(page), '390 px, Handschuh').toEqual([]);
      });
    }

    for (const { width, height, dichte } of [
      { width: 360, height: 800, dichte: 'komfortabel' },
      { width: 390, height: 844, dichte: 'handschuh' },
      { ...QUER, dichte: 'komfortabel' },
    ]) {
      // Eine Zeitachse, deren Zeile Text und Taste trägt; die Lagemeldungen sind im neuen Rahmen umgebaut.
      const [name, text, taste] =
        oberflaeche === 'neu'
          ? (['Informationstelefon', ANRUF, /^Status von Anruf/] as const)
          : (['Lagemeldungen', WORTLAUT, /gesehen/] as const);
      test(`${name}, ${width} × ${height}, ${dichte}: keine Taste über dem Text`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        await open(page, seite(name), oberflaeche, dichte);
        const zeile = page.locator('[data-lfh-eintrag="zeitachse"]', { hasText: text });
        await expect(zeile.getByRole('button', { name: taste })).toBeVisible();
        await expect
          .poll(async () => (await ueberdeckt(zeile, 'button, a', '*:not(:has(*))')).befunde)
          .toEqual([]);
      });
    }

    test('Tagebuch quer: Art, Zeit, Felder und Haken liegen nebeneinander', async ({ page }) => {
      await page.setViewportSize(QUER);
      await open(page, seite('Einsatztagebuch'), oberflaeche);
      // Im neuen Rahmen steht statt der Erfassung die Suche samt „Filter“ und „Mehr“ in einer Zeile.
      const isNeu = oberflaeche === 'neu';
      const zeile = page.locator(isNeu ? '.ll-ort' : '[data-lfh="etb-feldzeile"]');
      await expect(zeile).toBeVisible();
      const ziele = 'button, input, label, .ant-select, [data-lfh="etb-feld"] > [aria-hidden]';
      expect((await ueberdeckt(zeile, ziele)).gemessen).toBeGreaterThan(isNeu ? 4 : 6);
      await expect.poll(async () => (await ueberdeckt(zeile, ziele)).befunde).toEqual([]);
    });

    test('Hilfsstelle quer: der Pfad endet vor dem Namen', async ({ page }) => {
      await page.setViewportSize(QUER);
      await open(page, seite('Unfallhilfsstelle'), oberflaeche);
      const kopf = page.locator('[data-lfh="seitenkopf"]');
      await expect(kopf.getByRole('heading', { level: 1 })).toContainText(HILFSSTELLE);
      // Im neuen Rahmen steht vom Pfad auch quer nur der Rückweg.
      await expect(kopf.locator('.ant-breadcrumb li:visible').first()).toBeVisible();
      expect((await ueberdeckt(kopf, 'h1, .ant-breadcrumb li')).gemessen).toBeGreaterThan(1);
      await expect
        .poll(async () => (await ueberdeckt(kopf, 'h1, .ant-breadcrumb li')).befunde)
        .toEqual([]);
    });
  });
}

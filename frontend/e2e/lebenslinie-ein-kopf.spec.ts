import { expect, test, type Page } from '@playwright/test';
import { beobachteShifts, bericht, ruheShifts } from './cls-kern';
import { ohneDevtoolsKnopf } from './fokus-kern';
import {
  inTeilen,
  saeLage,
  SEITEN,
  seiteSteht,
  seitenPfad,
  type Lage,
  type Seite,
} from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Ein Kopf statt zwei am Handy (nj8658vv): Den Namen nennt die Ortszeile des neuen Rahmens, vom Kopf der
 * Seite bleibt auf der ersten Ebene höchstens eine Zeile (`components/EinsatzSeite.tsx`, `handyKopf`).
 * Aufbau und Rückweg prüft Vitest; hier stehen Lage und Maß über alle Seiten.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

const seite = (name: string): Seite => SEITEN.find((s) => s.name === name)!;

/** Die neuen Seiten und die Lagekarte haben keinen Seitenkopf aus `EinsatzSeite`. */
const OHNE_KOPF = [
  'Überblick',
  'Einsatztagebuch',
  'Kräfte',
  'Einheit',
  'Meldungen',
  'Lagemeldungen',
  'Aufträge',
  'Betroffene',
  'Lagekarte',
];

/** Akten tragen ihren Namen im Kopf. Gibt es genau einen Raum oder eine Hilfsstelle, springt die Liste hin. */
const isAkte = (s: Seite) =>
  typeof s.pfad !== 'string' ||
  ['Aufnahme', 'Bereitstellungsräume', 'Unfallhilfsstellen'].includes(s.name);

/** Die Zahl weicht als Letztes; hier ist überall Platz für sie. */
const MIT_META = ['Tiere', 'Schäden', 'Einsatzabschnitte'];

const SCHIRME = [
  { width: 390, height: 844, dichte: 'komfortabel' },
  { width: 360, height: 800, dichte: 'komfortabel' },
  { width: 390, height: 844, dichte: 'handschuh' },
  { width: 360, height: 800, dichte: 'handschuh' },
  { width: 844, height: 390, dichte: 'komfortabel' },
  { width: 667, height: 375, dichte: 'handschuh' },
] as const;

const measureKopf = (page: Page) =>
  page.evaluate(() => {
    // Ein Druckkopf trägt am Schirm verborgen seine eigene.
    const h1 = [...document.querySelectorAll('main h1')].filter((e) => e.checkVisibility());
    const kopf = document.querySelector('[data-lfh="seitenkopf"]');
    const zeile = kopf?.querySelector('.lfh-handykopf__zeile');
    const mitte = (e: Element) => {
      const r = e.getBoundingClientRect();
      return Math.round(r.top + r.height / 2);
    };
    const rand = kopf?.getBoundingClientRect();
    const texte = [...(zeile?.querySelectorAll('.lfh-handykopf__teil') ?? [])];
    const tasten = [...(zeile?.querySelectorAll('button, a[href]') ?? [])].map((e) => {
      const r = e.getBoundingClientRect();
      return {
        name: e.getAttribute('aria-label') ?? e.textContent,
        mitte: mitte(e),
        ganz: r.left >= rand!.left - 0.5 && r.right <= rand!.right + 0.5,
      };
    });
    return {
      h1: h1.length,
      isNameSichtbar: (h1[0]?.getBoundingClientRect().width ?? 0) > 1,
      // Ein Umschalter im Namen ist so hoch wie sein Ziel.
      h1Zeilen: Math.round(
        (h1[0]?.getBoundingClientRect().height ?? 0) /
          Math.max(24, h1[0]?.querySelector('button')?.getBoundingClientRect().height ?? 0),
      ),
      kopfHoehe: kopf?.getBoundingClientRect().height ?? 0,
      ortspfad: [...document.querySelectorAll('main nav')].filter((n) => n.checkVisibility())
        .length,
      mitten: [...new Set([...tasten.map((t) => t.mitte), ...texte.map(mitte)])],
      metaSteht: (() => {
        const teil = zeile?.querySelector('.lfh-handykopf__teil');
        const text = teil?.firstElementChild?.getBoundingClientRect();
        return !!text && text.width > 0 && text.top < teil!.getBoundingClientRect().bottom - 2;
      })(),
      angeschnitten: tasten.filter((t) => !t.ganz).map((t) => t.name),
    };
  });

for (const { width, height, dichte } of SCHIRME)
  for (const { teil, titel } of inTeilen(SEITEN.filter((x) => !OHNE_KOPF.includes(x.name))))
    test(`der Kopf ist höchstens eine Zeile, keine Taste ist angeschnitten: ${width}×${height}, ${dichte}, ${titel}`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width, height });
      for (const s of teil)
        await test.step(s.name, async () => {
          await ladeInDichte(page, seitenPfad(s, lage), dichte);
          await seiteSteht(page, s, 'neu');
          const m = await measureKopf(page);
          const sagt = `${s.name}: ${JSON.stringify(m)}`;
          expect.soft(m.h1, sagt).toBe(1);
          expect.soft(m.angeschnitten, sagt).toEqual([]);
          // Eine Reihe: Alle Mitten liegen aufeinander, bis auf die Rundung.
          if (m.mitten.length > 0)
            expect.soft(Math.max(...m.mitten) - Math.min(...m.mitten), sagt).toBeLessThanOrEqual(2);
          if (MIT_META.includes(s.name)) expect.soft(m.metaSteht, sagt).toBe(true);
          expect.soft(m.isNameSichtbar, sagt).toBe(isAkte(s));
          if (isAkte(s)) expect.soft(m.h1Zeilen, sagt).toBe(1);
          else {
            expect.soft(m.ortspfad, sagt).toBe(0);
            // Rand oben und unten, Haarlinie und der Rahmen einer Segmentleiste.
            expect.soft(m.kopfHoehe, sagt).toBeLessThanOrEqual(dichte === 'handschuh' ? 107 : 67);
          }
        });
    });

/** Seiten mit viel im Kopf; ihre Zahlen kommen erst mit den Listen. */
const SPAET = ['Fahrzeuge', 'Material', 'Schäden'];

for (const dichte of ['komfortabel', 'handschuh'] as const)
  test(`trifft die Meta spät ein, rückt im Kopf nichts: 360×800, ${dichte}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 360, height: 800 });
    await beobachteShifts(page);
    for (const name of SPAET)
      await test.step(name, async () => {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        let loslassen!: () => void;
        const tor = new Promise<void>((f) => (loslassen = f));
        const einsatz = `/api/incidents/${lage.einsatzId}`;
        let gehalten = 0;
        await page.route(new RegExp(`${einsatz}/`), async (route) => {
          const pfad = new URL(route.request().url()).pathname;
          if (!['/live', '/module-access', '/module-counts'].some((p) => pfad === einsatz + p)) {
            gehalten += 1;
            await tor;
          }
          return route.continue();
        });
        await ladeInDichte(page, seitenPfad(seite(name), lage), dichte);
        await expect(page.locator('main h1')).toHaveCount(1);
        await ruheShifts(page);
        expect(gehalten, 'gehaltene Abfragen').toBeGreaterThan(0);
        loslassen();
        await seiteSteht(page, seite(name), 'neu');
        const m = await ruheShifts(page);
        const imKopf = m.eintraege.filter((e) =>
          e.quellen.some((q) => /handykopf|seitenkopf/.test(q)),
        );
        expect.soft(imKopf, `${name}: ${bericht(m)}`).toEqual([]);
        test.info().annotations.push({ type: 'messwert', description: `${name}: ${bericht(m)}` });
      });
  });

test('auch die neuen Seiten und eine geöffnete Einheit haben genau eine Überschrift der Seite', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, titel] of [
    ['Einsatztagebuch', 'ETB'],
    ['Kräfte', 'Kräfte'],
    ['Einheit', 'Betreuungszug Musterstadt'],
    ['Meldungen', 'Meldungen'],
    ['Lagemeldungen', 'Lagemeldungen'],
    ['Aufträge', 'Aufträge/Befehle'],
  ])
    await test.step(name, async () => {
      await ladeInDichte(page, seitenPfad(seite(name), lage), 'komfortabel');
      await seiteSteht(page, seite(name), 'neu');
      // Über die Rolle: Was die offene Akte verdeckt oder nur der Druck zeigt, zählt nicht.
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1).toHaveCount(1);
      await expect(h1).toContainText(titel);
    });
});

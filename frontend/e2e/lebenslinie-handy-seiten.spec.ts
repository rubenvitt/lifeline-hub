import { expect, test } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import {
  inTeilen,
  saeLage,
  saeListen,
  SEITEN,
  seitenPfad,
  seiteSteht,
  type Lage,
} from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Am Handy im neuen Rahmen steht der erste Eintrag jeder Listenseite höchstens 300 px unter dem oberen
 * Rand, und nichts rollt seitwärts (nj8658vv, `lebenslinie/AGENTS.md`, „Am Handy“). Gemessen mit einer
 * gefüllten Übungslage, der Hand „hand“ und ohne Alarm. Wird eine Seite rot, wird sie kürzer, nicht die
 * Grenze höher.
 *
 * Nicht dabei: Formulare und Akten (Einsatzdaten, Einstellungen, Aufnahme, Detailseiten), die Lagekarte,
 * Seiten aus Paneelen statt einer Liste (Lagebesprechung, Wetter und Pegel) und das Fernmeldewesen, dessen
 * Pläne Blätter sind. Bereitstellungsräume und Unfallhilfsstellen öffnen gleich eine Akte.
 */

test.describe.configure({ mode: 'parallel' });

const HOECHSTENS = 300;

interface Liste {
  /** Name in `SEITEN`. */
  seite: string;
  /** Der erste Eintrag. */
  eintrag: string;
  /** Andere Ansicht derselben Seite, als Zusatz zum Pfad. */
  ansicht?: string;
  /** Eine der zwei benannten Ausnahmen; mehr kommen nicht dazu. */
  hoechstens?: number;
  /** Öffnet beim neuesten Eintrag unten, wie ein Chat; darüber stehen ältere. */
  beginntUnten?: true;
}

const KARTE = '[data-lfh="datensicht-karte"]';

const LISTEN: readonly Liste[] = [
  // „Einsatz starten“ steht nur in einem neuen Einsatz und trägt im Kopf eine Taste.
  { seite: 'Überblick', eintrag: 'main li:has([data-lfh="startliste-punkt"])', hoechstens: 315 },
  { seite: 'Einsatztagebuch', eintrag: '[data-zeile]', beginntUnten: true },
  { seite: 'Einsatzabschnitte', eintrag: '[role="treeitem"]' },
  { seite: 'Aufträge', eintrag: '.ll-zeilen-zeile' },
  { seite: 'Aufträge', eintrag: '.ll-zeilen-zeile', ansicht: '?reiter=befehle' },
  { seite: 'Dokumente', eintrag: KARTE },
  // Die Tafel listet Abschnitte; jeder nennt Einheiten und Stärke und klappt auf.
  { seite: 'Kräfte', eintrag: '.ll-tafel-kopf' },
  // Vor der ersten Person stehen Fragen, Suche und Gruppenkopf. Die Fragen sind hier der Einstieg.
  { seite: 'Kräfte', eintrag: KARTE, ansicht: '?ansicht=personen', hoechstens: 345 },
  { seite: 'Fahrzeuge', eintrag: KARTE },
  { seite: 'Material', eintrag: KARTE },
  { seite: 'Verpflegung', eintrag: 'main article' },
  { seite: 'Nachforderungen', eintrag: 'main article' },
  { seite: 'Ablösung', eintrag: 'main article' },
  { seite: 'Betroffene', eintrag: '.ll-zeilen-zeile' },
  { seite: 'Evakuierung', eintrag: KARTE },
  { seite: 'Betreuung', eintrag: KARTE },
  { seite: 'Tiere', eintrag: KARTE },
  { seite: 'Schäden', eintrag: KARTE },
  // Das Lagebild ist keine Liste: Sein erster Inhalt ist die erste Zahl.
  { seite: 'Lagebild', eintrag: '[data-lfh="kennzahl-wert"]' },
  { seite: 'Lageberichte', eintrag: '[data-lfh="lagebericht-entwurf"]' },
  { seite: 'Gefahren', eintrag: '[data-lfh="paneel"] li' },
  { seite: 'Lagemeldungen', eintrag: '.ll-zeilen-zeile' },
  { seite: 'Chat', eintrag: 'main li:has([data-lfh="chat-nachricht-text"])' },
  { seite: 'Erinnerungen', eintrag: 'main article' },
  { seite: 'Meldungen', eintrag: '.ll-zeilen-zeile' },
  { seite: 'Informationstelefon', eintrag: '[data-lfh-eintrag="zeitachse"]' },
];

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await saeListen(page, lage);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.neu;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
});

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 360, height: 800 },
])
  for (const { teil, titel } of inTeilen(LISTEN.map((l) => ({ ...l, name: l.seite }))))
    test(`der erste Eintrag jeder Liste steht hoch im Bild: ${width}×${height}, ${titel}`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width, height });
      for (const l of teil) {
        const seite = SEITEN.find((s) => s.name === l.seite)!;
        const name = `${l.seite}${l.ansicht ?? ''}`;
        await test.step(name, async () => {
          await ladeInDichte(page, seitenPfad(seite, lage) + (l.ansicht ?? ''), 'komfortabel');
          await seiteSteht(page, l.ansicht ? { ...seite, anker: undefined } : seite, 'neu');
          const eintraege = page.locator(l.eintrag).filter({ visible: true });
          await expect.soft(eintraege.first(), `${name}: ein Eintrag`).toBeVisible();
          const messen = () =>
            page.evaluate((sel) => {
              // Eine klebende Leiste der Seite zählt mit; unter ihr sieht niemand einen Eintrag.
              const unterKopf = Math.max(
                document.querySelector('.ll-rahmen-oben')?.getBoundingClientRect().bottom ?? 0,
                parseFloat(
                  getComputedStyle(document.documentElement).getPropertyValue('--lfh-rahmen-oben'),
                ) || 0,
              );
              // Der oberste, der im Bild steht: Was über den Kopf hinausgerollt ist, sieht niemand.
              const oben = [...document.querySelectorAll(sel)]
                .filter((e) => e.checkVisibility())
                .map((e) => e.getBoundingClientRect())
                .filter((r) => r.bottom > unterKopf)
                .map((r) => Math.round(Math.max(r.top, unterKopf)));
              return {
                oben: Math.min(...oben),
                gerollt: window.scrollY > 0,
                ueber: document.documentElement.scrollWidth - innerWidth,
              };
            }, l.eintrag);
          // Schriften und Zahlen aus späteren Abrufen dürfen noch ankommen.
          await expect
            .poll(async () => (await messen()).oben <= (l.hoechstens ?? HOECHSTENS))
            .toBe(true)
            .catch(() => undefined);
          const m = await messen();
          expect
            .soft(m.oben, `${name}: erster Eintrag bei ${m.oben} px`)
            .toBeLessThanOrEqual(l.hoechstens ?? HOECHSTENS);
          expect.soft(m.ueber, `${name}: rollt seitwärts`).toBeLessThanOrEqual(0);
          // Sonst hieße „hoch im Bild“ nur, dass die Seite weggerollt ist.
          expect.soft(m.gerollt, `${name}: beginnt oben`).toBe(l.beginntUnten ?? false);
        });
      }
    });

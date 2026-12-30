import { expect, test, type Page } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { saeLage, saeListen, type Lage } from './handy-seiten-kern';
import { anmeldenAls } from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Ein Blatt von unten bleibt am Handy im Bild (nj8658vv, `lebenslinie/AGENTS.md`, „Am Handy“): Mit viel
 * Inhalt wuchs es über den oberen Rand, und Kopf und „Schließen“ standen dort, wo niemand hinkommt.
 * Gilt in beiden Oberflächen.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  // Zuletzt ist das Konto der neuen Oberfläche angemeldet: Seine Meldungen sind Eingänge des anderen.
  lage = await saeLage(page);
  await saeListen(page, lage);
  const basis = `/api/incidents/${lage.einsatzId}`;
  for (let nummer = 1; nummer <= 12; nummer += 1) {
    const meldung = await page.request.post(`${basis}/reports`, {
      data: {
        absender: `Florian Nord ${nummer}`,
        meldeweg: 'funk',
        ereigniszeit: '2026-10-01 09:30:00',
        meldungsart: 'lagemeldung',
        inhalt: `Deichabschnitt ${nummer} ist gesichert`,
      },
    });
    expect(meldung.ok(), await meldung.text()).toBe(true);
    const fassung = await page.request.post(`${basis}/staff/comms-editions`, {
      data: { nummer, plaene: ['kommunikationsplan', 'funkplan'], aenderungen: [], luecken: 0 },
    });
    expect(fassung.ok(), await fassung.text()).toBe(true);
  }
  await page.close();
});

const PLAN = 'fernmeldewesen';

const BLAETTER = [
  {
    name: 'Alarme und Eingänge',
    oberflaeche: 'bisherig',
    pfad: 'ueberblick',
    oeffnen: async (page: Page) => {
      await page.getByRole('button', { name: /^Alarmzentrale: .*Eingänge/ }).click();
      await page.getByRole('menuitem', { name: /^Eingänge/ }).click();
    },
  },
  {
    name: 'Fassungen',
    oberflaeche: 'neu',
    pfad: PLAN,
    oeffnen: async (page: Page) => {
      await page.getByRole('button', { name: 'Weitere Aktionen zum Kommunikationsplan' }).click();
      await page.getByRole('menuitem', { name: 'Fassungen …' }).click();
    },
  },
  {
    name: 'Eingabe am Ort',
    oberflaeche: 'neu',
    pfad: PLAN,
    oeffnen: (page: Page) => page.getByRole('button', { name: '+ Rufname' }).first().click(),
  },
] as const;

// Ab 768 px Breite sind Eingänge und die Eingabe am Ort eine Klappfläche, kein Blatt.
const SCHIRME = [
  { width: 360, height: 800 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
];

for (const { width, height } of SCHIRME)
  for (const blatt of BLAETTER.filter((b) => width < 768 || b.name === 'Fassungen'))
    test(`Kopf und Schließen stehen im Bild: ${blatt.name}, ${width}×${height}`, async ({
      page,
    }) => {
      await ohneDevtoolsKnopf(page);
      const { benutzername, passwort } = lage.konten[blatt.oberflaeche];
      await anmeldenAls(page, benutzername, passwort, { startseite: false });
      await page.setViewportSize({ width, height });
      await ladeInDichte(page, `/einsaetze/${lage.einsatzId}/${blatt.pfad}`, 'komfortabel');
      await blatt.oeffnen(page);
      const dialog = page.getByRole('dialog').filter({ visible: true });
      await expect(dialog).toBeVisible();
      const schliessen = dialog.getByRole('button', { name: /Schließen|Abbrechen/ }).first();
      await expect(schliessen).toBeInViewport({ ratio: 1 });
      await expect
        .poll(async () => Math.round((await dialog.boundingBox())!.y))
        .toBeGreaterThanOrEqual(0);
    });

import { expect, test } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { findeGestaltbefunde } from './gestalt-kern';
import {
  saeLage,
  saeListen,
  SEITEN,
  seitenPfad,
  seiteSteht,
  type Lage,
  type Seite,
} from './handy-seiten-kern';
import { stelleAlarme } from './lebenslinie-kern';
import { findeRandbefunde } from './randkanten-kern';
import { bereiteUebungVor } from './regie-kern';
import { anmeldenAls, anmeldenAlsAdmin } from './rollen-kern';

/**
 * Kein farbiger Balken am senkrechten Rand und kein Etikett in Großbuchstaben im neuen
 * Einsatzrahmen (`src/lebenslinie/AGENTS.md`, „Kein Balken, keine Großbuchstaben“). Den Quelltext
 * hält `src/theme/randkante.guard.test.ts`; hier zählt der berechnete Stil je Seite, am Handy und am
 * Rechner, dazu Flächen, die nicht unter dem Rahmen im Baum stehen. Dieselben Seiten prüfen „Ruhige
 * Gestalt“: kein Mittelpunkt zwischen Angaben, kein Kasten im Kasten, keine Riesenzahl.
 */

test.describe.configure({ mode: 'parallel' });

let lage: Lage;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  lage = await saeLage(page);
  await saeListen(page, lage);
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${lage.einsatzId}/${pfad}`, { data });
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  // Was drängt, trug bisher einen Balken: volle Stelle und Überfälliges, dazu die Unterdeckung aus `saeListen`.
  const stelle = await sende('care/positions', {
    bezeichnung: 'Grundschule',
    art: 'notunterkunft',
    kapazitaet_personen: 10,
  });
  const stunde = 3_600_000;
  const zeit = (versatz: number) =>
    new Date(Date.now() + versatz).toISOString().slice(0, 19).replace('T', ' ');
  await sende(`care/positions/${stelle}/occupancies`, { belegt: 12, zeitpunkt_at: zeit(-stunde) });
  await sende('reminders', {
    titel: 'Lagemeldung an die Leitstelle',
    faellig_at: zeit(-stunde).slice(0, 16),
  });
  // Drehbücher legt die Administration an.
  await anmeldenAlsAdmin(page, { startseite: false });
  await bereiteUebungVor(page, lage.einsatzId, `Starkregen ${lage.einsatzId}`);
  const start = await page.request.post(`/api/incidents/${lage.einsatzId}/exercise/start`, {
    data: {},
  });
  expect(start.ok(), await start.text()).toBe(true);
  await page.close();
});

const REGIE: readonly Seite[] = [
  { name: 'Regie', pfad: 'einsatzdaten/regie', anker: 'Kellerweg erreicht' },
  { name: 'Auswertung', pfad: 'einsatzdaten/regie/auswertung' },
];

/**
 * Noch nicht umgestellt: Seiten, die Stufe 2 oder 3 neu baut, und Zeichnungen. Eine Zeile geht mit dem
 * Umbau ihrer Seite.
 */
const OFFEN: readonly string[] = [
  // Tagebuch (Stufe 2): Weg hinter Von und An, Vermerke.
  '[data-lfh="etb-vonan"]',
  '.etb-vermerk',
  // Auftrag im Detail (Stufe 2): `Descriptions` im Paneel.
  '.ant-descriptions',
  // Zeichnung und Karte sind kein Kasten im Kasten.
  '.lfh-org',
  '[data-lfh="kartenausschnitt"]',
  // Name eines Kartendiensts aus den Stammdaten.
  '.ant-select-placeholder',
];

const BREITEN = [
  { name: 'Handy', width: 390, height: 844 },
  { name: 'Rechner', width: 1440, height: 900 },
] as const;

for (const { name, width, height } of BREITEN) {
  test.describe(`${name}, ${width} px`, () => {
    test.use({ viewport: { width, height } });

    for (const seite of [...SEITEN, ...REGIE]) {
      test(`${seite.name}: kein Balken, keine Großbuchstaben, ruhige Gestalt`, async ({ page }) => {
        await ohneDevtoolsKnopf(page);
        const { benutzername, passwort } = lage.konten.neu;
        await anmeldenAls(page, benutzername, passwort, { startseite: false });
        await page.goto(seitenPfad(seite, lage));
        await seiteSteht(page, seite, 'neu');
        expect(await findeRandbefunde(page)).toEqual([]);
        expect(await findeGestaltbefunde(page, OFFEN)).toEqual([]);
      });
    }

    test('Blatt der Alarme: Wort und Zeichen statt Balken', async ({ page }) => {
      await ohneDevtoolsKnopf(page);
      const { benutzername, passwort } = lage.konten.neu;
      await anmeldenAls(page, benutzername, passwort, { startseite: false });
      await stelleAlarme(page, String(lage.einsatzId), () => [1, 2]);
      const seite = SEITEN[0]!;
      await page.goto(seitenPfad(seite, lage));
      await seiteSteht(page, seite, 'neu');
      await page
        .locator('[data-lfh="ll-rahmen-kopf"]')
        .getByRole('button', { name: /^Alarme/ })
        .click();
      const blatt = page.getByRole('complementary', { name: /Alarme/ });
      await expect(blatt.getByText(/UHS Turnhalle 2: Material kritisch/)).toBeVisible();
      expect(await findeRandbefunde(page)).toEqual([]);
    });

    test('Sprungpalette: auch über dem Rahmen', async ({ page }) => {
      await ohneDevtoolsKnopf(page);
      const { benutzername, passwort } = lage.konten.neu;
      await anmeldenAls(page, benutzername, passwort, { startseite: false });
      const seite = SEITEN[0]!;
      await page.goto(seitenPfad(seite, lage));
      await seiteSteht(page, seite, 'neu');
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog');
      await palette.getByRole('combobox').fill('Verpflegung');
      await expect(palette.getByRole('option', { selected: true })).toBeVisible();
      expect(await findeRandbefunde(page)).toEqual([]);
    });
  });
}

test('Im bisherigen Rahmen stehen beide weiter, und die Messung sieht sie', async ({ page }) => {
  await ohneDevtoolsKnopf(page);
  const { benutzername, passwort } = lage.konten.bisherig;
  await anmeldenAls(page, benutzername, passwort, { startseite: false });
  const meldungen = SEITEN.find((s) => s.name === 'Meldungen')!;
  await page.goto(seitenPfad(meldungen, lage));
  await seiteSteht(page, meldungen, 'bisherig');
  const arten = new Set((await findeRandbefunde(page)).map((b) => b.art));
  expect([...arten]).toEqual(expect.arrayContaining(['rand', 'versal', 'sperrung']));
  const gestalt = new Set((await findeGestaltbefunde(page)).map((b) => b.art));
  expect([...gestalt]).toEqual(expect.arrayContaining(['mittelpunkt', 'riesenzahl']));
  const verpflegung = SEITEN.find((s) => s.name === 'Verpflegung')!;
  await page.goto(seitenPfad(verpflegung, lage));
  await seiteSteht(page, verpflegung, 'bisherig');
  expect((await findeGestaltbefunde(page)).map((b) => b.art)).toContain('kasten');
});

import { expect, test } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { abmeldenUeberMenue } from './menue-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Der Aufbau im Führungsfahrzeug (LLH-2733, Abschluss des Epics LLH-2726 „Mehrere Bildschirme“):
 * drei Fenster derselben Anmeldung in einem Browserkontext, wie Schirm 1, Schirm 2 und Fernseher.
 * Die Teile prüfen ihre Regel je für sich (`arbeitsplatz.spec.ts` Einsatz folgt,
 * `arbeitsplatz-alarm.spec.ts` ein Ton und „Gesehen“, `arbeitsplatz-zeigen.spec.ts` Karte nebenan);
 * hier steht, was erst mit der Wand dazukommt:
 *  • Die Wand ist nie Ziel von „Im anderen Fenster öffnen“, auch wenn sie zuletzt bedient wurde.
 *  • Ein Einsatzwechsel zieht Nebenfenster und Wand mit; beide behalten ihre Seite.
 *  • Abmelden im Arbeitsfenster schließt die Wand und meldet das Nebenfenster ab.
 *
 * Mutationsproben, je einmal rot gesehen:
 *  • `zuletztBedient` (`fensterZiele.ts`) ohne den Ausschluss `istWandPfad` → das Nebenfenster
 *    bleibt auf der Lagekarte, die Wand bekäme den Auftrag
 *  • `useEinsatzFolgt` führt auch die Wand auf die Startseite des Einsatzes → „Wand folgt dem
 *    Einsatz“
 */

test.setTimeout(120_000);

test('Arbeitsfenster, Nebenfenster und Wand: Wand nie Ziel, folgt dem Einsatz, schließt beim Abmelden', async ({
  page,
}) => {
  await anmeldenAlsAdmin(page, { startseite: false });
  const stempel = Date.now();
  const erster = await einsatzPerApi(page, `E2E Wand A ${stempel}`);
  const nameZweiter = `E2E Wand B ${stempel}`;
  const zweiter = await einsatzPerApi(page, nameZweiter);
  const context = page.context();

  // Schirm 2: die Lagekarte. Schirm 1: das Tagebuch.
  const neben = await context.newPage();
  await neben.goto(`/einsaetze/${erster}/lagekarte`);
  await expect(neben).toHaveURL(new RegExp(`/einsaetze/${erster}/lagekarte`));
  await page.goto(`/einsaetze/${erster}/etb`);
  await expect(page.locator('header').first()).toBeVisible();

  // Fernseher: die Wand als benanntes Fenster aus dem Arbeitsfenster, wie „Wand öffnen“ sie
  // öffnet (`oeffneWand`); nur ein so geöffnetes Fenster darf sich selbst schließen.
  const wandKommt = context.waitForEvent('page');
  await page.evaluate((pfad) => void window.open(pfad, 'lfh-wand'), `/einsaetze/${erster}/wand`);
  const wand = await wandKommt;
  await expect(wand.getByRole('button', { name: 'Wand schließen' })).toBeVisible();

  // Erst das Nebenfenster, zuletzt die Wand bedienen. „Im anderen Fenster öffnen“ (Strg+↵ der
  // Sprungpalette) geht trotzdem ans Nebenfenster; Wand und Arbeitsfenster bleiben stehen.
  await neben.mouse.click(5, 5);
  // „Bedient“ meldet je Fenster höchstens einmal je Sekunde (`BEDIENT_TAKT_MS`), und das Öffnen
  // der Wand hat schon gemeldet: Erst danach zählt der Klick auf der Wand.
  // oxlint-disable-next-line lfh/e2e-wartezeit -- Drosselung des Bedient-Takts abwarten
  await wand.waitForTimeout(1_100);
  await wand.mouse.click(5, 5);
  await page.keyboard.press('Control+k');
  const eingabe = page.getByPlaceholder(/Suchen: Module/);
  await expect(eingabe).toBeVisible();
  await eingabe.fill('Fahrzeuge');
  await expect(page.getByRole('option', { name: /Fahrzeuge/ }).first()).toBeVisible();
  await page.keyboard.press('Control+Enter');
  await expect(neben).toHaveURL(new RegExp(`/einsaetze/${erster}/fahrzeuge`));
  await expect(wand, 'Wand bleibt stehen').toHaveURL(new RegExp(`/einsaetze/${erster}/wand$`));
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${erster}/etb`));

  // Einsatzwechsel im Arbeitsfenster: Nebenfenster und Wand ziehen mit und behalten ihre Seite.
  await page.goto('/einsaetze');
  await page.getByRole('link', { name: nameZweiter }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${zweiter}(/|$)`));
  await expect(neben).toHaveURL(new RegExp(`/einsaetze/${zweiter}/fahrzeuge`));
  await expect(wand, 'Wand folgt dem Einsatz').toHaveURL(new RegExp(`/einsaetze/${zweiter}/wand$`));

  // Abmelden im Arbeitsfenster: die Wand schließt sich, das Nebenfenster steht vor der Anmeldung.
  const wandZu = wand.waitForEvent('close');
  await abmeldenUeberMenue(page);
  await expect(page).toHaveURL(/\/login/);
  await wandZu;
  await expect(neben).toHaveURL(/\/login/);
});

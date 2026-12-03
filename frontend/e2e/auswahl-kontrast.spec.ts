import { expect, test, type Locator, type Page } from '@playwright/test';
import { stehendeAuswahl } from './auswahl-kern';
import { flaeche, kontrast, stehend, verhaeltnis, type Farbe } from './kontrast-kern';
import { anlegen, anmelden, einsatzAnlegen } from './trefflaeche-kern';
import { einsatzDialogOeffnen } from './einsatz-kern';

/**
 * Die Schrift auf der Auswahlfläche hält den Textboden, Tag ≥ 7 : 1 und Nacht ≥ 5 : 1, in Ruhe
 * und unter dem Zeiger (LFH-984, Spec `farbrollen-kontrast`). Die Auswahlfläche ist die Rolle
 * `auswahlFlaeche`; vorher leitete antd sie aus `bedien` ab (Tag `#b9c1c4`, Nacht `#253a4e`), und
 * der gewählte Eintrag der Statuswahl schrieb in `bedien`: 4,68 bzw. 3,64. Gerechnet steht
 * dasselbe in `src/theme/auswahlKontrast.test.ts`; hier zählt, was der Browser zeichnet.
 *
 * GEMESSEN:
 *  · Statuswahl: der gewählte Eintrag im Menü „Status von Anruf … ändern“ (Informationstelefon,
 *    Anruf per API; bis i6k6mzed der Medienkontakt des Presse-Logs), in Ruhe und unter dem Zeiger.
 *    Die Fläche wechselt unter dem Zeiger bewusst nicht (design.md E3), gemessen wird trotzdem
 *    beides.
 *  · Auswahlliste: die gewählte Option „Realeinsatz“ der Einsatzart im Dialog „Neuer Einsatz“,
 *    ruhend (Zeiger auf „Übung“) und aktiv (Zeiger auf ihr selbst).
 *  · Filtermarke (LLH-1086): Linie und Trichter der gefilterten Kopfzelle der Schadenliste,
 *    Nicht-Text-Boden 3 : 1 gegen die Kopffläche.
 *
 * Ruhe und Zeiger sehen gleich aus; deshalb sichert der Spec den Zustand vor jeder Messung als
 * Vorbedingung zu (`-active` setzt antd per JavaScript), sonst bestünde eine Zeigermessung auch
 * ohne Zeiger.
 *
 * Böden und die erwartete Fläche stehen als Literale: eine schlechte Palette muss rot werden,
 * statt dass der Spec sie aus dem Produkt übernimmt. Dass der Grund die Auswahlfläche IST, sichert
 * der Spec nach dem Kontrastwert zu (eine Regression scheitert so zuerst am Befund).
 */

const MODI = {
  light: { boden: 7, auswahlFlaeche: [0xdb, 0xe7, 0xf5, 1] },
  dark: { boden: 5, auswahlFlaeche: [0x08, 0x17, 0x2b, 1] },
} as const;

async function haelt(
  ziel: Locator,
  modus: keyof typeof MODI,
  name: string,
): Promise<Awaited<ReturnType<typeof stehend>>> {
  const { boden, auswahlFlaeche } = MODI[modus];
  const m = await stehend(ziel, name);
  expect(m.verhaeltnis, `${name}: ${JSON.stringify(m)}`).toBeGreaterThanOrEqual(boden);
  expect(m.grund, `${name}: Grund ist die Auswahlfläche`).toEqual(auswahlFlaeche);
  return m;
}

async function themaSetzen(page: Page, modus: keyof typeof MODI) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.addInitScript((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
}

for (const modus of ['light', 'dark'] as const) {
  test.describe(`Schrift auf der Auswahlfläche — ${modus}`, () => {
    test.beforeEach(async ({ page }) => {
      await themaSetzen(page, modus);
    });

    test('Statuswahl: gewählter Eintrag in Ruhe und unter dem Zeiger', async ({ page }) => {
      await anmelden(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      const einsatzId = await einsatzAnlegen(page, `E2E Auswahl ${Date.now()} ${modus}`);
      await anlegen(
        page,
        einsatzId,
        'staff/info-line',
        {
          anliegen: 'vermisstensuche',
          notiz: 'sucht Vater',
          rueckruf: '0171 000',
          rueckruf_noetig: true,
        },
        'Anruf',
      );
      await page.goto(`/einsaetze/${einsatzId}/infotelefon`);
      await expect(page.getByText('sucht Vater')).toHaveCount(1);
      await page
        .getByRole('button', { name: /^Status von Anruf Vermisstensuche .* ändern$/ })
        .click();

      const gewaehlt = page.locator(
        '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item-selected',
      );
      await expect(gewaehlt, 'Vorbedingung: genau ein gewählter Eintrag').toHaveCount(1);
      // Das Menü öffnet mit dem Fokus auf dem gewählten Eintrag (aktiv). Für die Ruhe liegt der
      // Zeiger auf einem ANDEREN Eintrag; erst dann wandert die Aktivmarke.
      await page
        .locator(
          '.ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item:not(.ant-dropdown-menu-item-selected)',
        )
        .first()
        .hover();
      await expect(gewaehlt, 'Vorbedingung Ruhe').not.toHaveClass(/ant-dropdown-menu-item-active/);
      expect(await gewaehlt.evaluate((el) => el.matches(':hover')), 'Vorbedingung Ruhe').toBe(
        false,
      );
      await haelt(gewaehlt, modus, `${modus}/Statuswahl, Ruhe`);
      await gewaehlt.hover();
      await expect
        .poll(() => gewaehlt.evaluate((el) => el.matches(':hover')), 'Vorbedingung Zeiger')
        .toBe(true);
      await expect(gewaehlt, 'Vorbedingung Zeiger').toHaveClass(/ant-dropdown-menu-item-active/);
      await haelt(gewaehlt, modus, `${modus}/Statuswahl, Zeiger`);
    });

    test('Segmentleiste: das gewählte Segment trägt eine Bedienkante ≥ 3 : 1 (eon26eat D6, LLH-2401)', async ({
      page,
    }) => {
      // Spec `farbrollen-kontrast`, „Das gewählte Segment trägt eine Bedienkante“: nachts hob sich
      // das gewählte Segment nur mit 1,07 : 1 über die Fläche ab. Gemessen, was der Browser zeichnet.
      await anmelden(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      const einsatzId = await einsatzAnlegen(page, `E2E Segment ${Date.now()} ${modus}`);
      await page.goto(`/einsaetze/${einsatzId}/personen`);
      const leiste = page.getByRole('radiogroup', { name: 'Ansicht' });
      const gewaehlt = leiste.getByRole('radio', { checked: true });
      await expect(gewaehlt, 'Vorbedingung: genau ein gewähltes Segment').toHaveCount(1);
      await page.mouse.move(0, 0);
      const stil = await gewaehlt.evaluate((el) => {
        const s = getComputedStyle(el);
        return { schatten: s.boxShadow, grund: s.backgroundColor };
      });
      // Seit der Spur (LLH-2401) 1 px ringsum statt 2 px unten.
      expect(stil.schatten, 'Kante innen, 1 px, ringsum').toContain('inset');
      expect(stil.schatten).toContain('0px 0px 0px 1px');
      const rgb = (t: string): Farbe => {
        const [r, g, b] = t
          .match(/rgba?\(([^)]+)\)/)![1]
          .split(',')
          .map(Number);
        return [r, g, b, 1];
      };
      const k = verhaeltnis(rgb(stil.schatten), rgb(stil.grund));
      expect(
        k,
        `${modus}: Kante gegen Segmentfläche ${JSON.stringify(stil)}`,
      ).toBeGreaterThanOrEqual(3);
      // Gegenprobe: die übrigen Segmente tragen keine Kante.
      for (const anderes of await leiste.getByRole('radio', { checked: false }).all()) {
        expect(await anderes.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
      }
    });

    test('Auswahlliste: gewählte Option der Einsatzart', async ({ page }) => {
      await anmelden(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      await einsatzDialogOeffnen(page);
      await page.getByRole('combobox', { name: 'Einsatzart' }).click();

      const liste = await stehendeAuswahl(page);
      const gewaehlt = liste.locator('.ant-select-item-option-selected');
      await expect(gewaehlt, 'Vorbedingung: genau eine gewählte Option').toHaveCount(1);
      await expect(gewaehlt).toHaveText('Realeinsatz');
      // Beim Öffnen macht rc-select die gewählte Option zur aktiven. Für die Ruhe liegt der Zeiger
      // deshalb auf einer ANDEREN Option.
      await liste.locator('.ant-select-item-option').filter({ hasText: 'Übung' }).hover();
      await expect(gewaehlt, 'Vorbedingung Ruhe').not.toHaveClass(/ant-select-item-option-active/);
      await haelt(gewaehlt, modus, `${modus}/Einsatzart, gewählt`);
      await gewaehlt.hover();
      await expect(gewaehlt, 'Vorbedingung Zeiger').toHaveClass(/ant-select-item-option-active/);
      await haelt(gewaehlt, modus, `${modus}/Einsatzart, gewählt und aktiv`);
    });

    // Filtermarke im Spaltenkopf (LLH-1086, Spec `tabellen-sortieren-filtern`): die 2-px-Linie
    // in `bedien` an der Unterkante der gefilterten Kopfzelle und der gefüllte Trichter sind
    // Nicht-Text-Marken (WCAG 1.4.11) und halten 3 : 1 gegen die Fläche des Kopfes.
    test('Filtermarke: Linie und Trichter der gefilterten Kopfzelle halten 3 : 1', async ({
      page,
    }) => {
      await anmelden(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      const einsatzId = await einsatzAnlegen(page, `E2E Filtermarke ${Date.now()} ${modus}`);
      for (const [ausmass, ort] of [
        ['gross', 'Deichweg 2'],
        ['gering', 'Bachstraße 1'],
      ]) {
        const r = await page.request.post(`/api/incidents/${einsatzId}/damages`, {
          data: { typ: 'sachschaden', ausmass, ort },
        });
        expect(r.ok(), `POST schaeden: ${r.status()}`).toBe(true);
      }
      await page.goto(`/einsaetze/${einsatzId}/schaeden?f.ausmass=gross`);
      const ausloeser = page.getByRole('button', { name: 'Ausmaß filtern, gefiltert' });
      await expect(ausloeser, 'Vorbedingung: der Filter aus der Adresse wirkt').toBeVisible();
      await expect(page.getByText('Bachstraße 1')).toHaveCount(0);
      const kopf = page.getByRole('columnheader', { name: /Ausmaß/ });
      const ungefiltert = page.getByRole('columnheader', { name: /^Typ/ });

      // Die Linie: genau ein innerer Schatten nach oben, ohne Weichzeichnung (die Form vorab, sonst
      // bestünde ein unsichtbarer Schatten mit gutem Farbwert).
      const schatten = await kopf.evaluate((el) => getComputedStyle(el).boxShadow);
      const form = /^(rgba?\([^)]*\)) 0px -2px 0px 0px inset$/.exec(schatten);
      expect(form, `Linienform: ${schatten}`).not.toBeNull();
      const linie = form![1]
        .replace(/rgba?\(|\)/g, '')
        .split(',')
        .map((n) => parseFloat(n));
      expect(linie[3] ?? 1, `Linie deckend: ${schatten}`).toBe(1);
      const grund = await flaeche(kopf);
      const linienKontrast = verhaeltnis([linie[0], linie[1], linie[2], 1], grund);
      expect(
        linienKontrast,
        `${modus}/Filtermarke Linie: ${JSON.stringify({ linie, grund })}`,
      ).toBeGreaterThanOrEqual(3);
      // Die Marke unterscheidet: die ungefilterte Nachbarzelle trägt keine Linie.
      expect(await ungefiltert.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');

      const trichter = await kontrast(ausloeser);
      expect(
        trichter.verhaeltnis,
        `${modus}/Filtermarke Trichter: ${JSON.stringify(trichter)}`,
      ).toBeGreaterThanOrEqual(3);
    });
  });
}

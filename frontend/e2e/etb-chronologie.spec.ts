import { expect, test, type Page } from '@playwright/test';
import { einsatzAnlegen, einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { dialogSteht } from './dialog-kern';

/**
 * Die ETB-Chronologie als Layoutmessung: das Tagebuch ist auf ALLEN Breiten eine Zeitachse
 * (`src/etb/EtbZeitachse.tsx`, Struktur-Pins in `EtbZeitachse.test.tsx` und
 * `EtbSpaltenzeile.test.tsx`). Gemessen wird, dass der Meldungstext Platz hat und nichts
 * überläuft.
 *
 * DIE REGEL (`frontend/src/etb/AGENTS.md`, „Spaltenzeile“; Change `kwc2yszv-etb-neuentwurf`,
 * design.md „Risks“): ab 1200 px bekommt der Inhalt mindestens 45 % der Contentbreite, und in der
 * Spaltenzeile ist die Spalte Inhalt die breiteste. Vorher galten 50 %; Von → An hat seit dem
 * Neuentwurf eine eigene Spalte (Entwurf `docs/design/2026-11-12-etb/`, „Abweichungen“).
 *
 * DER GESÄTE TEXT DER ERSTEN BLÖCKE IST KURZ: für die ≥45-%-Zusicherung ist ein kurzer Text
 * der schwere Fall (ein langer machte sie trivial). Den langen Text prüft der dritte Block.
 *
 * GEMESSEN WIRD GEGEN DIE CONTENTBREITE, nie gegen den eigenen Container: der Befund ist in
 * der Contentbreite formuliert, und ein Verhältnis zu einem mitwachsenden Container kann
 * kleiner werden, obwohl der Text mehr Platz hat.
 *
 * Kein Device-Descriptor; Anmelden und Säen am Fükw-Maß, erst danach umstellen. Seeding per
 * `page.request`.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';

const HANDSCHIRM = { width: 390, height: 844 };
const FUEKW = { width: 1366, height: 768 };

/** Anteil der Contentbreite, den der Meldungstext ab 1200 px mindestens bekommt (Regel oben). */
const MINDESTANTEIL = 0.45;

/** Breite, die der Inhalt auf dem Handschirm (390 × 844) mindestens nutzt (Spec, „390 px“). */
const HANDSCHIRM_TEXT = 330;

/** Subpixel-Spielraum: `boundingBox()` liefert Fließkomma, Chromium rechnet unter Last anders. */
const SUBPIXEL = 0.5;

const MELDUNG = 'Keller Musterweg 3 unter Wasser';

test.describe('LFH-463: Terminpflege und Wiedervorlage', () => {
  test.use({ timezoneId: 'Europe/Berlin' });
  test('übernimmt den gepflegten Termin sekundengenau und blendet die Schnellwahl nach Löschen aus', async ({
    page,
  }) => {
    await page.setViewportSize(FUEKW);
    await anmelden(page);
    const einsatzId = await einsatzPerApi(page, `E2E Lagebesprechung ${Date.now()}`);
    await seedeEintrag(page, einsatzId);
    // Der Termin kommt aus dem Modul Lagebesprechung (LLH-1111): der eine Schreibweg ohne
    // Abschluss. Gesät mit Sekunden, damit die Wiedervorlage ihn nachweislich ungerundet übernimmt.
    const gesetzt = await page.request.put(`/api/incidents/${einsatzId}/briefing/schedule`, {
      data: { naechste_at: '2099-09-09T13:17:43Z' },
    });
    expect(gesetzt.ok(), `Termin setzen: ${gesetzt.status()}`).toBeTruthy();
    let einsatz = (await (await page.request.get(`/api/incidents/${einsatzId}`)).json()) as Record<
      string,
      unknown
    >;
    expect(einsatz.naechste_lagebesprechung_at).toBe('2099-09-09 13:17:43');

    async function oeffneWiedervorlage() {
      await page.goto(`/einsaetze/${einsatzId}/etb`);
      const sicht = page.getByRole('region', { name: 'Einsatztagebuch' });
      await expect(sicht.getByText(MELDUNG, { exact: true })).toBeVisible();
      await sicht.getByRole('button', { name: 'Aktionen zu Eintrag 1', exact: true }).click();
      await page
        .locator('.ant-dropdown:not(.ant-dropdown-hidden)')
        .getByRole('menuitem', { name: /Wiedervorlage/ })
        .click();
      // Erst klicken, wenn der Dialog steht: ein Klick in die Einblendung geht verloren, der Knopf
      // wandert zwischen Drücken und Loslassen unter dem Zeiger weg, und es bliebe die Vorgabe.
      return dialogSteht(page, 'Wiedervorlage anlegen', { exact: true });
    }
    let dialog = await oeffneWiedervorlage();
    await dialog.getByRole('button', { name: 'Nächste Lagebesprechung', exact: true }).click();
    const gespeichert = page.waitForResponse(
      (antwort) =>
        antwort.url().endsWith(`/api/incidents/${einsatzId}/reminders`) &&
        antwort.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Erfassen', exact: true }).click();
    const antwort = await gespeichert;
    expect(antwort.ok()).toBeTruthy();
    expect(antwort.request().postDataJSON().faellig_at).toBe('2099-09-09 13:17:43');

    // Gelöscht wird über „kein Termin“ im Paneel „Termin“ der Seite Lagebesprechung.
    await page.goto(`/einsaetze/${einsatzId}/lagebesprechung`);
    const terminPaneel = page.getByRole('region', { name: 'Termin', exact: true });
    const keinTermin = terminPaneel.getByRole('button', { name: 'kein Termin', exact: true });
    // Frei erst mit geladenem Stand UND gesetztem Termin.
    await expect(keinTermin).toBeEnabled();
    const geloescht = page.waitForResponse(
      (antwort) =>
        antwort.url().endsWith(`/api/incidents/${einsatzId}/briefing/schedule`) &&
        antwort.request().method() === 'PUT',
    );
    await keinTermin.click();
    expect((await geloescht).ok()).toBeTruthy();
    await expect(keinTermin).toBeDisabled();
    einsatz = (await (await page.request.get(`/api/incidents/${einsatzId}`)).json()) as Record<
      string,
      unknown
    >;
    expect(einsatz).not.toHaveProperty('naechste_lagebesprechung_at');
    dialog = await oeffneWiedervorlage();
    await expect(dialog.getByRole('button', { name: '+30 min', exact: true })).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Nächste Lagebesprechung', exact: true }),
    ).toHaveCount(0);
  });
});

/**
 * Die Zeitachse auf ALLEN Breiten: keine `.ant-table`, genau eine Ereigniszeile, kein Überlauf
 * (Rumpf UND jeder Scrollcontainer der Sicht), und der Meldungstext hat Platz.
 *
 * DIE ANTEILSSCHWELLEN SIND SETZUNGEN [abgeleitet]: neben dem Text stehen Zeit/Nr. und
 * Verfasser/Weg/Aktion bzw. die Spalten der Spaltenzeile. 30 % ist der Boden für schmale Schirme,
 * ab 1200 px 45 % der Sicht; in der Spaltenzeile ist der Inhalt zudem die breiteste Spalte. Unter
 * `md` steht die Handschirm-Zeile: der Text nutzt die volle Zeilenbreite (bei 390 px ≥ 330 px).
 * Die Messwerte hängen am Lauf; wer die Schwellen schärft, schärft sie gegen diese Anhänge.
 */
test.describe('Neuentwurf S4: Zeitachse auf allen Breiten', () => {
  test.use({ hasTouch: true });
  /*
   * Ein Test je Dichte UND Breite, eine Ladung je Test: als Schleife über neun Breiten lief der
   * Test im CI an seinem Budget entlang (44–95 s gegen 90 s, LLH-2734). Der
   * Einsatz kommt über die API: den Anlegedialog prüft dieser Fall nicht.
   */
  for (const dichte of ['kompakt', 'komfortabel', 'handschuh']) {
    for (const breite of [390, 767, 768, 1024, 1199, 1200, 1280, 1366, 1600]) {
      test(`keine Tabelle, kein Überlauf, Platz für den Text (${dichte}, ${breite} px)`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize(FUEKW);
        await anmelden(page, { startseite: false });
        const einsatzId = await einsatzPerApi(
          page,
          `E2E ETB Zeitachse ${dichte} ${breite} ${Date.now()}`,
        );
        await seedeEintrag(page, einsatzId);
        await page.addInitScript(
          (wert) => localStorage.setItem('lifeline-hub.dichte', wert),
          dichte,
        );
        await page.setViewportSize({ width: breite, height: 900 });
        await page.goto(`/einsaetze/${einsatzId}/etb`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const sicht = page.getByRole('region', { name: 'Einsatztagebuch' });
        await expect(sicht.getByText(MELDUNG, { exact: true })).toHaveCount(1);
        await expect(sicht.locator('.ant-table')).toHaveCount(0);
        await expect(sicht.locator('table')).toHaveCount(0);
        await expect(sicht.getByTestId('etb-ereigniszeile')).toHaveCount(1);
        const mass = await sicht.evaluate((element) => {
          const text = element.querySelector<HTMLElement>('.markdown')!;
          const zeile = element.querySelector<HTMLElement>('[data-testid="etb-ereigniszeile"]')!;
          const container = [...element.querySelectorAll<HTMLElement>('*')].filter((knoten) =>
            ['auto', 'scroll'].includes(getComputedStyle(knoten).overflowX),
          );
          // In der Spaltenzeile: die breiteste der übrigen Spalten (ohne die Typkante).
          const andere =
            zeile.getAttribute('data-lfh-form') === 'spalten'
              ? [...zeile.children]
                  .filter(
                    (k) => !['typkante', 'etb-inhalt'].includes(k.getAttribute('data-lfh') ?? ''),
                  )
                  .map((k) => k.getBoundingClientRect().width)
              : [];
          return {
            form: zeile.getAttribute('data-lfh-form') ?? 'zeitachse',
            sicht: element.getBoundingClientRect().width,
            text: text.getBoundingClientRect().width,
            textLinks: text.getBoundingClientRect().left - zeile.getBoundingClientRect().left,
            breitesteAndere: Math.max(0, ...andere),
            bodyUeberlauf: document.body.scrollWidth - window.innerWidth,
            innererUeberlauf: Math.max(
              0,
              ...container.map((knoten) => knoten.scrollWidth - knoten.clientWidth),
            ),
          };
        });
        const wo = `${breite}/${dichte}`;
        expect(mass.bodyUeberlauf, `Seitenrumpf bei ${wo}`).toBeLessThanOrEqual(SUBPIXEL);
        expect(mass.innererUeberlauf, `Innerer Überlauf bei ${wo}`).toBeLessThanOrEqual(SUBPIXEL);
        expect(mass.text, `Textbreite bei ${wo}`).toBeGreaterThan(0);
        expect(mass.text / mass.sicht, `Textanteil bei ${wo}`).toBeGreaterThanOrEqual(
          breite >= 1200 ? MINDESTANTEIL : 0.3,
        );
        if (mass.form === 'spalten') {
          expect(mass.text, `Inhalt ist die breiteste Spalte bei ${wo}`).toBeGreaterThanOrEqual(
            mass.breitesteAndere,
          );
        }
        if (breite === HANDSCHIRM.width) {
          // Handschirm-Zeile: der Text beginnt am linken Rand der Zeile (Typkante und Einzug) und
          // nutzt die Breite, die Menü und Verfasser ihm nicht nehmen.
          expect(mass.form, `Zeilenform bei ${wo}`).toBe('handschirm');
          expect(mass.textLinks, `Textanfang bei ${wo}`).toBeLessThanOrEqual(16);
          expect(mass.text, `Textbreite bei ${wo}`).toBeGreaterThanOrEqual(HANDSCHIRM_TEXT);
        }
        await testInfo.attach('zeitachse-messung.json', {
          body: JSON.stringify({ breite, dichte, ...mass }, null, 2),
          contentType: 'application/json',
        });
      });
    }
  }
});

/**
 * Der lange Meldungstext bricht um: mehrzeilig, in der Sicht, und nichts scrollt seitlich —
 * weder der Rumpf noch ein Container darin (LFH-523). Die positive Hälfte (Text messbar und
 * mehrzeilig) bleibt, sonst wäre „kein Überlauf" auch bei einer leeren Seite wahr.
 */
test.describe('LFH-523: langer Meldungstext in der Zeitachse', () => {
  test.use({ hasTouch: true });

  /** 209 Zeichen, ausschließlich normale Wortgrenzen — kein unteilbares Wort, keine URL. */
  const LANG =
    'Im Kellergeschoss des Anwesens Musterweg 3 steht das Wasser rund achtzig Zentimeter ' +
    'hoch. Die Heizungsanlage ist betroffen, der Hausanschlusskasten ist noch trocken. ' +
    'Eigentuemer vor Ort, Zugang ueber die Hofseite.';

  for (const dichte of ['kompakt', 'komfortabel', 'handschuh']) {
    test(`bricht um statt zu ueberlaufen (${dichte})`, async ({ page }, testInfo) => {
      await page.setViewportSize(FUEKW);
      await anmelden(page);
      const einsatzId = await einsatzAnlegen(page, `E2E ETB Langtext ${dichte} ${Date.now()}`);
      await seedeEintrag(page, einsatzId);
      await seedeEintrag(page, einsatzId, LANG);
      await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);

      const messungen = [];
      for (const breite of [390, 1024, 1200, 1366]) {
        await page.setViewportSize({ width: breite, height: 900 });
        await page.goto(`/einsaetze/${einsatzId}/etb`);
        await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
        const sicht = page.getByRole('region', { name: 'Einsatztagebuch' });
        await expect(sicht.getByText(LANG, { exact: true })).toHaveCount(1);

        const mass = await sicht.evaluate((element, langtext) => {
          const bloecke = [...element.querySelectorAll<HTMLElement>('.markdown')];
          const lang = bloecke.find((knoten) => knoten.textContent?.trim() === langtext)!;
          const kurz = bloecke.find((knoten) => knoten.textContent?.trim() !== langtext)!;
          const container = [...element.querySelectorAll<HTMLElement>('*')].filter((knoten) =>
            ['auto', 'scroll'].includes(getComputedStyle(knoten).overflowX),
          );
          const zeilenhoehe = parseFloat(getComputedStyle(lang).lineHeight) || 0;
          return {
            sicht: element.getBoundingClientRect().width,
            langBreite: lang.getBoundingClientRect().width,
            langHoehe: lang.getBoundingClientRect().height,
            kurzBreite: kurz.getBoundingClientRect().width,
            zeilenhoehe,
            bodyUeberlauf: document.body.scrollWidth - window.innerWidth,
            innererUeberlauf: Math.max(0, ...container.map((k) => k.scrollWidth - k.clientWidth)),
          };
        }, LANG);

        const wo = `${breite}/${dichte}`;
        expect(mass.sicht, `Sichtflaeche bei ${wo}`).toBeGreaterThan(0);
        expect(mass.langBreite, `Textbreite bei ${wo}`).toBeGreaterThan(0);
        expect(mass.bodyUeberlauf, `Seitenrumpf bei ${wo}`).toBeLessThanOrEqual(SUBPIXEL);
        expect(mass.innererUeberlauf, `Innerer Ueberlauf bei ${wo}`).toBeLessThanOrEqual(SUBPIXEL);
        expect(mass.langBreite, `Textbreite gegen Sicht bei ${wo}`).toBeLessThanOrEqual(
          mass.sicht + SUBPIXEL,
        );
        expect(mass.zeilenhoehe, `Zeilenhoehe bei ${wo}`).toBeGreaterThan(0);
        expect(
          mass.langHoehe,
          `Texthoehe bei ${wo} (einzeilig waere <= ${mass.zeilenhoehe})`,
        ).toBeGreaterThan(mass.zeilenhoehe * 1.5);
        expect(mass.kurzBreite, `Kurztextbreite bei ${wo}`).toBeGreaterThan(0);

        messungen.push({ breite, dichte, ...mass });
      }
      await testInfo.attach('langtext-messung.json', {
        body: JSON.stringify(messungen, null, 2),
        contentType: 'application/json',
      });
    });
  }
});

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

async function seedeEintrag(page: Page, einsatzId: string, inhalt: string = MELDUNG) {
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
    data: { typ: 'meldung', inhalt, von: 'ELW 1', an: 'Leitstelle' },
  });
  expect(
    antwort.ok(),
    `Seeding ETB-Eintrag: ${antwort.status()} ${await antwort.text()}`,
  ).toBeTruthy();
}

test('bei 390 px scrollt der Seitenrumpf nicht seitlich, und die Chronologie steht als Zeitachse', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB Breite ${Date.now()}`);
  await seedeEintrag(page, einsatzId);

  await page.setViewportSize(HANDSCHIRM);
  await page.goto(`/einsaetze/${einsatzId}/etb`);

  const bereich = page.getByRole('region', { name: 'Einsatztagebuch' });
  await expect(bereich).toHaveCount(1);
  // Der gesäte Eintrag ist der Anker — sonst wäre die Aussage auch bei einer leeren Seite wahr.
  await expect(bereich.getByText(MELDUNG)).toHaveCount(1);

  const mass = await page.evaluate(() => ({
    scroll: document.body.scrollWidth,
    innen: window.innerWidth,
  }));
  expect(
    mass.scroll,
    `Body scrollt seitlich: ${mass.scroll}px gegen ${mass.innen}px Fensterbreite`,
  ).toBeLessThanOrEqual(mass.innen + SUBPIXEL);

  await expect(bereich.locator('[data-testid="etb-ereigniszeile"]')).toHaveCount(1);
  await expect(bereich.locator('table')).toHaveCount(0);

  // Die Schnellerfassung am Fuß bleibt erreichbar: sichtbar im Fenster, ohne Blättern.
  await expect(page.getByPlaceholder('Inhalt …')).toBeInViewport();
});

test('bei 1366 px bekommt der Meldungstext mindestens 45 % der Zeitachsenbreite', async ({
  page,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB Textbreite ${Date.now()}`);
  await seedeEintrag(page, einsatzId);

  await page.setViewportSize(FUEKW);
  await page.goto(`/einsaetze/${einsatzId}/etb`);

  const bereich = page.getByRole('region', { name: 'Einsatztagebuch' });
  await expect(bereich).toHaveCount(1);
  await expect(bereich.getByText(MELDUNG)).toHaveCount(1);
  // Vorbedingung: im Fükw (kompakt ab `lg`) steht die Spaltenzeile. Gemessen wird gegen die
  // Zeitachse selbst, nicht gegen das Fenster.
  await expect(bereich.getByTestId('etb-ereigniszeile')).toHaveAttribute(
    'data-lfh-form',
    'spalten',
  );
  const text = await bereich.locator('.markdown').first().boundingBox();
  const flaeche = await bereich.boundingBox();
  expect(text, 'Meldungstext nicht messbar').not.toBeNull();
  expect(flaeche, 'Sichtfläche nicht messbar').not.toBeNull();

  // Der Textblock ist so breit wie seine Spalte, das misst also die Spalte, die der Text
  // bekommt — nicht die Länge des kurzen Textes.
  const anteil = text!.width / flaeche!.width;
  expect(
    anteil,
    `Meldungstext bekommt ${Math.round(anteil * 100)} % der Zeitachse ` +
      `(${Math.round(text!.width)}px von ${Math.round(flaeche!.width)}px), Soll ≥ 45 %`,
  ).toBeGreaterThanOrEqual(MINDESTANTEIL);
});

/**
 * `autoFocus` am Menüauslöser (LFH-683, `src/components/MenueAusloeser.tsx`): in jsdom bleibt der
 * Fokus beim Öffnen am Auslöser, belegt wird es deshalb hier. Das ETB steht für alle Aufrufer des
 * Bausteins: die Mechanik sitzt dort genau einmal.
 */
test.describe('LFH-683: Menüauslöser per Tastatur', () => {
  test('Enter öffnet das Menü, der Fokus liegt darin, Pfeil hebt hervor, Escape schließt', async ({
    page,
  }) => {
    await page.setViewportSize(FUEKW);
    await anmelden(page, { startseite: false });
    const einsatzId = await einsatzPerApi(page, `E2E Menüfokus ${Date.now()}`);
    await seedeEintrag(page, einsatzId);
    await page.goto(`/einsaetze/${einsatzId}/etb`);
    const sicht = page.getByRole('region', { name: 'Einsatztagebuch' });
    await expect(sicht.getByText(MELDUNG, { exact: true })).toBeVisible();
    // Erst den Ladefokus abwarten: ab `md` fokussiert die Erfassung ihr Feld, sobald die Entwürfe
    // aus IndexedDB stehen. Kam das nach dem Öffnen, zog es den Fokus aus dem Menü (auf alpha
    // 4 von 5 Läufen rot). Bei einer Meldung ist das das leere Pflichtfeld Von (kwc2yszv).
    await expect(
      page.locator('.etb-erfassung-sticky').getByRole('combobox', { name: 'Von', exact: true }),
    ).toBeFocused();

    const ausloeser = sicht.getByRole('button', { name: 'Aktionen zu Eintrag 1', exact: true });
    await ausloeser.focus();
    await page.keyboard.press('Enter');
    const menue = page.locator('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
    await expect(menue).toBeVisible();
    // Der Fokus ist ins Menü gewandert, nicht am Auslöser geblieben.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.closest('[role="menu"]') != null))
      .toBe(true);

    await page.keyboard.press('ArrowDown');
    await expect(menue.locator('.ant-dropdown-menu-item-active')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(menue).toHaveCount(0);
  });
});

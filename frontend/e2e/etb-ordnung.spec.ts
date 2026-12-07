import { expect, test, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenAlsAdmin } from './rollen-kern';

/**
 * Das ETB wahlweise nach Ereigniszeit (LLH-2289): ein Nachtrag mit früher Zeit steht nach Nummer
 * unten und nach Zeit an seiner Zeit; die Wahl bleibt beim Neuladen, der Kopf nennt sie, und der
 * Druck ordnet immer nach Nummer. Die Logik der Seite (Abfrage, Sprung, Marke) deckt Vitest
 * (`pages/EtbPage.ordnung.test.tsx`); hier steht, was nur der Browser zeigt: der Ablauf über Neuladen
 * und Druckansicht und der Umschalter mit Pfeil im echten Layout.
 */

const WORTE = ['Alpha', 'Bravo', 'Charlie', 'Nachtrag'] as const;
type Wort = (typeof WORTE)[number];

/** Ereigniszeiten: der Nachtrag wird zuletzt erfasst, liegt aber zwischen Alpha und Bravo. */
const ZEITEN: Record<Wort, string> = {
  Alpha: '2026-10-01 09:00:00',
  Bravo: '2026-10-01 09:10:00',
  Charlie: '2026-10-01 09:20:00',
  Nachtrag: '2026-10-01 09:05:00',
};

async function saeen(page: Page, einsatzId: string): Promise<Record<Wort, number>> {
  const nummern = {} as Record<Wort, number>;
  // Nacheinander: die laufende Nummer folgt der Erfassung, der Nachtrag kommt zuletzt.
  for (const wort of WORTE) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Ordnung ${wort}`,
        von: 'ELW 1',
        an: 'Leitstelle',
        ereigniszeit: ZEITEN[wort],
      },
    });
    expect(antwort.ok(), `Eintrag ${wort}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    nummern[wort] = ((await antwort.json()) as { lfd_nr: number }).lfd_nr;
  }
  return nummern;
}

/** Die vier Einträge in der Reihenfolge der Zeitachse. */
async function reihenfolge(page: Page): Promise<Wort[]> {
  const texte = await page
    .getByRole('region', { name: 'Einsatztagebuch' })
    .locator('[data-zeile]')
    .allTextContents();
  return texte.flatMap((t) => {
    const treffer = /Ordnung (Alpha|Bravo|Charlie|Nachtrag)/.exec(t);
    return treffer ? [treffer[1] as Wort] : [];
  });
}

const ordnungsgruppe = (page: Page) =>
  page.getByRole('radiogroup', { name: 'Ordnung der Zeitachse' });
const merkmal = (page: Page) => page.locator('[data-lfh="etb-ordnung-merkmal"]');
const pfeilSpalten = (page: Page) =>
  page.locator('[data-lfh="etb-spaltenkopf"] [data-lfh="etb-ordnungspfeil"]');

test('ETB nach Ereigniszeit: Umschalter, Kopfmerkmal, Pfeil, Neuladen und Druck nach Nummer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB-Ordnung ${Date.now()}`);
  const nr = await saeen(page, einsatzId);

  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await expect(
    page.getByRole('region', { name: 'Einsatztagebuch' }).getByText('Ordnung Alpha'),
  ).toBeVisible();

  // Nach Nummer (Vorgabe): der Nachtrag steht unten, kein Merkmal, der Pfeil an „Nr.“.
  await expect(
    ordnungsgruppe(page).getByRole('radio', { name: /nach laufender Nummer/ }),
  ).toBeChecked();
  expect(await reihenfolge(page)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Nachtrag']);
  await expect(merkmal(page)).toHaveCount(0);
  await expect(pfeilSpalten(page)).toHaveCount(1);
  await expect(
    page.locator('[data-lfh="etb-spaltenkopf"] [data-spalte="Nr."] [data-lfh="etb-ordnungspfeil"]'),
  ).toBeVisible();

  // „Zeit“ gewählt: der Nachtrag steht an seiner Zeit, der Kopf nennt die Ordnung, der Pfeil wandert.
  await ordnungsgruppe(page)
    .getByRole('radio', { name: /nach Ereigniszeit/ })
    .click();
  await expect(merkmal(page)).toHaveText('nach Zeit');
  await expect.poll(() => reihenfolge(page)).toEqual(['Alpha', 'Nachtrag', 'Bravo', 'Charlie']);
  await expect(
    page.locator(
      '[data-lfh="etb-spaltenkopf"] [data-spalte="Zeit"] [data-lfh="etb-ordnungspfeil"]',
    ),
  ).toBeVisible();
  await expect(pfeilSpalten(page)).toHaveCount(1);

  // Neuladen: die Wahl gilt je Gerät und bleibt.
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Einsatztagebuch' }).getByText('Ordnung Alpha'),
  ).toBeVisible();
  await expect(
    ordnungsgruppe(page).getByRole('radio', { name: /nach Ereigniszeit/ }),
  ).toBeChecked();
  await expect(merkmal(page)).toHaveText('nach Zeit');
  expect(await reihenfolge(page)).toEqual(['Alpha', 'Nachtrag', 'Bravo', 'Charlie']);

  // Die Druckansicht ordnet immer nach Nummer, auch bei gewählter Zeit-Ordnung.
  await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
    timeout: 60_000,
  });
  const gedruckt = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-lfh="etb-druck-tabelle"] tbody tr')).map((tr) =>
      Number(tr.querySelector('td')!.textContent),
    ),
  );
  const unsere = gedruckt.filter((n) => Object.values(nr).includes(n));
  expect(unsere).toEqual([nr.Alpha, nr.Bravo, nr.Charlie, nr.Nachtrag]);
});

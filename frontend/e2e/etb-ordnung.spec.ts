import { expect, request, test, type Page } from '@playwright/test';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenAlsAdmin, benutzerAnlegen, mitgliedEintragen } from './rollen-kern';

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

/*
 * I1 (Review LLH-2289): nach Ereigniszeit landet ein fremder Nachtrag mitten in der Achse, jüngste
 * und älteste Zeile bleiben. Am Ende hält die Seite die Unterkante: die neue Zeile schiebt nichts
 * Sichtbares nach unten, die Seite steht weiter am Ende, und unten meldet sich „1 Nachtrag weiter
 * oben“. Belegt war vorher: das Dokument wuchs um die Zeile, der Abstand zum Ende blieb bei 69 px,
 * die Achse fror ein und der Hinweis erschien nie. Geometrie und Live-Strom: nur im Browser.
 */
test('ETB nach Zeit: ein fremder Nachtrag am Ende verschiebt nichts und meldet sich unten', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await anmeldenAlsAdmin(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB-Ordnung Nachtrag ${Date.now()}`);
  // Genug Einträge, dass die Achse weit über das Fenster rollt; ihre Zeit steigt mit der Nummer.
  for (let i = 1; i <= 45; i += 1) {
    const zeile = String(i).padStart(2, '0');
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: `Lauf ${zeile}`,
        von: 'ELW 1',
        an: 'Leitstelle',
        ereigniszeit: `2026-10-01 09:${String(10 + i).padStart(2, '0')}:00`,
      },
    });
    expect(antwort.ok(), `Lauf ${zeile}: ${antwort.status()}`).toBe(true);
  }
  const konto = await benutzerAnlegen(page, 'fuehrungspersonal', 'E2E Zweiter Schirm');
  await mitgliedEintragen(page, einsatzId, konto.id, 'fuehrungspersonal');

  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
  );
  await page.goto(`/einsaetze/${einsatzId}/etb`);
  await strom;
  const achse = page.getByRole('region', { name: 'Einsatztagebuch' });
  await ordnungsgruppe(page)
    .getByRole('radio', { name: /nach Ereigniszeit/ })
    .click();
  await expect(merkmal(page)).toHaveText('nach Zeit');
  const letzte = achse.locator('[data-zeile]').filter({ hasText: 'Lauf 45' });
  await expect(letzte).toBeInViewport({ ratio: 1 });
  // Ein Rad am Ende beendet die Öffnungsphase, in der die Seite ohnehin am Ende gehalten wird:
  // gemessen wird der Lesebetrieb, nicht das Öffnen.
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 600);
  await expect(letzte).toBeInViewport({ ratio: 1 });

  const zweiter = await request.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    const login = await zweiter.post('/api/auth/login', {
      data: { benutzername: konto.benutzername, passwort: konto.passwort },
    });
    expect(login.ok(), `Anmelden zweiter Schirm: ${login.status()}`).toBe(true);
    const nachtrag = await zweiter.post(`/api/incidents/${einsatzId}/etb`, {
      data: {
        typ: 'meldung',
        inhalt: 'Nachtrag vom zweiten Schirm',
        von: 'Florian 2',
        an: 'ELW 1',
        ereigniszeit: '2026-10-01 09:12:30',
      },
    });
    expect(nachtrag.ok(), `Nachtrag: ${nachtrag.status()} ${await nachtrag.text()}`).toBe(true);
  } finally {
    await zweiter.dispose();
  }

  const zeile = achse.locator('[data-zeile]').filter({ hasText: 'Nachtrag vom zweiten Schirm' });
  await expect(zeile).toBeAttached();
  await expect(page.getByText('1 Nachtrag weiter oben')).toBeVisible();
  // Die Seite steht weiter am Ende: die jüngste Zeile ganz im Bild, der Nachtrag weit oben.
  await expect(letzte).toBeInViewport({ ratio: 1 });
  await expect(zeile).not.toBeInViewport();

  await page.getByRole('button', { name: 'zeigen', exact: true }).click();
  await expect(zeile).toBeInViewport();
  await expect(zeile).toHaveClass(/zeile-hervorgehoben/);
  await expect(page.getByText('1 Nachtrag weiter oben')).toHaveCount(0);
});

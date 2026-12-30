import { expect, test, type Locator, type Page } from '@playwright/test';
import { anmeldenOhneStartseite } from './lageplan-kern';
import { ADMIN, ADMIN_PW, anmeldenAlsAdmin } from './rollen-kern';

/**
 * Ausgabeansicht der Verpflegung am Stab (LLH-1032; Spec `kraefte-verpflegung`, „Ausgabe
 * zählen“): Desktop in `kompakt`. Gezählt wird in eine Sammlung, die als EINE Ausgabe gebucht
 * wird (nach Ruhe, über „Buchen“, ab 50 Portionen, beim Verlassen). Sonderkost zählt die Menge
 * mit, also nie 422. Ohne Netz steht das Bündel als „ausstehend“ und läuft danach genau einmal
 * ein.
 *
 * Seeding als Admin über die API. Kein `networkidle` (LFH-385).
 *
 * Mutationsproben: Sonderkost-Tipp ohne Mengenzuwachs (`ausgabeSammlung.ts`, `menge` zählt nur
 * Normalkost) → 422, der Test „Sonderkost“ wird rot; die Sammelzeile nur bei offenem Bündel
 * gerendert (`AusgabeAnsicht.tsx`) → die Lage der Zähltasten ändert sich beim ersten Tipp, der
 * Test „Lage“ wird rot.
 */

interface Zeitfenster {
  id: number;
  ausgegeben: { gesamt: number; sonderkost: Record<string, number> };
  ausgaben: { id: number; menge: number; zurueckgenommen_at?: string | null }[];
}

async function anlegen<T = { id: number }>(page: Page, pfad: string, data?: unknown): Promise<T> {
  const antwort = await page.request.post(pfad, data === undefined ? {} : { data });
  expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return (await antwort.json()) as T;
}

/** Ein Einsatz mit einem laufenden Zeitfenster „Mittag Deich“ (40 EP, davon 4 vegetarisch). */
async function saeen(
  page: Page,
  minutenVon = -10,
  minutenBis = 110,
  {
    sonderkost = { vegetarisch: 4 },
    kraefte = 30,
    ohneStartseite = false,
  }: { sonderkost?: Record<string, number>; kraefte?: number; ohneStartseite?: boolean } = {},
) {
  // `ohneStartseite`: Anmeldung über die API. Das Formular lädt die ganze App einmal mehr
  // (Einsatzliste), lokal 3,5 bis 8 s (LLH-1533); wer nur die Ausgabe misst, braucht das nicht.
  if (ohneStartseite) await anmeldenOhneStartseite(page, ADMIN, ADMIN_PW);
  else await anmeldenAlsAdmin(page);
  const e = (await anlegen(page, '/api/incidents', { bezeichnung: `E2E Ausgabe ${Date.now()}` }))
    .id;
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  const zf = await anlegen(page, `/api/incidents/${e}/catering/time-slots`, {
    bezeichnung: 'Mittag Deich',
    von_at: zeit(minutenVon),
    bis_at: zeit(minutenBis),
    bedarf_kraefte: kraefte,
    bedarf_betreute: 10,
    sonderkost,
  });
  return { e, zf: zf.id };
}

async function zeitfenster(page: Page, e: number): Promise<Zeitfenster> {
  const r = await page.request.get(`/api/incidents/${e}/catering`);
  return ((await r.json()) as { zeitfenster: Zeitfenster[] }).zeitfenster[0];
}

/** Zählt die POSTs auf `…/zeitfenster/:id/ausgaben` samt Status. */
function ausgabenZaehler(page: Page) {
  const status: number[] = [];
  page.on('response', (r) => {
    if (
      r.request().method() === 'POST' &&
      /\/catering\/time-slots\/\d+\/distributions$/.test(r.url())
    ) {
      status.push(r.status());
    }
  });
  return status;
}

async function oeffne(page: Page, e: number, zf: number) {
  await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
  await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-dichte', 'kompakt');
}

const plus1 = (page: Page) =>
  page.locator('[data-lfh="zaehltasten"]').getByRole('button', { name: '+1', exact: true });

test('Sonderkost-Taste und „+1“: eine Ausgabe mit Sonderkost, keine 422; „−1“ erst nach dem Tipp frei; Rückgängig', async ({
  page,
}) => {
  const { e, zf } = await saeen(page);
  const status = ausgabenZaehler(page);
  await oeffne(page, e, zf);

  const minus = page.getByRole('button', { name: '−1', exact: true });
  await expect(minus).toBeDisabled();
  await expect(page.locator('[data-lfh="zaehltasten-grund"]')).toHaveText('keine Sammlung');

  await page.getByRole('button', { name: /^vegetarisch 0\/4/ }).click();
  await expect(minus).toBeEnabled();
  await plus1(page).click();
  await expect(page.locator('[data-lfh="sammlung-menge"]')).toHaveText('2');
  await page.getByRole('button', { name: 'Buchen', exact: true }).click();

  await expect(
    page.getByText('Gebucht: 2 EP zu ‚Mittag Deich‘ (davon 1 vegetarisch)'),
  ).toBeVisible();
  expect(status).toEqual([201]);
  const nachher = await zeitfenster(page, e);
  expect(nachher.ausgegeben.gesamt).toBe(2);
  expect(nachher.ausgegeben.sonderkost.vegetarisch).toBe(1);

  // Rückgängig nimmt genau diese Ausgabe zurück.
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect
    .poll(async () => (await zeitfenster(page, e)).ausgegeben.gesamt, { timeout: 10_000 })
    .toBe(0);
});

test('„Menge …“ 60 bucht sofort eine Ausgabe über 60 EP', async ({ page }) => {
  const { e, zf } = await saeen(page);
  await oeffne(page, e, zf);
  await page.getByRole('button', { name: 'Menge …', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Menge zählen' });
  await dialog.getByLabel('Menge (EP)').fill('60');
  await dialog.getByRole('button', { name: 'Zählen' }).click();
  // Sofort, nicht erst nach der Ruhe: die Höchstmenge 50 ist erreicht.
  await expect(page.getByText('Gebucht: 60 EP zu ‚Mittag Deich‘')).toBeVisible({ timeout: 2_000 });
  const z = await zeitfenster(page, e);
  expect(z.ausgaben.map((a) => a.menge)).toEqual([60]);
});

test('vergangenes Zeitfenster: Rückfrage statt Sperre, „Ausgabe nachtragen“ trägt nach (LLH-2276)', async ({
  page,
}) => {
  const { e, zf } = await saeen(page, -180, -60);
  await oeffne(page, e, zf);
  await expect(plus1(page)).toBeDisabled();
  await expect(page.locator('[data-lfh="zaehltasten-grund"]')).toHaveText('Zeitfenster vorbei');
  const rueckfrage = page.getByRole('group', { name: 'Rückfrage' });
  await expect(rueckfrage).toContainText('Gezählt wird mit der Uhrzeit jetzt.');
  await rueckfrage.getByRole('button', { name: 'Ausgabe nachtragen', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ausgabe nachtragen: Mittag Deich' });
  await dialog.getByLabel('Menge (EP)').fill('25');
  await dialog.getByRole('button', { name: 'Nachtragen' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-lfh="ausgabe-zeile"]')).toContainText('25 EP');
});

test('vergangenes Zeitfenster: „Trotzdem zählen“ zählt mit der Uhrzeit jetzt (LLH-2276)', async ({
  page,
}) => {
  const { e, zf } = await saeen(page, -180, -60);
  await oeffne(page, e, zf);
  await page.getByRole('button', { name: 'Trotzdem zählen', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Rückfrage' })).toHaveCount(0);
  await expect(plus1(page)).toBeEnabled();
  await plus1(page).click();
  await page.getByRole('button', { name: 'Buchen', exact: true }).click();
  await expect
    .poll(async () => (await zeitfenster(page, e)).ausgegeben.gesamt, { timeout: 10_000 })
    .toBe(1);
});

test('ohne Netz: gezählt steht „ausstehend“, nach der Rückkehr läuft genau eine Ausgabe ein', async ({
  page,
}) => {
  const { e, zf } = await saeen(page);
  await oeffne(page, e, zf);
  await page.context().setOffline(true);
  await expect(page.locator('[data-lfh="ausgabe-offline"]')).toHaveText('Offline vorgemerkt');
  for (let i = 0; i < 3; i++) await plus1(page).click();
  await page.getByRole('button', { name: 'Buchen', exact: true }).click();
  await expect(page.getByText('Offline vorgemerkt: 3 EP zu ‚Mittag Deich‘')).toBeVisible();
  await expect(page.locator('[data-lfh="ausgabe-ausstehend"]')).toHaveText('+ 3 ausstehend');
  // Nicht in der Deckung: „fehlt“ zeigt weiter die Zahl des Servers.
  await expect(
    page
      .locator('[data-lfh="kennzahl"]', { hasText: 'fehlt' })
      .locator('[data-lfh="kennzahl-wert"]'),
  ).toHaveText('40');

  await page.context().setOffline(false);
  await expect
    .poll(async () => (await zeitfenster(page, e)).ausgaben.map((a) => a.menge), {
      timeout: 30_000,
    })
    .toEqual([3]);
  // Ohne Vorgemerktes steht kein „ausstehend“ (LLH-2419 V4).
  await expect(page.locator('[data-lfh="ausgabe-ausstehend"]')).toHaveCount(0);
});

/*
 * Lage der Zähltasten (Spec „Ausgabeansicht eines Zeitfensters“: ein Tipp, eine Ablehnung oder ein
 * Wechsel der Verbindung verschiebt keine Zähltaste). Am Desktop und bei 390 px in allen drei
 * Stufen: dort ist der Kopf so schmal, dass ein wachsender Text („davon 1 vegetarisch“, eine
 * Stelle mehr in der Legende) die Zeile umbrechen und alles darunter schieben könnte.
 *
 * Mutationsproben: Sonderkost-Text der Sammlung wieder in die umbrechende Zeile vor „Buchen“
 * → 390 px rot; Legende wieder als ein umbrechender Text → 390 px `kompakt` rot; Grund einer
 * abgelehnten Rücknahme wieder im Seitenhinweis → rot.
 */
for (const { breite, hoehe, dichte } of [
  { breite: 1440, hoehe: 900, dichte: 'kompakt' },
  { breite: 390, hoehe: 844, dichte: 'kompakt' },
  { breite: 390, hoehe: 844, dichte: 'komfortabel' },
  { breite: 390, hoehe: 700, dichte: 'handschuh' },
]) {
  test(`Lage: Tipps und eine abgelehnte Rücknahme verschieben keine Zähltaste (${breite}×${hoehe}, ${dichte})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: breite, height: hoehe });
    // Bedarf 150: bei 390 px in `kompakt` passt die Legende mit „Sammlung 0 … Rest 150“ knapp
    // in eine Zeile, mit „Sammlung 11 … Rest 139“ nicht mehr.
    const { e, zf } = await saeen(page, -10, 110, {
      sonderkost: { vegetarisch: 4, vegan: 2 },
      kraefte: 140,
    });
    await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
    await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);

    const vegetarisch = page.getByRole('button', { name: /^vegetarisch/ });
    const vegan = page.getByRole('button', { name: /^vegan/ });
    const tasten: [string, Locator][] = [
      ['−1', page.getByRole('button', { name: '−1', exact: true })],
      ['Menge …', page.getByRole('button', { name: 'Menge …', exact: true })],
      ['+5', page.getByRole('button', { name: '+5', exact: true })],
      ['+10', page.getByRole('button', { name: '+10', exact: true })],
      ['+1', plus1(page)],
      ['vegetarisch', vegetarisch],
      ['vegan', vegan],
      ['Buchen', page.getByRole('button', { name: 'Buchen', exact: true })],
    ];
    // Immer am Seitenanfang gemessen: ein Klick rollt die Taste ins Bild, das klebende Tastenfeld
    // steht aber relativ zum Fenster; so sind beide Arten vergleichbar.
    const lage = async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      return Promise.all(
        tasten.map(async ([name, t]) => {
          const box = (await t.boundingBox())!;
          return { name, x: box.x, y: box.y, w: box.width, h: box.height };
        }),
      );
    };
    const vorher = await lage();
    const gleich = async (wann: string) => {
      const nachher = await lage();
      for (const [i, v] of vorher.entries()) {
        expect(nachher[i], `${v.name} ${wann}`).toEqual(v);
      }
    };

    await vegetarisch.click();
    await expect(page.locator('[data-lfh="sammlung-menge"]')).toHaveText('1');
    await gleich('nach dem ersten Tipp (vegetarisch)');

    await vegan.click();
    for (let i = 0; i < 9; i++) await plus1(page).click();
    await expect(page.locator('[data-lfh="sammlung-menge"]')).toHaveText('11');
    await gleich('nach vegan und 9 × „+1“ (zweistellig)');

    await page.getByRole('button', { name: 'Buchen', exact: true }).click();
    await expect(page.getByText(/^Gebucht: 11 EP/)).toBeVisible();
    await gleich('nach dem Buchen');

    // Die Ausgabe ist schon anderswo zurückgenommen: „Rückgängig“ wird abgelehnt.
    const [ausgabe] = (await zeitfenster(page, e)).ausgaben;
    await anlegen(page, `/api/incidents/${e}/catering/distributions/${ausgabe.id}/undo`, {});
    await page.getByRole('button', { name: 'Rückgängig' }).click();
    await expect(page.locator('[data-lfh="ausgabe-ablehnung"]')).toContainText(
      'Nicht zurückgenommen',
    );
    await gleich('nach der abgelehnten Rücknahme');
  });
}

/**
 * Gezählt, aber nie gebucht (LLH-1794): nach zweimal „+10“ ist die Seite gerollt. Zählerstand und
 * „Buchen“ stehen in der klebenden Leiste neben „+1“ und bleiben im Bild.
 *
 * Mutationsprobe: die Sammelzeile zurück in den Kopf (`AusgabeAnsicht.tsx`) → „Buchen“ liegt
 * gerollt über der Fensterkante, der Test wird rot.
 */
for (const { breite, hoehe, dichte } of [
  { breite: 390, hoehe: 700, dichte: 'handschuh' },
  { breite: 1024, hoehe: 600, dichte: 'komfortabel' },
]) {
  test(`gerollt: Sammlung und „Buchen“ bleiben in der Leiste im Bild (${breite}×${hoehe}, ${dichte})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: breite, height: hoehe });
    const { e, zf } = await saeen(page, -10, 110, { kraefte: 140 });
    await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
    await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
    const zehn = page.getByRole('button', { name: '+10', exact: true });
    await zehn.click();
    await zehn.click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const menge = page.locator('[data-lfh="sammlung-menge"]');
    await expect(menge).toHaveText('20');
    const buchen = page.getByRole('button', { name: 'Buchen', exact: true });
    await expect(menge).toBeInViewport({ ratio: 1 });
    await expect(buchen).toBeInViewport({ ratio: 1 });
    await expect(plus1(page)).toBeInViewport({ ratio: 1 });
    // Eine Reihe: „Buchen“ und „+1“ teilen sich die Höhe, kein eigener Streifen darüber.
    const b = (await buchen.boundingBox())!;
    const p = (await plus1(page).boundingBox())!;
    expect(b.y + b.height).toBeGreaterThan(p.y);
    expect(p.width).toBeGreaterThanOrEqual(72);
    expect(p.height).toBeGreaterThanOrEqual(72);
  });
}

test('4 × „+1“, dann sofort zur Modulseite: genau eine Ausgabe über 4 EP, kein Rückgängig-Toast', async ({
  page,
}) => {
  const { e, zf } = await saeen(page);
  await oeffne(page, e, zf);
  for (let i = 0; i < 4; i++) await plus1(page).click();
  // Verlassen bucht: das Bündel geht ohne Hinweis in die Warteschlange und läuft von dort ein.
  await page.getByRole('link', { name: 'Verpflegung' }).first().click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${e}/verpflegung$`));
  await expect
    .poll(async () => (await zeitfenster(page, e)).ausgaben.map((a) => a.menge), {
      timeout: 30_000,
    })
    .toEqual([4]);
  await expect(page.getByRole('button', { name: 'Rückgängig' })).toHaveCount(0);
  await expect(page.getByText(/^Gebucht:/)).toHaveCount(0);
});

/**
 * Höhe der Ansicht (LLH-1294): mit kurzer Liste rollt nichts, Kopf und Tastenfeld stehen ganz im
 * Bild, und das Tastenfeld schließt unten mit dem Scrollbereich ab (D9). Am Stab rollt das
 * Dokument, am Gerät das `main` zwischen Kopfzeile und Gerätenavigation. Bedarf 1840 EP: auch
 * vierstellig stehen Bedarf, ausgegeben und fehlt in einer Zeile, ohne seitlichen Überlauf.
 *
 * Am Stab bei 390 × 700 trägt der Rahmen mehr als am Gerät (Kopfleiste zweizeilig, Ortspfad); dort
 * rollt die Seite um wenige Pixel. Unter `md` rollt die Kopfleiste mit, geprüft wird deshalb, dass
 * Kopf und Tasten auch am Ende des Bildlaufs ganz im Bild stehen.
 *
 * Mutationsproben: `useRestHoehe` in `AusgabeAnsicht.tsx` durch `minHeight: '100dvh'` ersetzt →
 * der Scrollbereich rollt um Kopf und Navigation, die strengen Fälle werden rot; `spalten` am
 * Kennzahlenband entfernt → das Gerät bei 390 × 700 rollt um etwa 60 px.
 */
async function pruefeHoehe(
  page: Page,
  wo: string,
  scrollbereich: string | null,
  { rollen = false }: { rollen?: boolean } = {},
) {
  const kopf = page.locator('[data-lfh="ausgabe-kopf"]');
  const tasten = page.locator('[data-lfh="zaehltasten"]');
  const messen = () =>
    page.evaluate((sel) => {
      const b = sel ? document.querySelector<HTMLElement>(sel)! : document.documentElement;
      const sicht = sel ? b.clientHeight : window.innerHeight;
      // Die Unterkante des Bildlaufs: am Gerät die des `main` (über dessen Polsterung hinweg,
      // LLH-1504), am Stab die Fensterkante.
      const kante = sel ? b.getBoundingClientRect().top + b.clientTop + b.clientHeight : sicht;
      const feld = document.querySelector('[data-lfh="zaehltasten"]')!.getBoundingClientRect();
      return {
        // Wie weit sich der Scrollbereich rollen lässt.
        rollt: b.scrollHeight - sicht,
        // Abstand des Tastenfelds zur Unterkante des Scrollbereichs (es schließt mit ihr ab, D9).
        // Bis 1 px ist Rundung: die Mindesthöhe wird abgerundet, damit nichts rollt.
        luecke: Math.abs(kante - feld.bottom) <= 1 ? 0 : Math.round(kante - feld.bottom),
        seitlich: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    }, scrollbereich);
  // Die Höhe wird nach einer Größenänderung im nächsten Bild nachgezogen: daher `poll`.
  if (rollen) {
    await expect
      .poll(
        async () => {
          const { luecke, seitlich } = await messen();
          return { luecke, seitlich };
        },
        { message: wo },
      )
      .toEqual({ luecke: 0, seitlich: 0 });
  } else {
    await expect.poll(messen, { message: wo }).toEqual({ rollt: 0, luecke: 0, seitlich: 0 });
  }
  await expect(kopf, wo).toBeInViewport({ ratio: 1 });
  await expect(tasten, wo).toBeInViewport({ ratio: 1 });
  if (rollen) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(kopf, `${wo}, am Ende des Bildlaufs`).toBeInViewport({ ratio: 1 });
    await expect(tasten, `${wo}, am Ende des Bildlaufs`).toBeInViewport({ ratio: 1 });
  }
}

for (const flaeche of [
  { width: 390, height: 700 },
  { width: 1280, height: 800 },
]) {
  const groesse = `${flaeche.width}×${flaeche.height}`;

  test(`Höhe am Stab: kurze Liste, Kopf und Tasten im Bild (${groesse})`, async ({ page }) => {
    await page.setViewportSize(flaeche);
    const { e, zf } = await saeen(page, -10, 110, { kraefte: 1830 });
    await oeffne(page, e, zf);
    await pruefeHoehe(page, 'Stab', null, { rollen: flaeche.width < 768 });
  });

  test(`Höhe am Gerät: kurze Liste rollt nicht, Kopf und Tasten im Bild (${groesse})`, async ({
    page,
    browser,
  }) => {
    const { e, zf } = await saeen(page, -10, 110, { kraefte: 1830 });
    const kopplung = await anlegen<{ code: { code: string } }>(
      page,
      `/api/incidents/${e}/devices`,
      {
        ansicht: 'verpflegung',
        bezeichnung: 'Ausgabe Deich',
      },
    );
    const kontext = await browser.newContext({ viewport: flaeche });
    const geraet = await kontext.newPage();
    try {
      await geraet.goto(`/koppeln#${kopplung.code.code}`);
      await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
      await expect(geraet).toHaveURL(new RegExp(`/geraet/${e}/verpflegung$`));
      await geraet.goto(`/geraet/${e}/verpflegung/${zf}/ausgabe`);
      await expect(geraet.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
      await expect(geraet.getByRole('navigation', { name: 'Gerätenavigation' })).toBeInViewport({
        ratio: 1,
      });
      await pruefeHoehe(geraet, 'Gerät', '.geraet-huelle > main');
    } finally {
      await kontext.close();
    }
  });
}

/**
 * Schmal (LLH-1504): auch ein langer Name („ohne Schweinefleisch 0/100 fehlt 100“) bleibt in seiner
 * Sonderkost-Taste, und das Menü weiterer Kostformen steht rechts neben der letzten, auf ihrer Höhe.
 * Mutationsprobe: `whiteSpace: 'normal'` an der Taste entfernt → bei 320 px läuft sie über, rot.
 */
async function pruefeSonderkostLage(page: Page, wo: string) {
  const lage = await page.evaluate(() => {
    const tasten = [
      ...document.querySelectorAll<HTMLElement>('[data-lfh="ausgabe-sonderkost"] [data-kostform]'),
    ];
    const letzte = tasten[tasten.length - 1].getBoundingClientRect();
    const menue = document
      .querySelector('[data-lfh="ausgabe-sonderkost"] [aria-label="Weitere Kostform …"]')!
      .getBoundingClientRect();
    return {
      ueberlauf: tasten
        .filter((t) => t.scrollWidth > t.clientWidth + 1)
        .map((t) => t.dataset.kostform),
      rechts: menue.left >= letzte.right,
      aufHoehe: menue.top < letzte.bottom && menue.bottom > letzte.top,
    };
  });
  expect(lage, `${wo}: Sonderkost-Tasten und Menü`).toEqual({
    ueberlauf: [],
    rechts: true,
    aufHoehe: true,
  });
}

/**
 * Handy mit Touch ohne gespeicherte Wahl (LLH-1504): die Ansicht beginnt in `komfortabel` und ist
 * bei 390 × 700 höher als der Schirm; das Kennzahlenband steht dort zweizeilig. Rollt es unter
 * die obere Kante (am Stab unter den Rahmen, am Gerät an die Oberkante des `main`), stehen Bedarf,
 * ausgegeben und fehlt in der Kurzzeile an dieser Kante, bis ans Ende des Bildlaufs. Das
 * Tastenfeld bleibt unten erreichbar, und rückwärts fokussiert steht ein Ziel unter der Kurzzeile,
 * nicht dahinter (`scroll-padding` in `index.css`).
 *
 * Geprüft wird der ganze Bildlauf in Schritten: an jeder Stelle stehen die drei Zahlen frei im
 * Bild, im Band oder in der Kurzzeile.
 *
 * Mutationsproben: `position: 'sticky'` am Anker der Kurzzeile (`AusgabeAnsicht.tsx`) entfernt →
 * die Zeile rollt mit hinaus, rot; `kurzzeileSichtbar` immer `false` → rot ab dem ersten Schritt
 * unter der Kante; die Regel `:root:has([data-lfh='ausgabe-kurzzeile'])` bzw. `main:has(…)` in
 * `index.css` entfernt → rückwärts getabbt steht ein Ziel hinter der Zeile, rot; der Polsterungsabzug in
 * `restHoeheVon` (Gerät) entfernt → die Zeile steht 12 px unter der Kante, rot; `bottom` des
 * Tastenfelds wieder `0` → am Gerät steht es beim Rollen 12 px über der Unterkante, die Liste
 * scheint darunter durch, rot.
 */
async function pruefeKurzzeile(page: Page, wo: string, scrollbereich: string | null) {
  await expect(page.locator('html'), wo).toHaveAttribute('data-dichte', 'komfortabel');
  const kurzzeile = page.locator('[data-lfh="ausgabe-kurzzeile"]');
  const kopf = page.locator('[data-lfh="ausgabe-kopf"]');

  // Vorbedingungen: die Ansicht rollt wirklich, und das Band ist zweizeilig (sonst prüfte der Test
  // den Fall nicht, für den es die Zeile gibt).
  const vorab = await page.evaluate((sel) => {
    const b = sel ? document.querySelector<HTMLElement>(sel)! : document.documentElement;
    const werte = [
      ...document.querySelectorAll('[data-lfh="ausgabe-kopf"] [data-lfh="kennzahl-wert"]'),
    ].map((w) => Math.round(w.getBoundingClientRect().top));
    return { strecke: b.scrollHeight - b.clientHeight, zeilen: new Set(werte).size };
  }, scrollbereich);
  expect(vorab.strecke, `${wo}: die Ansicht rollt`).toBeGreaterThan(200);
  expect(vorab.zeilen, `${wo}: das Kennzahlenband steht zweizeilig`).toBe(2);
  // Schmal stehen die Sonderkost-Tasten untereinander und gleich breit, links bündig.
  const sonderkost = await page
    .locator('[data-lfh="ausgabe-sonderkost"] [data-kostform]')
    .evaluateAll((el) =>
      el.map((e) => {
        const r = e.getBoundingClientRect();
        return { links: Math.round(r.left), breite: Math.round(r.width) };
      }),
    );
  expect(sonderkost, `${wo}: Sonderkost`).toHaveLength(2);
  expect(sonderkost[1], `${wo}: Sonderkost gleich breit, untereinander`).toEqual(sonderkost[0]);
  await pruefeSonderkostLage(page, wo);
  await expect(kurzzeile, `${wo}: ohne Bildlauf keine Kurzzeile`).toHaveAttribute(
    'data-sichtbar',
    'false',
  );
  await expect(kurzzeile).toHaveCSS('visibility', 'hidden');

  // Der ganze Bildlauf in Schritten von 40 px: an jeder Stelle die drei Zahlen frei im Bild.
  const befunde = await page.evaluate(async (sel) => {
    const b = sel ? document.querySelector<HTMLElement>(sel)! : document.documentElement;
    const bild = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const kante = () =>
      sel
        ? b.getBoundingClientRect().top + b.clientTop
        : parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue('--lfh-rahmen-oben'),
          ) || 0;
    const unten = () =>
      sel ? b.getBoundingClientRect().top + b.clientTop + b.clientHeight : innerHeight;
    const frei = (el: Element) => {
      const r = el.getBoundingClientRect();
      const oben = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return oben != null && (el === oben || el.contains(oben));
    };
    const aus: string[] = [];
    const ende = b.scrollHeight - b.clientHeight;
    for (let y = 0; ; y = Math.min(ende, y + 40)) {
      b.scrollTop = y;
      await bild();
      const kz = document.querySelector('[data-lfh="ausgabe-kurzzeile"]')!;
      const r = kz.getBoundingClientRect();
      const k = kante();
      if (getComputedStyle(kz).visibility === 'visible') {
        if (Math.abs(r.top - k) > 1) aus.push(`${y}: Kurzzeile bei ${r.top}, Kante ${k}`);
        for (const z of kz.querySelectorAll('[data-lfh="kurzzeile-zahl"]')) {
          if (!frei(z)) aus.push(`${y}: Kurzzeile „${z.textContent}“ verdeckt`);
        }
      } else {
        for (const w of document.querySelectorAll(
          '[data-lfh="ausgabe-kopf"] [data-lfh="kennzahl-wert"]',
        )) {
          const wr = w.getBoundingClientRect();
          if (wr.top < k - 0.5 || wr.bottom > unten() + 0.5 || !frei(w)) {
            aus.push(`${y}: „${w.textContent}“ im Kopf nicht frei, Kurzzeile verborgen`);
          }
        }
      }
      // Das Tastenfeld steht an jeder Stelle an der Unterkante: nichts schiene darunter durch,
      // und keine Taste verschiebt sich beim Rollen.
      const feld = document.querySelector('[data-lfh="zaehltasten"]')!.getBoundingClientRect();
      if (Math.abs(feld.bottom - unten()) > 1) {
        aus.push(`${y}: Tastenfeld endet bei ${feld.bottom}, Unterkante ${unten()}`);
      }
      if (y >= ende) break;
    }
    return aus;
  }, scrollbereich);
  expect(befunde, `${wo}: Zahlen beim Rollen`).toEqual([]);

  // Am Ende des Bildlaufs: dieselben Zahlen wie im Kopf, das Tastenfeld ganz im Bild.
  await expect(kurzzeile, `${wo}, am Ende`).toHaveAttribute('data-sichtbar', 'true');
  await expect(kurzzeile, `${wo}, am Ende`).toBeInViewport({ ratio: 1 });
  for (const titel of ['Bedarf', 'Ausgegeben', 'Fehlt']) {
    const imKopf = await kopf
      .locator('[data-lfh="kennzahl"]', { hasText: titel })
      .locator('[data-lfh="kennzahl-wert"]')
      .innerText();
    await expect(
      kurzzeile.locator('[data-lfh="kurzzeile-zahl"]', { hasText: titel }),
      `${wo}: ${titel}`,
    ).toContainText(imKopf.replace(/\s*EP$/, ''));
  }
  // Höchstens ein halbes Pixel fehlt: Die Höhe des Inhalts ist krumm, der Bildlauf endet auf ganzen
  // Pixeln, und Chromium 161 zählt den Rest als verdeckt, obwohl das Feld an der Kante endet.
  // Ein ganzes fehlendes Pixel von 191 (0,9948) fällt weiter durch.
  const feld = page.locator('[data-lfh="zaehltasten"]');
  const hoehe = await feld.evaluate((el) => el.getBoundingClientRect().height);
  await expect(feld, wo).toBeInViewport({ ratio: 1 - 0.5 / hoehe });
  const plusFrei = await plus1(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(plusFrei, `${wo}: „+1“ frei`).toBe(true);

  // Rückwärts mit der Tastatur, von „+1“ bis zur Sonderkost: jedes Ziel rollt der Browser an die
  // obere Kante, und dort steht es unter der Kurzzeile, nicht dahinter (`scroll-padding`).
  await plus1(page).focus();
  const verdeckt: string[] = [];
  let anSonderkost = false;
  for (let i = 0; i < 30 && !anSonderkost; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const stand = await page.evaluate(() => {
      const fokus = document.activeElement as HTMLElement;
      const kz = document.querySelector('[data-lfh="ausgabe-kurzzeile"]')!;
      const zeile = kz.getBoundingClientRect();
      const r = fokus.getBoundingClientRect();
      return {
        name: fokus.getAttribute('aria-label') ?? fokus.textContent ?? '',
        sonderkost: fokus.closest('[data-lfh="ausgabe-sonderkost"]') != null,
        unter:
          getComputedStyle(kz).visibility !== 'visible' || r.top >= zeile.bottom - 0.5
            ? null
            : `${Math.round(r.top)} < ${Math.round(zeile.bottom)}`,
      };
    });
    if (stand.unter) verdeckt.push(`„${stand.name}“: ${stand.unter}`);
    anSonderkost = stand.sonderkost;
  }
  expect(anSonderkost, `${wo}: rückwärts bis zur Sonderkost`).toBe(true);
  expect(verdeckt, `${wo}: rückwärts getabbt unter der Kurzzeile`).toEqual([]);
}

test.describe('Handy mit Touch, komfortabel (390×700)', () => {
  const flaeche = { width: 390, height: 700 };
  test.use({ hasTouch: true, viewport: flaeche });

  /** Zeitfenster mit Sonderkost und zehn Buchungen: die Liste ist lang. */
  async function saeenLang(page: Page) {
    const { e, zf } = await saeen(page, -60, 60, {
      sonderkost: { vegetarisch: 4, ohne_schwein: 100 },
      kraefte: 1830,
    });
    for (let n = 1; n <= 10; n += 1) {
      await anlegen(page, `/api/incidents/${e}/catering/time-slots/${zf}/distributions`, {
        menge: n,
      });
    }
    return { e, zf };
  }

  test('am Stab: Bedarf, ausgegeben und fehlt bleiben beim Rollen im Bild, das Tastenfeld unten', async ({
    page,
  }) => {
    const { e, zf } = await saeenLang(page);
    await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
    await expect(page.locator('[data-lfh="ausgabe-zeile"]')).toHaveCount(10);
    await pruefeKurzzeile(page, 'Stab', null);
    await page.setViewportSize({ width: 320, height: 700 });
    await pruefeSonderkostLage(page, 'Stab, 320 px');
    // Eine Buchung, die „fehlt“ einer Kostform auf null setzt, ändert keine Taste: die Zahlen
    // bleiben in ihrer eigenen Zeile, nichts darunter rückt nach oben. In `kompakt` bei 390 px
    // passten sie ohne „fehlt“ neben den Namen, mit ihm nicht, und die Taste würde niedriger
    // (Mutationsprobe: „fehlt“ bei null ausgeblendet statt unsichtbar → rot). In `komfortabel`
    // trägt die Mindesthöhe zwei Zeilen.
    await page.evaluate(() => localStorage.setItem('lifeline-hub.dichte', 'kompakt'));
    await page.setViewportSize({ width: 390, height: 700 });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-dichte', 'kompakt');
    await expect(page.locator('[data-kostform="ohne_schwein"]')).toBeVisible();
    const tasten = page.locator('[data-lfh="ausgabe-sonderkost"] [data-kostform]');
    // Taste und Zahlenplatz: auch innerhalb der Taste wandern die Zahlen nicht.
    const lagen = () =>
      tasten.evaluateAll((el) =>
        el.map((e) => {
          const r = e.getBoundingClientRect();
          const z = e.querySelector('[data-lfh="sonderkost-zahlen"]')!.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height, z.left, z.width].map(Math.round);
        }),
      );
    // Von oben: Steht der Schirm schon in der Liste, hält der Browser deren Zeilen fest, und die
    // Tasten wandern mit der neuen Zeile aus dem Bild, ohne dass sich an ihnen etwas änderte.
    await page.evaluate(() => window.scrollTo(0, 0));
    const vorher = await lagen();
    await anlegen(page, `/api/incidents/${e}/catering/time-slots/${zf}/distributions`, {
      menge: 100,
      sonderkost: { ohne_schwein: 100 },
    });
    await expect(page.locator('[data-kostform="ohne_schwein"]')).toHaveAttribute(
      'aria-label',
      /^ohne Schweinefleisch 100\/100$/,
    );
    expect(await lagen(), 'Stab, 390 px kompakt: Sonderkost-Tasten nach der Buchung').toEqual(
      vorher,
    );
    // Ausgegeben über dem Bedarf (4 → 10/4) wächst um eine Stelle und bleibt im festen Platz
    // (Mutationsprobe: Platz nur nach den Stellen des Bedarfs → rot).
    await anlegen(page, `/api/incidents/${e}/catering/time-slots/${zf}/distributions`, {
      menge: 10,
      sonderkost: { vegetarisch: 10 },
    });
    await expect(page.locator('[data-kostform="vegetarisch"]')).toHaveAttribute(
      'aria-label',
      /^vegetarisch 10\/4$/,
    );
    expect(await lagen(), 'Stab, 390 px kompakt: Sonderkost-Tasten nach Überdeckung').toEqual(
      vorher,
    );
  });

  test('am Gerät: Bedarf, ausgegeben und fehlt bleiben beim Rollen im Bild, das Tastenfeld unten', async ({
    page,
    browser,
  }) => {
    const { e, zf } = await saeenLang(page);
    // Die Kopplung endet in 45 min: „Kopplung noch 45 min“ ist die breiteste Restzeit (LLH-1734).
    const kopplung = await anlegen<{ code: { code: string } }>(
      page,
      `/api/incidents/${e}/devices`,
      {
        ansicht: 'verpflegung',
        bezeichnung: 'Ausgabe Deich',
        laeuft_ab_at: new Date(Date.now() + 45 * 60_000)
          .toISOString()
          .slice(0, 16)
          .replace('T', ' '),
      },
    );
    const kontext = await browser.newContext({ viewport: flaeche, hasTouch: true });
    const geraet = await kontext.newPage();
    try {
      await geraet.goto(`/koppeln#${kopplung.code.code}`);
      await geraet.getByRole('button', { name: 'Gerät koppeln' }).click();
      await expect(geraet).toHaveURL(new RegExp(`/geraet/${e}/verpflegung$`));
      await geraet.goto(`/geraet/${e}/verpflegung/${zf}/ausgabe`);
      await expect(geraet.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
      await expect(geraet.locator('[data-lfh="ausgabe-zeile"]')).toHaveCount(10);
      // Der Gerätekopf steht am Handy auch in `komfortabel` einzeilig; bräche er um, rollte die
      // Ausgabe um seine Höhe. Mutationsprobe: die schmale Zellpolsterung unter `md` in
      // `GeraeteKopf.tsx` entfernt → die rechte Gruppe steht in einer zweiten Zeile, rot.
      const kopf = geraet.locator('[data-lfh="geraet-kopf"]');
      await expect(kopf.locator('[data-lfh="kopf-kopplungsende"]')).toHaveAttribute(
        'data-bald',
        'ja',
      );
      const zeilen = await kopf.evaluate(
        (k) => new Set([...k.children].map((c) => Math.round(c.getBoundingClientRect().top))).size,
      );
      expect(zeilen, 'Gerätekopf einzeilig (390 px, komfortabel)').toBe(1);
      await pruefeKurzzeile(geraet, 'Gerät', '.geraet-huelle > main');
    } finally {
      await kontext.close();
    }
  });
});

test('Kennzahlen im Kopf laufen auch vierstellig nicht über (320 bis 390 px, kompakt und komfortabel)', async ({
  page,
}) => {
  // Zwei volle Ladungen statt sieben (LLH-1564: Formular plus 2 Dichten × 3 Breiten riss unter
  // Last das 30-s-Budget). Die Dichte liest `ThemeModeProvider` nur beim Montieren, also eine
  // Ladung je Dichte. Die Breite wechselt ohne Neuladen: 320 bis 390 px liegen unter jeder
  // antd-Schwelle (`useViewport`, `istSchmal` bleibt gleich), und das Band bricht über reines
  // CSS-Grid um (`KENNZAHL_ZELLE_MIN` in `AusgabeAnsicht.tsx`). Breite und Überlauf stehen in
  // EINER Messung: Das Lesen von `scrollWidth` erzwingt das Layout zur neuen Breite, ein Stand
  // der alten Breite kann nicht grün durchrutschen.
  // Mutationsproben: `KENNZAHL_ZELLE_MIN.komfortabel` auf 100 → „390 px, komfortabel“ rot;
  // `KENNZAHL_ZELLE_MIN.kompakt` auf 90 → „360 px, kompakt“ rot, also nach einem Breitenwechsel.
  const { e, zf } = await saeen(page, -10, 110, { kraefte: 1830, ohneStartseite: true });
  // Die erste Ladung startet kompakt, ohne Umweg über eine zweite: nur ein leerer Speicher wird
  // belegt, die Wahl „komfortabel“ unten überlebt den Reload.
  await page.addInitScript((schluessel) => {
    if (localStorage.getItem(schluessel) === null) localStorage.setItem(schluessel, 'kompakt');
  }, 'lifeline-hub.dichte');
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
  for (const dichte of ['kompakt', 'komfortabel']) {
    if (dichte !== 'kompakt') {
      await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
      await page.reload();
    }
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    await expect(page.getByRole('group', { name: 'Deckung Mittag Deich' })).toContainText('1840');
    for (const breite of [390, 360, 320]) {
      await page.setViewportSize({ width: breite, height: 700 });
      const stand = await page.evaluate(() => ({
        breite: window.innerWidth,
        ueberlauf: [
          ...document.querySelectorAll<HTMLElement>('[data-lfh="kennzahlenband"] > *'),
        ].map((z) => z.scrollWidth - z.clientWidth),
      }));
      expect(stand, `${breite} px, ${dichte}`).toEqual({ breite, ueberlauf: [0, 0, 0] });
    }
  }
});

test('Sonderkost mit vierstelligem Bedarf läuft bei 320 px nicht über (alle Dichten)', async ({
  page,
}) => {
  const { e, zf } = await saeen(page, -10, 110, {
    sonderkost: { vegetarisch: 4, ohne_schwein: 1000 },
    kraefte: 1830,
  });
  await page.setViewportSize({ width: 320, height: 700 });
  for (const dichte of ['kompakt', 'komfortabel', 'handschuh']) {
    await page.evaluate((wert) => localStorage.setItem('lifeline-hub.dichte', wert), dichte);
    await page.goto(`/einsaetze/${e}/verpflegung/${zf}/ausgabe`);
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    await expect(page.locator('[data-kostform="ohne_schwein"]')).toHaveAttribute(
      'aria-label',
      /^ohne Schweinefleisch 0\/1000 fehlt 1000$/,
    );
    await pruefeSonderkostLage(page, `320 px, ${dichte}, Bedarf 1000`);
  }
  // Der erste Tipp füllt den Sammelplatz („+ 1“). Im Handschuh bei 320 px bricht er allein in
  // eine eigene Zeile um; auch leer hält er dort eine Zeile, also wächst und rückt keine Taste
  // (Mutationsprobe: leerer Sammelplatz ohne Text, 0 px hoch → rot).
  const lagen = () =>
    page.locator('[data-lfh="ausgabe-sonderkost"] [data-kostform]').evaluateAll((el) =>
      el.map((e) => {
        const r = e.getBoundingClientRect();
        const s = e.querySelector('[data-lfh="sonderkost-sammlung"]')!.getBoundingClientRect();
        // Seitenbezogen: der Klick rollt die Taste ins Bild.
        return [r.left, r.top + window.scrollY, r.width, r.height, s.height].map(Math.round);
      }),
    );
  const taste = page.locator('[data-kostform="ohne_schwein"]');
  const vorher = await lagen();
  await taste.click();
  await expect(taste).toHaveAttribute('aria-label', /\+ 1$/);
  expect(await lagen(), '320 px, handschuh: erster Tipp').toEqual(vorher);
});

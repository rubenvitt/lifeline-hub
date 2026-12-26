import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { ladeInDichte } from './trefflaeche-kern';

// Die flache Zeitlinie am Schirm: wo sie steht, wie viel Platz sie nimmt, was sie verdeckt. Was auf
// ihr steht, prüft Vitest (`src/lebenslinie/rahmen/zeitlinieKern.test.ts`, `Zeitlinie.test.tsx`).
//
// Mutationsproben, je einmal rot gesehen:
//  • `minHoehe` immer 500 → „niedriges Fenster“
//  • `ref={unten}` nur ohne Rechner → „ein Fuß der Seite“ und „ein Feld am Ende“ bei 1440
//  • `abstand: 8` mit Hand → „Ziele“ bei 1280, mit Maus → „drei Aufträge“
//  • eine Schwelle in `minHoehe` oder `RECHNER_AB` um 1 px verschoben → „an der Schwelle“
//  • der rechte Hinweis nur, wo er am Rand frei ist → „was fehlt“
//  • `.ll-zeitlinie-zu-zweit` ohne `flex-direction` → „am Handy steht ganz da“
//  • Wort ohne `z-index` → „ein Druck auf ein Wort“
//  • `HANDY_SATZ` 48 → „am Handy mit 360 px“
//  • „Stand“ ohne Rücksicht auf den linken Satz → „ohne Einträge und seit Stunden ohne Netz“

interface Fall {
  name: string;
  width: number;
  height: number;
  dichte: string;
}

const RECHNER: Fall = { name: 'Rechner, Maus', width: 1440, height: 900, dichte: 'kompakt' };
const TABLET: Fall = { name: 'Tablet, Hand', width: 1280, height: 720, dichte: 'komfortabel' };
const HANDY: Fall = { name: 'Handy, Hand', width: 390, height: 844, dichte: 'komfortabel' };
const MIT_LINIE = [RECHNER, TABLET, HANDY];
const ZIEL: Record<string, number> = { kompakt: 36, komfortabel: 48 };

let einsatzId: string;
let konto: { benutzername: string; passwort: string };
/** Ohne Schreibrecht: Dann steht keine Schreibzeile da, und die Linie kommt früher. */
let beobachter: typeof konto;

const wireAb = (minuten: number) =>
  new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

const create = async (page: Page, pfad: string, data: object) => {
  const r = await page.request.post(pfad, { data });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as { id: number };
};

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  einsatzId = String(
    (
      await create(page, '/api/incidents', {
        bezeichnung: 'Übung Zeitlinie Landkreis Musterstadt',
        einsatzart: 'uebung',
      })
    ).id,
  );
  // Zwei Minuten auseinander: eine Sammelmarke. Der dritte kommt erst mit Hand dazu, der vierte nie.
  for (const minuten of [150, 152, 165, 260])
    await create(page, `/api/incidents/${einsatzId}/tasks`, {
      auftrag_text: `Erika Mustermann abholen ${minuten}`,
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'EA Nord' }],
      frist_at: wireAb(minuten),
    });
  const termin = await page.request.put(`/api/incidents/${einsatzId}/briefing/schedule`, {
    data: { naechste_at: wireAb(60) },
  });
  expect(termin.ok(), await termin.text()).toBe(true);
  const addKonto = async (rolle: 'fuehrungspersonal' | 'beobachter') => {
    const neu = await benutzerAnlegen(page, rolle);
    await mitgliedEintragen(page, einsatzId, neu.id, rolle);
    const schalter = await page.request.patch(`/api/users/${neu.id}`, {
      data: { neue_oberflaeche: true },
    });
    expect(schalter.ok(), await schalter.text()).toBe(true);
    await benachrichtigungenQuittieren(neu);
    return neu;
  };
  konto = await addKonto('fuehrungspersonal');
  beobachter = await addKonto('beobachter');
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
  const rufname = await page.request.put('/api/user-settings/etb_standard_rufname', {
    data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
  });
  expect(rufname.ok(), await rufname.text()).toBe(true);
  await page.close();
});

test.beforeEach(({ page }) =>
  anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false }),
);

const linie = (page: Page) => page.getByRole('region', { name: 'Zeitlinie' });

async function open(page: Page, modul: string, fall: Fall) {
  await page.setViewportSize({ width: fall.width, height: fall.height });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/${modul}`, fall.dichte);
  await expect(page.locator('[data-lfh="ll-rahmen-kopf"] .ll-rahmen-einsatz')).toContainText(
    'Zeitlinie',
  );
}
const openMitLinie = async (page: Page, modul: string, fall: Fall) => {
  await open(page, modul, fall);
  await expect(linie(page)).toContainText('Lagebesprechung');
};

const box = async (ziel: Locator) => {
  const b = await ziel.boundingBox();
  if (!b) throw new Error('ohne Kasten');
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/** Was am Rand steht und nie rollt: Übungsband, Kopf mit Alarmzeile, Linie und Bereiche. */
const measureFestes = (page: Page) =>
  page.evaluate(() =>
    ['[data-lfh="uebung-band"]', '.ll-rahmen-oben', '.ll-rahmen-unten']
      .map((s) => document.querySelector(s)?.getBoundingClientRect().height ?? 0)
      .reduce((a, b) => a + b),
  );

const mockAlarm = (page: Page) =>
  page.route(`**/api/incidents/${einsatzId}/alarms`, (route) =>
    route.fulfill({
      json: {
        entries: [
          {
            notification: {
              id: 1,
              einsatz_id: Number(einsatzId),
              art: 'sofortmeldung',
              stufe: 'alarm',
              bezug_typ: 'meldung',
              bezug_id: 9001,
              erstellt_at: '2026-01-01 08:00:00',
              titel: 'Sofortmeldung',
              detail: 'UHS Turnhalle: Material kritisch',
              pfad: `/einsaetze/${einsatzId}/meldungen/9001`,
            },
            older_unseen_ids: [],
            takeover_references: [],
          },
        ],
        total: 1,
        unseen: 1,
      },
    }),
  );

const mockAuftraege = async (page: Page, minuten: readonly number[]) => {
  await page.route(`**/api/incidents/${einsatzId}/tasks*`, (route) =>
    route.fulfill({
      json: minuten.map((m, i) => ({
        id: i + 1,
        auftrag_text: 'x',
        bearbeitungsstatus: 'offen',
        frist_at: wireAb(m),
      })),
    }),
  );
  // Ihre Quittierfristen stünden sonst ohne den Auftrag da.
  await page.route(`**/api/incidents/${einsatzId}/reminders*`, (route) =>
    route.fulfill({ json: [] }),
  );
};

for (const fall of MIT_LINIE)
  test.describe(fall.name, () => {
    test('Festes nimmt mit Linie ein Viertel, mit Alarm ein Drittel, und nichts rollt quer', async ({
      page,
    }) => {
      await openMitLinie(page, 'einsatzdaten', fall);
      expect((await box(linie(page))).height).toBe(48);
      expect.soft(await measureFestes(page), 'ruhig').toBeLessThanOrEqual(fall.height / 4);
      const quer = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect.soft(quer, 'rollt quer').toBeLessThanOrEqual(0);

      await mockAlarm(page);
      await openMitLinie(page, 'einsatzdaten', fall);
      await expect(page.locator('.ll-alarmzeile')).toBeVisible();
      const fest = await measureFestes(page);
      expect.soft(fest, 'mit Alarm').toBeLessThanOrEqual(fall.height / 3);
    });

    test('ein Fuß der Seite steht über der Linie, nicht dahinter', async ({ page }) => {
      await openMitLinie(page, 'etb', fall);
      const fuss = page.locator('.etb-erfassung-sticky');
      await expect(fuss).toBeVisible();
      await expect
        .poll(async () => (await box(fuss)).unten - (await box(linie(page))).y)
        .toBeLessThanOrEqual(0.5);
      // Die Karte füllt den Platz bis zur Linie.
      await openMitLinie(page, 'lagekarte', fall);
      const karte = page.locator('.maplibregl-canvas, .maplibregl-map').first();
      await expect(karte).toBeVisible();
      await expect
        .poll(async () => (await box(karte)).unten - (await box(linie(page))).y)
        .toBeLessThanOrEqual(0.5);
    });

    test('ein Feld am Ende des Fensters rückt mit dem Fokus über die Linie', async ({ page }) => {
      await openMitLinie(page, 'einsatzdaten', fall);
      const feld = page.getByLabel('Feld am Rand');
      // Es steht im Fenster, aber hinter der Linie: Der Browser hielte es für sichtbar.
      await page.evaluate(() => {
        const main = document.querySelector('main')!;
        main.insertAdjacentHTML(
          'afterbegin',
          '<button>Davor</button><div style="height:1500px"></div>' +
            '<input aria-label="Feld am Rand" style="display:block;height:20px">' +
            '<div style="height:1500px"></div>',
        );
        main.querySelector('button')!.focus();
      });
      const linieOben = (await box(linie(page))).y;
      await page.evaluate((ziel) => {
        const e = document.querySelector('[aria-label="Feld am Rand"]')!;
        window.scrollBy(0, e.getBoundingClientRect().top - ziel);
      }, linieOben + 10);
      expect((await box(feld)).unten, 'steht nicht hinter der Linie').toBeGreaterThan(linieOben);
      await page.keyboard.press('Tab');
      await expect(feld).toBeFocused();
      expect((await box(feld)).unten).toBeLessThanOrEqual((await box(linie(page))).y);
    });
  });

for (const fall of [RECHNER, TABLET])
  test(`Ziele liegen nicht übereinander und sind groß genug: ${fall.name}`, async ({ page }) => {
    await openMitLinie(page, 'einsatzdaten', fall);
    const marken = linie(page).locator('.ll-marke');
    const sammel = linie(page).getByRole('button', { name: /Marken ab/ });
    await expect(sammel).toBeVisible();
    const kaesten: Awaited<ReturnType<typeof box>>[] = [];
    for (const marke of await marken.all()) kaesten.push(await box(marke));
    kaesten.forEach((k, i) => {
      expect.soft(k.height, `Höhe ${i}`).toBeGreaterThanOrEqual(ZIEL[fall.dichte]);
      expect.soft(k.width, `Breite ${i}`).toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      if (i > 0) expect.soft(k.x, `Lage ${i}`).toBeGreaterThanOrEqual(kaesten[i - 1].rechts - 0.5);
    });
    // Kein Wort liegt über einem anderen.
    const worte: typeof kaesten = [];
    for (const wort of await linie(page).locator('.ll-marke-wort').all())
      worte.push(await box(wort));
    worte.sort((a, b) => a.x - b.x);
    expect(worte.length).toBeGreaterThan(0);
    worte.forEach((w, i) => {
      if (i > 0) expect.soft(w.x, `Wort ${i}`).toBeGreaterThanOrEqual(worte[i - 1].rechts - 0.5);
    });

    // Hinter der Sammelmarke liegt eine Liste, über der Linie und ganz im Bild.
    await sammel.click();
    const blatt = page.locator('[data-ll-blatt="marken"]');
    await expect(blatt).toContainText('Auftrag');
    await expect(blatt).toBeInViewport({ ratio: 1 });
    // Es geht an seiner Marke auf.
    expect((await box(blatt)).x).toBeCloseTo((await box(sammel)).x, 0);
    expect((await box(blatt)).unten).toBeLessThanOrEqual((await box(linie(page))).y + 0.5);
    await page.keyboard.press('Escape');
    await expect(blatt).toHaveCount(0);
    await expect(sammel).toBeFocused();
    await expect(page.locator('body')).not.toContainText('Mustermann abholen');
  });

test('ein Druck auf ein Wort gilt seiner Marke, auch wo die nächste dicht dahinter liegt', async ({
  page,
}) => {
  // 18 min später: Ihr Ziel beginnt unter dem Wort „Lagebesprechung“.
  await mockAuftraege(page, [78]);
  await openMitLinie(page, 'einsatzdaten', RECHNER);
  await expect(linie(page).locator('.ll-marke')).toHaveCount(2);
  const wort = await box(linie(page).locator('.ll-marke-wort'));
  const dahinter = await box(linie(page).locator('.ll-marke').nth(1));
  expect(dahinter.x + 4, 'liegt unter dem Wort').toBeLessThan(wort.rechts);
  await page.mouse.click(dahinter.x + 4, wort.y + 6);
  await expect(page).toHaveURL(/\/lagebesprechung$/);
});

test('drei Aufträge im Abstand von 4 min sind an der Maus eine Marke mit ganzem Ziel', async ({
  page,
}) => {
  await mockAuftraege(page, [150, 154, 158]);
  await openMitLinie(page, 'einsatzdaten', RECHNER);
  const sammel = linie(page).getByRole('button', { name: /^3 Marken ab/ });
  await expect(sammel).toBeVisible();
  await expect(linie(page).locator('.ll-marke')).toHaveCount(2);
  expect((await box(sammel)).width).toBeGreaterThanOrEqual(36);
});

/** Kein Text am Rand verdeckt einen anderen, und alle stehen im Bild. */
const checkTexte = async (page: Page, breite: number) => {
  const texte: Awaited<ReturnType<typeof box>>[] = [];
  const alle = linie(page).locator(
    '.ll-marke-wort, .ll-zeitlinie-jetzt-text, .ll-zeitlinie-hinweis text, text.ll-zeitlinie-hinweis, .ll-zeitlinie-stand',
  );
  for (const text of await alle.all()) texte.push(await box(text));
  texte.sort((a, b) => a.x - b.x);
  expect.soft(texte[texte.length - 1].rechts).toBeLessThanOrEqual(breite);
  texte.forEach((t, i) => {
    if (i > 0) expect.soft(t.x, `Text ${i}`).toBeGreaterThanOrEqual(texte[i - 1].rechts - 0.5);
  });
};

for (const fall of [
  RECHNER,
  { ...TABLET, name: 'Rechner, Hand', width: 1366, height: 800 },
  TABLET,
  { ...TABLET, name: 'Tablet, klein', width: 1024, height: 768 },
])
  test(`was fehlt, steht neben jedem nächsten Termin: ${fall.name}`, async ({ page }) => {
    let naechste = 60;
    await page.route(`**/api/incidents/${einsatzId}`, async (route) => {
      const r = await route.fetch();
      const einsatz = { ...(await r.json()), naechste_lagebesprechung_at: wireAb(naechste) };
      await route.fulfill({ response: r, json: einsatz });
    });
    for (const quelle of ['tasks', 'reminders'])
      await page.route(`**/api/incidents/${einsatzId}/${quelle}*`, (route) =>
        route.fulfill({ status: 403, json: { error: 'Keine Freigabe' } }),
      );
    for (naechste of [60, 180, 300, 45 * 60]) {
      await openMitLinie(page, 'einsatzdaten', fall);
      await expect(linie(page).locator('.ll-marke-wort')).toContainText('Lagebesprechung');
      const hinweis = linie(page).locator('g.ll-zeitlinie-hinweis');
      await expect(hinweis).toHaveText(
        /^(Nicht freigegeben: Aufträge, Erinnerungen\.|unvollständig)$/,
      );
      await checkTexte(page, fall.width);
    }
  });

for (const { hasPlatz, ...fall } of [
  { ...RECHNER, hasPlatz: true },
  { ...TABLET, hasPlatz: true },
  // Hier ist nur in der zweiten Hälfte einer Stunde Platz für beides.
  { ...TABLET, name: 'Tablet, klein', width: 1024, height: 768, hasPlatz: false },
])
  test(`ohne Einträge und seit Stunden ohne Netz überdeckt nichts den Stand: ${fall.name}`, async ({
    page,
  }) => {
    await page.route(`**/api/incidents/${einsatzId}/etb/timeline*`, async (route) => {
      const r = await route.fetch();
      const zaehlung = (await r.json()) as { counts: number[] };
      await route.fulfill({ json: { ...zaehlung, counts: zaehlung.counts.map(() => 0) } });
    });
    await page.clock.install();
    await openMitLinie(page, 'einsatzdaten', fall);
    const satz = linie(page).locator('text.ll-zeitlinie-hinweis');
    await expect(satz).toHaveText('Noch nichts eingetragen');
    await page.context().setOffline(true);
    await page.clock.fastForward('05:00:00');
    await expect(linie(page).locator('.ll-zeitlinie-stand')).toHaveText(/^Stand (\d\d)?\d{4}$/);
    if (hasPlatz) await expect(satz).toHaveText('Noch nichts eingetragen');
    await checkTexte(page, fall.width);
  });

for (const breite of [390, 360])
  test(`am Handy steht ganz da, was überfällig ist und dass etwas fehlt: ${breite} px`, async ({
    page,
  }) => {
    const fall = { ...HANDY, width: breite };
    await mockAuftraege(page, [-130, -70, -30]);
    await page.route(`**/api/incidents/${einsatzId}/gauges*`, (route) =>
      route.fulfill({ status: 403, json: { error: 'Keine Freigabe' } }),
    );
    await openMitLinie(page, 'einsatzdaten', fall);
    const rest = linie(page).locator('.ll-zeitlinie-rest');
    await expect(rest).toHaveText(/3 überfällig\s*unvollständig/);
    const l = await box(linie(page));
    for (const text of await rest.locator('span').all()) {
      const t = await box(text);
      expect.soft(t.y).toBeGreaterThanOrEqual(l.y);
      expect.soft(t.unten).toBeLessThanOrEqual(l.unten);
      expect.soft(t.rechts).toBeLessThanOrEqual(l.rechts);
      expect
        .soft(
          await text.evaluate(
            (e) => (e as HTMLElement).scrollWidth <= (e as HTMLElement).offsetWidth,
          ),
        )
        .toBe(true);
    }
    const naechste = linie(page).locator('.ll-zeitlinie-naechste');
    const isNaechstesGanz = () => naechste.evaluate((e) => e.scrollWidth <= e.clientWidth);
    expect.soft((await box(naechste)).unten).toBeLessThanOrEqual((await box(rest)).y + 0.5);
    expect.soft((await box(naechste)).y).toBeGreaterThanOrEqual(l.y);
    await expect(naechste).toHaveText(/^Als Nächstes \d{4,6} Lagebesprechung$/);
    expect.soft(await isNaechstesGanz()).toBe(true);

    // Ohne Überfälliges, dann ganz ohne Termin.
    await mockAuftraege(page, []);
    await openMitLinie(page, 'einsatzdaten', fall);
    await expect(rest).toHaveText(/^\s*unvollständig$/);
    expect.soft(await isNaechstesGanz()).toBe(true);
    await page.route(`**/api/incidents/${einsatzId}`, async (route) => {
      const r = await route.fetch();
      const einsatz = { ...(await r.json()), naechste_lagebesprechung_at: null };
      await route.fulfill({ response: r, json: einsatz });
    });
    for (const quelle of ['tasks', 'reminders'])
      await page.route(`**/api/incidents/${einsatzId}/${quelle}*`, (route) =>
        route.fulfill({ status: 403, json: { error: 'Keine Freigabe' } }),
      );
    await page.unroute(`**/api/incidents/${einsatzId}/gauges*`);
    await open(page, 'einsatzdaten', fall);
    const satz = linie(page).locator('.ll-zeitlinie-satz');
    await expect(satz).toHaveText('Nicht freigegeben: Aufträge, Erinnerungen.');
    const s = await box(satz);
    expect.soft(s.y).toBeGreaterThanOrEqual(l.y);
    expect.soft(s.unten).toBeLessThanOrEqual(l.unten);
    expect.soft(s.rechts).toBeLessThanOrEqual((await box(linie(page))).rechts);
    expect.soft(await satz.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  });

test('am Handy mit 360 px schneidet kein Satz über Fehlendes seine dritte Zeile ab', async ({
  page,
}) => {
  await page.route(`**/api/incidents/${einsatzId}`, async (route) => {
    const r = await route.fetch();
    await route.fulfill({ json: { ...(await r.json()), naechste_lagebesprechung_at: null } });
  });
  await mockAuftraege(page, []);
  let quellen: string[] = [];
  await page.route(
    (url) => quellen.some((q) => url.pathname === `/api/incidents/${einsatzId}/${q}`),
    (route) => route.fulfill({ status: 500, json: { error: 'x' } }),
  );
  for (quellen of [
    ['reminders', 'agenda-items'],
    ['reminders', 'weather', 'gauges'],
    ['reminders', 'reliefs', 'gauges'],
  ]) {
    await open(page, 'einsatzdaten', { ...HANDY, width: 360 });
    const satz = linie(page).locator('.ll-zeitlinie-satz');
    await expect(satz).toHaveText(/^(Nicht abrufbar: Erinnerungen, .*|Termine unvollständig)\.$/);
    const isGanz = await satz.evaluate((e) => e.scrollHeight <= e.clientHeight);
    expect.soft(isGanz, quellen.join()).toBe(true);
  }
});

/** Ab `height` steht die Linie, einen Pixel darunter nicht mehr. */
const SCHWELLEN = [
  { name: 'Rechner, Maus', width: 1366, height: 640, dichte: 'kompakt' },
  { name: 'Rechner, Hand', width: 1366, height: 720, dichte: 'komfortabel' },
  { name: 'Rechner, Handschuh', width: 1920, height: 1000, dichte: 'handschuh' },
  { name: 'Tablet, Hand', width: 1280, height: 720, dichte: 'komfortabel' },
  { name: 'Handy, Hand', width: 390, height: 760, dichte: 'komfortabel' },
  { name: 'Rechner, Maus', width: 1366, height: 500, dichte: 'kompakt', nurLesen: true },
  { name: 'Rechner, Hand', width: 1366, height: 540, dichte: 'komfortabel', nurLesen: true },
  { name: 'Rechner, Handschuh', width: 1366, height: 720, dichte: 'handschuh', nurLesen: true },
  { name: 'Tablet, Hand', width: 1280, height: 720, dichte: 'komfortabel', nurLesen: true },
  { name: 'Handy, Hand', width: 390, height: 760, dichte: 'komfortabel', nurLesen: true },
];
for (const { nurLesen, ...fall } of SCHWELLEN)
  test(`an der Schwelle von ${fall.height} px: ${fall.name}${nurLesen ? ', nur lesen' : ''}`, async ({
    page,
  }) => {
    if (nurLesen)
      await anmeldenAls(page, beobachter.benutzername, beobachter.passwort, { startseite: false });
    await open(page, 'einsatzdaten', { ...fall, height: fall.height - 1 });
    await expect(page.locator('main')).toBeVisible();
    await expect(linie(page)).toHaveCount(0);
    await openMitLinie(page, 'einsatzdaten', fall);
    expect.soft(await measureFestes(page), 'ruhig').toBeLessThanOrEqual(fall.height / 4);
    await mockAlarm(page);
    await openMitLinie(page, 'einsatzdaten', fall);
    await expect(page.locator('.ll-alarmzeile')).toBeVisible();
    // Am Handy unter der Hälfte (Regel 25).
    const anteil = fall.width < 768 ? 2 : 3;
    expect.soft(await measureFestes(page), 'mit Alarm').toBeLessThanOrEqual(fall.height / anteil);
    await page.setViewportSize({ width: fall.width, height: fall.height - 1 });
    await expect(linie(page)).toHaveCount(0);
  });

test('am Handy steht eine Zeile, ganz und als Ziel', async ({ page }) => {
  await openMitLinie(page, 'einsatzdaten', HANDY);
  const zeile = linie(page).getByRole('link');
  await expect(zeile).toHaveCount(1);
  await expect(zeile).toContainText(/^Als Nächstes \d{4,6} Lagebesprechung/);
  const [z, l] = [await box(zeile), await box(linie(page))];
  expect(z.height).toBe(l.height);
  // Daneben steht „Eintragen“; zusammen füllen sie die Zeile.
  const eintragen = await box(page.locator('[data-ll-oeffnet="eintragen"]'));
  expect(z.width).toBe(l.width);
  expect(z.width + eintragen.width).toBeCloseTo(390, 0);
  const isGanz = await zeile
    .locator('.ll-zeitlinie-naechste')
    .evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight);
  expect(isGanz).toBe(true);
  await zeile.click();
  await expect(page).toHaveURL(/\/lagebesprechung$/);
});

for (const fall of [
  { ...TABLET, name: 'Tablet, Handschuh', dichte: 'handschuh' },
  { ...TABLET, name: 'niedriges Fenster', height: 700 },
  { ...HANDY, name: 'Handy, Handschuh', dichte: 'handschuh' },
])
  test(`keine Linie: ${fall.name}`, async ({ page }) => {
    await open(page, 'einsatzdaten', fall);
    await expect(page.locator('.ll-rahmen-unten')).toBeVisible();
    await expect(linie(page)).toHaveCount(0);
    expect(await measureFestes(page)).toBeLessThanOrEqual(fall.height / 4);
  });

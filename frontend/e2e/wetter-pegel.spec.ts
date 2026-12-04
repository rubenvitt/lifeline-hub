import { expect, test, type Locator, type Page } from '@playwright/test';
import { pruefe } from './kontrast-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { weitereOeffnen } from './nebenweg-kern';

/**
 * Browser-Nachweise für „Wetter & Pegel": „Stand unbekannt" ist wirklich SICHTBAR und die
 * Pegelwerte bleiben daneben stehen, das Kommende steht oben (LLH-2421), kein Querlauf auf
 * 1366/1024/390 px (Gate 1; die Vorhersagetabelle passt dort auch ohne eigenes Rollen),
 * Trefflächen über die Dichte-Staffel (Gate 3) und Kontrast der Warnstufen-Chips und der Marken
 * der Vorhersage in beiden Modi (Tag ≥ 7 : 1, Nacht ≥ 5 : 1).
 *
 * HERMETISCH: Pegel, Verlauf und Wetter kommen per `page.route` aus Literalen in der Wire-Form
 * von `api/types.generated.ts` — sonst ginge das Backend an PEGELONLINE und Bright Sky.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';
const THEMA_SCHLUESSEL = 'lifeline-hub.theme';
const SUBPIXEL = 0.5;
const MIN = 60_000;

/** Böden als Literale (Muster `gate3-trefflaeche`): `controlHeight` 30 / 48 / 72. */
const STAFFEL = [
  { dichte: 'kompakt', soll: 30 },
  { dichte: 'komfortabel', soll: 48 },
  { dichte: 'handschuh', soll: 72 },
] as const;

const BREITEN = [
  { breite: 1366, hoehe: 768 },
  { breite: 1024, hoehe: 768 },
  { breite: 390, hoehe: 844 },
] as const;

const vor = (ms: number) => new Date(Date.now() - ms).toISOString();
const nach = (ms: number) => new Date(Date.now() + ms).toISOString();

/** Absichtlich lange Namen: der Querlauf-Nachweis soll am schwierigsten Fall messen. */
const PEGEL = [
  {
    id: 1,
    station_uuid: '47174d8f-1b8e-4599-8a59-b580dd55bc87',
    name: 'HANN. MÜNDEN-LETZTER HELLER UNTERHALB DER VEREINIGUNG',
    gewaesser: 'WESER',
    reihenfolge: 0,
    messung: { wasserstand_cm: 684, zeitpunkt: vor(10 * MIN), trend_cm_pro_h: 9.2 },
    prognose: {
      hoechststand_cm: 710,
      zeitpunkt: nach(4 * 60 * MIN)
        .slice(0, 19)
        .replace('T', ' '),
      gesetzt_at: vor(MIN).slice(0, 19).replace('T', ' '),
    },
  },
  {
    id: 2,
    station_uuid: '5f9c1b54-3c41-4d93-bb48-2b7c7c3f5a61',
    name: 'WAHNHAUSEN',
    gewaesser: 'FULDA',
    reihenfolge: 1,
  },
];

const VERLAUF = [
  {
    pegel_id: 1,
    punkte: Array.from({ length: 96 }, (_, i) => ({
      zeitpunkt: vor((95 - i) * 15 * MIN),
      wasserstand_cm: 560 + i * 1.3,
    })),
  },
  { pegel_id: 2, punkte: [] },
];

const WARNUNG_JETZT = {
  stufe: 'maessig',
  ereignis: 'STURMBÖEN',
  ueberschrift: 'Amtliche WARNUNG vor STURMBÖEN mit ausgesprochen langer Überschrift der Quelle',
  beschreibung: 'Es treten Sturmböen mit Geschwindigkeiten um 70 km/h aus westlicher Richtung auf.',
  handlungsempfehlung:
    'Achten Sie besonders auf herabstürzende Äste und umherfliegende Gegenstände.',
  beginn: vor(60 * MIN),
  ende: nach(120 * MIN),
};
const WARNUNG_ANGEKUENDIGT = {
  stufe: 'schwer',
  ereignis: 'ORKANARTIGE BÖEN',
  ueberschrift: 'Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN',
  beginn: nach(180 * MIN),
  ende: nach(300 * MIN),
};

const wetter = (warnAlterMin = 2) => ({
  ort: {
    name: 'Samtgemeinde Sottrum-Hellwege-Horstedt-Reeßum',
    kreis: 'Rotenburg (Wümme)',
    land: 'Niedersachsen',
  },
  warnungen: {
    zustand: 'ok',
    abgerufen_at: vor(warnAlterMin * MIN),
    daten: [WARNUNG_ANGEKUENDIGT, WARNUNG_JETZT],
  },
  vorhersage: {
    zustand: 'ok',
    abgerufen_at: vor(5 * MIN),
    daten: {
      station: 'BREMEN',
      entfernung_m: 4200,
      // 28 Einträge wie das Backend (27 h). Jede Stunde erreicht drei Warnkriterien mit langem
      // Wort (Extrem heftiger Starkregen, Orkanartige Böen, Strenger Frost): der schwierigste
      // Fall für die Markenzeile bei 390 px.
      stunden: Array.from({ length: 28 }, (_, i) => ({
        zeitpunkt: new Date(
          Math.floor(Date.now() / 3_600_000) * 3_600_000 + i * 3_600_000,
        ).toISOString(),
        temperatur_c: -12.4,
        niederschlag_mm: 42.6,
        niederschlag_wahrscheinlichkeit: 100,
        wind_kmh: 96,
        boeen_kmh: 118,
        windrichtung_grad: 292,
      })),
    },
  },
  // LFH-864: lange Stationsnamen und Ergänzungen aus zwei Nachbarstationen — der schwierigste
  // Fall für den Querlauf des Paneels.
  aktuell: {
    zustand: 'ok',
    abgerufen_at: vor(3 * MIN),
    daten: {
      gemessen_at: vor(10 * MIN),
      station: { name: 'Garmisch-Partenkirchen-Hausberg', entfernung_m: 9348 },
      symbol: 'schneeregen',
      temperatur_c: -12.4,
      taupunkt_c: -15.1,
      luftfeuchte_prozent: 96,
      luftdruck_hpa: 1003.4,
      sicht_m: 180,
      bewoelkung_prozent: 100,
      wind_kmh: 118,
      windrichtung_grad: 292,
      boeen_kmh: 142,
      niederschlag_mm: 12.6,
      ergaenzt: [
        {
          station: { name: 'Oberstdorf-Nebelhorn-Gipfelstation', entfernung_m: 48213 },
          groessen: ['wind', 'boeen'],
        },
        { station: { name: 'Mittenwald-Buckelwiesen', entfernung_m: 21640 }, groessen: ['sicht'] },
      ],
    },
  },
});

const AUSFALL = {
  warnungen: { zustand: 'ausfall' },
  vorhersage: { zustand: 'ausfall' },
  aktuell: { zustand: 'ausfall' },
};

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

async function einsatzAnlegen(page: Page, bezeichnung: string): Promise<string> {
  const r = await page.request.post('/api/incidents', { data: { bezeichnung } });
  expect(r.ok(), `Seeding Einsatz: ${r.status()} ${await r.text()}`).toBeTruthy();
  return String(((await r.json()) as { id: number }).id);
}

/** Stellt Pegel, Verlauf und Wetter auf Literale. */
async function stelle(page: Page, einsatzId: string, wetterAntwort: unknown) {
  await page.route(`**/api/incidents/${einsatzId}/gauges`, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: PEGEL }) : route.continue(),
  );
  await page.route(`**/api/incidents/${einsatzId}/gauges/history`, (route) =>
    route.fulfill({ json: VERLAUF }),
  );
  await page.route(`**/api/incidents/${einsatzId}/weather`, (route) =>
    route.fulfill({ json: wetterAntwort }),
  );
}

async function oeffne(page: Page, einsatzId: string) {
  await page.goto(`/einsaetze/${einsatzId}/wetter-pegel`);
  await expect(page.locator('[data-lfh="pegel-zeile"]').first()).toBeVisible();
}

async function haeltStufe(ziel: Locator, soll: number, name: string) {
  await expect(ziel, `${name}: genau ein Knoten`).toHaveCount(1);
  const k = await ziel.boundingBox();
  expect(k, `${name}: kein Kasten`).not.toBeNull();
  expect(k!.height, `${name}: ${k!.height}px, Soll ≥ ${soll}`).toBeGreaterThanOrEqual(
    soll - SUBPIXEL,
  );
  return k!.height;
}

test('Quellausfall: „Stand unbekannt" sichtbar, ohne Liste — die Pegelwerte bleiben stehen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Wetter Ausfall ${Date.now()}`);
  await stelle(page, einsatzId, AUSFALL);
  await oeffne(page, einsatzId);

  const unbekannt = page.locator('[data-lfh="wetter-stand-unbekannt"]');
  await expect(unbekannt).toHaveCount(3);
  for (const u of await unbekannt.all()) {
    await u.scrollIntoViewIfNeeded();
    await expect(u).toBeInViewport();
    await expect(u).toContainText('Stand unbekannt');
  }
  await expect(page.locator('[data-lfh="wetter-warnung"]')).toHaveCount(0);
  await expect(page.locator('[data-lfh="wetter-block"]')).toHaveCount(0);
  // Die Quellenzeile steht auch bei Ausfall, genau einmal.
  await expect(page.locator('[data-lfh="wetter-quellen"]')).toHaveCount(1);
  await expect(page.locator('[data-lfh="wetter-quellen"]')).toContainText(
    'Datenbasis: Deutscher Wetterdienst, bezogen über Bright Sky',
  );
  // Der Pegel daneben ist unberührt: Wert und Verlauf stehen.
  const leit = page.locator('[data-lfh="pegel-zeile"]').first();
  await expect(leit).toContainText('6,84');
  await expect(leit.getByRole('img', { name: /^Verlauf 24 h:/ })).toBeVisible();
});

test('Alter Warnstand: Liste bleibt, mit „veraltet" und Abrufzeit', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Wetter veraltet ${Date.now()}`);
  await stelle(page, einsatzId, wetter(45));
  await oeffne(page, einsatzId);
  await expect(page.locator('[data-lfh="wetter-veraltet"]')).toContainText('veraltet');
  await expect(page.locator('[data-lfh="wetter-warnung"]')).toHaveCount(2);
});

test('Das Kommende zuerst: Warnungen, Vorhersage, dann Bedingungen; die Tabelle trägt Marken mit Wort', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Wetter Folge ${Date.now()}`);
  await stelle(page, einsatzId, wetter());
  await oeffne(page, einsatzId);
  // Ohne Festlegung am Einsatz steht der Pegel zuletzt (LLH-1117); die Liste kam beim Lesen.
  await expect(page.locator('[data-lfh="wetter-pegel-raster"] h2')).toHaveText([
    /^Amtliche Warnungen/,
    /^Vorhersage 24 h/,
    /^Aktuelle Bedingungen/,
    /^Pegel/,
  ]);
  const tabelle = page.getByRole('table', { name: 'Vorhersage je drei Stunden' });
  await expect(tabelle.locator('[data-lfh="wetter-block"]')).toHaveCount(8);
  const erste = tabelle.locator('[data-lfh="wetter-block"]').first();
  // 3 × 42,6 mm; die Balken sind gedeckelt.
  await expect(erste).toContainText('127,8');
  for (const wort of ['Extrem heftiger Starkregen', 'Orkanartige Böen', 'Strenger Frost']) {
    await expect(erste.getByText(wort, { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Das ist keine amtliche Warnung.', { exact: false })).toBeVisible();
  // Kein Quellenjargon, die Quellen einmal am Seitenende.
  await expect(page.getByText(/MOSMIX|SYNOP/)).toHaveCount(0);
  await expect(page.locator('[data-lfh="wetter-quellen"]')).toContainText(
    'Wasserstände: PEGELONLINE',
  );
});

test('Gate 1: kein waagerechter Querlauf auf 1366, 1024 und 390 px — auch aufgeklappt', async ({
  page,
}) => {
  test.slow();
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Wetter Gate1 ${Date.now()}`);
  await stelle(page, einsatzId, wetter());
  const messwerte: string[] = [];
  // 820 px (Tablet hochkant) gehört nicht zu den Breiten von Gate 1, ist aber die Breite, bei der
  // die Spalte „Warnkriterium“ nicht mehr passt (LLH-2421).
  for (const { breite, hoehe } of [...BREITEN, { breite: 820, hoehe: 1180 }]) {
    await page.setViewportSize({ width: breite, height: hoehe });
    await oeffne(page, einsatzId);
    await expect(page.locator('[data-lfh="wetter-block"]')).toHaveCount(8);
    await expect(page.locator('[data-lfh="wetter-aktuell"]')).toContainText('Mittenwald');
    // Die Vorhersagetabelle passt an jeder Breite in ihren Rahmen, auch mit drei langen Marken
    // je Block. Reicht der Rahmen nicht für die Spalte „Warnkriterium“ (Handy, Tablet
    // hochkant), stehen die Marken in der Folgezeile.
    const rahmen = page.locator('[data-lfh="wetter-vorhersage-rahmen"]');
    const innen = await rahmen.evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(innen, `Vorhersagetabelle rollt bei ${breite}px`).toBeLessThanOrEqual(1);
    await expect(page.locator('[data-lfh="wetter-block-marken"]')).toHaveCount(
      breite < 1024 ? 8 : 0,
    );
    // Aufgeklappt ist der längste Zustand der Seite.
    // Jede Warnung mit Überschrift oder Text hat ihren Umschalter (LLH-2421): alle auf. Offen
    // heißt der Knopf „Beschreibung ausblenden …“, deshalb je Warnung beim Namen.
    for (const ereignis of ['Sturmböen', 'Orkanartige Böen']) {
      await page
        .getByRole('button', { name: `Beschreibung und Handlungsempfehlung zu ${ereignis}` })
        .click();
    }
    await expect(page.getByRole('button', { name: /^Beschreibung ausblenden zu / })).toHaveCount(2);
    await expect(page.getByText('Amtliche UNWETTERWARNUNG', { exact: false })).toBeVisible();
    const ueber = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    messwerte.push(`${breite}: ${ueber}px`);
    expect(ueber, `Querlauf bei ${breite}px`).toBeLessThanOrEqual(1);
  }
  test.info().annotations.push({ type: 'messwert', description: messwerte.join(' | ') });
});

test('Gate 3: Nebenweg „Pegel festlegen“ und Beschreibungs-Umschalter folgen der Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Wetter Gate3 ${Date.now()}`);
  await stelle(page, einsatzId, wetter());
  await oeffne(page, einsatzId);
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await page.evaluate(([k, v]) => window.localStorage.setItem(k, v), [
      DICHTE_SCHLUESSEL,
      dichte,
    ] as const);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    // Ab `md` steht der Nebenweg in `kompakt` als sekundärer Knopf im Kopf (LLH-1117: keine
    // Primäraktion), in 48 / 72 im Menü „Weitere“ (LLH-1786); gemessen wird, was steht.
    const nebenweg = await haeltStufe(
      dichte === 'kompakt'
        ? page
            .locator('[data-lfh="seitenkopf-aktionen"]')
            .getByRole('button', { name: 'Pegel festlegen' })
        : await weitereOeffnen(page, 'Weitere Aktionen zu Wetter & Pegel', 'Pegel festlegen'),
      soll,
      `Nebenweg ${dichte}`,
    );
    if (dichte !== 'kompakt') await page.keyboard.press('Escape');
    const umschalter = await haeltStufe(
      page.getByRole('button', {
        name: 'Beschreibung und Handlungsempfehlung zu Orkanartige Böen',
      }),
      soll,
      `Umschalter ${dichte}`,
    );
    gemessen.push(`${dichte}: ${nebenweg}/${umschalter}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

for (const modus of ['light', 'dark'] as const) {
  test(`Kontrast der Warnstufen-Chips im Modus ${modus}`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Wetter Kontrast ${Date.now()}`);
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEMA_SCHLUESSEL, modus]);
    await stelle(page, einsatzId, wetter());
    await oeffne(page, einsatzId);
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    const boden = modus === 'light' ? 7 : 5;
    for (const stufe of ['maessig', 'schwer']) {
      const chip = page
        .locator(`[data-lfh="wetter-warnung"][data-stufe="${stufe}"] [data-lfh="status"]`)
        .last();
      await pruefe(chip, boden, `${modus} ${stufe}`);
    }
    // LLH-2421: die Marken der Vorhersage, beide Töne.
    const block = page.locator('[data-lfh="wetter-block"]').first();
    for (const wort of ['Orkanartige Böen', 'Strenger Frost']) {
      await pruefe(
        block.locator('[data-lfh="status"]', { hasText: wort }),
        boden,
        `${modus} Marke ${wort}`,
      );
    }
    // LFH-864: Herkunft eines ergänzten Werts und das Wort der Wetterlage.
    const aktuell = page.locator('[data-lfh="wetter-aktuell"]');
    await pruefe(
      aktuell.locator('[data-lfh="kennzahl-notiz"]', { hasText: 'Oberstdorf' }).first(),
      boden,
      `${modus} Herkunft`,
    );
    await pruefe(aktuell.getByText('Schneeregen', { exact: true }), boden, `${modus} Wetterlage`);
  });
}

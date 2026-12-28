import { expect, test, type Locator, type Page } from '@playwright/test';
import { pruefeFokusVerdeckung } from './fokus-kern';
import { eingeschwungen } from './kontrast-kern';
import { wechsleZuRolle } from './rollen-kern';
import { ueberstaende } from './ueberstand-kern';
import { oeffneEbenenGruppe } from './leisten-kern';
import { anmeldenPerApi } from './anmelde-kern';
import { ladeInDichte } from './trefflaeche-kern';

/**
 * Browser-Nachweise der Prüfliste für den Pegel (LFH-606): Trefflächen über die
 * Dichte-Staffel (Kriterien 1/2), Kontrast der Pegel-Kennzahl in beiden Modi samt
 * Achtungskante (5/6), Querlauf der Einstellungssektion auf 390 px (Gate 1), verdeckte
 * Fokusziele (13) und der CLS-Beitrag des Nachladens (12). Dazu der Fachebenen-Inspector der
 * Lagekarte (Fläche C, Kriterien 1/2/5/13; LFH-631): erreicht über einen Klick auf den
 * Pegel-Punkt der Karte, als Admin und ohne Schreibrecht als Beobachter (LFH-821).
 *
 * HERMETISCH: Pegel- und Stationsliste kommen per `page.route` aus Literalen in der Wire-Form
 * von `api/types.generated.ts` — der echte Abruf ginge an PEGELONLINE und mäße dessen
 * Erreichbarkeit.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const THEMA_SCHLUESSEL = 'lifeline-hub.theme';
const SUBPIXEL = 0.5;

/** Dichte-Staffel als handgeschriebene Böden (Untergrenzen, Muster `gate3-trefflaeche`). */
const STAFFEL = [
  { dichte: 'kompakt', soll: 30, sollSM: 24 },
  { dichte: 'komfortabel', soll: 48, sollSM: 48 },
  { dichte: 'handschuh', soll: 72, sollSM: 72 },
] as const;
// `sollSM` ist das Tripel von `controlHeightSM` (24 / 48 / 72): antd gibt Menüeinträgen eines
// `Dropdown` die kleine Steuerhöhe.

const UUID = [
  '47174d8f-1b8e-4599-8a59-b580dd55bc87',
  '5f9c1b54-3c41-4d93-bb48-2b7c7c3f5a61',
  'a1b2c3d4-0000-4000-8000-000000000003',
];

/** Eine Messung, die zur echten Uhr `alterMin` Minuten alt ist. */
const messung = (alterMin: number) => ({
  wasserstand_cm: 684,
  zeitpunkt: new Date(Date.now() - alterMin * 60_000).toISOString(),
  trend_cm_pro_h: 9.2,
});

const pegelListe = (alterMin: number) => [
  {
    id: 1,
    station_uuid: UUID[0],
    name: 'HANN. MÜNDEN',
    gewaesser: 'WESER',
    reihenfolge: 0,
    messung: messung(alterMin),
  },
  { id: 2, station_uuid: UUID[1], name: 'WAHNHAUSEN', gewaesser: 'FULDA', reihenfolge: 1 },
];

const STATIONEN = {
  quelle: 'pegelonline',
  status: 'ok',
  attribution: 'WSV',
  features: {
    type: 'FeatureCollection',
    // Je Station ein eigener Ort: der Inspector-Test wählt sie einzeln auf der Karte.
    features: [
      ['HANN. MÜNDEN', 'WESER', 0.5, UUID[0], [9.6, 51.4]],
      ['WAHNHAUSEN', 'FULDA', 97.4, UUID[1], [9.62, 51.4]],
      ['KASSEL', 'FULDA', 81.73, UUID[2], [9.64, 51.4]],
    ].map(([titel, gewaesser, km, uuid, ort]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: ort },
      properties: { titel, gewaesser, km, uuid, kategorie: 'pegel' },
    })),
  },
};

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

async function einsatzAnlegen(page: Page, bezeichnung: string): Promise<string> {
  const r = await page.request.post('/api/incidents', { data: { bezeichnung } });
  expect(r.ok(), `Seeding Einsatz: ${r.status()} ${await r.text()}`).toBeTruthy();
  const id = String(((await r.json()) as { id: number }).id);
  // Ein verorteter Einsatzort fern aller Stationen: ohne ihn stünde das Band „Einsatzort fehlt“
  // im Kartenfuß (LLH-1953) und deckte bei 390 px die Station, die der Test anklickt.
  const ort = await page.request.patch(`/api/incidents/${id}`, {
    data: { einsatzort: 'Bereitstellung Süd', einsatzort_lat: 50.0, einsatzort_lon: 9.0 },
  });
  expect(ort.ok(), `Seeding Einsatzort: ${ort.status()}`).toBeTruthy();
  return id;
}

/**
 * Legt einen maßgeblichen Pegel ECHT im Backend fest: die Kennzahl erscheint nur, wenn der
 * Einsatz den Auslöser `pegel` trägt, und den liefert der Einsatz-Abruf, nicht die gestellte
 * Pegelliste. Der PUT wartet nicht auf die Quelle.
 */
async function legePegelFest(page: Page, einsatzId: string) {
  const r = await page.request.put(`/api/incidents/${einsatzId}/gauges`, {
    data: { stationen: [{ station_uuid: UUID[0], name: 'HANN. MÜNDEN', gewaesser: 'WESER' }] },
  });
  expect(r.ok(), `Pegel festlegen: ${r.status()} ${await r.text()}`).toBeTruthy();
}

/** Stellt die Pegel-Abfrage und die Stationsliste auf Literale. */
async function stellePegel(page: Page, einsatzId: string, liste: unknown[]) {
  await page.route(`**/api/incidents/${einsatzId}/gauges`, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: liste }) : route.continue(),
  );
  await page.route('**/api/map/overlays/pegelonline', (route) =>
    route.fulfill({ json: STATIONEN }),
  );
}

async function haeltStufe(ziel: Locator, soll: number, name: string): Promise<number> {
  await expect(ziel, `${name}: genau ein Knoten`).toHaveCount(1);
  const k = await ziel.boundingBox();
  expect(k, `${name}: kein Kasten`).not.toBeNull();
  expect(k!.height, `${name}: ${k!.height}px, Soll ≥ ${soll}`).toBeGreaterThanOrEqual(
    soll - SUBPIXEL,
  );
  return k!.height;
}

/**
 * Kontrast eines Textknotens gegen die zusammengesetzte Grundfläche; optional zusätzlich eine
 * fremde Farbe (die Kante steckt im `box-shadow`). Alpha wird gemischt, unebene Flächen werden
 * abgelehnt. Gemessen wird eingeschwungen (`frontend/e2e/AGENTS.md`, „Kontrast misst
 * eingeschwungen"): der Festlegen-Knopf steht gesperrt, bis die Pegelliste geladen ist, und
 * blendet seine Farbe danach per Transition über — mittendrin las die Messung die gesperrte
 * Textfarbe (1,8 bis 2,9 statt ≥ 4,5, LFH-1091).
 */
async function kontrast(ziel: Locator, zusatz?: string) {
  await expect(ziel).toHaveCount(1);
  await eingeschwungen(ziel);
  return ziel.evaluate((el, extra) => {
    type Farbe = [number, number, number, number];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const farbe = (css: string): Farbe => {
      if (!CSS.supports('color', css)) throw new Error(`Nicht auflösbare Farbe: ${css}`);
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const mische = (v: Farbe, h: Farbe): Farbe => {
      const a = v[3] + h[3] * (1 - v[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [0, 1, 2].map((i) => (v[i] * v[3] + h[i] * h[3] * (1 - v[3])) / a).concat(a) as Farbe;
    };
    const lagen: Farbe[] = [];
    for (let k: Element | null = el; k; k = k.parentElement) {
      const s = getComputedStyle(k);
      if (s.opacity !== '1' || s.backgroundImage !== 'none')
        throw new Error(`Nicht ebene Fläche an ${k.tagName}`);
      const f = farbe(s.backgroundColor);
      lagen.push(f);
      if (f[3] === 1) break;
    }
    const grund = lagen.reverse().reduce((h, v) => mische(v, h), [0, 0, 0, 0] as Farbe);
    if (grund[3] !== 1) throw new Error('Keine opake Grundfläche');
    const lum = (f: Farbe) => {
      const c = f
        .slice(0, 3)
        .map((x) => x / 255)
        .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const k = (v: Farbe) => {
      const a = lum(mische(v, grund));
      const b = lum(grund);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    return {
      text: k(farbe(getComputedStyle(el).color)),
      zusatz: extra ? k(farbe(extra)) : null,
    };
  }, zusatz);
}

const pegelZelle = (page: Page) =>
  page
    .getByRole('group', { name: 'Lage in Zahlen' })
    .locator('a[data-lfh="kennzahl"]')
    .filter({ has: page.locator('.lfh-augenbraue', { hasText: /^Pegel$/ }) });

for (const modus of ['light', 'dark'] as const) {
  test(`Pegel-Kennzahl: Wert, Notiz und Achtungskante im Modus ${modus}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Pegel Kontrast ${Date.now()}`);
    await legePegelFest(page, einsatzId);
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEMA_SCHLUESSEL, modus]);

    const werte: string[] = [];
    // Frisch (neutral) und veraltet (achtung): der Achtungston ändert nachts die Zahlfarbe.
    for (const [fall, alter] of [
      ['frisch', 10],
      ['veraltet', 180],
    ] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await stellePegel(page, einsatzId, pegelListe(alter));
      await page.goto(`/einsaetze/${einsatzId}/lage-dashboard`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
      const zelle = pegelZelle(page);
      await expect(zelle.locator('[data-lfh="kennzahl-wert"]')).toHaveText('6,84');
      await page.mouse.move(0, 0);
      const ton = fall === 'veraltet' ? 'achtung' : 'neutral';
      await expect(zelle).toHaveAttribute('data-ton', ton);

      const wert = await kontrast(zelle.locator('[data-lfh="kennzahl-wert"]'));
      const notiz = await kontrast(zelle.locator('[data-lfh="kennzahl-notiz"]'));
      // Die Kante liegt als Auflage in der Rasterzelle um den eingerückten Link (LFH-630).
      const kante = await zelle.evaluate((el) => {
        const zelle = el.closest('[data-lfh="kennzahl-zelle"]');
        const traeger = zelle ? zelle.querySelector('[data-lfh="kennzahl-kante"]') : el;
        if (traeger == null) return null;
        const m = getComputedStyle(traeger).boxShadow.match(/rgba?\([^)]+\)/);
        return m ? m[0] : null;
      });
      const kanteK = kante
        ? (await kontrast(zelle.locator('[data-lfh="kennzahl-wert"]'), kante)).zusatz
        : null;
      const boden = modus === 'light' ? 7 : 5;
      expect.soft(wert.text, `${modus}/${fall} Wert`).toBeGreaterThanOrEqual(boden);
      expect.soft(notiz.text, `${modus}/${fall} Notiz`).toBeGreaterThanOrEqual(4.5);
      if (fall === 'veraltet') {
        await expect(zelle.locator('[data-lfh="kennzahl-notiz"]')).toContainText('veraltet');
        expect(kante, 'veraltet trägt eine Kante').not.toBeNull();
        expect.soft(kanteK!, `${modus} Kante`).toBeGreaterThanOrEqual(3);
      } else {
        expect(kante, 'frisch trägt keine Kante').toBeNull();
      }
      werte.push(
        `${fall}: Wert ${wert.text.toFixed(2)}, Notiz ${notiz.text.toFixed(2)}` +
          (kanteK ? `, Kante ${kanteK.toFixed(2)}` : ''),
      );
    }
    test
      .info()
      .annotations.push({ type: 'messwert', description: `${modus} — ${werte.join(' | ')}` });
  });
}

test('Einstellungssektion Pegel: Trefflächen über die Staffel, kein Querlauf auf 390 px', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Sektion ${Date.now()}`);
  await stellePegel(page, einsatzId, pegelListe(10));

  const gemessen: string[] = [];
  for (const breite of [1366, 390]) {
    await page.setViewportSize({ width: breite, height: 844 });
    for (const { dichte, soll, sollSM } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/einstellungen/pegel`, dichte);
      const main = page.getByRole('main');
      await expect(main.locator('[data-lfh="pegel-titel"]')).toHaveCount(2);

      const auswahl = await haeltStufe(
        main
          .locator('.ant-select')
          .filter({ has: page.getByRole('combobox', { name: 'Station wählen' }) }),
        soll,
        `Auswahl ${breite}/${dichte}`,
      );
      const knopf = await haeltStufe(
        main.getByRole('button', { name: 'Hinzufügen' }),
        soll,
        `Hinzufügen ${breite}/${dichte}`,
      );
      let menue = Number.POSITIVE_INFINITY;
      for (const name of ['HANN. MÜNDEN', 'WAHNHAUSEN']) {
        const ausloeser = main.getByRole('button', { name: `Aktionen zu Pegel ${name}` });
        const h = await haeltStufe(ausloeser, soll, `Zeilenmenü ${name} ${breite}/${dichte}`);
        const k = (await ausloeser.boundingBox())!;
        expect(k.width, `Zeilenmenü ${name}: Breite ≥ 24`).toBeGreaterThanOrEqual(24);
        menue = Math.min(menue, h);
      }
      // Die Menüeinträge selbst — das Ziel, das nach dem Öffnen getroffen wird.
      await main.getByRole('button', { name: 'Aktionen zu Pegel WAHNHAUSEN' }).click();
      const offen = page.locator('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
      await expect(offen).toHaveCount(1);
      let eintrag = Number.POSITIVE_INFINITY;
      for (const name of ['Nach oben', 'Nach unten', 'Entfernen']) {
        const item = offen.getByRole('menuitem', { name: new RegExp(name) });
        await expect(item).toHaveCount(1);
        // Das Menü klappt animiert auf (scaleY): gemessen wird der eingeschwungene Kasten.
        await expect
          .poll(async () => (await item.boundingBox())?.height ?? 0, {
            message: `Menüeintrag ${name} ${breite}/${dichte}, Soll ≥ ${sollSM}`,
          })
          .toBeGreaterThanOrEqual(sollSM - SUBPIXEL);
        eintrag = Math.min(eintrag, (await item.boundingBox())!.height);
      }
      await page.keyboard.press('Escape');

      // Abstände zwischen benachbarten Zielen (≥ 16 px im Handschuh-Betrieb): Auswahl ↔
      // Hinzufügen und die beiden Zeilenmenüs untereinander.
      const a = (await main
        .locator('.ant-select')
        .filter({ has: page.getByRole('combobox', { name: 'Station wählen' }) })
        .boundingBox())!;
      const b = (await main.getByRole('button', { name: 'Hinzufügen' }).boundingBox())!;
      const abstandAuswahl = Math.max(b.x - (a.x + a.width), b.y - (a.y + a.height));
      const m1 = (await main
        .getByRole('button', { name: 'Aktionen zu Pegel HANN. MÜNDEN' })
        .boundingBox())!;
      const m2 = (await main
        .getByRole('button', { name: 'Aktionen zu Pegel WAHNHAUSEN' })
        .boundingBox())!;
      const abstandMenue = m2.y - (m1.y + m1.height);
      if (dichte === 'handschuh') {
        expect(abstandAuswahl, `Abstand Auswahl/Hinzufügen ${breite}`).toBeGreaterThanOrEqual(16);
        expect(abstandMenue, `Abstand Zeilenmenüs ${breite}`).toBeGreaterThanOrEqual(16);
      }

      const querlauf = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(querlauf, `Querlauf ${breite}/${dichte}`).toBeLessThanOrEqual(0);
      gemessen.push(
        `${breite}/${dichte} (≥${soll}): Auswahl ${auswahl}, Hinzufügen ${knopf}, ` +
          `Zeilenmenü ${menue}, Menüeintrag ${eintrag}, Querlauf ${querlauf}, ` +
          `Abstand Auswahl/Knopf ${abstandAuswahl}, Abstand Menüs ${abstandMenue}`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Einstellungssektion Pegel: Tabulaturdurchlauf ohne verdecktes Fokusziel (390 × 420)', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Fokus ${Date.now()}`);
  await stellePegel(page, einsatzId, pegelListe(10));
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto(`/einsaetze/${einsatzId}/einstellungen/pegel`);
  await expect(page.getByRole('main').locator('[data-lfh="pegel-titel"]')).toHaveCount(2);

  // Die Ziele der Sektion markieren: nur so belegt der Durchlauf, dass er sie ERREICHT hat.
  const main = page.getByRole('main');
  const ziele: [string, Locator][] = [
    ['Reiter Pegel', page.getByRole('tab', { name: 'Pegel' })],
    ['Zeilenmenü 1', main.getByRole('button', { name: 'Aktionen zu Pegel HANN. MÜNDEN' })],
    ['Zeilenmenü 2', main.getByRole('button', { name: 'Aktionen zu Pegel WAHNHAUSEN' })],
    ['Auswahl', main.getByRole('combobox', { name: 'Station wählen' })],
  ];
  for (const [name, ziel] of ziele) {
    await expect(ziel, name).toHaveCount(1);
    await ziel.evaluate((el, k) => el.setAttribute('data-e2e-fokus', k), name);
  }

  const ergebnis = await pruefeFokusVerdeckung(page, 40);
  const erreicht = [...ergebnis.besuchteZiele].sort().join(', ');
  expect([...ergebnis.besuchteZiele].sort(), 'alle Sektionsziele erreicht').toEqual(
    ziele.map(([n]) => n).sort(),
  );
  expect(ergebnis.verdeckt, `verdeckt:\n${ergebnis.verdeckt.join('\n')}`).toEqual([]);
  test.info().annotations.push({
    type: 'messwert',
    description: `${ergebnis.stoppsGesamt} Stopps, ${ergebnis.fixierteKandidaten} fixierte Knoten; Ziele: ${erreicht}`,
  });
});

for (const modus of ['light', 'dark'] as const) {
  test(`Einstellungssektion Pegel: Kontrast von Titel, Messzeile und Leitpegel-Marke (${modus})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 844 });
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Pegel Sektion Kontrast ${Date.now()}`);
    await stellePegel(page, einsatzId, pegelListe(10));
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEMA_SCHLUESSEL, modus]);
    await page.goto(`/einsaetze/${einsatzId}/einstellungen/pegel`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    const main = page.getByRole('main');
    await expect(main.locator('[data-lfh="pegel-titel"]')).toHaveCount(2);
    await page.mouse.move(0, 0);

    const titel = await kontrast(main.locator('[data-lfh="pegel-titel"]').first());
    const zeile = await kontrast(main.getByText(/^WESER · 6,84 m/));
    const marke = main.locator('[data-lfh="leitpegel"]');
    // Die Marke ist Text, kein Zustand: getragen wird sie vom Wortlaut, nicht vom Rand.
    const tag = await kontrast(marke);
    const boden = modus === 'light' ? 7 : 5;
    expect.soft(titel.text, `${modus} Titel`).toBeGreaterThanOrEqual(boden);
    expect.soft(zeile.text, `${modus} Messzeile`).toBeGreaterThanOrEqual(4.5);
    expect.soft(tag.text, `${modus} Leitpegel-Marke`).toBeGreaterThanOrEqual(4.5);
    test.info().annotations.push({
      type: 'messwert',
      description:
        `${modus}: Titel ${titel.text.toFixed(2)}, Messzeile ${zeile.text.toFixed(2)}, ` +
        `Marke ${tag.text.toFixed(2)}`,
    });
  });
}

/**
 * Fläche C — der Fachebenen-Inspector der Lagekarte (O3, LFH-631). Erreicht wird er wie vom
 * Menschen: Ebene „Pegel / Hochwasser“ über ihren benannten Schalter an, Klick auf den Punkt der
 * Station. Die Karte ist WebGL; den Ort des Punkts auf der Seite liefert die Map-Instanz
 * (`window.__lfhKarte`, nur im Dev-Build), geklickt wird mit der echten Maus.
 */
interface KartenHaken {
  loaded(): boolean;
  isMoving(): boolean;
  once(e: string, f: () => void): void;
  jumpTo(o: { center: [number, number]; zoom: number }): void;
  project(ll: [number, number]): { x: number; y: number };
  getCanvas(): HTMLCanvasElement;
  queryRenderedFeatures(p: [number, number], o: { layers: string[] }): unknown[];
}

/** Ort der Station aus {@link STATIONEN} — eine Quelle, sonst klickte der Test daneben. */
const stationsOrt = (titel: string) =>
  STATIONEN.features.features.find((f) => f.properties.titel === titel)!.geometry.coordinates as [
    number,
    number,
  ];

/** Kartenaufbauten über der Karte (wie `fokus-verdeckung.spec.ts`). */
const KARTEN_AUFBAUTEN = [
  '[data-lfh="karten-fuss"] > *',
  '[data-lfh="karten-knoepfe"]',
  '[data-lfh="karten-ueberlagerung-links"]',
];

const FESTLEGEN = 'Als maßgeblichen Pegel festlegen';

/**
 * Öffnet die Lagekarte und wählt die Station auf der Karte. Zurück kommt das Paneel der Auswahl.
 * Vorher gesetzt: Viewport, Dichte (per `localStorage`) und `stellePegel`.
 */
async function inspectorOeffnen(page: Page, einsatzId: string, station: string) {
  await page.goto(`/einsaetze/${einsatzId}/lagekarte`);
  await page.waitForFunction(
    () => Boolean((window as unknown as { __lfhKarte?: KartenHaken }).__lfhKarte?.loaded()),
    undefined,
    { timeout: 60_000 },
  );
  // Unter `md` steht die Leiste per Vorgabe zu.
  const leiste = page.getByRole('complementary', { name: 'Kartenleiste' });
  if (!(await leiste.isVisible())) {
    await page.getByRole('button', { name: 'Leiste einblenden' }).click();
  }
  // Ebenenbaum (LLH-1028): Pegel stehen in „Fachebenen › Wasser“.
  await oeffneEbenenGruppe(page, 'wasser');
  // Die Wahl der Ebene übersteht ein Neuladen nicht sicher: geschaltet wird nur, was aus ist.
  const schalter = page.getByRole('switch', { name: 'Pegel / Hochwasser' });
  if ((await schalter.getAttribute('aria-checked')) !== 'true') await schalter.click();
  await expect(schalter).toHaveAttribute('aria-checked', 'true');

  const ort = stationsOrt(station);
  const springen = () =>
    page.evaluate(
      (ll) =>
        new Promise<void>((fertig) => {
          const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
          k.once('idle', () => fertig());
          k.jumpTo({ center: ll, zoom: 14 });
        }),
      ort,
    );
  // Wo ist der Punkt auf der Seite, und trägt die Karte dort die Trefferzone der Ebene?
  const amPunkt = () =>
    page.evaluate((ll) => {
      const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
      const p = k.project(ll);
      const r = k.getCanvas().getBoundingClientRect();
      const treffer = k.queryRenderedFeatures([p.x, p.y], {
        layers: ['fachebene-pegelonline-treffer'],
      }).length;
      return { x: r.left + p.x, y: r.top + p.y, treffer };
    }, ort);
  await page.getByTestId('kartenflaeche').locator('canvas').scrollIntoViewIfNeeded();
  await springen();
  await expect
    .poll(async () => (await amPunkt()).treffer, {
      message: `${station}: Punkt erscheint auf der Karte`,
      timeout: 20_000,
    })
    .toBeGreaterThan(0);
  // Die Leiste kann beim Einschalten den Kartenausschnitt verschoben haben: erst springen, dann
  // messen.
  await springen();
  const punkt = await amPunkt();
  // Vorbedingung: am Klickpunkt liegt die Karte, kein Aufbau darüber.
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('maplibregl-canvas'),
      punkt,
    ),
    `${station}: am Punkt liegt die Karte frei`,
  ).toBe(true);
  await page.mouse.click(punkt.x, punkt.y);
  const auswahl = page
    .locator('[data-lfh="auswahl"]')
    .filter({ has: page.getByRole('heading', { name: station, exact: true }) });
  await expect(auswahl, `${station}: Klick öffnet den Inspector`).toBeVisible();
  await page.waitForFunction(
    () => !(window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte.isMoving(),
    undefined,
    { timeout: 15_000 },
  );
  return auswahl;
}

/** Kleinster Abstand vom Ziel zum nächsten anderen sichtbaren Bedienziel der Seite (px). */
function abstandZumNaechstenZiel(ziel: Locator) {
  return ziel.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const andere = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, textarea, [role="switch"], [role="button"], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((k) => {
      if (k === el || k.contains(el) || el.contains(k)) return false;
      const b = k.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && getComputedStyle(k).visibility !== 'hidden';
    });
    let min = Number.POSITIVE_INFINITY;
    let name = '—';
    for (const k of andere) {
      const b = k.getBoundingClientRect();
      const dx = Math.max(b.left - r.right, r.left - b.right, 0);
      const dy = Math.max(b.top - r.bottom, r.top - b.bottom, 0);
      const d = Math.hypot(dx, dy);
      if (d < min) {
        min = d;
        name = k.getAttribute('aria-label') ?? k.textContent?.trim().slice(0, 30) ?? k.tagName;
      }
    }
    return { abstand: min, nachbar: name };
  });
}

/**
 * Blendet den Knopf der TanStack-Query-Devtools aus: er steht nur im DEV-Build, gegen den die
 * Suite fährt, als `position: fixed` unten rechts — ein Nachbar, den es im Betrieb nicht gibt (wie
 * `fokus-verdeckung.spec.ts`, `dialoge-handy.spec.ts`). Seit der Inspector in der Ansicht
 * „Auswahl“ unter dem Rückweg steht (LLH-1033), endet „Festlegen“ im Handschuh-Betrieb bei 1366 px
 * nahe am unteren Rand, wo der Knopf liegt. Per Init-Skript, weil `stelleDichte` neu lädt.
 */
async function ohneDevtoolsKnopf(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const stil = document.createElement('style');
      stil.textContent = '[class*="tsqd-open-btn"] { display: none !important; }';
      document.head.append(stil);
    });
  });
}

// Überstand des Inspectors: `ueberstaende` aus `ueberstand-kern.ts` (Elemente und Textzeilen).
// Der Inspector steht mit `minWidth: 0` im Fluss der Leiste, ein zu breiter Inhalt weitet ihn
// nicht, sondern ragt hinaus.

test('Fachebenen-Inspector: Trefflächen über die Staffel, Abstand im Handschuh-Betrieb (1366 und 390 px)', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await ohneDevtoolsKnopf(page);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Inspector ${Date.now()}`);
  await stellePegel(page, einsatzId, pegelListe(10));

  const gemessen: string[] = [];
  for (const breite of [1366, 390]) {
    await page.setViewportSize({ width: breite, height: 844 });
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, dichte);
      // KASSEL steht nicht in der Liste: der Inspector trägt den Knopf.
      const auswahl = await inspectorOeffnen(page, einsatzId, 'KASSEL');
      const knopf = auswahl.getByRole('button', { name: FESTLEGEN });
      await expect(knopf, 'Knopf erst nach geladener Liste bedienbar').toBeEnabled();
      const hKnopf = await haeltStufe(knopf, soll, `Festlegen ${breite}/${dichte}`);
      const hZu = await haeltStufe(
        auswahl.getByRole('button', { name: 'Schließen' }),
        soll,
        `Schließen ${breite}/${dichte}`,
      );
      const { abstand, nachbar } = await abstandZumNaechstenZiel(knopf);
      if (dichte === 'handschuh') {
        expect(abstand, `Abstand Festlegen ↔ ${nachbar} ${breite}`).toBeGreaterThanOrEqual(16);
      }
      const querlauf = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(querlauf, `Querlauf ${breite}/${dichte}`).toBeLessThanOrEqual(0);
      expect(
        await ueberstaende(auswahl),
        `Elemente ragen aus dem Inspector (${breite}/${dichte})`,
      ).toEqual([]);
      gemessen.push(
        `${breite}/${dichte} (≥${soll}): Festlegen ${hKnopf}, Schließen ${hZu}, ` +
          `Abstand ${Math.round(abstand)} (${nachbar}), Querlauf ${querlauf}`,
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * LFH-821, Nur-Lese-Zweig des Inspectors (Muster LFH-435, `e2e/AGENTS.md`): ohne Schreibrecht
 * fehlt „Als maßgeblichen Pegel festlegen" (`PegelFestlegen`, `darfSchreiben`), die Marke an
 * einer festgelegten Station steht weiter. Gemessen wird wie im Admin-Durchgang oben über die
 * Staffel: nichts ragt aus dem Inspector, kein Querlauf, „Schließen" hält die Stufe.
 *
 * Gesät wird als Admin; die Stubs aus `stellePegel` überleben den Rollenwechsel, weil er im
 * selben Kontext läuft (`rollen-kern.ts`).
 */
test('Fachebenen-Inspector ohne Schreibrecht (Beobachter): Festlegen fehlt, Trefflächen und Überlauf über die Staffel (1366 und 390 px)', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Inspector lesend ${Date.now()}`);
  await stellePegel(page, einsatzId, pegelListe(10));
  await wechsleZuRolle(page, 'beobachter', einsatzId);
  await page.setViewportSize({ width: 1366, height: 844 });

  // POSITIVER ANKER: der Pegel-Block des Inspectors ist für den Beobachter überhaupt da — die
  // Marke des Leitpegels steht auch ohne Schreibrecht. Ohne ihn wäre „Knopf fehlt" auch dann
  // grün, wenn der Block aus einem anderen Grund (kein `pegelBezug`, keine `uuid`) entfiele.
  const mitMarke = await inspectorOeffnen(page, einsatzId, 'HANN. MÜNDEN');
  await expect(
    mitMarke.locator('[data-lfh="pegel-massgeblich"] :is([data-lfh="status"],[data-marke])'),
    'Vorbedingung: die Marke steht ohne Schreibrecht',
  ).toHaveText('maßgeblicher Pegel · Leitpegel');

  const gemessen: string[] = [];
  for (const breite of [1366, 390]) {
    await page.setViewportSize({ width: breite, height: 844 });
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, dichte);
      // KASSEL steht nicht in der Liste: beim Admin trägt der Inspector hier den Knopf.
      const auswahl = await inspectorOeffnen(page, einsatzId, 'KASSEL');

      // ── VORBEDINGUNG: der Nur-Lese-Zweig steht. Fehlt der Knopf, fehlen auch Grenzhinweis und
      // Speicherfehler — sie hängen am selben Zweig.
      await expect(
        auswahl.getByRole('button', { name: FESTLEGEN }),
        `Vorbedingung ${breite}/${dichte}: ohne Schreibrecht kein Festlegen`,
      ).toHaveCount(0);
      await expect(
        auswahl.locator('[data-lfh="pegel-grenze"]'),
        `Vorbedingung ${breite}/${dichte}: kein Grenzhinweis`,
      ).toHaveCount(0);

      const hZu = await haeltStufe(
        auswahl.getByRole('button', { name: 'Schließen' }),
        soll,
        `Schließen ${breite}/${dichte}`,
      );
      const querlauf = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(querlauf, `Querlauf ${breite}/${dichte}`).toBeLessThanOrEqual(0);
      expect(
        await ueberstaende(auswahl),
        `Elemente ragen aus dem Inspector (${breite}/${dichte})`,
      ).toEqual([]);
      gemessen.push(`${breite}/${dichte} (≥${soll}): Schließen ${hZu}, Querlauf ${querlauf}`);
    }
  }
  test.info().annotations.push({
    type: 'messwert',
    description: `Beobachter: ${gemessen.join(' | ')}`,
  });
});

for (const modus of ['light', 'dark'] as const) {
  test(`Fachebenen-Inspector: Kontrast von Titel, Knopf und Pegel-Marke (${modus})`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1366, height: 844 });
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Pegel Inspector Kontrast ${Date.now()}`);
    await stellePegel(page, einsatzId, pegelListe(10));
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEMA_SCHLUESSEL, modus]);
    const boden = modus === 'light' ? 7 : 5;

    // Knopf: eine Station außerhalb der Liste.
    const mitKnopf = await inspectorOeffnen(page, einsatzId, 'KASSEL');
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    const knopf = mitKnopf.getByRole('button', { name: FESTLEGEN });
    await expect(knopf).toBeEnabled();
    await page.mouse.move(0, 0);
    const titel = await kontrast(mitKnopf.getByRole('heading', { name: 'KASSEL' }));
    const text = await kontrast(knopf.locator('span').filter({ hasText: FESTLEGEN }));

    // Marke: der Leitpegel, die erste Station der Liste.
    const mitMarke = await inspectorOeffnen(page, einsatzId, 'HANN. MÜNDEN');
    const marke = mitMarke.locator(
      '[data-lfh="pegel-massgeblich"] :is([data-lfh="status"],[data-marke])',
    );
    await expect(marke).toHaveText('maßgeblicher Pegel · Leitpegel');
    await page.mouse.move(0, 0);
    const tag = await kontrast(marke);

    expect.soft(titel.text, `${modus} Titel`).toBeGreaterThanOrEqual(boden);
    expect.soft(text.text, `${modus} Knopf`).toBeGreaterThanOrEqual(4.5);
    expect.soft(tag.text, `${modus} Marke`).toBeGreaterThanOrEqual(4.5);
    test.info().annotations.push({
      type: 'messwert',
      description:
        `${modus}: Titel ${titel.text.toFixed(2)}, Knopf ${text.text.toFixed(2)}, ` +
        `Marke ${tag.text.toFixed(2)}`,
    });
  });
}

test('Fachebenen-Inspector: Tabulaturdurchlauf ohne verdecktes Fokusziel (390 × 420, Handschuh)', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Inspector Fokus ${Date.now()}`);
  await stellePegel(page, einsatzId, pegelListe(10));
  await page.setViewportSize({ width: 390, height: 420 });
  await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, 'handschuh');
  const auswahl = await inspectorOeffnen(page, einsatzId, 'KASSEL');
  const knopf = auswahl.getByRole('button', { name: FESTLEGEN });
  await expect(knopf).toBeEnabled();

  const ziele: [string, Locator][] = [
    ['Schließen', auswahl.getByRole('button', { name: 'Schließen' })],
    ['Festlegen', knopf],
  ];
  for (const [name, ziel] of ziele) {
    await expect(ziel, name).toHaveCount(1);
    await ziel.evaluate((el, k) => el.setAttribute('data-e2e-fokus', k), name);
  }

  // Vorwärts vom Kopf des Inspectors durch ihn hindurch, dann rückwärts zurück: `Tab` rollt Ziele
  // an den unteren Rand, `Shift+Tab` an den oberen.
  const befunde: string[] = [];
  const besucht = new Set<string>();
  for (const [start, taste] of [
    ['Schließen', 'Tab'],
    ['Festlegen', 'Shift+Tab'],
  ] as const) {
    await ziele.find(([n]) => n === start)![1].focus();
    const kern = await pruefeFokusVerdeckung(page, 6, taste, {
      zusatzKandidaten: KARTEN_AUFBAUTEN,
      region: '[data-lfh="auswahl"]',
    });
    expect(
      kern.stoppsInRegion,
      `${taste}: Vorbedingung — der Lauf geht durch den Inspector`,
    ).toBeGreaterThanOrEqual(1);
    expect(kern.verdeckt, `${taste}:\n${kern.verdeckt.join('\n')}`).toEqual([]);
    kern.besuchteZiele.forEach((z) => besucht.add(z));
    befunde.push(`${taste}: ${kern.stoppsGesamt} Stopps, ${kern.stoppsInRegion} im Inspector`);
  }
  expect([...besucht].sort(), 'beide Ziele des Inspectors erreicht').toEqual(
    ziele.map(([n]) => n).sort(),
  );
  test.info().annotations.push({ type: 'messwert', description: befunde.join(' | ') });
});

/**
 * Kriterium 12 (CLS ≤ 0,1) — gemessen wird der BEITRAG DES PEGEL-NACHLADENS, nicht die
 * Seiten-CLS insgesamt: der Aufbau der Kopfzeile gehört nicht dem Pegel. Unter Linux-Chromium
 * brach sie bei 1024 px nach dem Mount auf eine zweite Reihe um (O6, behoben mit LFH-637; den
 * Seitenstart bewacht `e2e/kopfzeile-start-cls.spec.ts`) — ein Pegel-Test misst nur, was er
 * selbst verschiebt.
 *
 * Die Spec hält deshalb die Pegel-Antworten ZURÜCK, bis die Seite ruhig steht
 * ({@link RUHE_MS}), setzt eine Marke und gibt sie frei. Gezählt wird nur, was NACH der Marke
 * ohne vorherige Eingabe verschiebt; die Aufbau-Einträge davor stehen als Messwert daneben.
 */
const RUHE_MS = 700;

interface Verschiebung {
  v: number;
  t: number;
  eingabe: boolean;
  quellen: string[];
}

async function verschiebungenAufzeichnen(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __verschiebungen: unknown[] };
    w.__verschiebungen = [];
    new PerformanceObserver((liste) => {
      for (const e of liste.getEntries() as unknown as {
        value: number;
        hadRecentInput: boolean;
        startTime: number;
        sources: { node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[];
      }[]) {
        w.__verschiebungen.push({
          v: e.value,
          t: e.startTime,
          eingabe: e.hadRecentInput,
          quellen: e.sources.map((q) => {
            const k = q.node instanceof Element ? q.node : null;
            const name = k
              ? `${k.tagName.toLowerCase()}${k.getAttribute('data-lfh') ? `[${k.getAttribute('data-lfh')}]` : ''}`
              : String(q.node?.nodeName);
            return `${name} y ${Math.round(q.previousRect.y)}→${Math.round(q.currentRect.y)}`;
          }),
        });
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

const verschiebungen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __verschiebungen: Verschiebung[] }).__verschiebungen);

/** Wartet, bis für `RUHE_MS` keine neue Verschiebung dazukommt. */
async function wartenBisRuhig(page: Page) {
  let anzahl = -1;
  let seit = Date.now();
  const ende = Date.now() + 20_000;
  while (Date.now() < ende) {
    const jetzt = (await verschiebungen(page)).length;
    if (jetzt !== anzahl) {
      anzahl = jetzt;
      seit = Date.now();
    } else if (Date.now() - seit >= RUHE_MS) return;
    await page.waitForTimeout(100);
  }
  throw new Error('Die Seite kommt nicht zur Ruhe — der Pegel-Beitrag wäre nicht trennbar');
}

/** Hält die Antworten der Muster zurück, bis `freigeben()` die Marke setzt und sie loslässt. */
async function zurueckhalten(page: Page, antworten: [string, unknown][]) {
  let loslassen!: () => void;
  const tor = new Promise<void>((f) => (loslassen = f));
  for (const [muster, json] of antworten) {
    await page.route(muster, async (r) => {
      if (r.request().method() !== 'GET') return r.continue();
      await tor;
      await r.fulfill({ json });
    });
  }
  return {
    freigeben: async () => {
      const marke = await page.evaluate(() => performance.now());
      loslassen();
      return marke;
    },
  };
}

/** Summe der Verschiebungen ab der Marke (ohne Eingabe-Folgen) und die Aufbau-Einträge davor. */
async function beitragAb(page: Page, marke: number) {
  const alle = await verschiebungen(page);
  const nach = alle.filter((e) => e.t >= marke && !e.eingabe);
  const vor = alle.filter((e) => e.t < marke);
  const summe = (l: Verschiebung[]) => l.reduce((a, e) => a + e.v, 0);
  const groesste = [...vor].sort((a, b) => b.v - a.v)[0];
  return {
    pegel: summe(nach),
    aufbau: summe(vor),
    aufbauQuellen: groesste ? groesste.quellen.slice(0, 3).join(', ') : '—',
    pegelQuellen:
      nach
        .flatMap((e) => e.quellen)
        .slice(0, 3)
        .join(', ') || '—',
  };
}

for (const [route, text] of [
  ['ueberblick', /Pegel 6,84 m steigend/],
  ['lage-dashboard', /WESER · steigend/],
] as const) {
  test(`${route}: das Nachladen der Pegel-Angabe trägt ≤ 0,1 zur CLS bei`, async ({ page }) => {
    test.setTimeout(120_000);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Pegel CLS ${Date.now()}`);
    await legePegelFest(page, einsatzId);
    await verschiebungenAufzeichnen(page);
    const werte: string[] = [];
    for (const breite of [1366, 1024, 390]) {
      await page.setViewportSize({ width: breite, height: 844 });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      const pegel = await zurueckhalten(page, [
        [`**/api/incidents/${einsatzId}/gauges`, pegelListe(10)],
      ]);
      await page.goto(`/einsaetze/${einsatzId}/${route}`);
      // Das Lagebild trägt das Band „Lage in Zahlen“, der Überblick seit LLH-1748 keins. Dort
      // warten die Paneelreihen auf die Quellen der Marken, den Pegel eingeschlossen
      // (`markenLaedt`); als aufgebaut gilt die Seite, sobald die Alarmzeile über ihnen steht.
      const band = page.getByRole('group', { name: 'Lage in Zahlen' });
      await expect(
        route === 'ueberblick'
          ? page.getByRole('status', { name: 'Handlungsbedarf' })
          : band.locator('a[data-lfh="kennzahl"]').first(),
      ).toBeVisible();
      await wartenBisRuhig(page);
      const marke = await pegel.freigeben();
      // Im Überblick steht der Pegel seit LLH-1140 im Seitenkopf (die Warnstufe hat dort keinen
      // Kennzahlplatz mehr), im Lagebild im Band.
      const ort = route === 'ueberblick' ? page.locator('[data-lfh="ueberblick-lage-kopf"]') : band;
      await expect(ort.getByText(text)).toBeVisible();
      await wartenBisRuhig(page);
      const b = await beitragAb(page, marke);
      werte.push(
        `${breite}: Pegel ${b.pegel.toFixed(4)} [${b.pegelQuellen}] · Aufbau ${b.aufbau.toFixed(4)} [${b.aufbauQuellen}]`,
      );
      expect
        .soft(b.pegel, `Pegel-Beitrag zur CLS, ${route} bei ${breite} px`)
        .toBeLessThanOrEqual(0.1);
    }
    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

/** Ein Gefahrengebiet mit Warnstufe akut, unbestätigt (es fehlt die Beurteilung). */
async function gefahrengebietAkut(page: Page, einsatzId: string, versatz: number) {
  const [w, s] = [13.4 + versatz, 52.52];
  const zone = await page.request.post(`/api/incidents/${einsatzId}/zones`, {
    data: {
      typ: 'gefahrengebiet',
      geometrie_typ: 'Polygon',
      geometrie: JSON.stringify({
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [w + 0.005, s],
            [w + 0.005, s + 0.005],
            [w, s + 0.005],
            [w, s],
          ],
        ],
      }),
      label: `Gebiet ${versatz}`,
    },
  });
  expect(zone.ok(), `Gefahrengebiet: ${zone.status()} ${await zone.text()}`).toBeTruthy();
  const { gefahrengebiet_id } = (await zone.json()) as { gefahrengebiet_id: number };
  const stufe = await page.request.put(
    `/api/incidents/${einsatzId}/hazard-areas/${gefahrengebiet_id}/matrix/rating`,
    { data: { gefahrentyp: 'einsturz', schutzobjekt: 'menschen', warnstufe: 'akut' } },
  );
  expect(stufe.ok(), `Warnstufe: ${stufe.status()} ${await stufe.text()}`).toBeTruthy();
}

/**
 * Einsatznamen in Stufen von rund 40 bis 70 px (LLH-2085). Der Kopf springt nur in einem Band der
 * Namenslänge: ohne Pegel passt der Datenstand neben den Titel, mit Pegel nicht mehr (bei 1024 px
 * rund 110 px breit). Wo das Band liegt, hängt an Ortspfad, Schrift und sogar an den Ziffern des
 * Datenstands. Die Stufen sind enger als das Band, eine liegt also immer darin.
 */
const NAMENSSTUFEN = [
  'Hochwasser Elbe',
  'Hochwasser Elbe Dresden',
  'Hochwasser Elbe Dresden Altstadt',
  'Hochwasser Elbe Dresden Altstadt Nord',
  'Hochwasser Elbe Dresden Altstadt Nord-Süd',
  'Hochwasser Elbe Dresden Altstadt Nord-Süd-West',
  'Hochwasser Elbe Dresden Altstadt Nord-Süd-West Pieschen',
];

// LLH-2085: der ungünstige Fall im Überblick. Kam der Pegel als erste Lage-Angabe, brach der Kopf
// mit langem Einsatznamen bei 1024 px um (bis 0,40, Mutationsprobe dieses Falls). Steht schon
// die Warnstufe mit unbestätigten Gebieten da, bricht die Meta bei 768 px in sich; ohne
// Platzhalter 0,07, also knapp unter der Grenze: der Fall sichert ab, er belegt nichts. Gemessen
// mit CI-Schriftsetzung.
//
// Veralteter Pegel bei 768 px (LLH-2102): Mit angehängtem „· veraltet“ war die Notiz breiter als
// der Platzhalter, und die Meta brach beim Eintreffen in sich (0,25). Seit „veraltet“ an der
// Stelle des Trends steht („Pegel 6,84 m veraltet“), ist sie nicht breiter als er. Mutationsprobe
// dieses Falls.
for (const fall of [
  {
    name: 'der Pegel als erste Lage-Angabe',
    breiten: [1024],
    namen: NAMENSSTUFEN,
    gefahren: false,
    veraltet: false,
  },
  {
    name: 'Warnstufe akut und unbestätigt',
    breiten: [768, 1024],
    namen: [NAMENSSTUFEN[4]],
    gefahren: true,
    veraltet: false,
  },
  {
    name: 'Warnstufe akut, unbestätigt und Pegel veraltet',
    breiten: [768, 1024],
    namen: [NAMENSSTUFEN[4]],
    gefahren: true,
    veraltet: true,
  },
]) {
  test(`ueberblick, langer Einsatzname, ${fall.name}: das Nachladen des Pegels trägt ≤ 0,1 zur CLS bei (LLH-2085)`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, fall.namen[0]);
    await legePegelFest(page, einsatzId);
    if (fall.gefahren) {
      for (const versatz of [0, 0.01, 0.02]) await gefahrengebietAkut(page, einsatzId, versatz);
    }
    await verschiebungenAufzeichnen(page);
    const werte: string[] = [];
    for (const [breite, bezeichnung] of fall.breiten.flatMap((b) =>
      fall.namen.map((n) => [b, n] as const),
    )) {
      const umbenannt = await page.request.patch(`/api/incidents/${einsatzId}`, {
        data: { bezeichnung },
      });
      expect(umbenannt.ok(), `Umbenennen: ${umbenannt.status()}`).toBeTruthy();
      await page.setViewportSize({ width: breite, height: 844 });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      const pegel = await zurueckhalten(page, [
        [`**/api/incidents/${einsatzId}/gauges`, pegelListe(fall.veraltet ? 120 : 10)],
      ]);
      await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
      await expect(page.getByRole('status', { name: 'Handlungsbedarf' })).toBeVisible();
      const kopf = page.locator('[data-lfh="ueberblick-lage-kopf"]');
      if (fall.gefahren) await expect(kopf.getByText('3 unbestätigt')).toBeVisible();
      await wartenBisRuhig(page);
      const marke = await pegel.freigeben();
      await expect(
        kopf.getByText(fall.veraltet ? /Pegel 6,84 m veraltet/ : /Pegel 6,84 m steigend/),
      ).toBeVisible();
      await wartenBisRuhig(page);
      const b = await beitragAb(page, marke);
      werte.push(
        `${breite} „${bezeichnung}“: Pegel ${b.pegel.toFixed(4)} [${b.pegelQuellen}] · Aufbau ${b.aufbau.toFixed(4)} [${b.aufbauQuellen}]`,
      );
      expect
        .soft(b.pegel, `Pegel-Beitrag zur CLS, Überblick bei ${breite} px, „${bezeichnung}“`)
        .toBeLessThanOrEqual(0.1);
    }
    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

// LLH-2684: Der Platz der Notiz im Kopf ist so breit wie ihre breiteste Form, beim Laden und
// danach. Der Fall oben fängt den Sprung nur, wenn die Umbruchkante zufällig im Band zwischen
// zwei Breiten liegt (abhängig von Namenslänge und Schriftsetzung); die gleiche Breite vor und
// nach dem Eintreffen gilt in jeder Umgebung und für jeden Wortlaut.
test('ueberblick: der Platz der Pegel-Notiz im Kopf bleibt beim Eintreffen gleich breit, in jedem Wortlaut (LLH-2684)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Kopfbreite ${Date.now()}`);
  await legePegelFest(page, einsatzId);
  const liste = (wasserstand_cm: number, trend_cm_pro_h: number | null, alterMin = 10) => [
    {
      ...pegelListe(alterMin)[0],
      messung: { ...messung(alterMin), wasserstand_cm, trend_cm_pro_h },
    },
  ];
  const faelle: [string, unknown, RegExp][] = [
    ['steigend', liste(684, 9.2), /Pegel 6,84 m steigend/],
    ['fallend', liste(684, -4), /Pegel 6,84 m fallend/],
    ['gleichbleibend, zweistellig', liste(1234, 0), /Pegel 12,34 m gleichbleibend/],
    ['ohne Trend', liste(684, null), /^Pegel 6,84 m$/],
    ['veraltet', liste(684, 9.2, 120), /Pegel 6,84 m veraltet/],
    ['Ausfall', [{ ...pegelListe(10)[0], messung: null }], /Pegel: Stand unbekannt/],
  ];
  await page.setViewportSize({ width: 1024, height: 844 });
  const platz = page.locator('[data-lfh="ueberblick-lage-kopf"] [data-lfh="breite-halten"]');
  const werte: string[] = [];
  for (const [name, json, wortlaut] of faelle) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const pegel = await zurueckhalten(page, [[`**/api/incidents/${einsatzId}/gauges`, json]]);
    await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
    await expect(platz).toBeVisible();
    const vorher = (await platz.boundingBox())!.width;
    await pegel.freigeben();
    await expect(page.locator('[data-lfh="kopf-pegel"]')).toHaveText(wortlaut);
    const nachher = (await platz.boundingBox())!.width;
    werte.push(`${name}: ${vorher.toFixed(2)} → ${nachher.toFixed(2)}`);
    expect
      .soft(Math.abs(nachher - vorher), `Breite des Pegelplatzes, ${name}`)
      .toBeLessThanOrEqual(SUBPIXEL);
  }
  test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
});

test('Einstellungssektion Pegel: das Nachladen von Liste und Stationen trägt ≤ 0,1 zur CLS bei', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Pegel Sektion CLS ${Date.now()}`);
  await verschiebungenAufzeichnen(page);
  const werte: string[] = [];
  for (const breite of [1366, 1024, 390]) {
    await page.setViewportSize({ width: breite, height: 844 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const antworten = await zurueckhalten(page, [
      [`**/api/incidents/${einsatzId}/gauges`, pegelListe(10)],
      ['**/api/map/overlays/pegelonline', STATIONEN],
    ]);
    await page.goto(`/einsaetze/${einsatzId}/einstellungen/pegel`);
    // Anker: der Rahmen der Einstellungen steht, die Sektion wartet auf ihre Daten.
    await expect(page.getByRole('tab', { name: 'Pegel' })).toBeVisible();
    await wartenBisRuhig(page);
    const marke = await antworten.freigeben();
    await expect(page.getByRole('main').locator('[data-lfh="pegel-titel"]')).toHaveCount(2);
    await expect(page.getByRole('combobox', { name: 'Station wählen' })).toBeEnabled();
    await wartenBisRuhig(page);
    const b = await beitragAb(page, marke);
    werte.push(
      `${breite}: Pegel ${b.pegel.toFixed(4)} [${b.pegelQuellen}] · Aufbau ${b.aufbau.toFixed(4)} [${b.aufbauQuellen}]`,
    );
    expect
      .soft(b.pegel, `Pegel-Beitrag zur CLS, Sektion bei ${breite} px`)
      .toBeLessThanOrEqual(0.1);
  }
  test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
});

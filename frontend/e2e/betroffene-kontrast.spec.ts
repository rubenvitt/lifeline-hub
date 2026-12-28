import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  flaeche,
  flaeche as flaecheVon,
  kontrast,
  pruefe,
  randKontrast,
  svgTextKontrast,
  verhaeltnis,
  type Farbe,
} from './kontrast-kern';
import { kartenpunktAufSeite, messeKante } from './karten-pixel-kern';
import { einsatzDialogOeffnen } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

async function vorbereiten(page: Page, modus: 'light' | 'dark') {
  await page.addInitScript((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
  await anmeldenPerApi(page, 'admin', process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw');
  await einsatzDialogOeffnen(page);
  await page.getByLabel('Bezeichnung').fill(`Kontrast ${modus} ${Date.now()}`);
  await page.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await expect(page).toHaveURL(/\/einsaetze\/\d+/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
  return `/einsaetze/${page.url().match(/\/einsaetze\/(\d+)/)![1]}`;
}

/**
 * Text auf der Schraffur von „tot“ (eon26eat D8): `messe` lehnt ein Hintergrundbild ab. Hier wird
 * der Strich (`rgba` im Verlauf) über die deckende Fläche gelegt und der Text gegen Strich UND
 * Lücke gemessen; der schwächere Wert zählt. Gerechnet steht dasselbe in
 * `src/theme/sichtungKontrast.test.ts`.
 */
async function pruefeSchraffiert(ziel: Locator, minimum: number, name: string) {
  const m = await ziel.evaluate((el) => {
    const s = getComputedStyle(el);
    const zahlen = (t: string) => t.match(/[\d.]+/g)!.map(Number);
    const strich = s.backgroundImage.match(/rgba?\([^)]+\)/)![0];
    return {
      text: zahlen(s.color),
      grund: zahlen(s.backgroundColor),
      strich: zahlen(strich),
      bild: s.backgroundImage,
    };
  });
  expect(m.bild, `${name}: Schraffur`).toContain('repeating-linear-gradient');
  const a = m.strich[3] ?? 1;
  const auf = m.grund.slice(0, 3).map((g, i) => Math.round(m.strich[i] * a + g * (1 - a)));
  const text = [...m.text.slice(0, 3), 1] as Farbe;
  const werte = [
    verhaeltnis(text, [...m.grund.slice(0, 3), 1] as Farbe),
    verhaeltnis(text, [...auf, 1] as Farbe),
  ];
  expect(Math.min(...werte), `${name}: ${JSON.stringify(m)}`).toBeGreaterThanOrEqual(minimum);
}

/**
 * `pfad` ist der Seitenpfad (`/einsaetze/<id>/…`, wie `vorbereiten` ihn liefert); die API liegt
 * seit LLH-2061 unter `/api/incidents/<id>/…`.
 */
async function post(page: Page, pfad: string, data: unknown) {
  const apiPfad = pfad.replace(/^\/einsaetze\//, '/incidents/');
  const response = await page.request.post(`/api${apiPfad}`, { data });
  expect(response.ok(), `${apiPfad}: ${response.status()} ${await response.text()}`).toBeTruthy();
  return response.json();
}

for (const modus of ['light', 'dark'] as const) {
  const minimum = modus === 'light' ? 7 : 5;
  test(`${modus}: sechs SK-Auswahlflächen auf Route und im Modal`, async ({ page }) => {
    test.setTimeout(90_000);
    const basis = await vorbereiten(page, modus);
    for (const ort of ['route', 'modal']) {
      await page.goto(`${basis}/personen${ort === 'route' ? '/aufnahme' : ''}`);
      if (ort === 'modal') await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
      // Die Sichtungswahl (LLH-1083, Spec `farbrollen-kontrast`, „Sichtungsfläche hält den
      // Textboden“): Text auf jeder Fläche, Kante gegen den Grund ≥ 3 : 1, gefüllt und getönt
      // (nicht gewählt nach einer Wahl, eon26eat D8), in Ruhe und unter dem Zeiger.
      const gruppe = page.getByRole('radiogroup', { name: 'Sichtungskategorie' });
      const flaechen = gruppe.getByRole('radio');
      await expect(flaechen).toHaveCount(6);
      for (const label of ['SK I', 'SK II', 'SK III', 'SK IV', 'tot', 'unverletzt']) {
        const flaeche = gruppe.getByRole('radio', { name: new RegExp(`^${label},`) });
        // „tot“ trägt die Schraffur: eigene Messung (`pruefeSchraffiert`).
        const pruefeText = label === 'tot' ? pruefeSchraffiert : pruefe;
        await page.mouse.move(0, 0);
        await pruefeText(flaeche, minimum, `${modus}/${ort}/${label}/ungewählt`);
        // Die Kante gegen den Grund der Gruppe; `randKontrast` lehnt das Hintergrundbild der
        // Schraffur ab, für „tot“ deshalb gerechnet aus Randfarbe und Gruppenfläche.
        const gegenAussen =
          label === 'tot'
            ? verhaeltnis(
                [
                  ...(await flaeche.evaluate((el) =>
                    getComputedStyle(el)
                      .borderTopColor.match(/[\d.]+/g)!
                      .slice(0, 3)
                      .map(Number),
                  )),
                  1,
                ] as Farbe,
                await flaecheVon(gruppe),
              )
            : (await randKontrast(flaeche, 'top')).gegenAussen;
        expect(gegenAussen, `${modus}/${ort}/${label}/Kante`).toBeGreaterThanOrEqual(3);
        await flaeche.hover();
        await pruefeText(flaeche, minimum, `${modus}/${ort}/${label}/hover`);
        await flaeche.click();
        await expect(gruppe.getByRole('radio', { checked: true })).toHaveCount(1);
        await expect(flaeche).toBeChecked();
        await pruefeText(flaeche, minimum, `${modus}/${ort}/${label}/gewählt+hover`);
        await page.mouse.move(0, 0);
        await pruefeText(flaeche, minimum, `${modus}/${ort}/${label}/gewählt`);
        // Die übrigen stehen jetzt getönt mit Innenrahmen und halten den Boden ebenso.
        for (const andere of await gruppe.getByRole('radio', { checked: false }).all()) {
          const istTot = (await andere.getAttribute('data-sichtung')) === 'tot';
          await (istTot ? pruefeSchraffiert : pruefe)(
            andere,
            minimum,
            `${modus}/${ort}/${label}/getönt`,
          );
        }
        // „tot“ und „unverletzt“ ohne Lesen unterscheidbar (Spec `sichtungswahl`): „tot“ trägt in
        // jedem Zustand die Schraffur, „unverletzt“ nie.
        const bild = (l: string) =>
          gruppe
            .getByRole('radio', { name: new RegExp(`^${l},`) })
            .evaluate((el) => getComputedStyle(el).backgroundImage);
        expect(await bild('tot'), `${modus}/${ort}/${label}/tot schraffiert`).toContain(
          'repeating-linear-gradient',
        );
        expect(await bild('unverletzt'), `${modus}/${ort}/${label}/unverletzt glatt`).toBe('none');
      }
    }
  });

  /*
   * Je Modul ein Test: zusammen waren es zehn volle Seitenaufrufe, und der Test lief im CI an
   * seinem Budget entlang (52–89 s gegen 90 s, LLH-2734).
   */
  test(`${modus}: alle Personenstatus in Liste und Detail`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const basis = await vorbereiten(page, modus);
    const personen = [];
    for (const [status, label] of [
      ['erfasst', 'erfasst'],
      ['vermisst', 'vermisst'],
      ['betroffen', 'betroffen'],
      ['verstorben', 'verstorben'],
      ['abgemeldet', 'abgemeldet'],
    ]) {
      const p = await post(page, `${basis}/persons`, { antreff_ort: `Kontrast ${status}` });
      if (status !== 'erfasst') await post(page, `${basis}/persons/${p.id}/status`, { status });
      personen.push({ id: p.id, label });
    }
    await pruefeStatusSeiten(page, basis, 'personen', personen, minimum, modus);
  });

  test(`${modus}: alle Schadensstatus in Liste und Detail`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const basis = await vorbereiten(page, modus);
    const schaeden = [];
    for (const label of ['offen', 'übergeben', 'abgeschlossen']) {
      const s = await post(page, `${basis}/damages`, {
        typ: 'sachschaden',
        ausmass: 'gering',
        ort: `Kontrast ${label}`,
      });
      if (label === 'übergeben')
        await post(page, `${basis}/damages/${s.id}/hand-over`, { uebergeben_an: 'Teststelle' });
      if (label === 'abgeschlossen')
        await post(page, `${basis}/damages/${s.id}/close`, { abschluss_grund: 'behoben' });
      schaeden.push({ id: s.id, label });
    }
    await pruefeStatusSeiten(page, basis, 'schaeden', schaeden, minimum, modus);
  });
}

/** Status je Satz in der Liste und auf der Detailseite: Text gegen den Boden des Modus. */
async function pruefeStatusSeiten(
  page: Page,
  basis: string,
  modul: 'personen' | 'schaeden',
  saetze: readonly { id: number; label: string }[],
  minimum: number,
  modus: string,
) {
  await page.goto(`${basis}/${modul}`);
  // Schäden filtern über eine Segmentleiste (`radio`), Personen ggf. über Reiter — der
  // Griff nimmt beide Rollen.
  await page
    .getByRole('tab', { name: 'Alle', exact: true })
    .or(page.getByRole('radio', { name: 'Alle', exact: true }))
    .click();
  await expect(page.locator('.ant-table-row')).toHaveCount(saetze.length);
  for (const { id, label } of saetze) {
    const tag = page
      .locator(`.ant-table-row[data-row-key="${id}"] :is([data-lfh="status"],[data-marke])`)
      .filter({ hasText: new RegExp(`^${label}(?: \\(Teststelle\\))?$`) });
    // In der Betroffenenliste steht der Status nur als Marke am Namen, wenn er nicht der
    // Regelfall ist (LLH-2420, B3): „betroffen“ trägt dort keine.
    if (modul === 'personen' && label === 'betroffen') {
      await expect(tag).toHaveCount(0);
      continue;
    }
    await expect(tag).toHaveCount(1);
    await pruefe(tag, minimum, `${modus}/${modul}/${label}/Liste`);
  }
  for (const { id, label } of saetze) {
    await page.goto(`${basis}/${modul}/${id}`);
    const tag = page
      .locator(':is([data-lfh="status"],[data-marke])')
      .filter({ hasText: new RegExp(`^${label}$`) });
    await expect(tag).toHaveCount(1);
    await pruefe(tag, minimum, `${modus}/${modul}/${label}/Detail`);
  }
}

// ─── Weitere Betroffenen-Flächen ─────────────────────────────────────────────────────
//
// Zustand-Knopf und -wert, Koordinate, Fehler an der Zeile, `#…`-Marke, Verorten-Link,
// Feldmeldungen, Kartenhinweis, Leerzustand, Cluster-Kern, Dashboard-Fuß — Text Tag ≥ 7 : 1,
// Nacht ≥ 5 : 1. Dazu die KANTE der Marker gegen den Kartengrund (WCAG 1.4.11, ≥ 3 : 1) aus
// Pixeln, weil WebGL keine berechneten Stile hat. Gemessen wird die zusammengesetzte
// Paarung (`kontrast-kern.ts`), nicht der Token.

/** Misst, sichert den Boden und gibt den Wert für die Anmerkung zurück. */
async function misst(tag: Locator, minimum: number, name: string, werte: string[]) {
  await pruefe(tag, minimum, name);
  const v = (await kontrast(tag)).verhaeltnis;
  werte.push(`${name.split('/').slice(1).join('/')} ${v.toFixed(2)}`);
}

async function personMit(page: Page, basis: string, daten: object): Promise<number> {
  return ((await post(page, `${basis}/persons`, daten)) as { id: number }).id;
}

/** Kontrast zweier opaker rgb()-Farben (für den Cluster-Kern: er liegt in einem Ring mit
 *  `conic-gradient`, den der Kompositionskern bewusst ablehnt — der Kern selbst ist opak). */
async function direktKontrast(tag: Locator) {
  return tag.evaluate((e) => {
    const lum = (w: string) => {
      const [r, g, b] = /\d+(\.\d+)?/g.exec(w) ? w.match(/\d+(\.\d+)?/g)!.map(Number) : [0, 0, 0];
      const l = [r, g, b].map((n) => {
        const s = n / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722;
    };
    const stil = getComputedStyle(e);
    const [a, b] = [lum(stil.color), lum(stil.backgroundColor)].sort((x, y) => x - y);
    return (b + 0.05) / (a + 0.05);
  });
}

interface KartenHaken {
  loaded(): boolean;
  project(ll: [number, number]): { x: number; y: number };
  getCanvas(): HTMLCanvasElement;
  jumpTo(o: { center: [number, number]; zoom: number }): void;
  once(ereignis: string, f: () => void): void;
  queryRenderedFeatures(p: [number, number], o: { layers: string[] }): unknown[];
}

/**
 * Kante eines Markers gegen den Kartengrund, aus Pixeln (`karten-pixel-kern.ts`): längs des
 * Strahls liegt innen der weiße Rand (Radius 9–11) und außen die schwarze Kante (11–13).
 */
async function markerKante(page: Page, ll: [number, number]) {
  await page.evaluate(
    (ziel) =>
      new Promise<void>((fertig) => {
        const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
        k.once('idle', () => fertig());
        // Zoom 11: unter dem Plaketten-Mindestzoom (12), damit keine Plakette im Ausschnitt
        // liegt; die Marker stehen 0,5° auseinander und clustern dort nicht.
        k.jumpTo({ center: ziel, zoom: 11 });
      }),
    ll,
  );
  return messeKante(page, await kartenpunktAufSeite(page, ll), { rand: [9, 11], kante: [11, 14] });
}

/**
 * Kurzzeichen im Kreis: wirklich GEZEICHNET, nicht nur in der Quelle — `queryRenderedFeatures`
 * auf `marker-kurz` liefert nur, was MapLibre platziert hat. Die Lesbarkeit selbst ist die
 * Paarung Schwarz auf weißem Hof (21 : 1) [abgeleitet]; 9-px-Glyphen mit Kantenglättung
 * ergeben keinen belastbaren Pixelwert.
 */
async function kurzzeichenGezeichnet(page: Page, ll: [number, number]): Promise<string | null> {
  return page.evaluate((ziel) => {
    const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
    const p = k.project(ziel);
    const f = k.queryRenderedFeatures([p.x, p.y], { layers: ['marker-kurz'] });
    const wert = (f[0] as { properties?: { kurzzeichen?: string } } | undefined)?.properties;
    return wert?.kurzzeichen ?? null;
  }, ll);
}

for (const modus of ['light', 'dark'] as const) {
  const minimum = modus === 'light' ? 7 : 5;

  test(`${modus}: Betroffenenliste, Schnellerfassung, Detail und Aufnahme — die neuen Elemente (LFH-650)`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    const basis = await vorbereiten(page, modus);
    const werte: string[] = [];
    await personMit(page, basis, { name: 'Albers' });
    const zwei = await personMit(page, basis, {
      name: 'Brandt',
      zustand: 'gehfähig',
      antreff_ort: 'Brücke',
      antreff_lat: 52.2691,
      antreff_lon: 9.1342,
    });

    // ── Liste ──
    // Der Fundort steht seit LLH-2420 (B3) nicht in der Vorgabe von „Alle“; eingeschaltet wie
    // über „Spalten“.
    await page.evaluate(() =>
      window.localStorage.setItem(
        'lfh:spalten:personen:alle',
        JSON.stringify({ aus: [], an: ['fundort'] }),
      ),
    );
    await page.goto(`${basis}/personen`);
    const leer = page.getByRole('button', { name: 'Zustand / Verdacht zu R-001 hinzufügen' });
    const voll = page.getByRole('button', { name: 'Zustand / Verdacht zu R-002 bearbeiten' });
    for (const [ziel, name] of [
      [leer, 'Zustand-Knopf leer'],
      [voll, 'Zustandswert'],
    ] as const) {
      // Den Zeilen-Hover setzt antd per Klasse aus `onMouseEnter`, nicht per `:hover`; der
      // Messkern wartet ihn deshalb nicht ab. Beide Zustände sichert der Test vor der Messung zu
      // (LFH-840, `e2e/AGENTS.md`, „Kontrast misst eingeschwungen“): ohne Zeiger ruht die Zeile,
      // unter dem Zeiger steht sie auf `flaeche3`, der Knopf darüber auf seiner Hoverfläche.
      const zeilenHover = page
        .locator('tr.ant-table-row')
        .filter({ has: ziel })
        .locator('td.ant-table-cell-row-hover');
      await page.mouse.move(0, 0);
      await expect(zeilenHover).toHaveCount(0);
      await misst(ziel, minimum, `${modus}/${name}`, werte);
      await ziel.hover();
      await expect(zeilenHover.first()).toBeAttached();
      await misst(ziel, minimum, `${modus}/${name}+hover`, werte);
    }
    await page.mouse.move(0, 0);
    const zeile = page.locator(`tr.ant-table-row[data-row-key="${zwei}"]`);
    await misst(
      zeile.locator('[data-lfh="koordinate"]'),
      minimum,
      `${modus}/Koordinate Liste`,
      werte,
    );
    await misst(
      zeile.getByText('Brücke', { exact: true }),
      minimum,
      `${modus}/Fundort text2`,
      werte,
    );

    // Fehler an der Zeile: der PATCH scheitert, die Zelle trägt Marke und Satz.
    await page.route('**/api/incidents/*/persons/*', (r) =>
      r.request().method() === 'PATCH'
        ? r.fulfill({ status: 500, json: { error: 'Speicher nicht erreichbar' } })
        : r.continue(),
    );
    await leer.click();
    await page.keyboard.type('gehfähig');
    await page.keyboard.press('Tab');
    const alarm = page.getByRole('alert').filter({ hasText: 'Nicht gespeichert' });
    await expect(alarm).toHaveText('Nicht gespeichert: Speicher nicht erreichbar');
    await expect(page.locator('[data-lfh="zustand-zelle"][data-fehler="true"]')).toHaveCount(1);
    await misst(alarm, minimum, `${modus}/Fehler an der Zeile`, werte);
    await page.unrouteAll({ behavior: 'ignoreErrors' });

    // ── Schnellerfassungszeile: die `#…`-Marke ──
    await page.getByRole('textbox', { name: 'Kurzeingabe Person' }).fill('Dora #52.2691/9.1342');
    await misst(
      page.locator('[data-lfh="erkannt"] [title="Fundort-Koordinate"]'),
      minimum,
      `${modus}/#-Marke`,
      werte,
    );

    // ── Detailseite ──
    await page.goto(`${basis}/personen/${zwei}`);
    await misst(
      page.getByRole('link', { name: 'Auf Lagekarte verorten', exact: true }),
      minimum,
      `${modus}/Verorten-Link`,
      werte,
    );
    await misst(
      page.locator('[data-lfh="koordinate"]'),
      minimum,
      `${modus}/Koordinate Detail`,
      werte,
    );

    // ── Aufnahme-Route: Feldgrund am Fundort (das Koordinatenfeld ging im Ortsfeld auf, LLH-1407) ──
    await page.goto(`${basis}/personen/aufnahme`);
    const fundort = page.getByLabel('Fundort', { exact: true });
    await fundort.fill('x'.repeat(501));
    await fundort.blur();
    const grund = page
      .locator('.ant-form-item')
      .filter({ has: fundort })
      .locator('.ant-form-item-explain-error');
    await expect(grund).toHaveCount(1);
    // Feldmeldungen lesen am Formular `colorError` = `alarmText` (LFH-667, `antdKomponenten`).
    await misst(grund, minimum, `${modus}/Fundortgrund`, werte);

    // ── Modal „Vermisst melden": Zukunftsgrenze ──
    // Der frühere `extra`-Hinweis unter „vermisst seit" ist ein Platzhalter geworden (LFH-1078).
    await page.goto(`${basis}/personen`);
    await page.getByRole('button', { name: 'Vermisst melden' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Weitere Angaben/ }).click();
    const seit = dialog.getByLabel('vermisst seit', { exact: true });
    await seit.click();
    await seit.fill('011000jan99');
    await seit.press('Enter');
    const zukunft = dialog.getByText('Liegt in der Zukunft', { exact: true });
    await expect(zukunft).toBeVisible();
    await misst(zukunft, minimum, `${modus}/Liegt in der Zukunft`, werte);

    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });

  test(`${modus}: Kartenansicht und Dashboard-Fuß — Hinweis, Leerzustand, Cluster-Kern, Markerkante (LFH-650)`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    const basis = await vorbereiten(page, modus);
    const werte: string[] = [];

    // Leerzustand: dieser Einsatz hat (noch) keine Person mit Koordinate und keinen Ort.
    await personMit(page, basis, { name: 'Ohne' });
    await page.goto(`${basis}/personen?ansicht=karte`);
    await misst(
      page.getByText('Keine Person mit Koordinate'),
      minimum,
      `${modus}/Leerzustand Titel`,
      werte,
    );
    // Der frühere Hinweissatz darunter entfällt (LFH-1078): der Titel sagt, was fehlt.

    // Marker je Sichtung, 0,5° auseinander; dazu ein enges Paar für den Cluster.
    const orte: [string | null, [number, number]][] = [
      ['sk1', [8.0, 53.0]],
      ['sk2', [8.5, 53.0]],
      ['sk3', [9.0, 53.0]],
      ['sk4', [9.5, 53.0]],
      ['tot', [10.0, 53.0]],
      ['unverletzt', [10.5, 53.0]],
      [null, [11.0, 53.0]],
    ];
    for (const [sk, [lon, lat]] of orte) {
      await personMit(page, basis, {
        name: `Kante ${sk ?? 'ohne'}`,
        antreff_lat: lat,
        antreff_lon: lon,
        ...(sk ? { sichtung: sk } : {}),
      });
    }
    for (const i of [0, 1]) {
      await personMit(page, basis, {
        name: `Paar ${i}`,
        antreff_lat: 52.0 + i * 0.0002,
        antreff_lon: 8.0,
        sichtung: 'sk1',
      });
    }
    await page.goto(`${basis}/personen?ansicht=karte`);
    await page.waitForFunction(
      () => Boolean((window as unknown as { __lfhKarte?: KartenHaken }).__lfhKarte?.loaded()),
      undefined,
      { timeout: 60_000 },
    );
    await misst(
      page.locator('[data-lfh="betroffene-karte-ohne-koordinate"]'),
      minimum,
      `${modus}/Kartenhinweis`,
      werte,
    );
    const kern = page.locator('[data-lfh="cluster-sichtung"]').first().locator('..');
    await expect(kern).toBeVisible({ timeout: 20_000 });
    const kernWert = await direktKontrast(kern);
    expect(kernWert, `${modus}/Cluster-Kern`).toBeGreaterThanOrEqual(minimum);
    werte.push(`Cluster-Kern ${kernWert.toFixed(2)}`);

    await page.locator('[data-lfh="betroffene-karte"] canvas').scrollIntoViewIfNeeded();
    const kuerzel: Record<string, string> = {
      sk1: 'I',
      sk2: 'II',
      sk3: 'III',
      sk4: 'IV',
      tot: 'T',
      unverletzt: 'U',
      ohne: '–',
    };
    for (const [sk, ll] of orte) {
      const m = await markerKante(page, ll);
      // Zoom 11, Nachbarn 0,5° (rund 33 km) entfernt: gestreute Fundorte ohne Cluster.
      expect(await kurzzeichenGezeichnet(page, ll), `Kurzzeichen ${sk ?? 'ohne'}`).toBe(
        kuerzel[sk ?? 'ohne'],
      );
      expect(
        m.beste,
        `${modus}/Markerkante ${sk ?? 'ohne'}: ${JSON.stringify(m)}`,
      ).toBeGreaterThanOrEqual(3);
      werte.push(
        `Kante ${sk ?? 'ohne'} ${m.beste.toFixed(2)} (weiß ${m.rand.toFixed(2)}, schwarz ${m.kante.toFixed(2)})`,
      );
    }

    // ── Dashboard-Fuß ──
    await page.goto(`${basis}/lage-dashboard`);
    await misst(
      page.locator('[data-lfh="transport-bilanz"] > span').last(),
      minimum,
      `${modus}/Transport-Wert`,
      werte,
    );
    await misst(
      page.locator('[data-lfh="ohne-sichtung"] > span').last(),
      minimum,
      `${modus}/Ohne-Sichtung-Wert`,
      werte,
    );

    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

/** `rgb(…)` aus `getComputedStyle` als opake Farbe. */
function alsFarbe(wert: string): [number, number, number, number] {
  const teile = /^rgba?\(([^)]+)\)$/
    .exec(wert)?.[1]
    .split(/[\s,/]+/)
    .map(Number);
  if (!teile || teile.length < 3) throw new Error(`Nicht unterstützte Farbe: ${wert}`);
  return [teile[0], teile[1], teile[2], 1];
}

for (const modus of ['light', 'dark'] as const) {
  const minimum = modus === 'light' ? 7 : 5;
  /**
   * Körperschema (LLH-1120, design.md D13): Kontur der Silhouette gegen Grund und Fläche ≥ 3 : 1,
   * Nummer der Sternchen als Text auf der Silhouette und daneben ≥ Textboden, Sternchen in der
   * Textfarbe. Gemessen am vollen Schema im Paneel und an der kleinen Figur im Kopf; gerechnet
   * steht dasselbe in `theme/koerperschemaKontrast.test.ts`.
   */
  test(`${modus}: Körperschema — Silhouette und Sternchen im Kopf und im Paneel`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const basis = await vorbereiten(page, modus);
    const einsatzId = basis.split('/').pop()!;
    const person = (await post(page, `/incidents/${einsatzId}/persons`, {
      name: 'Kontrast',
      status: 'betroffen',
      sichtung: 'sk2',
    })) as { id: number };
    // Eine Verletzung auf der Silhouette, eine am Mittelpunkt der Hand.
    await post(page, `/incidents/${einsatzId}/persons/${person.id}/injuries`, {
      ansicht: 'vorn',
      region: 'thorax',
      art: 'prellung_schwellung',
      x: 0.5,
      y: 0.3,
    });
    await post(page, `/incidents/${einsatzId}/persons/${person.id}/injuries`, {
      ansicht: 'vorn',
      region: 'hand_l',
      art: 'verbrennung',
    });
    await page.goto(`${basis}/personen/${person.id}`);
    const kopf = page.getByRole('region', { name: 'Patientenkopf' });
    await expect(kopf.locator('[data-lfh="koerperschema-mini"]')).toBeVisible();
    await kopf.getByRole('button', { name: 'Verletzung markieren' }).click();
    const paneel = page.getByRole('region', { name: 'Verletzung markieren' });
    await expect(paneel.locator('[data-lfh="koerperfigur"]')).toHaveCount(2);

    const werte: string[] = [];
    for (const [ort, bereich] of [
      ['Paneel', paneel.locator('[data-lfh="koerperschema"]')],
      ['Kopf', kopf.locator('[data-lfh="koerperschema-mini"]')],
    ] as const) {
      const figur = bereich.locator('[data-lfh="koerperfigur"][data-ansicht="vorn"]');
      const grund = await flaeche(figur.locator('xpath=..'));
      const umriss = await figur
        .locator('path')
        .first()
        .evaluate((e) => ({
          fill: getComputedStyle(e).fill,
          stroke: getComputedStyle(e).stroke,
        }));
      const silhouette = alsFarbe(umriss.fill);
      const kontur = alsFarbe(umriss.stroke);
      const gegenGrund = verhaeltnis(kontur, grund);
      const gegenFlaeche = verhaeltnis(kontur, silhouette);
      werte.push(`${ort} Kontur ${gegenGrund.toFixed(2)}/${gegenFlaeche.toFixed(2)}`);
      expect(gegenGrund, `${modus}/${ort}/Kontur gegen Grund`).toBeGreaterThanOrEqual(3);
      expect(gegenFlaeche, `${modus}/${ort}/Kontur gegen Silhouette`).toBeGreaterThanOrEqual(3);

      const sterne = figur.locator('[data-lfh="stern"]');
      await expect(sterne).toHaveCount(2);
      for (const stern of await sterne.all()) {
        const nummer = stern.locator('text');
        const text = alsFarbe(await nummer.evaluate((e) => getComputedStyle(e).fill));
        const strich = alsFarbe(
          await stern.locator('path').evaluate((e) => getComputedStyle(e).stroke),
        );
        const daneben = await svgTextKontrast(nummer);
        const aufSilhouette = verhaeltnis(text, silhouette);
        werte.push(`${ort} Nummer ${daneben.verhaeltnis.toFixed(2)}/${aufSilhouette.toFixed(2)}`);
        expect(
          daneben.verhaeltnis,
          `${modus}/${ort}/Nummer neben der Figur`,
        ).toBeGreaterThanOrEqual(minimum);
        expect(aufSilhouette, `${modus}/${ort}/Nummer auf der Figur`).toBeGreaterThanOrEqual(
          minimum,
        );
        expect(verhaeltnis(strich, silhouette), `${modus}/${ort}/Sternchen`).toBeGreaterThanOrEqual(
          minimum,
        );
      }
    }
    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

test('Kontrastmessung komponiert Alpha und erkennt unlesbare Schrift', async ({ page }) => {
  await page.setContent(
    '<body style="background:rgb(0,0,0)"><div style="background:rgba(255,255,255,0.5)"><span style="color:rgba(255,255,255,0.5)">Probe</span></div></body>',
  );
  const tag = page.getByText('Probe');
  const messung = await kontrast(tag);
  expect(messung.grund).toEqual([127.5, 127.5, 127.5, 1]);
  expect(messung.text).toEqual([191.25, 191.25, 191.25, 1]);
  expect(messung.verhaeltnis).toBeLessThan(3);
  await tag.evaluate((e) => {
    e.style.color = 'rgb(127,127,127)';
  });
  expect((await kontrast(tag)).verhaeltnis).toBeLessThan(1.01);
});

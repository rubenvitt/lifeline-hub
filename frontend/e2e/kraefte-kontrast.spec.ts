import { expect, test, type Locator, type Page } from '@playwright/test';
import { anmeldenPerApi } from './anmelde-kern';
import { eintreffenBuchen } from './meldebild-kern';

/** Echte StatusTags auf Karten-/Tabellengrund, einschließlich DB-Freitext. Keine
 * Tokenimporte: getComputedStyle liefert Vordergrund und die komponierten Flächen.
 */
async function kontrastVon(ziel: Locator) {
  await expect(ziel).toHaveCount(1);
  // Erst messen, wenn laufende Übergänge fertig sind: ein abklingender Hovergrund (die Maus lag
  // über der Zeile oder Karte) ergäbe sonst einen Zwischenwert. Endlose Animationen (Skelett)
  // bleiben außen vor, auf sie zu warten hieße nie zu messen.
  await ziel.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  return ziel.evaluate((el) => {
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
    for (let knoten: Element | null = el; knoten; knoten = knoten.parentElement) {
      const s = getComputedStyle(knoten);
      // Keine scheinpräzise Zahl für nicht modellierte Gruppen-Opacity/Gradienten.
      if (s.opacity !== '1' || s.backgroundImage !== 'none')
        throw new Error(`Nicht ebene Fläche an ${knoten.tagName}.${knoten.className}`);
      const f = farbe(s.backgroundColor);
      lagen.push(f);
      if (f[3] === 1) break;
    }
    const grund = lagen.reverse().reduce((h, v) => mische(v, h), [0, 0, 0, 0] as Farbe);
    if (grund[3] !== 1) throw new Error('Keine opake Grundfläche gefunden');
    const luminanz = (f: Farbe) => {
      const rgb = f
        .slice(0, 3)
        .map((x) => x / 255)
        .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    };
    const kontrast = (v: Farbe) => {
      const a = luminanz(mische(v, grund));
      const b = luminanz(grund);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const s = getComputedStyle(el);
    return {
      text: s.color,
      rand: s.borderTopColor,
      grund: grund.slice(0, 3),
      textKontrast: kontrast(farbe(s.color)),
      randKontrast: kontrast(farbe(s.borderTopColor)),
      randBreite: parseFloat(s.borderTopWidth),
    };
  });
}

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, 'admin', process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw', optionen);
}

async function post(page: Page, pfad: string, data: unknown): Promise<number> {
  const r = await page.request.post(pfad, { data });
  expect(r.ok(), `${pfad}: ${r.status()} ${await r.text()}`).toBeTruthy();
  return ((await r.json()) as { id: number }).id;
}

// Mit Literalen gesät: alle fünf auf diesen Kräfteseiten erreichbaren Rollen.
const MATERIAL = [
  { status: 'einsatzbereit', rolle: 'normal' },
  { status: 'im_einsatz', rolle: 'bedien' },
  { status: 'defekt', rolle: 'alarm' },
  { status: 'desinfektion_noetig', rolle: 'achtung' },
] as const;
const FREITEXT = [
  '#ffffff',
  '#000000',
  'transparent',
  'rgba(255, 255, 255, 0.1)',
  'oklch(95% 0.02 100)',
  'keine-gueltige-farbe',
] as const;

/** Der dekorative Punkt muss die Eingabe erhalten; ungültiges CSS darf keine Textfarbe erben. */
async function pruefeMandantenpunkt(punkt: Locator, eingabe: string) {
  await expect(punkt).toHaveCount(1);
  await expect(punkt).toHaveAttribute('aria-hidden', 'true');
  const farben = await punkt.evaluate((el, wert) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const rgba = (farbe: string) => {
      ctx.clearRect(0, 0, 1, 1);
      if (CSS.supports('color', farbe)) {
        ctx.fillStyle = farbe;
        ctx.fillRect(0, 0, 1, 1);
      }
      return [...ctx.getImageData(0, 0, 1, 1).data];
    };
    const stil = getComputedStyle(el);
    const punktfarbe = el.textContent?.trim() ? stil.color : stil.backgroundColor;
    return { ist: rgba(punktfarbe), soll: rgba(wert) };
  }, eingabe);
  expect(farben.ist, `Unverfälschte Mandantenfarbe ${eingabe}`).toEqual(farben.soll);
  const kasten = (await punkt.boundingBox())!;
  expect(kasten.width).toBeGreaterThan(0);
  expect(kasten.height).toBeGreaterThan(0);
}

test('Kontrastmesskern: opake und transparente Farben sowie eine absichtliche Kontrastverletzung', async ({
  page,
}) => {
  await page.setContent(
    '<main style="background:rgb(255,255,255)"><span id="probe" style="color:rgba(0,0,0,.5);background:transparent;border:1px solid black">Probe</span></main>',
  );
  const ziel = page.locator('#probe');
  const halb = await kontrastVon(ziel);
  expect(halb.textKontrast).toBeGreaterThan(3.9);
  expect(halb.textKontrast).toBeLessThan(4.1);
  expect(halb.randKontrast).toBe(21);
  await ziel.evaluate((el) => {
    el.style.color = 'white';
  });
  expect((await kontrastVon(ziel)).textKontrast).toBe(1);
  await ziel.evaluate((el) => {
    el.style.color = 'black';
  });
  expect((await kontrastVon(ziel)).textKontrast).toBe(21);
});

for (const modus of ['light', 'dark']) {
  test(`Kräfte: Statuswortlaut und tragender Rand auf Karte/Tabelle im Modus ${modus}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await anmelden(page);
    const lauf = Date.now();
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E 446 Kontrast ${lauf}`,
    });
    const basis = `/api/incidents/${einsatzId}`;
    const faelle: {
      modul: string;
      kennung: string;
      rolle: string;
      farbe?: string;
      label?: string;
    }[] = [];
    for (const { status, rolle } of MATERIAL) {
      const kennung = `Messmaterial ${status}`;
      const id = await post(page, `${basis}/material`, {
        adhoc: { bezeichnung: kennung },
        menge: 1,
      });
      const r = await page.request.patch(`${basis}/material/${id}`, { data: { status } });
      expect(r.ok(), await r.text()).toBeTruthy();
      faelle.push({ modul: 'material', kennung, rolle });
    }
    // Modulschlüssel deutsch, Pfadsegment englisch (ADR-0085).
    for (const [modul, segment, katalog, feld] of [
      ['fahrzeuge', 'vehicles', 'vehicle-statuses', 'funkrufname'],
      ['personal', 'personnel', 'personnel-statuses', 'name'],
    ] as const) {
      const neutral = `Messkraft ${modul} neutral`;
      const neutralId = await post(page, `${basis}/${segment}`, { adhoc: { [feld]: neutral } });
      // Die API-Typen erlauben einen fehlenden Status, neue Dispositionen erhalten aber einen
      // Default, den PATCH nicht löschen kann. Nur diesen Null-Fall injizieren; alles andere
      // kommt aus der Test-DB.
      await page.route(`**${basis}/${segment}`, async (route) => {
        const antwort = await route.fetch();
        const zeilen = (await antwort.json()) as { id: number }[];
        await route.fulfill({
          response: antwort,
          json: zeilen.map((z) =>
            z.id === neutralId
              ? {
                  ...z,
                  status_id: null,
                  status_label: null,
                  status_kategorie: null,
                  status_farbe: null,
                }
              : z,
          ),
        });
      });
      faelle.push({ modul, kennung: neutral, rolle: 'neutral' });
      for (const [i, farbe] of FREITEXT.entries()) {
        const kennung = `Messkraft ${modul} ${i}`;
        const label = `Messstatus 446 ${lauf} ${i}`;
        const statusId = await post(page, `/api/${katalog}`, {
          label,
          kategorie: 'verfuegbar',
          farbe,
        });
        const id = await post(page, `${basis}/${segment}`, { adhoc: { [feld]: kennung } });
        const r = await page.request.patch(`${basis}/${segment}/${id}`, {
          data: { status_id: statusId },
        });
        expect(r.ok(), await r.text()).toBeTruthy();
        faelle.push({ modul, kennung, rolle: 'normal', farbe, label });
      }
    }
    await page.evaluate((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
    const messwerte = [];
    for (const breite of [1366, 390]) {
      await page.setViewportSize({ width: breite, height: 844 });
      for (const modul of ['material', 'fahrzeuge', 'personal']) {
        await page.goto(`/einsaetze/${einsatzId}/${modul}`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
        const main = page.getByRole('main');
        const fallmenge = faelle.filter((f) => f.modul === modul);
        const zweig = breite === 390 ? '[data-lfh="datensicht-karte"]' : 'tr.ant-table-row';
        await expect(main.locator(zweig)).toHaveCount(fallmenge.length);
        for (const fall of fallmenge) {
          const knopf = main.getByRole('button', {
            name: `Status von ${fall.kennung} ändern`,
            exact: true,
          });
          // Der Statusknopf selbst trägt Fläche, Rahmen und Wort (LLH-1780, „Rahmen heißt
          // bedienbar“): gemessen wird sein Rahmen, nicht mehr der eines Etiketts darin.
          const etikett = knopf;
          await expect(etikett).toHaveAttribute('data-ton', fall.rolle);
          // Kein Hovergrund aus einer vorausgehenden Interaktion in die Messung mischen.
          await page.mouse.move(0, 0);
          const werte = await kontrastVon(etikett);
          if (fall.farbe) {
            const signatur = etikett.locator('[data-lfh="mandantenfarbe"]');
            await pruefeMandantenpunkt(signatur, fall.farbe);
            // Freitext darf nur die Dekoration beeinflussen: ohne den Farbpunkt ändert sich
            // weder Text- noch Rahmenkontrast.
            await signatur.evaluate((el) => el.remove());
            expect(await kontrastVon(etikett)).toEqual(werte);
            await knopf.click();
            const menue = page.getByRole('menuitem', { name: fall.label, exact: true });
            await expect(menue).toBeVisible();
            /*
             * Erst messen, wenn die Einblendung steht (LFH-536). rc-motion richtet das Menü im
             * Takt `appear-prepare` mit `scale(1)` aus, dort ist es schon sichtbar. Danach setzt
             * `appear-start` es auf `scale(0)`, bevor die Animation läuft. Gemessen am Punkt:
             * prepare 6,8 px, start 0 px, active wieder 6,8 px. Traf `boundingBox()` den Takt
             * `start`, maß der Punkt 0 px (in rund 5 von 25 CI-Läufen).
             */
            await expect(
              page.locator('.ant-dropdown').filter({ has: menue }),
              'Menü fertig eingeblendet',
            ).not.toHaveClass(/ant-slide-(up|down)-(enter|appear)/);
            await pruefeMandantenpunkt(menue.locator('[aria-hidden="true"]'), fall.farbe);
            await page.keyboard.press('Escape');
            await expect(menue).not.toBeVisible();
          }
          const kontext = `${modus}, ${breite}px, ${fall.kennung}, ${fall.farbe ?? fall.rolle}: ${JSON.stringify(werte)}`;
          messwerte.push({ modus, breite, ...fall, ...werte });
          expect
            .soft(werte.textKontrast, kontext)
            .toBeGreaterThanOrEqual(modus === 'light' ? 7 : 5);
          expect.soft(werte.randBreite, kontext).toBeGreaterThan(0);
          expect.soft(werte.randKontrast, kontext).toBeGreaterThanOrEqual(3);
        }
      }
    }
    await test.info().attach('kontrastwerte.json', {
      body: JSON.stringify(messwerte, null, 2),
      contentType: 'application/json',
    });
  });
}

// ── Meldebild und Verdichtungszeile ──────────────────────────────────────────────────
//
// Derselbe Messkern wie oben ({@link kontrastVon}). Zwei Flächen:
//
// (1) DIE KRÄFTEÜBERSICHT (LLH-2241): die Kennzahl „Fahrzeuge“ auf der NEUTRALEN Fläche (Zahl und
//     Notiz mit gebunden · frei · nicht einsatzbereit), der Grund eines Eintrags unter „Braucht
//     Aufmerksamkeit“ (Ton alarm, `statusFlaeche`) und „Keine Rückmeldung“ in der Liste (am Tag
//     über `alarmText`). Hier gilt in BEIDEN Modi der Zielwert HART.
//
// (2) DIE VERDICHTUNGSZEILE der Kräfte-Modulseiten auf SEITENGRUND: der Ton auf dem Text,
//     über die Textrollen (`verdichtungsTextfarbe` in `kraefte/Verdichtungszeile.tsx`,
//     LFH-538). Auch hier gilt in BEIDEN Modi der Zielwert HART. Mutationsprobe (30.09.2026):
//     die Zeile zurück auf die Füllrollen (`rollenFarbe`) → Hellmodus rot mit 5,81 / 5,79 /
//     5,67, Nachtmodus grün.
//
// `soft`, damit ein Lauf alle Werte meldet; die absolute Untergrenze steht in jeder Meldung.
//
// Kein Randkontrast: Textflächen ohne Rahmen; der Farbpunkt ist Zierde neben Code UND Wort.

/** Absolute Untergrenze aus Kriterium 5 („nie < 4,5 : 1"), als Literal. */
const BODEN = 4.5;
/** Zielwert je Modus aus Kriterium 5 (hell ≥ 7 : 1, Nacht ≥ 5 : 1), als Literale. */
const ZIEL = { light: 7, dark: 5 } as const;

/** Die drei Statusrollen, wie sie in der Verdichtungszeile ausgeschrieben stehen. */
const ZEILEN_ZAHLEN = [/^\d+ verfügbar$/, /^\d+ gebunden$/, /^\d+ nicht verfügbar$/];

/**
 * Die drei Kategorien des FMS-Katalogs: je eine Einheit, damit jede Zeile der Verteilung gemessen
 * wird. Gemessen wird der Textkontrast; die Rolle je Kategorie belegen die Unit-Tests
 * (`theme/statusFarben.test.ts`, `pages/KraefteuebersichtPage.test.tsx`).
 */
const BAND_KATEGORIEN = [
  { kategorie: 'verfuegbar' },
  { kategorie: 'gebunden' },
  { kategorie: 'nicht_verfuegbar' },
] as const;

for (const modus of ['light', 'dark'] as const) {
  test(`Kräfte: Fragezeile, Karten, Gedämpft und Verdichtungszeile im Modus ${modus}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await anmelden(page);
    const einsatzId = await post(page, '/api/incidents', {
      bezeichnung: `E2E 515 Kontrast ${Date.now()}`,
    });
    const basis = `/api/incidents/${einsatzId}`;
    // Ohne Daten rendert die Verdichtungszeile `null`.
    await post(page, `${basis}/personnel`, { adhoc: { name: 'Messkraft 515' } });

    // Je Kategorie ein Fahrzeug mit passendem Katalogstatus, sonst blieben zwei Töne
    // ungemessen; jedes in einer eigenen Einheit (die Hinweise stehen je Einheit).
    const katalogAntwort = await page.request.get('/api/vehicle-statuses');
    expect(katalogAntwort.ok(), await katalogAntwort.text()).toBeTruthy();
    const katalog = (await katalogAntwort.json()) as { id: number; kategorie: string }[];
    for (const [i, { kategorie }] of BAND_KATEGORIEN.entries()) {
      const status = katalog.find((k) => k.kategorie === kategorie);
      expect(status, `Katalog ohne Status der Kategorie ${kategorie}`).toBeDefined();
      const id = await post(page, `${basis}/vehicles`, {
        adhoc: { funkrufname: `Florian Musterstadt 3/44-${i + 1}` },
      });
      const r = await page.request.patch(`${basis}/vehicles/${id}`, {
        data: { status_id: status!.id },
      });
      expect(r.ok(), await r.text()).toBeTruthy();
      const einheit = await post(page, `${basis}/units`, { name: `Messeinheit ${i + 1}` });
      const z = await page.request.put(`${basis}/units/${einheit}/vehicles/${id}`);
      expect(z.ok(), await z.text()).toBeTruthy();
      // Eingetroffen: erst dann erwartet die Lage eine Rückmeldung (LLH-2612).
      await eintreffenBuchen(page, einsatzId, einheit);
    }

    await page.evaluate((m) => localStorage.setItem('lifeline-hub.theme', m), modus);

    const messwerte: Record<string, unknown>[] = [];

    async function pruefe(ziel: Locator, flaeche: string, beschreibung: string, schranke: number) {
      await page.mouse.move(0, 0);
      const werte = await kontrastVon(ziel);
      const kontext = `${modus}, ${flaeche}, ${beschreibung}: Text ${werte.text} auf rgb(${werte.grund}) = ${werte.textKontrast.toFixed(2)} : 1 (Ziel ≥ ${ZIEL[modus]}, absolute Untergrenze ${BODEN})`;
      messwerte.push({ modus, flaeche, beschreibung, ...werte });
      expect.soft(werte.textKontrast, kontext).toBeGreaterThanOrEqual(schranke);
    }

    // (1) KRÄFTE-TAFEL (LLH-2540) — Zahl und Zusatz der Fragezeile, Hinweis an der Karte,
    // Rückmeldung im Fuß; dazu der Gedämpft-Zustand einer gewählten Frage (Prüfliste 5, Entwurf
    // LLH-2294: „Gedämpft-Zustand ≥ 4,5 : 1 halten“).
    await page.goto(`/einsaetze/${einsatzId}/kraefteuebersicht`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    const tafel = page.locator('[data-lfh="kraefte-tafel"]');
    await expect(tafel.locator('[data-lfh="tafel-karte"]')).toHaveCount(3);
    // Alle drei sind eingetroffen, keine hat je zurückgemeldet: die Frage zählt drei, jede Karte
    // trägt den Hinweis.
    const ohneRueckmeldung = page.locator('[data-lfh="frage"][data-frage="rueckmeldung"]');
    await expect(ohneRueckmeldung.locator('[data-lfh="frage-zahl"]')).toHaveText('3');
    await pruefe(
      ohneRueckmeldung.locator('[data-lfh="frage-zahl"]'),
      'Fragezeile',
      'Zahl Ohne Rückmeldung',
      ZIEL[modus],
    );
    await pruefe(
      ohneRueckmeldung.locator('[data-lfh="frage-zusatz"]'),
      'Fragezeile',
      'Zusatz Ohne Rückmeldung',
      ZIEL[modus],
    );
    const hinweis = tafel.locator('[data-lfh="tafel-hinweis"][data-ton="alarm"]').first();
    await expect(hinweis, 'Hinweis im Ton alarm').toBeVisible();
    await pruefe(hinweis.locator('span').nth(1), 'Karte', 'Hinweis alarm', ZIEL[modus]);
    await pruefe(
      tafel.locator('[data-lfh="einheit-rueckmeldung"][data-zustand="keine"]').first(),
      'Karte',
      'Keine Rückmeldung',
      ZIEL[modus],
    );
    // „Wer ist frei“: nur die Einheit mit dem verfügbaren Fahrzeug trifft, die übrigen dämpfen.
    await page.locator('[data-lfh="frage"][data-frage="frei"]').click();
    const gedaempft = tafel.locator('[data-lfh="tafel-karte"][data-gedaempft]');
    await expect(gedaempft).toHaveCount(2);
    await pruefe(
      gedaempft.first().locator('[data-lfh="tafel-karte-name"]').first(),
      'Karte gedämpft',
      'Name',
      BODEN,
    );
    await pruefe(
      gedaempft.first().locator('[data-lfh="einheit-rueckmeldung"]').first(),
      'Karte gedämpft',
      'Rückmeldung',
      BODEN,
    );

    // (2) SEITENGRUND — dieselben drei Rollen in der Stärke, seit LLH-1786 als Meta im Seitenkopf.
    await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    // In der Zeile gesucht: die Einsatz-Navigation trägt seit LLH-1732 einen gleichnamigen Link.
    await expect(
      page
        .locator('[data-lfh="seitenkopf"] [data-lfh="verdichtung-meta"]')
        .getByRole('link', { name: 'Kräfte', exact: true }),
    ).toHaveCount(1);
    for (const m of ZEILEN_ZAHLEN) {
      // In der Zeile gesucht: der Zählerstreifen der Tabelle schreibt dieselben Wörter (LFH-973).
      const ziel = page
        .locator('[data-lfh="seitenkopf"] [data-lfh="verdichtung-meta"]')
        .getByText(m);
      await expect(ziel, `Verdichtungszeile ${m}: genau ein Knoten`).toHaveCount(1);
      await pruefe(ziel, 'Verdichtungszeile (Seitengrund)', String(m), ZIEL[modus]);
    }

    // Die Gründe müssen sich unterscheiden — sonst hat (2) nur (1) wiederholt.
    const gruende = new Set(messwerte.map((w) => String(w.grund)));
    expect(
      gruende.size,
      `Band- und Seitengrund sind verschiedene Flächen: ${[...gruende]}`,
    ).toBeGreaterThan(1);

    await test.info().attach('kontrastwerte.json', {
      body: JSON.stringify(messwerte, null, 2),
      contentType: 'application/json',
    });
  });
}

import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { erwarteHandyBreite, mitHandy } from './druckansicht-mobil-kern';
import { pdfAuszug } from './pdf-kern';
import { benutzerAnlegen, mitgliedEintragen } from './rollen-kern';
import { einsatzPerApi } from './einsatz-kern';
import { anmeldenPerApi } from './anmelde-kern';

/**
 * ETB-Druckansicht gegen einen echten Server: Vollabruf über MEHR als eine Serverseite (höchstens
 * 500 je Anfrage), Ordnung nach Nummer, Berichtigung außerhalb einer gefilterten Auswahl und das
 * Druckbild unter `emulateMedia('print')`. Die Seitenlogik deckt `etb/druckAbruf.test.ts`.
 *
 * Über 500 Einträge werden per `page.request` in parallelen Bündeln gesät; großzügige Frist,
 * weil das auf den 2-vCPU-Shards Zeit kostet.
 *
 * DREI ENGINES (LFH-729): läuft auch in `firefox` und `webkit` (Druckbild unter Druckmedium).
 * Das PDF — Seitenzählung je Seite, letzter Eintrag auf der letzten Seite — nur in Chromium.
 *
 * Am Handy (LFH-956, `e2e/druckansicht-mobil-kern.ts`, als Admin und als Beobachter): der
 * Layout-Viewport bleibt bei 390 px, die Inhaltsspalte nimmt mindestens die halbe Tabelle, und
 * der Text von Nr. 1 steht im ersten Bildschirm. Typ, Von/An und Erfasser stehen dann als
 * Metazeile in der Inhaltszelle.
 */

const ADMIN = 'admin';
const PW = process.env.E2E_ADMIN_PW ?? 'e2e-admin-pw';
const SAAT = 510;
const BUENDEL = 15;

test.setTimeout(240_000);

async function anmelden(page: Page, optionen?: { startseite?: boolean }) {
  await anmeldenPerApi(page, ADMIN, PW, optionen);
}

/** Bis zu drei Versuche bei 503 („bitte erneut versuchen", SQLite-Schreibkonflikt). */
async function mitWiederholung(anfrage: () => Promise<APIResponse>): Promise<APIResponse> {
  let antwort = await anfrage();
  for (let versuch = 1; versuch < 4 && antwort.status() === 503; versuch++) {
    await new Promise((fertig) => setTimeout(fertig, 300 * versuch));
    antwort = await anfrage();
  }
  return antwort;
}

async function erfasse(page: Page, einsatzId: string, daten: Record<string, unknown>) {
  const antwort = await mitWiederholung(() =>
    page.request.post(`/api/incidents/${einsatzId}/etb`, { data: daten }),
  );
  expect(antwort.ok(), `Seeding ETB: ${antwort.status()} ${await antwort.text()}`).toBe(true);
  return (await antwort.json()) as { id: number; lfd_nr: number };
}

interface Saat {
  grund: { id: number; lfd_nr: number };
  nachtrag: { id: number; lfd_nr: number };
  berichtigung: { id: number; lfd_nr: number };
}

async function saeen(page: Page, einsatzId: string): Promise<Saat> {
  const grund = await erfasse(page, einsatzId, {
    typ: 'meldung',
    inhalt: 'Grundmeldung Deich Nord',
    von: 'Florian 1',
    an: 'ELW',
  });
  for (let i = 0; i < SAAT; i += BUENDEL) {
    await Promise.all(
      Array.from({ length: Math.min(BUENDEL, SAAT - i) }, (_, j) =>
        erfasse(page, einsatzId, {
          typ: 'meldung',
          von: 'ELW 1',
          an: 'Leitstelle',
          inhalt: `Saatmeldung ${i + j + 1}`,
        }),
      ),
    );
  }
  // Ein Nachtrag: Ereignis zwei Stunden vor der Erfassung.
  const nachtrag = await erfasse(page, einsatzId, {
    typ: 'meldung',
    von: 'ELW 1',
    an: 'Leitstelle',
    inhalt: 'Nachgetragene Meldung',
    ereigniszeit: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  });
  const berichtigung = await erfasse(page, einsatzId, {
    typ: 'berichtigung',
    von: 'ELW 1',
    an: 'Leitstelle',
    inhalt: 'Berichtigung: Deich Süd, nicht Nord',
    berichtigt_eintrag_id: grund.id,
  });
  return { grund, nachtrag, berichtigung };
}

/** Nummern der Drucktabelle in Anzeigefolge. */
async function nummern(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-lfh="etb-druck-tabelle"] tbody tr')).map((tr) =>
      Number(tr.querySelector('td')!.textContent),
    ),
  );
}

function zeile(page: Page, nr: number) {
  return page.locator('[data-lfh="etb-druck-tabelle"] tbody tr').filter({
    has: page.locator('td:first-child', { hasText: new RegExp(`^${nr}$`) }),
  });
}

test('ETB-Druck: Vollabruf über mehr als eine Serverseite, Ordnung, Nachtrag, Berichtigung, Druckbild, Handy', async ({
  page,
  browser,
  browserName,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB-Druck ${Date.now()}`);
  const saat = await saeen(page, einsatzId);

  // Serverwahrheit zum Vergleich: dieselbe Zählung, die auch der ETB-Kopf nimmt.
  const zaehler = await (await page.request.get(`/api/incidents/${einsatzId}/etb/counts`)).json();
  const gesamt = zaehler.gesamt as number;
  expect(gesamt, 'Vorbedingung: mehr als eine Serverseite (500)').toBeGreaterThan(500);

  // ── Einstieg über das ETB, ungefiltert: mit eingeblendeten Systemeinträgen, die in der Vorgabe
  // aus sind (kwc2yszv D6). Der Druck ohne Merkmal ist vollständig; nur der Ausschluss reist
  // als `system=aus` mit (Review S7).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/etb?system=an`);
  await page.getByRole('link', { name: 'Druckansicht' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/etb/druck$`));
  const drucken = page.getByRole('button', { name: 'Drucken / als PDF' });
  await expect(drucken).toBeEnabled({ timeout: 60_000 });

  const kopf = page.locator('[data-lfh="druckkopf"]');
  await expect(kopf).toContainText(`${gesamt} Einträge`);
  await expect(kopf).toContainText(`bis Nr. ${saat.berichtigung.lfd_nr}`);
  await expect(kopf).toContainText('vollständiges Tagebuch');

  // Lückenlos und aufsteigend: 1 … höchste Nummer.
  const alle = await nummern(page);
  expect(alle).toHaveLength(gesamt);
  expect(alle).toEqual(Array.from({ length: gesamt }, (_, i) => i + 1));

  // Der Nachtrag steht an seiner Nummer und sagt es.
  await expect(zeile(page, saat.nachtrag.lfd_nr)).toContainText('nachgetragen um');
  // Berichtigung in beiden Richtungen.
  await expect(zeile(page, saat.grund.lfd_nr)).toContainText(
    `berichtigt durch Nr. ${saat.berichtigung.lfd_nr}`,
  );
  await expect(zeile(page, saat.berichtigung.lfd_nr)).toContainText(
    `berichtigt Nr. ${saat.grund.lfd_nr}`,
  );

  // ── Druckbild: Rahmen weg, Wurzel im Fluss, oben auf der Seite.
  await page.emulateMedia({ media: 'print' });
  const druck = await page.evaluate(() => {
    const wurzel = document.querySelector('[data-lfh="druckwurzel"]') as HTMLElement;
    const anzeige = (sel: string) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).display : 'fehlt';
    };
    return {
      position: getComputedStyle(wurzel).position,
      oben: wurzel.getBoundingClientRect().top + window.scrollY,
      kopfleiste: anzeige('.ant-layout-header'),
      rail: anzeige('nav[aria-label="Kategorien"]'),
      seitenkopf: anzeige('[data-lfh="seitenkopf"]'),
      tabellenkopf: anzeige('[data-lfh="etb-druck-tabelle"] thead'),
      // Das Blatt behält seine sechs Spalten; die Metazeile gilt nur am schmalen Schirm (LFH-956).
      spalten: Array.from(
        document.querySelectorAll('[data-lfh="etb-druck-tabelle"] thead th[scope="col"]'),
      )
        .filter((th) => getComputedStyle(th).display !== 'none')
        .map((th) => th.textContent),
      // Laufzeile (LLH-1837): im wiederholten Kopf, über den Spaltenköpfen.
      laufzeile: (() => {
        const el = document.querySelector('[data-lfh="etb-druck-laufzeile"]');
        return el && el.closest('thead') && getComputedStyle(el).display !== 'none'
          ? el.textContent
          : null;
      })(),
      metazeilen: Array.from(document.querySelectorAll('.druckansicht-nur-schmal')).filter(
        (el) => getComputedStyle(el).display !== 'none',
      ).length,
    };
  });
  expect(druck.position).toBe('static');
  expect(druck.oben).toBeLessThanOrEqual(1);
  expect(druck.kopfleiste).toBe('none');
  expect(druck.rail).toBe('none');
  expect(druck.seitenkopf, 'Bedienung der Druckansicht steht nicht auf dem Papier').toBe('none');
  expect(druck.tabellenkopf, 'Tabellenkopf wiederholt sich je Seite').toBe('table-header-group');
  expect(druck.spalten).toEqual(['Nr.', 'Zeit', 'Typ', 'Von/An', 'Inhalt', 'Erfasser']);
  expect(druck.metazeilen, 'keine Metazeile auf dem Blatt').toBe(0);
  expect(druck.laufzeile, 'Laufzeile mit Einsatz und Stand im Tabellenkopf').toContain(
    `bis Nr. ${saat.berichtigung.lfd_nr}`,
  );
  expect(druck.laufzeile).toContain('E2E ETB-Druck');
  await page.emulateMedia({ media: null });

  // ── PDF (nur Chromium): jede Seite trägt „Seite n von m", der letzte Eintrag steht hinten.
  if (browserName === 'chromium') {
    const auszug = await pdfAuszug(await page.pdf({ format: 'A4' }));
    const m = auszug.length;
    expect(m, 'mehrseitiges PDF').toBeGreaterThanOrEqual(2);
    auszug.forEach((s, i) => {
      expect(s.text, `Seite ${i + 1} trägt die Seitenzählung`).toContain(`Seite ${i + 1} von ${m}`);
      // Ein loses Blatt bleibt zuordenbar (LLH-1837): Einsatz und Stand auf jeder Seite.
      expect(s.text, `Seite ${i + 1} nennt den Einsatz`).toContain('E2E ETB-Druck');
      expect(s.text, `Seite ${i + 1} nennt den Stand`).toContain(
        `bis Nr. ${saat.berichtigung.lfd_nr}`,
      );
    });
    expect(auszug[m - 1].text, 'letzter Eintrag auf der letzten Seite').toContain(
      'Berichtigung: Deich Süd, nicht Nord',
    );
    // Auf dem echten Blatt (Seitenbreite statt Fenster) gelten die Regeln für den schmalen Schirm
    // nicht: sechs Spalten, keine Metazeile (LFH-956).
    expect(auszug[0].text).toContain('Von/An');
    expect(auszug[0].text).toContain('Erfasser');
    expect(auszug[0].text).not.toContain('Erfasser: ');
    test.info().annotations.push({ type: 'messwert', description: `ETB-Druck: PDF ${m} Seiten` });
  } else {
    test.info().annotations.push({
      type: 'nur-chromium',
      description: 'ETB-Druck: Seitenzählung und letzter Eintrag im PDF',
    });
  }

  // ── Gefilterter Druck: nur Meldungen; die Berichtigung liegt außerhalb der Auswahl. Die Seite
  // blendet Systemeinträge in der Vorgabe aus und gibt das als `system=aus` mit (Review S7).
  await page.goto(`/einsaetze/${einsatzId}/etb?typ=meldung`);
  await page.getByRole('link', { name: 'Druckansicht' }).click();
  await expect(page).toHaveURL(new RegExp(`/etb/druck\\?typ=meldung&system=aus$`));
  await expect(drucken).toBeEnabled({ timeout: 60_000 });
  await expect(kopf).toContainText('Typ: Meldung');
  await expect(zeile(page, saat.grund.lfd_nr)).toContainText(
    `berichtigt durch Nr. ${saat.berichtigung.lfd_nr}`,
  );
  await expect(zeile(page, saat.berichtigung.lfd_nr)).toHaveCount(0);

  // ── Am Handy (LFH-956): angepasste Tabelle statt eines 588 px breiten Blatts.
  const beobachter = await benutzerAnlegen(page, 'beobachter');
  await mitgliedEintragen(page, einsatzId, beobachter.id, 'beobachter');
  for (const [wer, konto] of [
    ['Admin', { benutzername: ADMIN, passwort: PW }],
    ['Beobachter', beobachter],
  ] as const) {
    const { viewport, ergebnis } = await mitHandy(
      browser,
      browserName,
      konto,
      `/einsaetze/${einsatzId}/etb/druck`,
      async (p) => {
        const erste = zeile(p, saat.grund.lfd_nr);
        // Vorbedingung: die Metazeile trägt Typ und Von/An, der Erfasser den langen Namen.
        // `useInnerText`: nur sichtbarer Text zählt — eine versteckte Metazeile ließe Typ, Von/An und
        // Erfasser am Handy verschwinden.
        await expect(erste).toContainText('Meldung · von Florian 1 · an ELW', {
          useInnerText: true,
        });
        await expect(erste).toContainText('Erfasser: Administrator', { useInnerText: true });
        await expect(erste.locator('td.druckansicht-nicht-schmal')).toHaveCount(3);
        for (const zelle of await erste.locator('td.druckansicht-nicht-schmal').all()) {
          await expect(zelle).toBeHidden();
        }
        return p.evaluate(() => {
          const tabelle = document.querySelector('[data-lfh="etb-druck-tabelle"]')!;
          const inhalt = Array.from(tabelle.querySelectorAll('thead th')).find(
            (th) => th.textContent === 'Inhalt',
          )!;
          const text = Array.from(tabelle.querySelectorAll('tbody tr:first-child p')).find(
            (el) => el.textContent === 'Grundmeldung Deich Nord',
          )!;
          return {
            anteil: inhalt.getBoundingClientRect().width / tabelle.getBoundingClientRect().width,
            textOben: text.getBoundingClientRect().top + window.scrollY,
            textRechts: text.getBoundingClientRect().right,
          };
        });
      },
    );
    erwarteHandyBreite(wer, viewport);
    expect
      .soft(ergebnis.anteil, `${wer}: Inhalt nimmt mindestens die halbe Tabelle`)
      .toBeGreaterThanOrEqual(0.5);
    expect
      .soft(ergebnis.textOben, `${wer}: Text von Nr. 1 im ersten Bildschirm`)
      .toBeLessThan(viewport.innerHeight);
    expect
      .soft(ergebnis.textRechts, `${wer}: Text von Nr. 1 nicht rechts außerhalb`)
      .toBeLessThanOrEqual(viewport.innerWidth);
  }
});

/**
 * LFH-1009: Ein freigegebener Lagebericht steht mit vollem Text als Eintrag Nr. 1 im ETB. Als
 * Zeile, die nie über den Rand bricht, rückte er auf Seite 2, Seite 1 trug nur den Druckkopf.
 * Die überlange Zeile bricht jetzt frei (`etb/druckUmbruch.ts`), kurze Zeilen bleiben ganz.
 * Unter Druckmedium in allen drei Engines, das Blatt nur im Chromium-PDF.
 */
test('ETB-Druck: überlanger Eintrag Nr. 1 beginnt auf Seite 1', async ({ page, browserName }) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB-Druck überlang ${Date.now()}`);

  const satz =
    'Die Lage im Einsatzabschnitt hat sich seit der letzten Meldung verändert, die Kräfte vor ' +
    'Ort melden eine Ausweitung des Schadensgebiets nach Nordosten, der Pegel steigt weiter. ';
  const text = (abschnitt: string, ende = '') =>
    [...Array.from({ length: 3 }, (_, i) => `${abschnitt} Absatz ${i + 1}: ${satz}${satz}`), ende]
      .filter(Boolean)
      .join('\n\n');
  const neu = await mitWiederholung(() =>
    page.request.post(`/api/incidents/${einsatzId}/situation-reports`, {
      data: { vorlage: 'lagebericht', titel: 'Lagebericht überlang' },
    }),
  );
  expect(neu.ok(), await neu.text()).toBe(true);
  const lbId = (await neu.json()).id as number;
  // Die Freigabe verlangt jeden Abschnitt der Vorlage.
  const abschnitte = [
    'auftrag',
    'gefahren_schadenlage',
    'eigene_lage',
    'lageentwicklung',
    'fuehrungsprobleme',
    'antraege_vorschlaege',
    'medienlage',
    'zusammenfassung',
  ];
  const patch = await mitWiederholung(() =>
    page.request.patch(`/api/incidents/${einsatzId}/situation-reports/${lbId}`, {
      data: {
        abschnitte: abschnitte.map((schluessel, i) => ({
          schluessel,
          text: text(schluessel, i === abschnitte.length - 1 ? 'ENDE-LAGEBERICHT' : ''),
        })),
      },
    }),
  );
  expect(patch.ok(), await patch.text()).toBe(true);
  const frei = await mitWiederholung(() =>
    page.request.post(`/api/incidents/${einsatzId}/situation-reports/${lbId}/release`),
  );
  expect(frei.ok(), await frei.text()).toBe(true);
  const kurz = await erfasse(page, einsatzId, {
    typ: 'meldung',
    von: 'Florian 1',
    an: 'ELW',
    inhalt: 'Kurze Meldung nach dem Lagebericht',
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
    timeout: 60_000,
  });
  // Vorbedingung: der Lagebericht ist Nr. 1 und steht vollständig im ETB.
  await expect(zeile(page, 1)).toContainText('auftrag Absatz 1');
  await expect(zeile(page, 1)).toContainText('ENDE-LAGEBERICHT');

  await page.emulateMedia({ media: 'print' });
  const umbruch = async (nr: number) =>
    zeile(page, nr).evaluate((tr) => ({
      zeile: getComputedStyle(tr).breakInside,
      absatz: getComputedStyle(tr.querySelector('p')!).breakInside,
    }));
  expect(await umbruch(1), 'überlange Zeile bricht frei').toEqual({
    zeile: 'auto',
    absatz: 'auto',
  });
  expect(await umbruch(kurz.lfd_nr), 'kurze Zeile bleibt ganz').toEqual({
    zeile: 'avoid',
    absatz: 'avoid',
  });
  await page.emulateMedia({ media: null });

  if (browserName === 'chromium') {
    const auszug = await pdfAuszug(await page.pdf({ format: 'A4' }));
    expect(auszug[0].text, 'Seite 1 trägt den Anfang von Nr. 1').toContain('auftrag Absatz 1');
    const ende = auszug.findIndex((s) => s.text.includes('ENDE-LAGEBERICHT'));
    expect(ende, 'Nr. 1 steht vollständig im PDF').toBeGreaterThanOrEqual(0);
    expect(auszug[auszug.length - 1].text).toContain('Kurze Meldung nach dem Lagebericht');
    test.info().annotations.push({
      type: 'messwert',
      description: `ETB-Druck überlang: PDF ${auszug.length} Seiten, Lagebericht endet auf Seite ${ende + 1}`,
    });
  }
});

/**
 * Übung im Druck (LLH-1725, Spec `druck-dokumente`, „Gemeinsamer Druckkopf“; D8 in
 * `openspec/changes/archive/2026-11-15-wc3kzd54-uebungsmarke-rahmen/design.md`): der Druckkopf trägt „ÜBUNG“ in allen
 * drei Engines; das Randfeld je Seite zeichnet nur Chromium, belegt am erzeugten PDF. Firefox und
 * WebKit tragen stattdessen den Randstreifen (LLH-2634).
 * Mutationsproben: ohne `page: uebung` in `druck.css` rot an Seite 2 (15.11.2026); ohne den
 * Streifen rot in Firefox und WebKit (23.12.2026).
 */
test('ETB-Druck einer Übung: „ÜBUNG“ im Druckkopf und je Seite (Randfeld bzw. Streifen)', async ({
  page,
  browserName,
}) => {
  await anmelden(page, { startseite: false });
  const antwort = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E ETB-Druck Übung ${Date.now()}`, einsatzart: 'uebung' },
  });
  expect(antwort.ok(), await antwort.text()).toBe(true);
  const einsatzId = String(((await antwort.json()) as { id: number }).id);
  // Genug Zeilen für mehr als eine Seite: erst dann sagt „jede Seite“ etwas.
  for (let i = 0; i < 60; i += 1) {
    await erfasse(page, einsatzId, {
      typ: 'meldung',
      von: 'Florian 1',
      an: 'ELW',
      inhalt: `Übungsmeldung ${i}: Lage im Abschnitt unverändert, Kräfte bleiben vor Ort.`,
    });
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
    timeout: 60_000,
  });
  // Am Bildschirm zeigt die ETB-Druckansicht ihren Kopf (`sichtbarkeit="immer"`).
  await expect(page.locator('[data-lfh="druckkopf-uebung"]')).toHaveText('ÜBUNG');

  if (browserName === 'chromium') {
    const auszug = await pdfAuszug(await page.pdf({ format: 'A4' }));
    expect(auszug.length, 'Vorbedingung: mehr als eine Seite').toBeGreaterThan(1);
    for (const [i, seite] of auszug.entries()) {
      // Die Sperrung (`letter-spacing`) legt jeden Buchstaben einzeln ins PDF: „Ü B U N G“.
      expect(seite.text.replace(/\s+/g, ''), `Seite ${i + 1} trägt „ÜBUNG“`).toContain('ÜBUNG');
    }
    test.info().annotations.push({
      type: 'messwert',
      description: `ETB-Druck Übung: PDF ${auszug.length} Seiten, jede mit „ÜBUNG“`,
    });
  }

  // Firefox und WebKit ohne Randfelder (LLH-2634): die Wurzel trägt links den Streifen „ÜBUNG“
  // als Hintergrund, der über jede Seite läuft; Chromium bleibt beim Randfeld. Dass er auf jeder
  // Seite steht, zeigt nur der echte Druck (Handprüfung); hier die Weiche je Engine.
  await page.emulateMedia({ media: 'print' });
  const streifen = await page.locator('[data-lfh="druckwurzel"]').evaluate((wurzel) => {
    const stil = getComputedStyle(wurzel);
    return { bild: stil.backgroundImage, einzug: parseFloat(stil.paddingLeft) };
  });
  if (browserName === 'chromium') {
    expect(streifen.bild, 'Chromium: kein Streifen').toBe('none');
  } else {
    expect(decodeURIComponent(streifen.bild), `${browserName}: Streifen`).toContain('ÜBUNG');
    // 7 mm ≈ 26 px.
    expect(streifen.einzug, `${browserName}: Einzug für den Streifen`).toBeGreaterThan(20);
  }
  await page.emulateMedia({ media: null });
});

/** Ein Gefahrengebiet: der Server schreibt dafür einen Systemeintrag ins ETB. */
async function gefahrengebiet(page: Page, einsatzId: string, i: number) {
  const x = 10 + i / 200;
  const antwort = await mitWiederholung(() =>
    page.request.post(`/api/incidents/${einsatzId}/zones`, {
      data: {
        typ: 'gefahrengebiet',
        geometrie_typ: 'Polygon',
        geometrie: JSON.stringify({
          type: 'Polygon',
          coordinates: [
            [
              [x, 50],
              [x + 0.001, 50],
              [x + 0.001, 50.001],
              [x, 50.001],
              [x, 50],
            ],
          ],
        }),
        label: `Sektor ${i}`,
      },
    }),
  );
  expect(antwort.ok(), await antwort.text()).toBe(true);
}

/**
 * Systemeinträge verdichtet (LLH-1837, Spec `etb-druck`, „Systemeinträge verdichtet“): jeder
 * Systemeintrag bleibt eine Zeile an seiner Nummer, aber Typwort, Inhalt und Erfasser stehen in
 * einer Zelle über vier Spalten, und die Zeile ist niedriger als eine gewöhnliche Meldung. Am Handy
 * bleibt der Layout-Viewport bei 390 px.
 */
test('ETB-Druck: Systemeinträge stehen verdichtet an ihrer Nummer', async ({
  page,
  browser,
  browserName,
}) => {
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E ETB-Druck System ${Date.now()}`);
  for (let i = 0; i < 40; i += 1) {
    await erfasse(page, einsatzId, {
      typ: 'meldung',
      von: 'Florian 1',
      an: 'ELW',
      inhalt: `Meldung ${i}: Lage im Abschnitt unverändert.`,
    });
    await gefahrengebiet(page, einsatzId, 2 * i);
    await gefahrengebiet(page, einsatzId, 2 * i + 1);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled({
    timeout: 60_000,
  });
  const alle = await nummern(page);
  expect(alle, 'lückenlos, auch mit Systemeinträgen').toEqual(
    Array.from({ length: alle.length }, (_, i) => i + 1),
  );

  await page.emulateMedia({ media: 'print' });
  const messung = await page.evaluate(() => {
    const zeilen = Array.from(
      document.querySelectorAll<HTMLElement>('[data-lfh="etb-druck-tabelle"] tbody tr'),
    );
    const system = zeilen.filter((z) => z.dataset.lfh === 'etb-druck-system');
    const voll = zeilen.filter((z) => z.dataset.lfh !== 'etb-druck-system');
    const median = (hs: number[]) => [...hs].sort((a, b) => a - b)[Math.floor(hs.length / 2)];
    return {
      system: system.length,
      zellen: system.map((z) => z.querySelectorAll('td').length),
      texte: system.slice(0, 3).map((z) => z.querySelectorAll('td')[2]?.textContent ?? ''),
      hoeheSystem: median(system.map((z) => z.getBoundingClientRect().height)),
      hoeheVoll: median(voll.map((z) => z.getBoundingClientRect().height)),
    };
  });
  await page.emulateMedia({ media: null });
  expect(messung.system, 'Vorbedingung: Systemeinträge gesät').toBeGreaterThanOrEqual(80);
  expect(new Set(messung.zellen)).toEqual(new Set([3]));
  for (const text of messung.texte) expect(text).toMatch(/^System · .+ · /);
  expect(messung.hoeheSystem, 'verdichtete Zeile ist niedriger').toBeLessThan(messung.hoeheVoll);
  test.info().annotations.push({
    type: 'messwert',
    description: `ETB-Druck System: Zeilenhöhe ${messung.hoeheSystem.toFixed(1)} px statt ${messung.hoeheVoll.toFixed(1)} px`,
  });

  if (browserName === 'chromium') {
    const auszug = await pdfAuszug(await page.pdf({ format: 'A4' }));
    test.info().annotations.push({
      type: 'messwert',
      description: `ETB-Druck System: ${alle.length} Einträge, davon ${messung.system} System, PDF ${auszug.length} Seiten`,
    });
  }

  const { viewport } = await mitHandy(
    browser,
    browserName,
    { benutzername: ADMIN, passwort: PW },
    `/einsaetze/${einsatzId}/etb/druck`,
    async (p) => {
      await expect(p.locator('[data-lfh="etb-druck-system"]').first()).toBeVisible({
        timeout: 60_000,
      });
    },
  );
  erwarteHandyBreite('Admin, Systemeinträge', viewport);
});

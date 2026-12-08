import { expect, test, type Page } from '@playwright/test';
import { beobachteShifts, bericht, ruheShifts } from './cls-kern';
import { anmeldenAlsAdmin, wechsleZuRolle } from './rollen-kern';

/**
 * Der App-Rahmen springt beim Laden nicht, in keiner Stufe der Dichte-Staffel (LLH-1272, aus den
 * Prüflisten LLH-1060 und LLH-1093 Teil II).
 *
 * DIE URSACHE, die dieser Spec abriegelt: der Kopf (`flexWrap`) bricht seine rechte Zellgruppe in
 * eine zweite Zeile um, sobald sie nicht mehr neben Namens- und Suchzelle passt. Im Einsatzrahmen
 * trug das Benutzermenü zuerst den Anzeigenamen und nach dem Laden des Einsatzes die Funktion
 * („Administrator“ → „Einsatzleitung“, 4 px breiter). Lag der Viewport an der Umbruchkante, stand
 * der Kopf im ersten Bild einzeilig und danach zweizeilig: Rail, Panel und Inhalt sprangen 52 px
 * (`komfortabel`) bzw. 72 px (`handschuh`), Seiten-CLS 0,556. Am 15.10.2026 lag die Kante genau bei
 * 1280 px; seit dem Knopf „Eingänge“ (LLH-1143) lag sie bei 1296–1298 px, der Sprung blieb. Seitdem
 * hat das Etikett eine feste Breite (`hasFixedWidth` in `components/BenutzerMenu.tsx`).
 *
 * DIE ZWEITE URSACHE fand die CI an der Kante (Seiten-CLS 0,58–0,60): der Schriftwechsel. Das erste
 * Bild stand in der Ersatzschrift (auf dem Ubuntu-Runner DejaVu Sans, breiter als Archivo), der
 * Kopf zweizeilig; nach dem Laden von Archivo stand er einzeilig. Seitdem wartet das erste Bild auf
 * die Bildschirm-Schnitte, höchstens 300 ms (`theme/schriften.ts`, `main.tsx`). Die beiden Fälle
 * „Schriften …“ unten prüfen den Mechanismus, unabhängig von der Ersatzschrift der Maschine: lokal
 * (Inter) sprang der Kopf auch ohne das Warten nicht.
 *
 * ZWEI MESSUNGEN, weil die Kante mit jedem Kopfinhalt wandert:
 *  - am Arbeitsplatzmaß 1280 × 800 (Akzeptanzkriterium) auf drei Stichprobenseiten;
 *  - an der Kante selbst: der Test sucht je Stufe die größte Breite, bei der der fertig geladene
 *    Kopf zweizeilig steht, und die kleinste einzeilige, und lädt dort neu. Nur dort wird ein
 *    Abruf, der eine Kopfzelle verbreitert, zum Sprung; bei 1280 px allein wäre der Spec seit
 *    LLH-1143 grün gewesen, obwohl der Fehler bestand.
 *
 * ROLLEN (LFH-435, `e2e/AGENTS.md`): ohne Funktion trägt das Etikett den Namen, und die
 * Alarmzentrale im Kopf hängt am Schreibrecht. Die Kante wird deshalb auch als Beobachter gesucht.
 *
 * Gemessen wird die SEITE ab der Navigation: die Summe aller `layout-shift`-Einträge ohne
 * Eingabe-Folge (`cls-kern.ts`), nie kleiner als die CLS nach web.dev.
 */

/**
 * Der „gut"-Schwellwert für CLS am 75. Perzentil (https://web.dev/articles/cls), die Grenze aus
 * dem Akzeptanzkriterium. Als Literal: ein aus dem Produktivcode gelesener Wert prüfte sich selbst.
 */
const CLS_GUT = 0.1;

/**
 * Die Grenze an der Kante — strenger als {@link CLS_GUT}. Der Kopfsprung kostete dort 0,555–0,575,
 * nach dem Fix bleiben 0,0001–0,0002 (der Einsatzname ersetzt das Ladezeichen). Die Zahl ist eine
 * Setzung; wer sie anhebt, hebt eine Zusicherung an, keine Toleranz.
 */
const HAUS_GRENZE = 0.01;

/** Arbeitsplatzmaß der Prüflisten LLH-1060/LLH-1093: ab `xl`, Rail und Panel stehen inline. */
const ARBEITSPLATZ = { width: 1280, height: 800 };

/** Suchbereich der Kante: ab `xl` (1200) steht das Etikett im Kopf, bis Full HD. */
const KANTE_VON = 1200;
const KANTE_BIS = 1920;

/** Die Staffel der Bedien-Leitlinie; der Schlüssel ist die gespeicherte Wahl (`theme/dichte.ts`). */
type Dichte = 'kompakt' | 'komfortabel' | 'handschuh';
const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';

/**
 * Drei Stichprobenseiten aus drei Kategorien der Rail, jede mit `EinsatzSeite`-Kopf. Der Sprung
 * gehörte dem Rahmen, nicht der Seite; drei Seiten belegen das, eine bewiese es nicht.
 */
const SEITEN = ['ueberblick', 'kraefteuebersicht', 'etb'] as const;

const kopf = (page: Page) => page.locator('[data-lfh="rahmen-kopf"]');

async function storeDichte(page: Page, dichte: Dichte) {
  await page.addInitScript(([schluessel, wert]) => window.localStorage.setItem(schluessel, wert), [
    DICHTE_SCHLUESSEL,
    dichte,
  ] as const);
}

async function createEinsatz(page: Page): Promise<string> {
  const r = await page.request.post('/api/incidents', {
    data: { bezeichnung: `E2E Rahmen CLS ${Date.now()}` },
  });
  expect(r.ok(), `Seeding Einsatz: ${r.status()} ${await r.text()}`).toBeTruthy();
  return String(((await r.json()) as { id: number }).id);
}

/**
 * Vorbereitung jedes Tests: als Admin angemeldet, Einsatz gesät, bei Bedarf als Beobachter
 * weiter; Stufe und Shift-Beobachter vor jedem Dokument.
 */
async function prepare(page: Page, dichte: Dichte, rolle: 'admin' | 'beobachter' = 'admin') {
  await anmeldenAlsAdmin(page);
  const einsatzId = await createEinsatz(page);
  if (rolle === 'beobachter') await wechsleZuRolle(page, 'beobachter', einsatzId);
  await storeDichte(page, dichte);
  await beobachteShifts(page);
  return einsatzId;
}

/**
 * Lädt die Seite und misst bis zur Ruhe. Anker des Endzustands: Seitenkopf und Modulpanel
 * stehen, der Einsatzname hat das Ladezeichen im Kopf ersetzt, kein Ladezeichen im Inhalt.
 */
async function measure(page: Page, pfad: string, dichte: Dichte) {
  await page.goto(pfad);
  // Vorbedingung der Zahl: gemessen wird die Stufe, die der Test nennt.
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
  await expect(page.locator('[data-lfh="seitenkopf"]')).toBeVisible();
  await expect(page.locator('[data-lfh="modul-panel"]')).toBeVisible();
  await expect(kopf(page).locator('[data-lfh="kopf-einsatzname"] .ant-spin')).toHaveCount(0);
  await expect(page.locator('[data-lfh="seiten-inhalt"] [aria-busy="true"]')).toHaveCount(0);
  return ruheShifts(page);
}

const kopfHeight = async (page: Page) => (await kopf(page).boundingBox())!.height;

/**
 * Die Umbruchkante des fertig geladenen Kopfs: `twoRows` ist die größte Breite mit mehr als einer
 * Kopfzeile, `oneRow` die kleinste mit einer. Gesucht per Halbierung über `setViewportSize` im
 * selben Dokument; zwischen `xl` und Full HD hängt der Kopf an keiner weiteren Breitenstufe.
 * `boundingBox` liest das Layout nach dem Resize frisch.
 */
async function findWrapEdge(page: Page) {
  await page.setViewportSize({ width: KANTE_BIS, height: ARBEITSPLATZ.height });
  const rowHeight = await kopfHeight(page);
  const isEinzeilig = async (breite: number) => {
    await page.setViewportSize({ width: breite, height: ARBEITSPLATZ.height });
    return (await kopfHeight(page)) <= rowHeight + 1;
  };
  let twoRows = KANTE_VON;
  let oneRow = KANTE_BIS;
  // Vorbedingung: die Kante liegt im Suchbereich; sonst mäße der Test nichts.
  expect(await isEinzeilig(twoRows), `Kopf bei ${KANTE_VON} px zweizeilig`).toBe(false);
  while (oneRow - twoRows > 1) {
    const mitte = Math.floor((twoRows + oneRow) / 2);
    if (await isEinzeilig(mitte)) oneRow = mitte;
    else twoRows = mitte;
  }
  return { twoRows, oneRow, rowHeight };
}

for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
  test(`Rahmen bei ${ARBEITSPLATZ.width}×${ARBEITSPLATZ.height}, ${dichte}: CLS < ${CLS_GUT} auf ${SEITEN.length} Seiten`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(ARBEITSPLATZ);
    const einsatzId = await prepare(page, dichte);

    const werte: string[] = [];
    for (const seite of SEITEN) {
      const m = await measure(page, `/einsaetze/${einsatzId}/${seite}`, dichte);
      werte.push(`${seite}: ${bericht(m)}`);
      expect.soft(m.summe, `${seite}, ${dichte}: ${bericht(m)}`).toBeLessThan(CLS_GUT);
    }
    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

/*
 * `kompakt` steht hier nicht: dort lag die Kante vor dem Fix unter `xl`, und darunter trägt das
 * Benutzermenü kein Etikett, nur die Initialen; es gab dort nichts, was nach dem Laden wuchs. Mit
 * der festen Breite liegt sie knapp über `xl` und damit zu nah am Rand des Suchbereichs.
 */
for (const dichte of ['komfortabel', 'handschuh'] as const) {
  for (const rolle of ['admin', 'beobachter'] as const) {
    test(`Rahmen an der Umbruchkante des Kopfs, ${dichte}, ${rolle}: kein Sprung beim Laden`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const einsatzId = await prepare(page, dichte, rolle);
      const pfad = `/einsaetze/${einsatzId}/ueberblick`;
      await page.setViewportSize(ARBEITSPLATZ);
      await measure(page, pfad, dichte);
      // Der Rollenzweig ist Vorbedingung der Zahl (LFH-435): ohne ihn mäße der Beobachter-Fall
      // den Admin-Zustand.
      await expect(
        page.getByText('nur Einsatzverwaltung und Führungspersonal', { exact: true }),
      ).toHaveCount(rolle === 'beobachter' ? 1 : 0);
      const kante = await findWrapEdge(page);

      const werte: string[] = [`Kante ${kante.twoRows}/${kante.oneRow} px`];
      for (const [breite, zeilen] of [
        [kante.twoRows, 'zweizeilig'],
        [kante.oneRow, 'einzeilig'],
      ] as const) {
        await page.setViewportSize({ width: breite, height: ARBEITSPLATZ.height });
        const m = await measure(page, pfad, dichte);
        // Vorbedingung: nach dem Neuladen steht der Kopf wie bei der Suche, sonst läge die
        // Messung neben der Kante.
        const hoehe = await kopfHeight(page);
        expect(
          hoehe > kante.rowHeight + 1 ? 'zweizeilig' : 'einzeilig',
          `Kopf bei ${breite} px`,
        ).toBe(zeilen);
        werte.push(`${breite} px (${zeilen}): ${bericht(m)}`);
        expect
          .soft(m.summe, `${dichte}, ${rolle} bei ${breite} px (${zeilen}): ${bericht(m)}`)
          .toBeLessThanOrEqual(HAUS_GRENZE);
      }
      test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
    });
  }
}

/**
 * Legt `anzahl` vorgemerkte ETB-Einträge der angemeldeten Person in die Offline-Queue
 * (`lifeline-offline`, Store `ausstehend`), so wie sie nach Arbeit ohne Netz dort liegen. Die DB
 * hat die App beim ersten Laden angelegt; geöffnet wird ohne Version, also ohne Upgrade.
 */
async function seedQueue(page: Page, einsatzId: string, anzahl: number) {
  const ich = (await (await page.request.get('/api/auth/me')).json()) as { id: number };
  await page.evaluate(
    ([benutzerId, einsatz, n]) =>
      new Promise<void>((fertig, fehler) => {
        const anfrage = indexedDB.open('lifeline-offline');
        anfrage.onerror = () => fehler(anfrage.error);
        anfrage.onsuccess = () => {
          const db = anfrage.result;
          const tx = db.transaction('ausstehend', 'readwrite');
          for (let i = 0; i < n; i++) {
            tx.objectStore('ausstehend').add({
              benutzer_id: benutzerId,
              einsatz_id: einsatz,
              eintrag: {
                typ: 'meldung',
                inhalt: `Offline vorgemerkt ${i + 1}`,
                von: 'ELW 1',
                an: 'EL',
                client_id: `cls-wartet-${einsatz}-${i}`,
              },
              erstellt_at: new Date().toISOString(),
            });
          }
          tx.oncomplete = () => {
            db.close();
            fertig();
          };
          tx.onerror = () => fehler(tx.error);
        };
      }),
    [ich.id, Number(einsatzId), anzahl] as const,
  );
}

/**
 * Vorgemerkte Offline-Einträge beim Laden (LLH-1910, Spec `kopfleiste`, „Eine beim Laden
 * feststehende Störung steht im ersten Bild“). Die Queue liegt in IndexedDB und antwortet erst
 * nach dem ersten Bild; vorher erschien „WARTET 2“ (heute „2 NICHT GESENDET“) danach, und der
 * Kopf sprang an der Kante in eine zweite Zeile (52/72 px). Jetzt beginnt der Zähler mit dem zuletzt gelesenen Stand der
 * Person (`offline/queueZaehlerMerker.ts`).
 *
 * Der Abgleich bleibt dabei hängen: die Wiedergabe der Einträge (`POST …/etb`) bekommt keine
 * Antwort. Sonst gingen die Einträge raus, und „NICHT GESENDET“ verschwände zu Recht — ein echter
 * Zustandswechsel, nicht der Startzustand, den dieser Fall misst.
 */
for (const dichte of ['komfortabel', 'handschuh'] as const) {
  test(`Rahmen an der Umbruchkante mit zwei vorgemerkten Einträgen, ${dichte}: kein Sprung beim Laden`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const einsatzId = await prepare(page, dichte);
    const pfad = `/einsaetze/${einsatzId}/ueberblick`;
    await page.route(/\/api\/incidents\/\d+\/etb(\?|$)/, async (route) => {
      // Keine Antwort: die Einträge bleiben vorgemerkt.
      if (route.request().method() === 'POST') return;
      await route.continue();
    });
    await page.setViewportSize(ARBEITSPLATZ);
    await measure(page, pfad, dichte);
    await seedQueue(page, einsatzId, 2);
    // Einmal laden, damit der Zähler den Stand liest und merkt, wie nach jeder Arbeit ohne Netz.
    await measure(page, pfad, dichte);
    const sync = kopf(page).locator('[data-lfh="kopf-sync"]');
    // Vorbedingung: der Zustand, dessen Wort den Kopf verbreitert, steht.
    await expect(sync).toHaveAttribute('data-zustand', 'ausstehend');
    await expect(sync).toContainText('2 NICHT GESENDET');
    const kante = await findWrapEdge(page);

    const werte: string[] = [`Kante ${kante.twoRows}/${kante.oneRow} px`];
    for (const [breite, zeilen] of [
      [kante.twoRows, 'zweizeilig'],
      [kante.oneRow, 'einzeilig'],
    ] as const) {
      await page.setViewportSize({ width: breite, height: ARBEITSPLATZ.height });
      const m = await measure(page, pfad, dichte);
      await expect(sync).toContainText('2 NICHT GESENDET');
      const hoehe = await kopfHeight(page);
      expect(
        hoehe > kante.rowHeight + 1 ? 'zweizeilig' : 'einzeilig',
        `Kopf bei ${breite} px`,
      ).toBe(zeilen);
      werte.push(`${breite} px (${zeilen}): ${bericht(m)}`);
      expect
        .soft(m.summe, `${dichte}, 2 NICHT GESENDET bei ${breite} px (${zeilen}): ${bericht(m)}`)
        .toBeLessThanOrEqual(HAUS_GRENZE);
    }
    test.info().annotations.push({ type: 'messwert', description: werte.join(' | ') });
  });
}

/** Die Schnitte, auf die das erste Bild wartet (`bildschirm` in `theme/schriften.ts`). */
const BILDSCHIRM_SCHNITTE = [
  'LFH Archivo 400',
  'LFH Archivo 500',
  'LFH Archivo 600',
  'LFH Archivo Narrow 600',
  'LFH JetBrains Mono 400',
  'LFH JetBrains Mono 500',
];

/**
 * Notiert beim ersten Knoten in `#root`, welche Schnitte schon geladen sind, und wann. Das ist der
 * Zeitpunkt des ersten Inhalts der App; ein CLS-Wert hinge an der Ersatzschrift der Maschine.
 */
async function noteFontsAtFirstContent(page: Page) {
  await page.addInitScript(() => {
    const notiz = { geladen: [] as string[], zeit: -1 };
    (window as unknown as { __lfhErstesBild: typeof notiz }).__lfhErstesBild = notiz;
    const beobachter = new MutationObserver(() => {
      const wurzel = document.getElementById('root');
      if (!wurzel || wurzel.childNodes.length === 0) return;
      beobachter.disconnect();
      notiz.zeit = Math.round(performance.now());
      notiz.geladen = [...document.fonts]
        .filter((f) => f.status === 'loaded')
        .map((f) => `${f.family.replace(/^["']|["']$/g, '')} ${f.weight}`);
    });
    beobachter.observe(document, { childList: true, subtree: true });
  });
}

const firstContent = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __lfhErstesBild: { geladen: string[]; zeit: number } })
        .__lfhErstesBild,
  );

/**
 * Hält jeden Schriftabruf `ms` zurück und lässt ihn dann durch. Nur Abrufe vom Typ `font`: im
 * Vite-Dev-Server ist der `import` einer woff2 ein Modulabruf (`…woff2?import`), ihn zu verzögern
 * hielte die ganze App an.
 */
async function delayFonts(page: Page, ms: number) {
  await page.route(/\.woff2(\?|$)/, async (route) => {
    if (route.request().resourceType() === 'font') {
      await new Promise((weiter) => setTimeout(weiter, ms));
    }
    await route.continue().catch(() => undefined);
  });
}

test('Schriften kommen verzögert: das erste Bild steht in den Bildschirm-Schnitten', async ({
  page,
}) => {
  const einsatzId = await prepare(page, 'komfortabel');
  await noteFontsAtFirstContent(page);
  // Unter der Frist von 300 ms: ohne das Warten in `main.tsx` stünde sicher die Ersatzschrift.
  await delayFonts(page, 150);
  await page.goto(`/einsaetze/${einsatzId}/ueberblick`);
  await expect(page.locator('[data-lfh="seitenkopf"]')).toBeVisible();
  const notiz = await firstContent(page);
  expect(notiz.zeit, 'erster Inhalt notiert').toBeGreaterThanOrEqual(0);
  expect(notiz.geladen, `beim ersten Inhalt nach ${notiz.zeit} ms`).toEqual(
    expect.arrayContaining(BILDSCHIRM_SCHNITTE),
  );
});

test('Schriften kommen nicht: die App rendert trotzdem, in der Ersatzschrift', async ({ page }) => {
  test.setTimeout(60_000);
  const einsatzId = await prepare(page, 'komfortabel');
  await noteFontsAtFirstContent(page);
  // Weit über der Frist: wartete die App auf die Schriften, stünde der Seitenkopf erst danach.
  await delayFonts(page, 15_000);
  // Nur bis `commit`: das `load`-Ereignis wartet auf die offenen Schriftabrufe.
  await page.goto(`/einsaetze/${einsatzId}/ueberblick`, { waitUntil: 'commit' });
  await expect(page.locator('[data-lfh="seitenkopf"]')).toBeVisible({ timeout: 10_000 });
  const notiz = await firstContent(page);
  expect(notiz.zeit, 'erster Inhalt notiert').toBeGreaterThanOrEqual(0);
  expect(notiz.geladen, 'beim ersten Inhalt').not.toContain('LFH Archivo 400');
});

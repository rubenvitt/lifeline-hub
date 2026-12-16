import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import {
  FS_RUF,
  api,
  einsatzAnlegen,
  element,
  flaeche,
  flaecheInsBild,
  lage,
  mitte,
  oeffneSkizze,
  paneel,
  seedeGrund,
  stiche,
  tippe,
  ziehe,
} from './fernmeldeskizze-kern';
import { svgTextKontrast } from './kontrast-kern';
import { ADMIN, ADMIN_PW, anmeldenAls, wechsleZuRolle } from './rollen-kern';

/**
 * Taktische Fernmeldeskizze (LFH-893): die Nachweise, die NUR im Browser gehen. jsdom rechnet kein
 * Layout, keine SVG-Laufweite, kein Ziehen über echte Zeigerereignisse und keinen zweiten Client.
 * Ersetzt die Skizzen-Tests von `funkplan.spec.ts` (LFH-625: Klappen, Baum, Kante, Schleuse).
 *
 * - MESSUNG (Aufgabe 1.1, geht hier auf): Fläche, Maßstab und Laufweiten bei 1366 (Panel offen),
 *   1024, 768 und 390 px mit 8 × 3; kein Text ragt aus seinem Platz, die Seite läuft nicht über.
 *   Die Werte stehen in design.md D4 (Nachtrag 1.1) und als Annotation am Test.
 * - SAMMELSCHIENE: eine Linie je Sprechgruppe, vier Stellen per Stichleitung daran.
 * - ZIEHEN mit zweitem Kontext: Einheit auf die Schiene, Tabelle und Detailseite folgen ohne
 *   Neuladen; Strg+Z nimmt die Zuordnung zurück, auch dort.
 * - TASTATUR: Zuordnen und Verbinden samt Art nur über „Verbinden mit …“, ohne ein einziges
 *   Zeigerereignis (LLH-2310).
 * - LEITSTELLE: anlegen, in den rückwärtigen Bereich ziehen, über „TMO SL AS“ an die
 *   Führungsstelle binden; sie steht im Kommunikationsplan, kein Abschnitt, keine Einheit kommt
 *   hinzu.
 * - GEPLANT: Strichmuster UND Wort, an Verbindung und Stichleitung, am Schirm und im Druck.
 * - LÜCKEN: Zahl im Bild = Zahl im Paneel; ein Klick auf die Lücke wählt das Element.
 * - WURZEL: ohne Führungsstelle keine erfundene Einsatzleitung.
 * - LAGE: bleibt über Neuladen; „Neu anordnen“ stellt das Auto-Layout her, Zuordnungen bleiben.
 * - GLEICHZEITIG: zwei Kontexte verschieben dasselbe Element — Meldung statt stillem
 *   Überschreiben (409).
 * - RUHIGE FLÄCHE (ersetzt die Schleuse, LFH-867): unter dem Zeiger springt nichts.
 * - RECHTE: Beobachter liest (Hervorheben und Zoom gehen); Schreibrecht im Fernmeldewesen ohne Einheiten;
 *   390 px nur lesen.
 * - PRÜFLISTE 1, 2 und 5: Trefffläche der großen Skizze (mit externen Stellen und Komponenten)
 *   je Stufe bei 1366, 1024 (komfortabel, Handschuh) und 390 px; unter dem Mindestmaßstab ist
 *   die Fläche Übersicht, das Tippen zoomt (LFH-1038). Kontrast zurückgenommener Texte (Boden
 *   4,5 : 1).
 *
 * Druck (Format, Umbruch, Graustufen): `fernmeldeskizze-druck.spec.ts`.
 *
 * Mutationsproben (Prüfliste): `rufnamenHoehe` in `fernmeldewesen/fernmeldeskizzeLayout.ts` auf eine
 * feste Zeile → die Messung wird rot (Text unter dem Platz); `status` in `Leitungsbild`
 * (`fernmeldewesen/skizzenZeichen.tsx`) fest auf „bestehend“ → der Geplant-Test wird rot; `istSchmal` in der Rechteweiche weg → der 390-px-Test wird rot.
 */

const FUEKW = { width: 1366, height: 768 };
const HANDSCHIRM = { width: 390, height: 844 };
const SUBPIXEL = 0.5;
/**
 * Prüfliste Kriterium 5: zurückgenommen ist nicht gesperrt, der Text hält das Ziel der Textstufen,
 * Tag (hell) ≥ 7 : 1, Nacht (dunkel) ≥ 5 : 1 (`frontend/AGENTS.md`, „Textboden für jede
 * Textstufe“; Deckkraft in `skizze/SkizzenElemente.tsx`, gerechnet in `zurueckKontrast.test.ts`).
 */
const ZURUECK_ZIEL = { light: 7, dark: 5 } as const;

// ── Messung 1.1 ────────────────────────────────────────────────────────────────────────────

const LANG_SG = 'BN_BOS_LANGNAME_40';
const LANG_RUF = 'Florian Musterstadt-Nord 12/34';
const LANG_NAME = 'Fachgruppe Wasserschaden/Pumpen Ortsverband Musterstadt-Nordwest';

/**
 * Spec „Viele Abschnitte am Fükw“: acht oberste Abschnitte mit je drei Einheiten an je zwei
 * Gruppen; dazu zwei externe Stellen (ILS an der TMO-Gruppe, Polizei ohne) und zwei Komponenten
 * (Repeater an der DMO-Gruppe, Antenne ohne), damit die Messung jede Art von Stelle trifft
 * (Prüfliste O6, LFH-1038).
 */
async function seedeGross(page: Page, einsatzId: string) {
  const a = api(page, einsatzId);
  const tmo = (await a.post('talk-groups', { bezeichnung: LANG_SG, betriebsart: 'TMO' })).id;
  const dmo = (await a.post('talk-groups', { bezeichnung: '314_F*', betriebsart: 'DMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [tmo] });
  for (let i = 1; i <= 8; i++) {
    const ab = (
      await a.post('sectors', {
        name: `Einsatzabschnitt ${i} Nordwest`,
        kurzbezeichnung: `EA ${i}`,
        sprechgruppe_ids: [tmo, dmo],
      })
    ).id;
    for (let j = 1; j <= 3; j++) {
      await a.post('units', {
        name: i === 2 && j === 1 ? LANG_NAME : `Einheit ${i}.${j}`,
        funkrufname: i === 1 && j === 1 ? LANG_RUF : `Florian ${i}/${j}`,
        abschnitt_id: ab,
        sprechgruppe_ids: [tmo, dmo],
      });
    }
  }
  const stelle = async (stellenart: string, bezeichnung: string) => {
    const plan = await a.post<{ id: number; bezeichnung: string }[]>('staff/comms-plan/positions', {
      stellenart,
      bezeichnung,
    });
    return plan.find((x) => x.bezeichnung === bezeichnung)!.id;
  };
  const ils = await stelle('leitstelle', 'ILS Musterhausen');
  await stelle('behoerde', 'Polizei');
  await a.put(`staff/comms-plan/positions/${ils}/talk-groups/${tmo}`, {
    status: 'bestehend',
  });
  const repeater = (
    await a.post('staff/comms-sketch/components', {
      art: 'repeater',
      bezeichnung: 'Repeater Nord',
    })
  ).id;
  await a.put(`staff/comms-sketch/components/${repeater}/talk-groups/${dmo}`);
  await a.post('staff/comms-sketch/components', { art: 'antenne', bezeichnung: null });
  return { tmo, dmo };
}

const MESSGROESSEN = [
  { name: 'Fükw', width: 1366, height: 768 },
  { name: 'Tablet quer', width: 1024, height: 768 },
  { name: 'Tablet hoch', width: 768, height: 1024 },
  { name: 'Handschirm', width: 390, height: 844 },
] as const;

test('Messung 1.1: 8 × 3 eingepasst bei 1366/1024/768/390 px, kein Text ragt aus seinem Platz', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Messung ${Date.now()}`);
  await seedeGross(page, einsatzId);
  for (const g of MESSGROESSEN) {
    await page.setViewportSize({ width: g.width, height: g.height });
    await oeffneSkizze(
      page,
      einsatzId,
      flaeche(page).getByRole('button', { name: /^Einheit Einheit 8\.3/ }),
    );
    if (g.width === FUEKW.width) {
      await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();
    }
    const m = await page.evaluate(
      async ({ sg, ruf }) => {
        await document.fonts.ready;
        const f = document.querySelector('[data-lfh="skizze-flaeche"]')!.getBoundingClientRect();
        const svg = document.querySelector('[data-lfh="skizze-flaeche"] svg') as SVGSVGElement;
        const vb = svg.viewBox.baseVal;
        const texte = Array.from(svg.querySelectorAll('text')) as SVGTextElement[];
        const lauf = (t: string) => {
          const el = texte.find((x) => x.textContent === t);
          return el ? Math.round(el.getComputedTextLength() * 10) / 10 : -1;
        };
        const einheiten = Array.from(
          document.querySelectorAll('[data-lfh="skizze-element"][data-key^="eh-"]'),
        ).map((e) => e.getBoundingClientRect());
        // Jeder Text einer Stelle liegt in ihrem Platz (erstes `rect`), waagerecht wie senkrecht.
        const ueber: string[] = [];
        for (const el of Array.from(
          document.querySelectorAll('[data-lfh="skizze-element"]'),
        ) as SVGGElement[]) {
          const key = el.dataset.key ?? '';
          if (!/^(fs|ab-|eh-|ks-|ko-)/.test(key)) continue;
          const platz = (el.querySelector(':scope > rect') as SVGRectElement).getBBox();
          for (const t of Array.from(
            el.querySelectorAll('[data-teil="stelle"] text'),
          ) as SVGTextElement[]) {
            // Lücken- und Meldungszeilen stehen bewusst unter bzw. neben dem Platz (D4).
            if (t.closest('[data-teil="luecke"]')) continue;
            // In den Raum des Platzes: Texte in Zeichen (Piktogramme) stehen unter einer
            // eigenen Transformation, ihr `getBBox` allein gilt im Raum des Zeichens.
            const roh = t.getBBox();
            const m = el.getCTM()!.inverse().multiply(t.getCTM()!);
            const ecken = [
              [roh.x, roh.y],
              [roh.x + roh.width, roh.y],
              [roh.x, roh.y + roh.height],
              [roh.x + roh.width, roh.y + roh.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
            const xs = ecken.map((q) => q.x);
            const ys = ecken.map((q) => q.y);
            const b = {
              x: Math.min(...xs),
              y: Math.min(...ys),
              width: Math.max(...xs) - Math.min(...xs),
              height: Math.max(...ys) - Math.min(...ys),
            };
            if (
              b.x < platz.x - 0.5 ||
              b.x + b.width > platz.x + platz.width + 0.5 ||
              b.y < platz.y - 0.5 ||
              b.y + b.height > platz.y + platz.height + 0.5
            ) {
              ueber.push(
                `${key} „${t.textContent}“ ${Math.round(b.width)}×${Math.round(b.height)} in ${Math.round(platz.width)}×${Math.round(platz.height)}`,
              );
            }
          }
        }
        return {
          ueber,
          flaeche: `${Math.round(f.width)}×${Math.round(f.height)}`,
          viewBox: `${Math.round(vb.width)}×${Math.round(vb.height)}`,
          skala: Math.round(Math.min(f.width / vb.width, f.height / vb.height) * 1000) / 1000,
          sg: lauf(`TMO ${sg}`),
          ruf:
            Math.round(
              texte
                .filter((x) => x.textContent?.replace(/\s+/g, '') === ruf.replace(/\s+/g, ''))
                .reduce((s, x) => Math.max(s, x.getBBox().width), 0) * 10,
            ) / 10,
          einheitMin: `${Math.round(Math.min(...einheiten.map((r) => r.width)))}×${Math.round(Math.min(...einheiten.map((r) => r.height)))}`,
          seite: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      },
      { sg: LANG_SG, ruf: LANG_RUF },
    );
    test.info().annotations.push({
      type: 'messwert',
      description: `${g.name} ${g.width}: Fläche ${m.flaeche} px, viewBox ${m.viewBox}, Maßstab ${m.skala}, „TMO ${LANG_SG}“ ${m.sg} Einheiten, Rufname (30 Zeichen, umgebrochen) ${m.ruf} Einheiten breit, kleinste Einheit ${m.einheitMin} px`,
    });
    expect(m.seite, `${g.width}px: Seite ohne waagerechten Überhang`).toBeLessThanOrEqual(SUBPIXEL);
    expect(m.ueber, `${g.width}px: Text ragt aus seinem Platz`).toEqual([]);
    expect(m.ruf, 'der lange Rufname steht ganz im Bild').toBeGreaterThan(0);
  }
});

// ── Sammelschiene ──────────────────────────────────────────────────────────────────────────

test('Sammelschiene: eine Linie je Sprechgruppe, vier Stellen hängen per Stichleitung daran', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Schiene ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId, { zug: false });
  const schiene = element(page, `sg-${n.bnBos}`);
  await oeffneSkizze(page, einsatzId, schiene);

  await expect(schiene).toHaveAttribute('aria-label', 'Sammelschiene TMO BN_BOS, 4 Teilnehmer');
  await expect(schiene.locator('line[data-teil="schiene"]'), 'genau eine Linie').toHaveCount(1);
  const anSchiene = (await stiche(page)).filter((k) => k.startsWith(`sg-${n.bnBos}~`));
  expect(anSchiene).toEqual(
    [`sg-${n.bnBos}~fs`, ...n.ea.map((id) => `sg-${n.bnBos}~ab-${id}`)].sort(),
  );
  // Jede Stichleitung endet auf der Linie der Schiene, keine Kante je Eltern-Kind-Paar.
  const linieY = Number(await schiene.locator('line[data-teil="schiene"]').getAttribute('y1'));
  for (const key of anSchiene) {
    const ys = await element(page, key)
      .locator('[data-teil="stich-linie"] polyline')
      .evaluateAll((striche) =>
        striche.flatMap((s) =>
          s
            .getAttribute('points')!
            .trim()
            .split(/\s+/)
            .map((p) => Number(p.split(',')[1])),
        ),
      );
    expect(ys, `${key} endet auf der Schiene`).toContain(linieY);
  }
  await expect(page.locator('[data-lfh="skizze-kante"]')).toHaveCount(0);

  // Wer hört mit? Die Schiene gewählt: ihre vier Stellen voll, die Schiene „314_F*“ tritt zurück.
  await schiene.click();
  await expect(schiene).toHaveAttribute('aria-pressed', 'true');
  for (const key of ['fs', ...n.ea.map((id) => `ab-${id}`)]) {
    await expect(element(page, key), `${key} bleibt voll`).not.toHaveAttribute('data-zurueck');
  }
  await expect(element(page, `sg-${n.f314}`)).toHaveAttribute('data-zurueck', 'true');
});

// ── Zuordnen durch Ziehen, zweiter Kontext ─────────────────────────────────────────────────

test('Ziehen: Einheit auf die Schiene, Tabelle und Detailseite im zweiten Kontext folgen ohne Neuladen; Strg+Z nimmt zurück', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Ziehen ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);

  const zweiter = await browser.newContext({ viewport: FUEKW });
  try {
    const tabelle = await zweiter.newPage();
    await anmeldenAls(tabelle, ADMIN, ADMIN_PW);
    const strom = tabelle.waitForResponse(
      (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
    );
    await tabelle.goto(`/einsaetze/${einsatzId}/fernmeldewesen/funkplan`);
    await strom;
    // Seit LLH-2602 steht der Zug je Sprechgruppe in deren Block: „BN_BOS“ trägt ihn, „314_F*“
    // (noch) nicht.
    const plan = tabelle.getByRole('table', { name: 'Funkplan' });
    const zeile = (sg: number) =>
      plan.locator(`tbody[data-block="sg-${sg}"] tr[data-stelle="eh-${n.zug}"]`);
    await expect(zeile(n.bnBos)).toBeVisible();
    await expect(zeile(n.f314)).toHaveCount(0);

    const detail = await zweiter.newPage();
    const strom2 = detail.waitForResponse(
      (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
    );
    await detail.goto(`/einsaetze/${einsatzId}/einheiten/${n.zug}?reiter=angaben`);
    await strom2;
    // Seit LLH-1036 stehen die Sprechgruppen an ihrer Zeile im Paneel „Funk“ (LLH-1134: Telefon
    // getrennt), je Betriebsart wie im Abschnittsdetail („TMO BN_BOS · DMO …“).
    const funk = detail.getByRole('region', { name: 'Funk', exact: true });
    await expect(funk).toContainText('TMO BN_BOS');
    await expect(funk).not.toContainText('314_F*');

    const zug = element(page, `eh-${n.zug}`);
    await oeffneSkizze(page, einsatzId, zug);
    await flaecheInsBild(page);
    const linie = element(page, `sg-${n.f314}`).locator('line[data-teil="schiene"]');
    const k = (await linie.boundingBox())!;
    const zuordnung = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/units/${n.zug}/talk-groups/${n.f314}`) && r.request().method() === 'PUT',
    );
    await ziehe(page, await mitte(zug.locator(':scope > rect').first()), {
      x: k.x + k.width * 0.2,
      y: k.y + k.height / 2,
    });
    expect((await zuordnung).ok(), 'Zuordnung gespeichert').toBe(true);
    await expect(element(page, `sg-${n.f314}~eh-${n.zug}`)).toHaveCount(1);

    // Der zweite Kontext folgt ohne Neuladen.
    await expect(zeile(n.f314)).toBeVisible();
    await expect(funk).toContainText('DMO 314_F*');

    // Strg+Z am Element: die Zuordnung ist wieder weg, überall.
    await page.mouse.move(0, 0);
    await zug.focus();
    const loesen = page.waitForResponse(
      (r) =>
        r.url().endsWith(`/units/${n.zug}/talk-groups/${n.f314}`) &&
        r.request().method() === 'DELETE',
    );
    await page.keyboard.press('Control+z');
    expect((await loesen).ok(), 'Rückgängig gespeichert').toBe(true);
    await expect(element(page, `sg-${n.f314}~eh-${n.zug}`)).toHaveCount(0);
    await expect(zeile(n.f314)).toHaveCount(0);
    await expect(funk).not.toContainText('314_F*');
    await expect(zeile(n.bnBos)).toBeVisible();
  } finally {
    await zweiter.close();
  }
});

// ── Zuordnen mit der Tastatur ──────────────────────────────────────────────────────────────

test('Tastatur: „1. Zug“ per Tab wählen, „Verbinden mit …“ (V), „314“ suchen, Enter; dann mit „EA 1“ verbinden, Art „Melder“ tippen, Enter — alles ohne Zeiger', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Tastatur ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  // Jedes echte Zeigerereignis nach dem Laden zählt: der Weg muss ohne gehen.
  await page.addInitScript(() => {
    const w = window as unknown as { zeiger: number };
    w.zeiger = 0;
    for (const typ of ['pointerdown', 'mousedown', 'click', 'touchstart']) {
      window.addEventListener(
        typ,
        (e) => {
          // Ein per Taste ausgelöster `click` trägt `detail` 0; ein echter Klick nicht.
          if (e.isTrusted && (typ !== 'click' || (e as MouseEvent).detail !== 0)) w.zeiger += 1;
        },
        true,
      );
    }
  });
  const zug = element(page, `eh-${n.zug}`);
  await oeffneSkizze(page, einsatzId, zug, { zeiger: false });

  // Der Fokus kommt wie mit Tab auf die Fläche (rovingender Einstieg), dann Tab bis zum Zug.
  await flaeche(page).locator('[data-lfh="skizze-element"][tabindex="0"]').focus();
  for (let i = 0; i < 20; i++) {
    if (await zug.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(zug).toBeFocused();
  await page.keyboard.press('v');
  const dialog = page.locator('[data-lfh="skizze-verbinden-dialog"]');
  const suche = dialog.getByRole('combobox', { name: 'Sprechgruppe oder Stelle suchen' });
  await expect(suche).toBeFocused();
  await page.keyboard.type('314');
  await expect(dialog.getByRole('option').first()).toContainText('DMO 314_F*');
  const zuordnung = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/units/${n.zug}/talk-groups/${n.f314}`) && r.request().method() === 'PUT',
  );
  await page.keyboard.press('Enter');
  expect((await zuordnung).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(element(page, `sg-${n.f314}~eh-${n.zug}`)).toHaveCount(1);
  const einheiten = await api(page, einsatzId).get<
    { id: number; sprechgruppen: { id: number }[] }[]
  >('units');
  expect(einheiten.find((e) => e.id === n.zug)!.sprechgruppen.map((s) => s.id)).toContain(n.f314);

  // Punkt-zu-Punkt samt Art (LLH-2310): der Fokus steht wieder am Zug, auch die Art wird getippt.
  await expect(zug).toBeFocused();
  await page.keyboard.press('v');
  await expect(suche).toBeFocused();
  await page.keyboard.type('Einsatzabschnitt Nord');
  await expect(dialog.getByRole('option').first()).toContainText('Einsatzabschnitt Nord');
  await page.keyboard.press('Enter');
  const art = dialog.getByRole('combobox', { name: 'Art der Verbindung' });
  await expect(art).toBeFocused();
  await page.keyboard.type('mel');
  await expect(dialog.getByRole('option')).toHaveText(['Melder']);
  const verbindung = page.waitForResponse(
    (r) => r.url().endsWith('/staff/comms-sketch/connections') && r.request().method() === 'POST',
  );
  await page.keyboard.press('Enter');
  const antwort = await verbindung;
  expect(antwort.ok()).toBe(true);
  const neu = (await antwort.json()) as { id: number; art: string };
  expect(neu.art).toBe('melder');
  await expect(dialog).toHaveCount(0);
  await expect(element(page, `vb-${neu.id}`)).toHaveCount(1);
  expect(
    await page.evaluate(() => (window as unknown as { zeiger: number }).zeiger),
    'kein Zeigerereignis',
  ).toBe(0);
});

// ── Leitstelle im rückwärtigen Bereich ─────────────────────────────────────────────────────

test('Leitstelle: anlegen, in den rückwärtigen Bereich ziehen, über „TMO SL AS“ an die Führungsstelle binden — im Kommunikationsplan, kein Abschnitt, keine Einheit', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Leitstelle ${Date.now()}`);
  const a = api(page, einsatzId);
  const slAs = (await a.post('talk-groups', { bezeichnung: 'SL AS', betriebsart: 'TMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [slAs] });
  const zaehle = async () => ({
    abschnitte: (await a.get<unknown[]>('sectors')).length,
    einheiten: (await a.get<unknown[]>('units')).length,
  });
  const vorher = await zaehle();
  await oeffneSkizze(page, einsatzId, element(page, 'fs'));

  // Palette auf (am Fükw zu), Externe Stelle anlegen.
  const knopf = page.locator('[data-lfh="skizze-palette-knopf"]');
  if ((await knopf.getAttribute('aria-expanded')) !== 'true') await knopf.click();
  await page.locator('[data-lfh="skizze-anlegen-extern"]').click();
  const anlegen = page.getByRole('dialog', { name: 'Externe Stelle anlegen' });
  await anlegen.getByLabel('Bezeichnung').fill('ILS Musterhausen');
  await anlegen.getByRole('button', { name: 'Anlegen' }).click();
  const leitstelle = flaeche(page).getByRole('button', {
    name: /^Externe Stelle ILS Musterhausen/,
  });
  await expect(leitstelle).toBeVisible();
  const ksKey = (await leitstelle.getAttribute('data-key'))!;
  expect(ksKey).toMatch(/^ks-\d+$/);

  // Rückwärtigen Bereich anlegen (Vorgabe der Bezeichnung) und die Leitstelle hineinziehen.
  await page.locator('[data-lfh="skizze-anlegen-bereich"]').click();
  const bereichDialog = page.getByRole('dialog', { name: 'Bereich anlegen' });
  await expect(bereichDialog.getByLabel('Bezeichnung')).toHaveValue('Rückwärtiger Bereich');
  await bereichDialog.getByRole('button', { name: 'Anlegen' }).click();
  const bereich = flaeche(page).getByRole('button', { name: 'Bereich Rückwärtiger Bereich' });
  await expect(bereich).toBeVisible();
  await flaecheInsBild(page);
  const b = (await bereich.locator('[data-teil="grenze"]').boundingBox())!;
  const verschoben = page.waitForResponse(
    (r) => r.url().includes(`/layout/${ksKey}`) && r.request().method() === 'PUT',
  );
  const platz = leitstelle.locator(':scope > rect').first();
  const p = (await platz.boundingBox())!;
  // Abgelegt wird am Zeiger: er muss im Bereich so liegen, dass der Platz hineinpasst, und weit
  // genug von jeder Schiene, sonst ordnet der Zug zu, statt zu verschieben (D6).
  const schienenY = await page
    .locator('[data-lfh="skizze-flaeche"] line[data-teil="schiene"]')
    .evaluateAll((ls) => ls.map((l) => l.getBoundingClientRect().y));
  const zielX = b.x + b.width / 2;
  let zielY = b.y + b.height / 2;
  let bester = -1;
  for (let y = b.y + p.height / 2 + 4; y <= b.y + b.height - p.height / 2 - 4; y += 2) {
    const abstand = Math.min(...schienenY.map((sy) => Math.abs(sy - y)), Infinity);
    if (abstand > bester) [bester, zielY] = [abstand, y];
  }
  expect(bester, 'Vorbedingung: im Bereich gibt es Platz abseits der Schienen').toBeGreaterThan(24);
  await ziehe(page, await mitte(platz), { x: zielX, y: zielY });
  expect((await verschoben).ok(), 'Lage gespeichert').toBe(true);
  await expect(async () => {
    const r = (await platz.boundingBox())!;
    const g = (await bereich.locator('[data-teil="grenze"]').boundingBox())!;
    expect(r.x).toBeGreaterThanOrEqual(g.x - SUBPIXEL);
    expect(r.y).toBeGreaterThanOrEqual(g.y - SUBPIXEL);
    expect(r.x + r.width).toBeLessThanOrEqual(g.x + g.width + SUBPIXEL);
    expect(r.y + r.height).toBeLessThanOrEqual(g.y + g.height + SUBPIXEL);
  }, 'die Leitstelle steht innerhalb der Grenze des Bereichs').toPass();

  // An „TMO SL AS“ binden: dort hängt schon die Führungsstelle.
  await page.mouse.move(0, 0);
  await leitstelle.focus();
  await page.keyboard.press('v');
  await page.keyboard.type('SL AS');
  await page.keyboard.press('Enter');
  await expect(element(page, `sg-${slAs}~${ksKey}`)).toHaveCount(1);
  await expect(element(page, `sg-${slAs}~fs`)).toHaveCount(1);
  await expect(element(page, `sg-${slAs}`)).toHaveAttribute(
    'aria-label',
    'Sammelschiene TMO SL AS, 2 Teilnehmer',
  );
  // Mit einem Kanal ist die Lücke „Leitstelle“ zu.
  await expect(
    page.getByRole('region', { name: 'Lücken' }).getByText('Leitstelle: keine Verbindung erfasst'),
  ).toHaveCount(0);

  expect(await zaehle(), 'kein Abschnitt, keine Einheit hinzugekommen').toEqual(vorher);
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen`);
  const extern = page.locator('[data-lfh="organigramm"] [data-lfh="org-extern"]');
  const stelle = extern.locator('[data-lfh="org-stelle"]').filter({ hasText: 'ILS Musterhausen' });
  await expect(stelle).toHaveCount(1);
  await expect(stelle).toContainText('SL AS');
});

// ── Geplant: Strichmuster und Wort ─────────────────────────────────────────────────────────

test('Geplant: Verbindung und Stichleitung gestrichelt mit dem Wort „geplant“, bestehend durchgezogen — am Schirm und im Druck', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze geplant ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId, { zug: false });
  const a = api(page, einsatzId);
  const slAs = (await a.post('talk-groups', { bezeichnung: 'SL AS', betriebsart: 'TMO' })).id;
  const stelle = async (stellenart: string, bezeichnung: string) => {
    const plan = await a.post<{ id: number; bezeichnung: string }[]>('staff/comms-plan/positions', {
      stellenart,
      bezeichnung,
    });
    return plan.find((s) => s.bezeichnung === bezeichnung)!.id;
  };
  const ils = await stelle('leitstelle', 'ILS Musterhausen');
  const polizei = await stelle('behoerde', 'Polizei');
  await a.put(`staff/comms-plan/positions/${polizei}/talk-groups/${slAs}`, {
    status: 'geplant',
  });
  await a.put(`staff/comms-plan/positions/${ils}/talk-groups/${slAs}`, {
    status: 'bestehend',
  });
  const geplant = (
    await a.post('staff/comms-sketch/connections', {
      von: { art: 'fuehrungsstelle', id: null },
      nach: { art: 'stelle', id: ils },
      art: 'daten',
      medium: 'leitung',
      status: 'geplant',
    })
  ).id;
  const bestehend = (
    await a.post('staff/comms-sketch/connections', {
      von: { art: 'abschnitt', id: n.ea[0] },
      nach: { art: 'stelle', id: polizei },
      art: 'telefon',
      medium: 'leitung',
      status: 'bestehend',
    })
  ).id;

  const pruefe = async (wo: string, sel: (key: string) => Locator) => {
    // Gestrichelt heißt: die Linie besteht aus einzelnen Strichen (`commsLink` des Pakets).
    const striche = (teil: Locator) => teil.locator('polyline').count();
    const vg = sel(`vb-${geplant}`);
    expect(
      await striche(vg.locator('[data-teil="linie"]')),
      `${wo}: geplant gestrichelt`,
    ).toBeGreaterThan(1);
    await expect(vg.locator('[data-teil="geplant"]'), `${wo}: Wort „geplant“`).toHaveText(
      'geplant',
    );
    const vb = sel(`vb-${bestehend}`);
    expect(await striche(vb.locator('[data-teil="linie"]')), `${wo}: bestehend durchgezogen`).toBe(
      1,
    );
    await expect(vb.locator('[data-teil="geplant"]')).toHaveCount(0);
    const stich = sel(`sg-${slAs}~ks-${polizei}`);
    expect(
      await striche(stich.locator('[data-teil="stich-linie"]')),
      `${wo}: Stich gestrichelt`,
    ).toBeGreaterThan(1);
    await expect(stich.locator('[data-teil="geplant"]')).toHaveText('geplant');
    const fest = sel(`sg-${slAs}~ks-${ils}`);
    expect(
      await striche(fest.locator('[data-teil="stich-linie"]')),
      `${wo}: Stich durchgezogen`,
    ).toBe(1);
  };

  await oeffneSkizze(page, einsatzId, element(page, `vb-${geplant}`));
  await expect(element(page, `sg-${slAs}~ks-${polizei}`)).toHaveAttribute(
    'aria-label',
    'Stichleitung Polizei an TMO SL AS, geplant',
  );
  await pruefe('Schirm', (key) => element(page, key));

  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await page.getByRole('button', { name: /Drucken/ }).click();
  await page.emulateMedia({ media: 'print' });
  // Im Druck sind die Elemente schlichte Gruppen ohne Bedienung (kein `data-lfh`).
  await expect(page.locator('[data-lfh="skizze-element"]')).toHaveCount(0);
  await pruefe('Druck', (key) => page.locator(`[data-lfh="skizze-flaeche"] g[data-key="${key}"]`));
  await page.emulateMedia({ media: null });
});

// ── Lücken: Bild zählt wie das Paneel ──────────────────────────────────────────────────────

/** Zeilen des Lücken-Paneels, die die Skizze am Element zeigt (Erreichbarkeit zeigt sie nie). */
const SKIZZEN_LUECKEN = [
  'Abschnitte ohne Sprechgruppe',
  'Einheiten ohne Sprechgruppe',
  // Seit LLH-2603 am Kasten der Einheit.
  'Einheiten ohne Funkrufname',
  'Einheiten ohne Telefon',
  'Verbindungen ohne gemeinsame Sprechgruppe',
  'Einsatzlokale Sprechgruppen ohne Zuordnung',
  'Sprechgruppen mit nur einem Teilnehmer',
];

async function seedeLuecken(page: Page, einsatzId: string) {
  const a = api(page, einsatzId);
  const bnBos = (await a.post('talk-groups', { bezeichnung: 'BN_BOS', betriebsart: 'TMO' })).id;
  const d505 = (await a.post('talk-groups', { bezeichnung: '505', betriebsart: 'DMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [bnBos] });
  const ea = (
    await a.post('sectors', {
      name: 'Einsatzabschnitt Nord',
      kurzbezeichnung: 'EA 1',
      sprechgruppe_ids: [bnBos],
    })
  ).id;
  const einheit = async (name: string, funkrufname: string | null, sprechgruppe_ids: number[]) =>
    (await a.post('units', { name, funkrufname, abschnitt_id: ea, sprechgruppe_ids })).id;
  const mit = await einheit('1. Zug', 'Florian 1/1', [bnBos]);
  const ohne = await einheit('2. Zug', null, []);
  const fremd = await einheit('3. Zug', 'Florian 1/3', [d505]);
  const plan = await a.post<{ id: number; bezeichnung: string }[]>('staff/comms-plan/positions', {
    stellenart: 'leitstelle',
    bezeichnung: 'ILS Musterhausen',
  });
  const ils = plan.find((s) => s.bezeichnung === 'ILS Musterhausen')!.id;
  return { bnBos, d505, ea, mit, ohne, fremd, ils };
}

test('Lücken: die Zahl im Bild ist die Zahl im Paneel; ein Klick auf die Lücke wählt das Element', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Lücken ${Date.now()}`);
  const n = await seedeLuecken(page, einsatzId);
  await oeffneSkizze(page, einsatzId, element(page, `ks-${n.ils}`));

  // Eine Lücke je Wort: mit „·“ in einer Zeile oder je Zeile (`tspan`) gestapelt; „kein Rufname“
  // steht im Feld des Rufnamens (LLH-2603).
  const imBild = await page
    .locator(
      '[data-lfh="skizze-flaeche"] :is([data-teil="luecke"], [data-teil="luecke-feld"]) > text',
    )
    .evaluateAll((ts) =>
      ts.flatMap((t) => {
        const zeilen = [...t.querySelectorAll('tspan')].map((z) => z.textContent ?? '');
        return (zeilen.length > 0 ? zeilen : [t.textContent ?? ''])
          .flatMap((z) => z.split(' · '))
          .filter((s) => s.trim() !== '');
      }),
    );
  const luecken = page.getByRole('region', { name: 'Lücken' });
  const imPaneel = await luecken.locator('[data-lfh="funkplan-luecke"]').evaluateAll(
    (zeilen, titel) =>
      zeilen.reduce((summe, z) => {
        const spans = z.querySelectorAll(':scope > div > span');
        const name = spans[0]?.textContent ?? '';
        if (name.startsWith('Leitstelle: keine Verbindung erfasst')) return summe + 1;
        if (!titel.includes(name)) return summe;
        return summe + Number(spans[1]?.textContent ?? 'NaN');
      }, 0),
    SKIZZEN_LUECKEN,
  );
  test.info().annotations.push({
    type: 'messwert',
    description: `Lücken im Bild ${imBild.length} (${imBild.join(', ')}), im Paneel ${imPaneel}`,
  });
  expect(imBild.sort()).toEqual(
    [
      'keine Sprechgruppe',
      'keine gemeinsame Sprechgruppe',
      'nur ein Teilnehmer',
      'Leitstelle: keine Verbindung erfasst',
      // 2. Zug ohne Funkrufname; keiner der drei Züge hat ein Telefon.
      'kein Rufname',
      'kein Telefon',
      'kein Telefon',
      'kein Telefon',
    ].sort(),
  );
  expect(imBild.length, 'Bild zählt wie das Paneel').toBe(imPaneel);

  // Klick auf die Lücke im Paneel wählt das Element in der Skizze.
  await luecken
    .locator('[data-lfh="funkplan-luecke"]')
    .filter({ hasText: 'Verbindungen ohne gemeinsame Sprechgruppe' })
    .getByRole('button', { name: '3. Zug' })
    .click();
  await expect(element(page, `eh-${n.fremd}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-lfh="skizze-paneel-titel"]')).toContainText('3. Zug');
  await luecken.getByRole('button', { name: 'ILS Musterhausen' }).click();
  await expect(element(page, `ks-${n.ils}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(element(page, `eh-${n.fremd}`)).toHaveAttribute('aria-pressed', 'false');
});

// ── Wurzel ohne Führungsstelle ─────────────────────────────────────────────────────────────

test('Wurzel: ohne erfasste Führungsstelle keine erfundene Einsatzleitung', async ({ page }) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Wurzel ${Date.now()}`);
  const a = api(page, einsatzId);
  const bnBos = (await a.post('talk-groups', { bezeichnung: 'BN_BOS', betriebsart: 'TMO' })).id;
  const ea = (
    await a.post('sectors', {
      name: 'Einsatzabschnitt Nord',
      kurzbezeichnung: 'EA 1',
      sprechgruppe_ids: [bnBos],
    })
  ).id;
  await a.post('units', {
    name: '1. Zug',
    funkrufname: 'Florian 1/1',
    abschnitt_id: ea,
    sprechgruppe_ids: [bnBos],
  });
  await oeffneSkizze(page, einsatzId, element(page, `ab-${ea}`));

  // Ohne Leitstelle steht deren Lücke an der Einsatzleitung (LLH-2603).
  await expect(element(page, 'fs')).toHaveAttribute(
    'aria-label',
    'Führungsstelle Einsatzleitung: Gegenstelle nicht erfasst, keine Leitstelle',
  );
  expect(
    (await stiche(page)).filter((k) => k.endsWith('~fs')),
    'keine Stichleitung der Einsatzleitung',
  ).toEqual([]);
  await expect(element(page, 'fs')).not.toContainText('Florian');
  await expect(element(page, `ab-${ea}`)).not.toHaveAttribute(
    'aria-label',
    /keine gemeinsame Sprechgruppe/,
  );
  await expect(element(page, `sg-${bnBos}`)).toHaveAttribute(
    'aria-label',
    'Sammelschiene TMO BN_BOS, 2 Teilnehmer',
  );
});

// ── Lage bleibt, „Neu anordnen“ ────────────────────────────────────────────────────────────

test('Lage: zweimal Pfeil rechts bleibt über Neuladen; „Neu anordnen“ stellt das Auto-Layout her, Zuordnungen bleiben', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Lage ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  const ea1 = element(page, `ab-${n.ea[0]}`);
  await oeffneSkizze(page, einsatzId, ea1);
  const auto = await lage(ea1);
  const zuordnungen = await stiche(page);

  await ea1.focus();
  for (let i = 0; i < 2; i++) {
    const gespeichert = page.waitForResponse(
      (r) => r.url().includes(`/layout/ab-${n.ea[0]}`) && r.request().method() === 'PUT',
    );
    await page.keyboard.press('ArrowRight');
    expect((await gespeichert).ok()).toBe(true);
  }
  await expect.poll(() => lage(ea1)).toEqual({ x: auto.x + 16, y: auto.y });

  // Neu geladen über den Pfad mit `?ansicht=skizze`.
  await oeffneSkizze(page, einsatzId, ea1);
  await expect
    .poll(() => lage(ea1), { message: 'Lage nach Neuladen' })
    .toEqual({
      x: auto.x + 16,
      y: auto.y,
    });

  await page.getByRole('button', { name: 'Neu anordnen', exact: true }).click();
  const frage = page.getByRole('dialog', { name: 'Neu anordnen?' });
  const verworfen = page.waitForResponse(
    (r) => r.url().endsWith('/staff/comms-sketch/layout') && r.request().method() === 'DELETE',
  );
  await frage.getByRole('button', { name: 'Neu anordnen' }).click();
  expect((await verworfen).ok()).toBe(true);
  await expect.poll(() => lage(ea1), { message: 'wieder im Auto-Layout' }).toEqual(auto);
  expect(await stiche(page), 'Zuordnungen unverändert').toEqual(zuordnungen);
  const abschnitt = await api(page, einsatzId).get<{ sprechgruppen: { id: number }[] }[]>(
    'sectors',
  );
  expect(abschnitt.map((x) => x.sprechgruppen.map((s) => s.id))).toEqual([
    [n.bnBos],
    expect.arrayContaining([n.bnBos, n.f314]),
    [n.bnBos],
  ]);
});

// ── Gleichzeitig verschieben ───────────────────────────────────────────────────────────────

test('Gleichzeitig: zwei Kontexte verschieben dieselbe Einheit — B bekommt eine Meldung statt stillem Überschreiben', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze gleichzeitig ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  const key = `eh-${n.zug}`;

  const zweiter = await browser.newContext({ viewport: FUEKW });
  try {
    const b = await zweiter.newPage();
    await anmeldenAls(b, ADMIN, ADMIN_PW);
    // B ist „vom selben Stand aus“ unterwegs: sein Abruf der Skizze nach A's Live-Ereignis
    // hängt in der Leitung, bis B selbst gespeichert hat (Latenz, kein Abschalten des Stroms).
    let halten = false;
    const wartend: Route[] = [];
    await b.route(/\/api\/incidents\/\d+\/staff\/comms-sketch$/, async (route) => {
      if (halten && route.request().method() === 'GET') {
        wartend.push(route);
        return;
      }
      await route.continue();
    });
    await oeffneSkizze(b, einsatzId, element(b, key));
    await oeffneSkizze(page, einsatzId, element(page, key));
    const start = await lage(element(page, key));
    halten = true;

    // A verschiebt zuerst und speichert.
    await element(page, key).focus();
    const aGespeichert = page.waitForResponse(
      (r) => r.url().includes(`/layout/${key}`) && r.request().method() === 'PUT',
    );
    await page.keyboard.press('ArrowDown');
    expect((await aGespeichert).ok()).toBe(true);
    const beiA = await lage(element(page, key));
    expect(beiA).toEqual({ x: start.x, y: start.y + 8 });
    // Vorbedingung: das Ereignis ist bei B angekommen, sein neuer Abruf wartet.
    await expect.poll(() => wartend.length, { message: 'B hat A’s Ereignis' }).toBeGreaterThan(0);

    // B verschiebt vom alten Stand aus.
    await element(b, key).focus();
    const bAntwort = b.waitForResponse(
      (r) => r.url().includes(`/layout/${key}`) && r.request().method() === 'PUT',
    );
    await b.keyboard.press('ArrowRight');
    expect((await bAntwort).status(), 'B’s Stand ist veraltet').toBe(409);
    halten = false;
    for (const r of wartend.splice(0)) await r.continue();

    await expect(element(b, key)).toContainText('von einem anderen Arbeitsplatz verschoben');
    await expect.poll(() => lage(element(b, key)), { message: 'B zeigt A’s Lage' }).toEqual(beiA);
    await expect
      .poll(() => lage(element(page, key)), { message: 'A behält seine Lage' })
      .toEqual(beiA);
    const gespeichert = await api(page, einsatzId).get<{
      lage: { element: string; x: number; y: number }[];
    }>('staff/comms-sketch');
    expect(gespeichert.lage.find((l) => l.element === key)).toMatchObject(beiA);
  } finally {
    await zweiter.close();
  }
});

// ── Ruhige Fläche (ersetzt die Schleuse LFH-867) ───────────────────────────────────────────

test('Ruhige Fläche: eine aufgelöste Einheit lässt die Einheit unter dem Zeiger stehen, bis er geht', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze ruhig ${Date.now()}`);
  const a = api(page, einsatzId);
  const bnBos = (await a.post('talk-groups', { bezeichnung: 'BN_BOS', betriebsart: 'TMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [bnBos] });
  const ea1 = (await a.post('sectors', { name: 'EA Nord', sprechgruppe_ids: [bnBos] })).id;
  const vorne = (
    await a.post('units', { name: 'Zug A', abschnitt_id: ea1, sprechgruppe_ids: [bnBos] })
  ).id;
  const hinten = (
    await a.post('units', { name: 'Zug B', abschnitt_id: ea1, sprechgruppe_ids: [bnBos] })
  ).id;
  const ziel = element(page, `eh-${hinten}`);
  await oeffneSkizze(page, einsatzId, ziel);
  const vorher = await lage(ziel);

  await ziel.hover();
  // „Zug A“ wird an einem anderen Arbeitsplatz aufgelöst; im Auto-Layout rückte „Zug B“ auf.
  const weg = await page.request.delete(`/api/incidents/${einsatzId}/units/${vorne}`);
  expect(weg.ok(), `Auflösen: ${weg.status()} ${await weg.text()}`).toBe(true);
  // Vorbedingung: das Ereignis ist angekommen — „Zug A“ ist aus dem Bild.
  await expect(element(page, `eh-${vorne}`)).toHaveCount(0);
  expect(await lage(ziel), 'unter dem Zeiger springt nichts').toEqual(vorher);

  await page.mouse.move(0, 0);
  await expect
    .poll(() => lage(ziel), { message: 'ohne Zeiger gilt das Auto-Layout' })
    .not.toEqual(vorher);
});

/** Rechteck eines Knotens am Schirm. */
async function amSchirm(ziel: Locator) {
  const k = (await ziel.boundingBox())!;
  return { x: k.x, y: k.y, breite: k.width, hoehe: k.height };
}

/**
 * Steht das Rechteck noch dort? Der Bildlauf rastet auf ganze Pixel, das Paneel wächst um
 * Bruchteile: bis zu einem halben Pixel bleibt (`SUBPIXEL`).
 */
function steht(jetzt: Awaited<ReturnType<typeof amSchirm>>, vorher: typeof jetzt, was: string) {
  for (const k of ['x', 'y', 'breite', 'hoehe'] as const) {
    expect(
      Math.abs(jetzt[k] - vorher[k]),
      `${was}: ${k} ${vorher[k]} → ${jetzt[k]}`,
    ).toBeLessThanOrEqual(SUBPIXEL);
  }
}

test('Ruhige Fläche am Schirm (1366 × 768): eine fremde Lücke und eine fremde Lage bewegen nichts unter dem Zeiger', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze ruhig am Schirm ${Date.now()}`);
  const a = api(page, einsatzId);
  const bnBos = (await a.post('talk-groups', { bezeichnung: 'BN_BOS', betriebsart: 'TMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [bnBos] });
  const ea = (await a.post('sectors', { name: 'EA Nord', sprechgruppe_ids: [bnBos] })).id;
  await a.post('units', { name: 'Zug A', abschnitt_id: ea, sprechgruppe_ids: [bnBos] });
  const zugB = (
    await a.post('units', { name: 'Zug B', abschnitt_id: ea, sprechgruppe_ids: [bnBos] })
  ).id;
  const key = `eh-${zugB}`;
  const ziel = element(page, key);
  await oeffneSkizze(page, einsatzId, ziel);
  await flaecheInsBild(page);
  const m = await mitte(ziel);
  await page.mouse.move(m.x, m.y, { steps: 4 });
  const vorher = await amSchirm(ziel);
  const flaecheVorher = await amSchirm(flaeche(page));
  const lageVorher = await lage(ziel);

  // An einem anderen Arbeitsplatz entsteht eine Lücke: eine Einheit ohne Sprechgruppe.
  await a.post('units', { name: 'Zug Ohne', abschnitt_id: ea });
  // Vorbedingung: das Ereignis ist angekommen — das Paneel nennt die Lücke.
  await expect(
    page.locator('[data-lfh="funkplan-luecke"]', { hasText: 'Einheiten ohne Sprechgruppe' }),
  ).toContainText('Zug Ohne');
  steht(await amSchirm(flaeche(page)), flaecheVorher, 'die Fläche bleibt am Schirm stehen');
  steht(await amSchirm(ziel), vorher, 'unter dem Zeiger springt nichts');

  // Ein anderer Arbeitsplatz verschiebt genau das Element unter dem Zeiger.
  const neu = { x: lageVorher.x + 160, y: lageVorher.y + 80 };
  const abruf = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/incidents/${einsatzId}/staff/comms-sketch`) &&
      r.request().method() === 'GET',
  );
  await a.put(`staff/comms-sketch/layout/${key}`, { ...neu, version: null });
  // Vorbedingung: der neue Stand ist geladen und gezeichnet.
  await abruf;
  await page.evaluate(() => new Promise((fertig) => requestAnimationFrame(() => fertig(null))));
  steht(await amSchirm(flaeche(page)), flaecheVorher, 'die Fläche bleibt am Schirm stehen');
  steht(await amSchirm(ziel), vorher, 'die fremde Lage wartet, bis der Zeiger geht');

  await page.mouse.move(0, 0);
  await expect
    .poll(() => lage(ziel), { message: 'ohne Zeiger gilt die gespeicherte Lage' })
    .toEqual(neu);
});

test('Ruhige Fläche am Schirm (1366 × 768): schließt sich eine Lücke ganz oben auf der Seite, rückt die Fläche nicht nach', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze ruhig oben ${Date.now()}`);
  const a = api(page, einsatzId);
  const bnBos = (await a.post('talk-groups', { bezeichnung: 'BN_BOS', betriebsart: 'TMO' })).id;
  await a.patch('command-post', { rufname: FS_RUF, sprechgruppe_ids: [bnBos] });
  const ea = (await a.post('sectors', { name: 'EA Nord', sprechgruppe_ids: [bnBos] })).id;
  // Funkrufname und Telefon: „Zug Ohne“ fehlt nur die Sprechgruppe. Sonst stünde er seit LLH-1134
  // in zwei weiteren Lücken (ohne Funkrufname, ohne Telefon), das Paneel wüchse um eine Zeile mit
  // Betroffenen, und die Fläche begänne unter dem Fenster.
  const ohne = (
    await a.post('units', {
      name: 'Zug Ohne',
      funkrufname: 'Florian Zug Ohne',
      abschnitt_id: ea,
      verbindungen: [{ mittel: 'mobil', wert: '0170 555 0303' }],
    })
  ).id;
  const lueckeOhne = page.locator('[data-lfh="funkplan-luecke"]', {
    hasText: 'Einheiten ohne Sprechgruppe',
  });
  await oeffneSkizze(page, einsatzId, element(page, `eh-${ohne}`));
  await expect(lueckeOhne).toContainText('Zug Ohne');
  // Ganz oben: der Bildlauf kann ein Schrumpfen darüber nicht ausgleichen.
  await page.evaluate(() => window.scrollTo(0, 0));
  const oben = await amSchirm(flaeche(page));
  expect(oben.y, 'Vorbedingung: die Fläche beginnt im Fenster').toBeLessThan(FUEKW.height - 40);
  await page.mouse.move(oben.x + oben.breite / 2, FUEKW.height - 20, { steps: 4 });

  // An einem anderen Arbeitsplatz bekommt „Zug Ohne“ seine Sprechgruppe: die Zeile verliert ihren
  // Betroffenen, das Paneel würde schrumpfen.
  await a.put(`units/${ohne}/talk-groups/${bnBos}`);
  await expect(lueckeOhne).not.toContainText('Zug Ohne');
  steht(await amSchirm(flaeche(page)), oben, 'die Fläche bleibt am Schirm stehen');
});

// ── Rechte ─────────────────────────────────────────────────────────────────────────────────

test('Rechte: der Beobachter liest — kein Griff, nichts verschiebt, aber Hervorheben und Zoom gehen', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Beobachter ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);
  const ea1 = element(page, `ab-${n.ea[0]}`);
  await oeffneSkizze(page, einsatzId, ea1);

  await expect(page.locator('[data-lfh="skizze-palette-knopf"]')).toHaveCount(0);
  await expect(page.locator('[data-lfh="skizze-neu-anordnen"]')).toHaveCount(0);
  await expect(page.locator('[data-lfh="skizze-rueckgaengig"]')).toHaveCount(0);

  const schreibend: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes(`/api/incidents/${einsatzId}/`))
      schreibend.push(`${r.method()} ${r.url()}`);
  });
  await ea1.click();
  await expect(ea1).toHaveAttribute('aria-pressed', 'true');
  await expect(paneel(page).locator('[data-lfh="skizze-rechte-grund"]')).toContainText(
    'Kein Schreibrecht im Einsatz',
  );
  await expect(page.locator('[data-lfh="skizze-griff"]'), 'kein Griff').toHaveCount(0);
  const vorher = await lage(ea1);
  await ea1.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('v');
  await expect(page.locator('[data-lfh="skizze-verbinden-dialog"]')).toHaveCount(0);
  expect(await lage(ea1)).toEqual(vorher);

  // Hervorheben: die Schiene „314_F*“ gewählt, ihr Teilnehmer voll, der Rest tritt zurück.
  await element(page, `sg-${n.f314}`).click();
  await expect(element(page, `ab-${n.ea[1]}`)).not.toHaveAttribute('data-zurueck');
  await expect(ea1).toHaveAttribute('data-zurueck', 'true');
  // Zoom: „+“ vergrößert, „Einpassen“ passt wieder ein.
  const breite = () =>
    flaeche(page).evaluate((s) => Number(s.getAttribute('viewBox')!.split(' ')[2]));
  const eingepasst = await breite();
  await page.getByRole('button', { name: 'Vergrößern' }).click();
  await expect.poll(breite).toBeLessThan(eingepasst);
  await page.getByRole('button', { name: 'Einpassen' }).click();
  await expect.poll(breite).toBe(eingepasst);
  expect(schreibend, 'der Beobachter schreibt nichts').toEqual([]);
});

test('Rechte: Schreibrecht im Fernmeldewesen ohne Einheiten — keine Einheit greifbar, der Server lehnt mit 403 ab', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze ohne Einheiten ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  // Einheiten nur für Admins (Modulsperre per Override, `e2e/AGENTS.md`); das Fernmeldewesen bleibt frei.
  const sperre = await page.request.put(`/api/incidents/${einsatzId}/module-overrides/einheiten`, {
    data: { sichtbar: true, benoetigte_rolle: 'admin' },
  });
  expect(sperre.ok(), `Override: ${sperre.status()} ${await sperre.text()}`).toBeTruthy();
  await wechsleZuRolle(page, 'fuehrungspersonal', einsatzId);
  const ea1 = element(page, `ab-${n.ea[0]}`);
  await oeffneSkizze(page, einsatzId, ea1);

  // Vorbedingung des Zweigs: die Fläche schreibt (Fernmeldewesen), die Einheiten fehlen mit Grund.
  await expect(page.locator('[data-lfh="skizze-neu-anordnen"]')).toBeVisible();
  await expect(page.locator('[data-lfh="skizze-fehlend"]')).toContainText('Einheiten');
  await expect(
    page.locator('[data-lfh="skizze-element"][data-key^="eh-"]'),
    'ohne Leserecht steht keine Einheit da, also auch keine greifbare',
  ).toHaveCount(0);
  // Der Abschnitt hat seinen Griff (Recht auf Abschnitte), Zuordnen geht dort.
  await ea1.click();
  await expect(page.locator('[data-lfh="skizze-griff"][data-griff="kreis"]')).toHaveCount(1);
  await expect(paneel(page).locator('[data-lfh="skizze-rechte-grund"]')).toHaveCount(0);

  const direkt = await page.request.put(
    `/api/incidents/${einsatzId}/units/${n.zug}/talk-groups/${n.f314}`,
  );
  expect(direkt.status(), 'direkter Aufruf ohne Recht auf Einheiten').toBe(403);
});

test('Mobil 390 px: nur lesen — kein Griff, keine Palette, aber Hervorheben und Zoom', async ({
  page,
}) => {
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze mobil ${Date.now()}`);
  const n = await seedeGrund(page, einsatzId);
  await page.setViewportSize(HANDSCHIRM);
  const ea1 = element(page, `ab-${n.ea[0]}`);
  await oeffneSkizze(page, einsatzId, ea1);

  await expect(page.locator('[data-lfh="skizze-palette-knopf"]')).toHaveCount(0);
  await expect(page.locator('[data-lfh="skizze-rueckgaengig"]')).toHaveCount(0);
  await tippe(page, ea1);
  await expect(paneel(page).locator('[data-lfh="skizze-rechte-grund"]')).toContainText(
    'Am schmalen Bildschirm nur lesen',
  );
  await expect(page.locator('[data-lfh="skizze-griff"]')).toHaveCount(0);
  await expect(ea1).toHaveCSS('cursor', 'pointer');

  await tippe(page, element(page, `sg-${n.f314}`));
  await expect(ea1).toHaveAttribute('data-zurueck', 'true');
  const breite = () =>
    flaeche(page).evaluate((s) => Number(s.getAttribute('viewBox')!.split(' ')[2]));
  const eingepasst = await breite();
  await page.getByRole('button', { name: 'Vergrößern' }).click();
  await expect.poll(breite).toBeLessThan(eingepasst);
  const seite = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(seite, 'gezoomt läuft die Seite nicht über').toBeLessThanOrEqual(SUBPIXEL);
});

// ── Prüfliste Kriterium 1 und 5 ────────────────────────────────────────────────────────────

/** Boden je Dichte-Stufe (LFH-1038 D2): kurze Achse und Abstand zweier Ziele in CSS-px. */
const BODEN = {
  kompakt: { ziel: 24, abstand: 0 },
  komfortabel: { ziel: 24, abstand: 0 },
  handschuh: { ziel: 72, abstand: 16 },
} as const;
const DICHTE_SCHLUESSEL = 'lifeline-hub.dichte';
const TABLET = { width: 1024, height: 768 };

/** Der Provider liest die gespeicherte Wahl beim Montieren, deshalb das Neuladen. */
async function stelleDichte(page: Page, dichte: keyof typeof BODEN) {
  await page.evaluate(([k, w]) => window.localStorage.setItem(k, w), [
    DICHTE_SCHLUESSEL,
    dichte,
  ] as const);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
}

/**
 * Trefffläche jedes Elements (Platz bzw. Trefferrechteck der Schiene) in CSS-px: Zahl unter dem
 * Boden, kleinstes Ziel und der kleinste freie Abstand zweier Ziele, die sich nicht berühren
 * (Komponente auf ihrer Schiene, Schiene an der externen Spalte zählen nicht, wie in
 * `ansicht.ts:mindestMassstab`).
 */
async function treffflaechen(page: Page, ziel: number) {
  return page.evaluate((min) => {
    const ziele = Array.from(document.querySelectorAll('[data-lfh="skizze-element"]')).flatMap(
      (el) => {
        const key = el.getAttribute('data-key')!;
        if (!/^(fs|ab-|eh-|ks-|ko-|sg-\d+$)/.test(key)) return [];
        const r = el.querySelector(':scope > rect')!.getBoundingClientRect();
        return [{ key, x: r.x, y: r.y, b: r.width, h: r.height }];
      },
    );
    // Stelle und ihre Schiene (per Stichleitung verbunden) zählen nicht, wie in `mindestMassstab`.
    const verbunden = new Set(
      Array.from(document.querySelectorAll('[data-lfh="skizze-element"]'))
        .map((el) => el.getAttribute('data-key')!)
        .filter((k) => k.includes('~')),
    );
    let abstand = Number.POSITIVE_INFINITY;
    let paar = '';
    for (let i = 0; i < ziele.length; i++) {
      for (let j = i + 1; j < ziele.length; j++) {
        const a = ziele[i];
        const o = ziele[j];
        if (verbunden.has(`${a.key}~${o.key}`) || verbunden.has(`${o.key}~${a.key}`)) continue;
        const dx = Math.max(0, a.x - (o.x + o.b), o.x - (a.x + a.b));
        const dy = Math.max(0, a.y - (o.y + o.h), o.y - (a.y + a.h));
        const d = Math.hypot(dx, dy);
        if (d > 0.5 && d < abstand) {
          abstand = d;
          paar = `${a.key}/${o.key}`;
        }
      }
    }
    return {
      anzahl: ziele.length,
      arten: [...new Set(ziele.map((z) => z.key.replace(/-.*/, '')))].sort(),
      kleinste: ziele.reduce((k, z) => (Math.min(z.b, z.h) < Math.min(k.b, k.h) ? z : k), ziele[0]),
      klein: ziele.filter((z) => z.b < min - 0.5 || z.h < min - 0.5).map((z) => z.key),
      abstand,
      paar,
    };
  }, ziel);
}

/**
 * Ist irgendein Element in der Mitte seines Platzes Zeigerziel? In der Übersicht trifft dort nur
 * der Grund (LFH-1038 D3); gezählt werden Elemente, deren Mitte in der Fläche liegt.
 */
async function zeigerziele(page: Page): Promise<number> {
  return page.evaluate(() => {
    const svg = document.querySelector('[data-lfh="skizze-flaeche"] svg')!.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[data-lfh="skizze-element"]')).filter((el) => {
      const r = el.querySelector(':scope > rect')?.getBoundingClientRect();
      if (!r) return false;
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      if (x < svg.left || x > svg.right || y < svg.top || y > svg.bottom) return false;
      return document.elementFromPoint(x, y)?.closest('[data-lfh="skizze-element"]') != null;
    }).length;
  });
}

const PRUEFLISTE_1 = [
  { name: 'Fükw', groesse: FUEKW, dichte: 'kompakt' },
  { name: 'Tablet', groesse: TABLET, dichte: 'komfortabel' },
  { name: 'Tablet Handschuh', groesse: TABLET, dichte: 'handschuh' },
  { name: 'Handschirm', groesse: HANDSCHIRM, dichte: 'komfortabel' },
] as const;

test('Prüfliste 1 und 2: die große Skizze hält je Stufe ihren Boden, darunter ist sie Übersicht und das Tippen zoomt', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await anmeldenAls(page, ADMIN, ADMIN_PW);
  const einsatzId = await einsatzAnlegen(page, `E2E Skizze Kriterium 1 ${Date.now()}`);
  await seedeGross(page, einsatzId);
  const anker = flaeche(page).getByRole('button', { name: /^Einheit Einheit 4\.2/ });
  const gemessen: string[] = [];
  for (const k of PRUEFLISTE_1) {
    await page.setViewportSize(k.groesse);
    await oeffneSkizze(page, einsatzId, anker);
    await stelleDichte(page, k.dichte);
    // `stelleDichte` lädt neu; die Sichtvorgabe ist danach verbraucht.
    await oeffneSkizze(page, einsatzId, anker);
    // Externe Stellen und Komponenten kommen aus eigenen Abfragen und können nach dem Anker da sein.
    await expect(flaeche(page).locator('[data-key^="ks-"]')).toHaveCount(2);
    await expect(flaeche(page).locator('[data-key^="ko-"]')).toHaveCount(2);
    if (k.groesse === FUEKW) {
      await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();
    }
    const boden = BODEN[k.dichte];
    const uebersicht = (await flaeche(page).getAttribute('data-uebersicht')) === 'true';
    if (uebersicht) {
      expect(await zeigerziele(page), `${k.name}: in der Übersicht ist kein Element Ziel`).toBe(0);
      await anker.click({ force: true });
      await expect(flaeche(page), `${k.name}: Tippen zoomt`).not.toHaveAttribute(
        'data-uebersicht',
        'true',
      );
      await expect(anker, `${k.name}: das erste Tippen wählt nicht`).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    const m = await treffflaechen(page, boden.ziel);
    gemessen.push(
      `${k.name} (${k.dichte}, ${uebersicht ? 'Übersicht, nach Tippen' : 'eingepasst'}): ` +
        `${m.anzahl} Ziele (${m.arten.join(', ')}), kleinstes ${m.kleinste.key} ` +
        `${Math.round(m.kleinste.b)}×${Math.round(m.kleinste.h)} px, ` +
        `kleinster Abstand ${Math.round(m.abstand)} px (${m.paar})`,
    );
    expect(m.arten, `${k.name}: jede Art von Stelle gemessen`).toEqual(
      expect.arrayContaining(['ab', 'eh', 'fs', 'ko', 'ks', 'sg']),
    );
    expect(m.klein, `${k.name}: kein Ziel unter ${boden.ziel} px`).toEqual([]);
    if (boden.abstand > 0) {
      expect(
        m.abstand,
        `${k.name}: Abstand ≥ ${boden.abstand} px (${m.paar})`,
      ).toBeGreaterThanOrEqual(boden.abstand - SUBPIXEL);
    }
    if (uebersicht) {
      await anker.click();
      await expect(anker, `${k.name}: das zweite Tippen wählt`).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

for (const modus of ['dark', 'light'] as const) {
  test(`Prüfliste 5: zurückgenommene Texte halten das Textziel im Modus ${modus} (Name, Rufname, Lückenwort, „kein Rufname“)`, async ({
    page,
  }) => {
    const ziel = ZURUECK_ZIEL[modus];
    await page.setViewportSize(FUEKW);
    await anmeldenAls(page, ADMIN, ADMIN_PW);
    const einsatzId = await einsatzAnlegen(page, `E2E Skizze Kriterium 5 ${modus} ${Date.now()}`);
    const n = await seedeLuecken(page, einsatzId);
    await page.evaluate((m) => localStorage.setItem('lifeline-hub.theme', m), modus);
    await oeffneSkizze(page, einsatzId, element(page, `ks-${n.ils}`));
    await expect(page.locator('html')).toHaveAttribute('data-theme', modus);
    // Die Schiene „DMO 505“ gewählt: nur „3. Zug“ hängt daran, alles andere tritt zurück.
    await element(page, `sg-${n.d505}`).click();
    const zurueck = (key: string) => element(page, key);
    await expect(zurueck(`eh-${n.ohne}`)).toHaveAttribute('data-zurueck', 'true');
    await expect(zurueck(`eh-${n.mit}`)).toHaveAttribute('data-zurueck', 'true');

    const faelle: [string, Locator][] = [
      ['Name', zurueck(`eh-${n.mit}`).locator('[data-teil="stelle"] > text').first()],
      ['Rufname', zurueck(`eh-${n.mit}`).locator('[data-teil="stelle"] > text').nth(1)],
      // Seit LLH-2603 steht „kein Rufname“ am „2. Zug“ als Lücke im Feld des Rufnamens.
      ['kein Rufname', zurueck(`eh-${n.ohne}`).locator('[data-teil="luecke-feld"] > text')],
      ['Lückenwort', zurueck(`eh-${n.ohne}`).locator('[data-teil="luecke"] > text')],
      ['Kasten (EA 1)', zurueck(`ab-${n.ea}`).locator('[data-teil="stelle"] > text').first()],
    ];
    const gemessen: string[] = [];
    const unter: string[] = [];
    for (const [name, text] of faelle) {
      await expect(text, `${name}: Text steht`).toHaveCount(1);
      const m = await svgTextKontrast(text);
      gemessen.push(`${name} ${m.verhaeltnis.toFixed(2)} (Deckkraft ${m.deckkraft})`);
      if (m.verhaeltnis < ziel) unter.push(`${name}: ${m.verhaeltnis.toFixed(2)} : 1`);
    }
    test
      .info()
      .annotations.push({ type: 'messwert', description: `${modus}: ${gemessen.join(' · ')}` });
    expect(unter, `zurückgenommen (${modus}) unter ${ziel} : 1`).toEqual([]);
  });
}

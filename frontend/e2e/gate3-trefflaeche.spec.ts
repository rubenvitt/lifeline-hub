import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { dialogSteht, eingeblendet } from './dialog-kern';
import {
  detailBereit,
  seedEinheitPersonalGesperrt,
  einheitMitZuordnungen,
  checkGesperrtReady,
  zuordnungTargetsGesperrt,
  kopfFelder,
  zeilenAusloeser,
  zuordnungsKarte,
  zuordnungsZiele,
  reiterWechsler,
  type EinheitReiter,
} from './einheit-fixture';
import { SPERR_SZENARIEN, seedKraefteGesperrt, sperrzweigSteht } from './kraefte-sperre-fixture';
import { baumLage, pruefeHaengendenEinzug } from './baum-einzug-kern';
import { tippe } from './fernmeldeskizze-kern';
import { seedeVorlage } from './vorlage-kern';
import { weitereAusloeser, weitereOeffnen } from './nebenweg-kern';
import { benutzerAnlegen, mitgliedEintragen, wechsleZu, wechsleZuRolle } from './rollen-kern';
import {
  BODEN_KARTE,
  BODEN_MENUE,
  FUEKW,
  HANDSCHIRM,
  STAFFEL,
  SUBPIXEL,
  NUR_SCHREIBENDE,
  ZIELABSTAND,
  alleHaltenStufe,
  anlegen,
  anmelden,
  einsatzAnlegen,
  gegenprobe,
  gesperrtHaeltStufe,
  haeltStufe,
  kurzeAchseHaelt,
  mindestensKnoten,
  rechteHinweisSteht,
  ruhigeHoehe,
  ladeInDichte,
  stelleDichte,
} from './trefflaeche-kern';
import { oeffneAlleFachebenen, oeffneObjektGruppe, oeffneWerkzeugmenue } from './leisten-kern';
import {
  BLOECKE_ANZAHL,
  HELFER,
  POSTEN,
  seedPlanung,
  waitForPlanung,
  waitForRaster,
} from './planung-kern';

/**
 * Gate 3 der Bedien-Leitlinie: Trefflächen gegen die Dichte-Staffel auf Lage-Dashboard,
 * Einsatzauswahl, Einheiten-Detailroute, Einsatz-Navigationsrahmen, Seite „Kräfte“ mit
 * Verdichtungszeile und Lagebesprechungs-Route. Alle Blöcke teilen die Helfer aus
 * `trefflaeche-kern.ts` (LFH-724); wer etwas anhängt, nimmt dieselben Helfer statt einer Kopie.
 *
 * Browser statt Vitest: Vitest fährt mit `css: false`, jsdom rechnet kein Layout. Ein
 * überschriebenes `min-height`, ein `display: inline` oder ein Wrapper ohne Staffel wären
 * dort grün; hier steht die gemessene `boundingBox()`.
 *
 * MENGEN STATT EINZELKNOTEN: wo ein Ziel bewusst mehrfach steht (Kennzahlen, Paneel-Ausgänge),
 * verlangt `alleHaltenStufe` eine MINDESTZAHL und misst jeden Knoten — ein leerer Locator wäre
 * sonst grün durch Nichtstun. Einzelknoten laufen über `haeltStufe` mit `toHaveCount(1)`.
 *
 * UNTERGRENZE, KEINE GLEICHHEIT: Polsterung und Zeilenumbruch dürfen ein Ziel größer machen,
 * nur nicht kleiner.
 *
 * DIE BÖDEN STEHEN ALS LITERALE (30 / 48 / 72), nicht aus `theme/tokens` gelesen — sonst
 * prüfte der Test den Token gegen sich selbst. Quellen: kompakt 30 px (A0) · komfortabel
 * 48 px = Material 48 dp · handschuh 72 px ≙ 19,05 mm nach MIL-STD-1472F Fig. 12.
 *
 * Die Stufe wird GESPEICHERT gestellt (nicht per `hasTouch`-Vorbelegung wie in
 * `trefflaeche-tablet.spec.ts`), damit alle drei Stufen auf demselben Kontext laufen.
 * Seeding per `page.request`, der den Cookie-Jar des Kontexts teilt.
 *
 * DIE EINSATZNAMEN tragen keinen Modulnamen (`E2E Gate3 <ts> Nr <n>`): die Kommandopalette
 * durchsucht Module und Einsätze in einer Liste, ein Modulwort im Namen ließe
 * `command-palette.spec.ts` per strict mode flaken.
 */

/**
 * Die Böden JE ZIEL des Navigationsrahmens, als Literale wie {@link STAFFEL}. Der Rahmen
 * trägt drei Verträge:
 *
 *  - `staffel` (30/48/72) — liest nur `token.controlHeight`: Modul-Panel-Zeilen,
 *    Palettenzeilen, Kopfzeilen-Ziele und der Suchzugang ab `lg`.
 *  - `mitA1Boden` (48/48/72) — `Math.max(48, controlHeight)`: Kategorie-Rail (Höhe UND
 *    Breite, die Spalte wächst in `handschuh` mit), Hamburger, Suchzugang unter `lg`,
 *    Akkordeon-Kopf, Modulzeilen und Schließer im Drawer. Die 48 ist BODEN unter der
 *    Staffel, deshalb misst `kompakt` hier ≥ 48.
 *  - `benutzermenue` (40/48/72) — `Math.max(40, controlHeight)`, weil der Auslöser einen
 *    28-px-Avatar trägt.
 *
 * Alle drei sind UNTERGRENZEN. Den vierten, `fest48` für Akkordeon-Kopf und Drawer-Schließer
 * (LFH-537), hat LFH-384 aufgelöst: beide folgen jetzt der Staffel.
 */
const BODEN = {
  staffel: { kompakt: 30, komfortabel: 48, handschuh: 72 },
  mitA1Boden: { kompakt: 48, komfortabel: 48, handschuh: 72 },
  benutzermenue: { kompakt: 40, komfortabel: 48, handschuh: 72 },
} as const;

/** `SUCHE_AB` aus `EinsaetzePage.tsx`, als Literal: fällt die Schwelle dort, fehlt das
 *  Suchfeld, und `toHaveCount(1)` sagt es laut. */
const SUCHE_AB = 8;

// ── Nur-Lese-Zweig (LFH-435) ───────────────────────────────────────────────────────────
//
// Die Admin-Tests laufen nur durch die freien Zweige. Die Geschwister „… (Beobachter)" säen als
// Admin, wechseln im SELBEN Kontext auf einen Beobachter (`rollen-kern.ts`) und messen danach,
// was dem Beobachter bleibt. Reihenfolge je Stufe: erst ein DATENANKER (die Seite trägt ihre
// Daten), dann die Vorbedingungen des Zweigs, dann die Messung. Ein `toHaveCount(0)` vor dem
// Anker wäre grün durch Nichtstun — während des Ladens fehlen die Ziele ohnehin.

test('Lage-Dashboard: Kennzahl-Zellen und Paneel-Ausgänge folgen der Dichte-Staffel 30 / 48 / 72 px, Kennzahlen halten den Zielabstand', async ({
  page,
}) => {
  // Drei Stufen mit je einem Neuladen: unter Volllast der Suite reicht das Vorgabebudget nicht.
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Lage`);

  // Die Ziele stehen UNBEDINGT da: die sechs Kennzahl-Zellen des Bands „Lage in Zahlen" und
  // die drei Ausgänge in den Paneelköpfen, außerhalb der Zustandsweiche.
  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lage-dashboard`, dichte);

    // Vor dem Laden stehen die Zellen als Platzhalter ohne Ziel (`div`); gemessen wird der Link.
    const kennzahlen = page
      .getByRole('group', { name: 'Lage in Zahlen' })
      .locator('a[data-lfh="kennzahl"]');
    await expect(kennzahlen).toHaveCount(6);
    const ausgaenge = page.locator('[data-lfh="lagebild-paneele"] [data-lfh="paneel-link"]');
    await expect(ausgaenge).toHaveCount(3);

    const kennzahl = await alleHaltenStufe(kennzahlen, soll, `Kennzahl-Zelle (${dichte})`, 6);
    // Drei, nicht „mindestens einer": mit `1` bliebe der Test grün, wenn zwei Paneele verschwänden.
    const ausgang = await alleHaltenStufe(ausgaenge, soll, `Paneel-Ausgang (${dichte})`, 3);

    // Zielabstand (LFH-630): die Links rücken in ihrer Rasterzelle ein, die Fuge bleibt 1 px.
    // Gemessen wird jeder der sechs Links gegen jedes andere Bedienziel im Band.
    const band = page.getByRole('group', { name: 'Lage in Zahlen' });
    let abstand = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 6; i += 1) {
      abstand = Math.min(abstand, await abstandZuNachbarn(band, kennzahlen.nth(i)));
    }
    const sollAbstand = ZIELABSTAND[dichte];
    if (sollAbstand != null) {
      expect(abstand, `kleinster Abstand zwischen Kennzahlen (${dichte})`).toBeGreaterThanOrEqual(
        sollAbstand - SUBPIXEL,
      );
    }
    if (dichte === 'handschuh') {
      const fuge = await band.evaluate((el) => getComputedStyle(el).columnGap);
      expect(fuge, 'das Fugenraster bleibt im Handschuh-Betrieb 1 px').toBe('1px');
    }

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Kennzahl ${kennzahl}, Ausgang ${ausgang}, Abstand ${abstand}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Einsatzauswahl: Einsatzkarten-Titel-Link und Suchfeld folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);

  // Acht aktive Einsätze, damit das Suchfeld sicher erscheint; der erste ist die gemessene Karte.
  const stempel = Date.now();
  const kartenName = `E2E Gate3 ${stempel} Nr 1`;
  await einsatzAnlegen(page, kartenName);
  for (let n = 2; n <= SUCHE_AB; n += 1) {
    await einsatzAnlegen(page, `E2E Gate3 ${stempel} Nr ${n}`);
  }

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, '/einsaetze', dichte);

    // Namentlich gegriffen, weil das Raster die Einsätze aller anderen Specs mitzeigt.
    const titelLink = page.getByRole('link', { name: kartenName, exact: true });
    const titel = await haeltStufe(titelLink, soll, `Titel-Link der Einsatzkarte (${dichte})`);
    await expect(titelLink).toHaveAttribute('href', /\/einsaetze\/\d+$/);

    // Gemessen wird die sichtbare Feldhülle, nicht das nackte `<input>` (so hoch wie seine Zeile).
    const suche = page.locator('.ant-input-search');
    await expect(suche).toHaveCount(1);
    await expect(suche.getByLabel('Einsätze durchsuchen')).toHaveCount(1);
    const feld = await haeltStufe(
      suche.locator('.ant-input-affix-wrapper'),
      soll,
      `Suchfeld (${dichte})`,
    );
    // antd 6: `.ant-input-search-btn` (nicht `-button`). Bewusst die Klasse statt
    // `getByRole('button')`: das Löschkreuz von `allowClear` trägt selbst `role="button"`.
    const knopf = await haeltStufe(
      suche.locator('.ant-input-search-btn'),
      soll,
      `Such-Knopf (${dichte})`,
    );

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Titel-Link ${titel}, Suchfeld ${feld}, Such-Knopf ${knopf}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Ortspfad im Seitenkopf (LFH-909) ───────────────────────────────────────────────
//
// Die Brotkrume hat keine Dichte-Ausnahme: jeder Pfad-Link hält die Staffel, die Schrift bleibt
// 12 px. antd setzt den Link auf `height: fontHeight` (20 px in jeder Stufe); den Boden trägt
// `ortspfadStil` in `EinsatzSeite.tsx` mit der Regel in `EinsatzSeite.css`. Gemessen auf der
// Druckansicht der Personenliste, weil ihr Pfad ZWEI Links trägt („Einsätze“ und „Betroffene“) und
// nichts außer dem Einsatz gesät werden muss. Fükw und Handschirm: unter `md` steht im Einsatz
// nur der Rückweg „‹ Betroffene“ (LLH-1728, D6), und er hält dieselbe Staffel.

/** Pfad-Links der Druckansicht: „Einsätze“ und das Modul; der Einsatzname ist Text. */
const PFAD_LINKS = 2;
/** Schriftgröße des Ortspfads (`Ortspfad` in `EinsatzSeite.tsx`), als Literal. */
const PFAD_SCHRIFT = '12px';
/** Mindesthöhe der Seitenkopfleiste (`SEITENKOPF_HOEHE`), als Literal. */
const SEITENKOPF = 44;

test('Ortspfad: die Pfad-Links folgen der Dichte-Staffel 30 / 48 / 72 px, die Schrift bleibt 12 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 Ortspfad ${Date.now()}`);

  const gemessen: string[] = [];
  const je = new Map<string, number>();

  for (const [schirm, groesse] of [
    ['Fükw', FUEKW],
    ['Handschirm', HANDSCHIRM],
  ] as const) {
    await page.setViewportSize(groesse);
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/personen/druck`, dichte);

      // Gescopt auf den Pfad, sonst zählten Rail- und Kopfzeilen-Links mit.
      const pfad = page.locator('[data-lfh="seitenkopf"] .lfh-seitenkopf__pfad');
      const links = pfad.locator('.ant-breadcrumb-item a:visible');
      const anzahl = schirm === 'Handschirm' ? 1 : PFAD_LINKS;
      await expect(links).toHaveCount(anzahl);
      await expect(links.first()).toHaveText(schirm === 'Handschirm' ? 'Betroffene' : 'Einsätze');
      const kleinstes = await alleHaltenStufe(
        links,
        soll,
        `Pfad-Link (${schirm}, ${dichte})`,
        anzahl,
      );
      for (let i = 0; i < anzahl; i += 1) {
        await expect(links.nth(i)).toHaveCSS('font-size', PFAD_SCHRIFT);
      }

      let kopf = '';
      if (schirm === 'Fükw' && dichte === 'kompakt') {
        // Der Boden darf den Kopf in `kompakt` nicht heben: 30 px plus Polster passen in 44.
        const kasten = await page.locator('[data-lfh="seitenkopf"]').boundingBox();
        expect(kasten, 'Seitenkopf: kein Kasten messbar').not.toBeNull();
        expect(
          Math.abs(kasten!.height - SEITENKOPF),
          `Seitenkopf in kompakt (gemessen ${kasten!.height}px, Soll ${SEITENKOPF})`,
        ).toBeLessThanOrEqual(SUBPIXEL);
        kopf = `, Kopf ${kasten!.height}`;
      }

      je.set(`${dichte} ${schirm}`, kleinstes);
      gemessen.push(`${schirm} ${dichte} (Soll ≥ ${soll}): Pfad-Link ${kleinstes}${kopf}`);
    }
  }

  gegenprobe(je, 'Fükw');
  gegenprobe(je, 'Handschirm');
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// Die Stammdaten-Detailseiten tragen ihren Pfad im Kopf der `AdminPage`, über denselben
// `Ortspfad` wie der Seitenkopf (LFH-1047). Gemessen wird der Rückweg zur Liste („Fahrzeuge“,
// „Personal“, „Einheiten-Vorlagen“) neben „Einsätze“; der Datensatzname ist der ausgeblendete
// letzte Eintrag. Eine Vorlage braucht den Einheitstyp der Organisation (LLH-1042).
for (const { liste, api, daten, pfad } of [
  {
    liste: 'Fahrzeuge',
    api: '/api/vehicles',
    daten: async () => ({
      funkrufname: `E2E Gate3 Pfad Florian ${Date.now()}`,
      fahrzeugtyp: 'LF 20',
    }),
    pfad: (id: number) => `/admin/stammdaten/fahrzeuge/${id}`,
  },
  {
    liste: 'Personal',
    api: '/api/personnel',
    daten: async () => ({ name: `E2E Gate3 Pfad Kraft ${Date.now()}` }),
    pfad: (id: number) => `/admin/stammdaten/personal/${id}`,
  },
  {
    liste: 'Einheiten-Vorlagen',
    api: '/api/unit-templates',
    daten: async (request: APIRequestContext) => {
      const typen = (await (await request.get('/api/unit-types')).json()) as { id: number }[];
      return { name: `E2E Gate3 Pfad Vorlage ${Date.now()}`, typ_id: typen[0].id };
    },
    pfad: (id: number) => `/admin/stammdaten/einheiten/${id}`,
  },
]) {
  test(`Ortspfad der ${liste}-Detailseite: „${liste}“ folgt der Dichte-Staffel 30 / 48 / 72 px, die Schrift bleibt 12 px`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(FUEKW);
    await anmelden(page, { startseite: false });
    const antwort = await page.request.post(api, { data: await daten(page.request) });
    expect(antwort.ok(), `Seeding ${liste}: ${antwort.status()} ${await antwort.text()}`).toBe(
      true,
    );
    const { id } = (await antwort.json()) as { id: number };

    const gemessen: string[] = [];
    const je = new Map<string, number>();

    for (const [schirm, groesse] of [
      ['Fükw', FUEKW],
      ['Handschirm', HANDSCHIRM],
    ] as const) {
      await page.setViewportSize(groesse);
      for (const { dichte, soll } of STAFFEL) {
        await ladeInDichte(page, pfad(id), dichte);

        const links = page
          .locator('[data-lfh="seitenkopf"] .lfh-seitenkopf__pfad')
          .locator('.ant-breadcrumb-item a');
        await expect(links).toHaveCount(PFAD_LINKS);
        await expect(links.first()).toHaveText('Einsätze');
        await expect(links.last()).toHaveText(liste);
        const kleinstes = await alleHaltenStufe(
          links,
          soll,
          `Pfad-Link ${liste} (${schirm}, ${dichte})`,
          PFAD_LINKS,
        );
        for (let i = 0; i < PFAD_LINKS; i += 1) {
          await expect(links.nth(i)).toHaveCSS('font-size', PFAD_SCHRIFT);
        }

        je.set(`${dichte} ${schirm}`, kleinstes);
        gemessen.push(`${schirm} ${dichte} (Soll ≥ ${soll}): Pfad-Link ${kleinstes}`);
      }
    }

    gegenprobe(je, 'Fükw');
    gegenprobe(je, 'Handschirm');
    test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
  });
}

// ── Einheiten-Detailroute ───────────────────────────────────────────────────────────
// Verwaltung → Führungsfunktionen (LFH-549): das Label ist eine Inline-Angabe, ihr Bearbeiten-Knopf
// ist das Bedienziel jeder Zeile. Gemessen wird er als Admin (nur dort ist er ein Ziel).
/**
 * Wirksame Trefffläche eines Ziels (LLH-1798): wie weit trifft ein Tipp um die Mitte noch das Ziel
 * oder eines seiner Kinder? Die Box allein täuscht, wo die Fläche bewusst aus dem Layout ragt
 * (Hinweis-Kreuz, Kreuz des ETB-Entwurfstabs); sie träfe ein darüberliegendes Element.
 */
async function wirksameFlaeche(ziel: Locator): Promise<{ breite: number; hoehe: number }> {
  return ziel.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const mx = r.left + r.width / 2;
    const my = r.top + r.height / 2;
    const trifft = (x: number, y: number) => {
      const t = document.elementFromPoint(x, y);
      return t != null && (t === el || el.contains(t));
    };
    const weit = (dx: number, dy: number) => {
      let n = 0;
      while (n < 120 && trifft(mx + dx * (n + 1), my + dy * (n + 1))) n += 1;
      return n;
    };
    return { breite: weit(-1, 0) + weit(1, 0) + 1, hoehe: weit(0, -1) + weit(0, 1) + 1 };
  });
}

// Spec `einsatztauglichkeit-layout`, „Schließen-Kreuz eines Hinweises“ und „Kurzer Link im
// Ortspfad“ (LLH-1798). Der Hinweis: Deeplink auf einen Posten, den es nicht gibt. Höhenneutral
// heißt: ohne den Boden des Kreuzes (Stil im Browser zurückgenommen) ist der Hinweis gleich hoch.
test('Hinweis-Kreuz und kurzer Ortspfad-Link folgen der kleinen Steuerhöhe 24 / 48 / 72 px auf beiden Achsen (LLH-1798)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 Restziele ${Date.now()}`);
  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    const boden = BODEN_MENUE[dichte];

    await ladeInDichte(page, `/einsaetze/${einsatzId}/material?material=999999`, dichte);
    const hinweis = page.locator('[data-lfh="deeplink-hinweis"]');
    await expect(hinweis).toContainText('Posten #999999 gibt es nicht (mehr)');
    const kreuz = hinweis.getByRole('button', { name: 'Hinweis schließen' });
    const flaeche = await wirksameFlaeche(kreuz);
    expect(
      Math.min(flaeche.breite, flaeche.hoehe),
      `Hinweis-Kreuz (${dichte}): wirksam ${flaeche.breite}×${flaeche.hoehe}, Soll ≥ ${boden}`,
    ).toBeGreaterThanOrEqual(boden - 1);
    const mitBoden = (await hinweis.boundingBox())!.height;
    await kreuz.evaluate((el: HTMLElement) => {
      el.style.minWidth = '0';
      el.style.minHeight = '0';
      el.style.marginBlock = '0';
    });
    const ohneBoden = (await hinweis.boundingBox())!.height;
    expect(
      Math.abs(mitBoden - ohneBoden),
      `Hinweis (${dichte}) mit Boden ${mitBoden}px, ohne ${ohneBoden}px`,
    ).toBeLessThanOrEqual(SUBPIXEL);

    await ladeInDichte(page, `/einsaetze/${einsatzId}/etb/druck`, dichte);
    const etb = page
      .locator('[data-lfh="seitenkopf"] .lfh-seitenkopf__pfad .ant-breadcrumb-item a:visible')
      .filter({ hasText: /^ETB$/ });
    await expect(etb).toHaveCount(1);
    const kasten = (await etb.boundingBox())!;
    expect(
      kasten.width,
      `Ortspfad-Link „ETB“ (${dichte}): ${kasten.width}px breit, Soll ≥ ${boden}`,
    ).toBeGreaterThanOrEqual(boden - SUBPIXEL);
    await expect(etb).toHaveCSS('font-size', PFAD_SCHRIFT);

    gemessen.push(
      `${dichte}: Kreuz ${flaeche.breite}×${flaeche.hoehe}, Hinweis ${mitBoden}/${ohneBoden}, „ETB“ ${kasten.width}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Führungsfunktionen: der Bearbeiten-Knopf je Zeile hält 30 / 48 / 72 px', async ({ page }) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, '/admin/stammdaten/fuehrungsfunktionen', dichte);
    const knoepfe = page
      .getByRole('main')
      .getByRole('button', { name: /^Bezeichnung .+ bearbeiten$/ });
    // EL, S1–S6, Führungshilfspersonal, Fachberater — S7 ist ohne Schalter nicht bearbeitbar.
    // Auf den geladenen Katalog wartet `alleHaltenStufe` selbst (`mindestensKnoten`).
    const kleinstes = await alleHaltenStufe(knoepfe, soll, `Bezeichnung bearbeiten (${dichte})`, 9);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${kleinstes}px`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// Profil → „Zweiten Faktor einrichten“ (LFH-763): die Kopieraktion neben dem Schlüssel. antds
// `Typography copyable` maß hier 15 × 13 px in jeder Stufe; `KopierbarerText` trägt einen echten
// Knopf. Eigenes Konto, damit das unbestätigte Geheimnis nicht am Admin hängt.
test('Profil: die Kopieraktion des Schlüssels zum zweiten Faktor hält 30 / 48 / 72 px in beiden Achsen', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const konto = await benutzerAnlegen(page, 'fuehrungskraft');
  await wechsleZu(page, konto);
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, '/profil', dichte);
    await page.getByRole('button', { name: 'Zweiten Faktor einrichten' }).click();
    // Die Einrichtung verlangt das aktuelle Passwort (LFH-1013).
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Aktuelles Passwort').fill(konto.passwort);
    await dialog.getByRole('button', { name: /Weiter/ }).click();
    const knopf = page.getByRole('button', { name: 'Schlüssel kopieren', exact: true });
    const hoehe = await haeltStufe(knopf, soll, `Schlüssel kopieren (${dichte})`);
    const breite = (await knopf.boundingBox())!.width;
    expect(
      breite,
      `Schlüssel kopieren (${dichte}, ${breite}px breit, Soll ≥ ${soll})`,
    ).toBeGreaterThanOrEqual(soll - SUBPIXEL);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${breite} × ${hoehe}px`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// Zeilenauslöser, Zuordnungszeilen und Aktionsabstände, im Browser gemessen. Seit LLH-1036 hat
// die Einheit-Ansicht kein Formular mehr: jede Angabe steht als Auslöser an ihrer Zeile, die
// Eingaben erscheinen erst beim Öffnen und werden dann mitgemessen.

test('Einheit: Zeilenauslöser und Zuordnungszeilen halten 30 / 48 / 72 px und den Aktionsabstand', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const { pfad, namen } = await einheitMitZuordnungen(page);
  const messwerte: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, pfad, dichte);
    await detailBereit(page);
    // Je Reiter gemessen (LLH-2542): nur der gezeigte Reiter hat Flächen.
    const zeige = reiterWechsler(page, 'Angaben');
    const main = page.getByRole('main');
    const ziele: { name: string; ziel: Locator; reiter: EinheitReiter }[] = kopfFelder(page).map(
      ({ name, huelle }) => ({ name, ziel: huelle, reiter: 'Angaben' as const }),
    );
    const zuordnung = zuordnungsZiele(page, namen);
    let kleinsteZeile = Infinity;
    let kleinsterAbstand = Infinity;
    for (const { name, zeile, reiter } of zuordnung.zeilen) {
      await zeige(reiter);
      // Die Zeile trägt minHeight; die Schaltflächen darin sind eigene Bedienziele.
      kleinsteZeile = Math.min(kleinsteZeile, await haeltStufe(zeile, soll, `${name} (${dichte})`));
    }
    for (const { name, ziel, reiter } of zuordnung.ziele) ziele.push({ name, ziel, reiter });
    // Gesperrt (die Kraft sitzt schon) hält er dieselbe Stufe (LLH-1267).
    ziele.push({
      name: 'Personal der Einheit übernehmen',
      ziel: zuordnung.uebernehmen,
      reiter: 'Besatzung',
    });
    if (dichte !== 'kompakt') {
      for (const { name, aktion, auswahl, reiter } of zuordnung.stapel) {
        await zeige(reiter);
        // Abstand ab letzter wirklicher Trefffläche, nicht ab der gepolsterten Zeilenhülle.
        const knopf = (await aktion.boundingBox())!;
        const feld = (await auswahl.boundingBox())!;
        const abstand = feld.y - (knopf.y + knopf.height);
        kleinsterAbstand = Math.min(kleinsterAbstand, abstand);
        expect(abstand, `${name}: Abstand Aktion/Zuordnung ${dichte}`).toBeGreaterThanOrEqual(
          (dichte === 'handschuh' ? 16 : 8) - SUBPIXEL,
        );
      }
    }
    for (const knopf of ['Einheit auflösen', 'Einheit stornieren']) {
      ziele.push({
        name: knopf,
        ziel: zuordnungsKarte(page, 'Einheit auflösen oder stornieren').getByRole('button', {
          name: knopf,
          exact: true,
        }),
        reiter: 'Angaben',
      });
    }
    // 12 Angaben (LLH-1134: „Telefon und weitere Verbindungen“ statt Kommunikationsmittel und
    // Erreichbarkeit), 8 Zuordnungsziele (Material: „Ausgeben“ und ⋮, LLH-1924), „Personal der
    // Einheit übernehmen“, „Einheit auflösen“ und „Einheit stornieren“ (LLH-1881).
    expect(ziele).toHaveLength(23);
    let minimum = Infinity;
    const miss = async (name: string, ziel: Locator) => {
      const hoehe = await haeltStufe(ziel, soll, `${name} (${dichte})`);
      const breite = (await ziel.boundingBox())!.width;
      expect(breite, `${name} (${dichte}): Breite`).toBeGreaterThanOrEqual(soll - SUBPIXEL);
      minimum = Math.min(minimum, hoehe, breite);
    };
    for (const { name, ziel, reiter } of ziele) {
      await zeige(reiter);
      await miss(name, ziel);
    }
    const checkReihen = async (reihen: Locator[][], stufe: string) => {
      for (const [links, rechts] of reihen) {
        const a = (await links.boundingBox())!;
        const b = (await rechts.boundingBox())!;
        const abstand = Math.max(b.x - a.x - a.width, b.y - a.y - a.height);
        kleinsterAbstand = Math.min(kleinsterAbstand, abstand);
        expect
          .soft(abstand, `Aktionsabstand ${stufe}: ${links} → ${rechts}`)
          .toBeGreaterThanOrEqual((stufe === 'handschuh' ? 16 : 8) - SUBPIXEL);
      }
    };
    // Nachbarn auf einer Zeile: FMS-Wahl, „Personal der Einheit übernehmen“ und das ⋮, die beiden
    // Auswahlfelder, alle im Reiter Besatzung.
    if (dichte !== 'kompakt') {
      await zeige('Besatzung');
      await checkReihen(zuordnung.reihen, dichte);
    }

    await zeige('Angaben');
    // Geöffnete Zeilen: die drei Zahlenfelder der Soll-Stärke, Sprechgruppen samt Schnellerfassung.
    await zeilenAusloeser(page, 'Soll-Stärke').click();
    const staerke = ['Führer', 'Unterführer', 'Mannschaft'].map((name) =>
      main
        .locator('.ant-input-number')
        .filter({ has: page.getByRole('spinbutton', { name, exact: true }) }),
    );
    for (const [i, feld] of staerke.entries()) await miss(`Soll-Stärke Feld ${i + 1}`, feld);
    if (dichte !== 'kompakt') {
      await checkReihen(
        [
          [staerke[0], staerke[1]],
          [staerke[1], staerke[2]],
        ],
        dichte,
      );
    }
    await main.getByRole('button', { name: 'Bearbeitung von Soll-Stärke abbrechen' }).click();

    await zeilenAusloeser(page, 'Sprechgruppen').click();
    const picker = main
      .locator('.ant-select')
      .filter({ has: page.getByRole('combobox', { name: 'Sprechgruppen', exact: true }) });
    const neueSprechgruppe = main.getByRole('button', { name: /neue Sprechgruppe anlegen$/ });
    await miss('Sprechgruppen-Auswahl', picker);
    await miss('neue Sprechgruppe anlegen', neueSprechgruppe);
    if (dichte !== 'kompakt') await checkReihen([[picker, neueSprechgruppe]], dichte);
    await neueSprechgruppe.click();
    const bezeichnung = main.getByRole('textbox', { name: 'Neue Bezeichnung', exact: true });
    const betriebsart = main
      .locator('.ant-select')
      .filter({ has: page.getByRole('combobox', { name: 'Neue Betriebsart', exact: true }) });
    const anlegen = main.getByRole('button', { name: 'Anlegen', exact: true });
    const abbrechen = main.getByRole('button', { name: 'Abbrechen', exact: true });
    for (const feld of [bezeichnung, betriebsart, anlegen, abbrechen]) {
      await miss('Sprechgruppen-Schnellerfassung', feld);
    }
    if (dichte !== 'kompakt') {
      const reihe = [bezeichnung, betriebsart, anlegen, abbrechen];
      for (let i = 1; i < reihe.length; i++) {
        const a = (await reihe[i - 1].boundingBox())!;
        const b = (await reihe[i].boundingBox())!;
        const abstand = Math.max(b.x - a.x - a.width, b.y - a.y - a.height);
        kleinsterAbstand = Math.min(kleinsterAbstand, abstand);
        expect
          .soft(abstand, `Sprechgruppen-Feldabstand ${dichte}, Paar ${i}`)
          .toBeGreaterThanOrEqual((dichte === 'handschuh' ? 16 : 8) - SUBPIXEL);
      }
    }
    await abbrechen.click();
    messwerte.push(
      `${dichte}: ${ziele.length} Grundziele + 3 Stärkefelder + 2 Sprechgruppenziele + 4 Schnellerfassungsfelder, kleinste Achse ${minimum.toFixed(2)}px, Zuordnungszeile ${kleinsteZeile}px${dichte !== 'kompakt' ? `, Abstand ${kleinsterAbstand}px` : ''}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: messwerte.join(' | ') });
});

test('Einheit Selbstbeweis: feste Kompaktgröße fällt trotz aktiver Handschuhstufe durch', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const { pfad } = await einheitMitZuordnungen(page);
  await ladeInDichte(page, pfad, 'handschuh');
  await detailBereit(page);
  const name = zeilenAusloeser(page, 'Name');
  await haeltStufe(name, 72, 'Handschuhauslöser vor Mutation');
  await name.evaluate((el) => el.setAttribute('data-e2e-kompakt', 'true'));
  const mutation = await page.addStyleTag({
    content:
      '[data-e2e-kompakt] { height: 30px !important; min-height: 30px !important; max-height: 30px !important; font-size: 13px !important; line-height: 1.5 !important; padding-block: 0 !important; transition: none !important; }',
  });
  await expect(page.locator('html')).toHaveAttribute('data-dichte', 'handschuh');
  expect((await name.boundingBox())!.height).toBe(30);
  await expect(haeltStufe(name, 72, 'Feste Kompaktgröße')).rejects.toThrow(/Feste Kompaktgröße/);
  await mutation.evaluate((el) => el.parentNode?.removeChild(el));
  // Die Wiederherstellung durchläuft wieder den normalen Dichte-Übergang.
  await expect
    .poll(async () => (await name.boundingBox())!.height)
    .toBeGreaterThanOrEqual(72 - SUBPIXEL);
  await haeltStufe(name, 72, 'Handschuhauslöser nach Wiederherstellung');
});

// Arbeitsplatz der Einheit (LLH-2542): was um die Reiter herum steht. Die Gliederung links, die
// Reiter, die Personen rechts mit Suche, Filter und „→ Einheit“, der Fuß. Bei 1440 px stehen in
// kompakt alle drei Spalten nebeneinander, in 48 / 72 Gliederung und Personen als Seitenblätter.

test('Arbeitsplatz der Einheit: Gliederung, Reiter, Personen und Fuß halten 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await anmelden(page, { startseite: false });
  const { pfad, namen } = await einheitMitZuordnungen(page);
  const messwerte: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, pfad, dichte);
    await detailBereit(page);
    const main = page.getByRole('main');
    const fuss = main.locator('[data-lfh="einheit-fuss"]');
    // In 48 / 72 gilt die Tablet-Form (LLH-2544): Gliederung und Personen sind Seitenblätter,
    // gemessen wird darin; die Leiste, die sie öffnet, hält die Staffel selbst.
    const tablet = dichte !== 'kompakt';
    const leiste = main.locator('[data-lfh="arbeitsplatz-blaetter"]');
    const blatt = (name: string) => page.getByRole('dialog', { name });
    const gliederung = tablet ? page.locator('[data-lfh="arbeitsplatz-blatt-gliederung"]') : main;
    const personen = tablet
      ? page.locator('[data-lfh="arbeitsplatz-blatt-personen"]')
      : main.getByRole('complementary', { name: 'Personen' });
    const ziele: { name: string; ziel: Locator; vorher?: () => Promise<void> }[] = [
      ...(['Besatzung', 'Angaben', 'Material', 'Zeitachse'] as const).map((reiter) => ({
        name: `Reiter ${reiter}`,
        ziel: main.getByRole('tab', { name: reiter, exact: true }),
      })),
      ...['Untereinheit bilden', 'Ablösen', 'Auflösen', 'Zur Tafel'].map((knopf) => ({
        name: `Fuß: ${knopf}`,
        ziel: fuss.getByRole('button', { name: knopf, exact: true }),
      })),
      ...(tablet
        ? [
            {
              name: 'Leiste: Gliederung',
              ziel: leiste.getByRole('button', { name: 'Gliederung' }),
            },
            { name: 'Leiste: Personen', ziel: leiste.getByRole('button', { name: /^Personen/ }) },
          ]
        : []),
      {
        name: 'Gliederung: Einheit',
        ziel: gliederung
          .locator('[data-lfh="gliederung-einheit"]')
          .filter({ hasText: 'Messzug 446' }),
        vorher: tablet
          ? async () => {
              await leiste.getByRole('button', { name: 'Gliederung' }).click();
              await expect(blatt('Gliederung')).toBeVisible();
            }
          : undefined,
      },
      {
        name: 'Personen suchen',
        ziel: personen.locator('.ant-input-affix-wrapper'),
        vorher: tablet
          ? async () => {
              await page.keyboard.press('Escape');
              await expect(blatt('Gliederung')).toBeHidden();
              await leiste.getByRole('button', { name: /^Personen/ }).click();
              await expect(blatt('Personen für Messzug 446')).toBeVisible();
            }
          : undefined,
      },
      { name: 'Filter Frei', ziel: personen.getByRole('radio', { name: /^Frei/ }) },
      {
        name: '→ Einheit',
        ziel: personen.getByRole('button', { name: `${namen.personal} frei nach Messzug 446` }),
      },
    ];
    let minimum = Infinity;
    for (const { name, ziel, vorher } of ziele) {
      await vorher?.();
      const hoehe = await haeltStufe(ziel, soll, `${name} (${dichte})`);
      const breite = (await ziel.boundingBox())!.width;
      expect(breite, `${name} (${dichte}): Breite`).toBeGreaterThanOrEqual(soll - SUBPIXEL);
      minimum = Math.min(minimum, hoehe, breite);
    }
    if (tablet) {
      await page.keyboard.press('Escape');
      await expect(blatt('Personen für Messzug 446')).toBeHidden();
    }
    messwerte.push(`${dichte}: ${ziele.length} Ziele, kleinste Achse ${minimum.toFixed(2)}px`);
  }
  test.info().annotations.push({ type: 'messwert', description: messwerte.join(' | ') });
});

// Modulsperre per Override als eigene Achse (`e2e/AGENTS.md`, LFH-820; LLH-1270): ohne Freigabe
// Personal fehlt die Besatzung, Fahrzeug und Person stehen flach, darüber „Ohne Besatzung · Modul
// Personal gesperrt“ (LLH-1036 D5). Der Admin ist nie gesperrt und sieht diesen Zweig nie; er sät,
// Beobachter und Führungspersonal messen, je auf Fükw und Handschirm.

for (const rolle of ['beobachter', 'fuehrungspersonal'] as const) {
  for (const viewport of [FUEKW, HANDSCHIRM]) {
    test(`Einheit (${rolle === 'beobachter' ? 'Beobachter' : 'Führungspersonal'}, Modulsperre Personal) bei ${viewport.width}px: flache Zeilen und verbleibende Ziele halten 30 / 48 / 72 px`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize(viewport);
      await anmelden(page, { startseite: false });
      const { pfad, namen } = await seedEinheitPersonalGesperrt(page, rolle);
      const je = new Map<string, number>();
      const messwerte: string[] = [];
      for (const { dichte, soll } of STAFFEL) {
        await ladeInDichte(page, pfad, dichte);
        await checkGesperrtReady(page, rolle);
        const gesperrt = zuordnungTargetsGesperrt(page, namen, rolle);
        // Je Reiter gemessen (LLH-2542); checkGesperrtReady endet auf „Angaben“.
        const zeige = reiterWechsler(page, 'Angaben');
        const ziele: { name: string; ziel: Locator; reiter: EinheitReiter }[] = [];
        if (rolle === 'fuehrungspersonal') {
          for (const { name, huelle } of kopfFelder(page)) {
            ziele.push({ name, ziel: huelle, reiter: 'Angaben' });
          }
          for (const knopf of ['Einheit auflösen', 'Einheit stornieren']) {
            ziele.push({
              name: knopf,
              ziel: zuordnungsKarte(page, 'Einheit auflösen oder stornieren').getByRole('button', {
                name: knopf,
                exact: true,
              }),
              reiter: 'Angaben',
            });
          }
        }
        for (const { name, ziel, reiter } of gesperrt.ziele) ziele.push({ name, ziel, reiter });
        // Beobachter: nur der Funkrufname. Führungspersonal: 12 Angaben, „Einheit auflösen“,
        // „Einheit stornieren“ (LLH-1881) und sieben Zuordnungsziele (Material: „Ausgeben“ und ⋮,
        // LLH-1924); „Person zuordnen …“ zählt als gesperrtes Ziel extra.
        expect(ziele).toHaveLength(rolle === 'beobachter' ? 1 : 21);

        let kleinsteZeile = Infinity;
        for (const { name, zeile, reiter } of gesperrt.zeilen) {
          await zeige(reiter);
          kleinsteZeile = Math.min(
            kleinsteZeile,
            await haeltStufe(zeile, soll, `${name} (${dichte})`),
          );
        }
        je.set(`${dichte} Zeile`, kleinsteZeile);
        let minimum = Infinity;
        for (const { name, ziel, reiter } of ziele) {
          await zeige(reiter);
          const hoehe = await haeltStufe(ziel, soll, `${name} (${dichte})`);
          const breite = (await ziel.boundingBox())!.width;
          expect(breite, `${name} (${dichte}): Breite`).toBeGreaterThanOrEqual(soll - SUBPIXEL);
          minimum = Math.min(minimum, hoehe, breite);
          if (name === 'Funkrufname (Link)') je.set(`${dichte} Funkrufname`, hoehe);
        }
        for (const { name, ziel, feld, reiter } of gesperrt.gesperrt) {
          await zeige(reiter);
          // Gesperrt statt versteckt: ein gesperrtes Ziel ist ein sichtbares Ziel.
          await expect(feld, `Vorbedingung: ${name}`).toBeDisabled();
          minimum = Math.min(minimum, await haeltStufe(ziel, soll, `${name} (${dichte})`));
        }

        let kleinsterAbstand = Infinity;
        if (dichte !== 'kompakt') {
          const boden = dichte === 'handschuh' ? 16 : 8;
          await zeige('Besatzung');
          for (const [links, rechts] of gesperrt.reihen) {
            const a = (await links.boundingBox())!;
            const b = (await rechts.boundingBox())!;
            const abstand = Math.max(b.x - a.x - a.width, b.y - a.y - a.height);
            kleinsterAbstand = Math.min(kleinsterAbstand, abstand);
            expect
              .soft(abstand, `Aktionsabstand ${dichte}: ${links} → ${rechts}`)
              .toBeGreaterThanOrEqual(boden - SUBPIXEL);
          }
          for (const { name, aktion, auswahl, reiter } of gesperrt.stapel) {
            await zeige(reiter);
            const knopf = (await aktion.boundingBox())!;
            const feld = (await auswahl.boundingBox())!;
            const abstand = feld.y - (knopf.y + knopf.height);
            kleinsterAbstand = Math.min(kleinsterAbstand, abstand);
            expect(abstand, `${name}: Abstand Aktion/Zuordnung ${dichte}`).toBeGreaterThanOrEqual(
              boden - SUBPIXEL,
            );
          }
        }
        messwerte.push(
          `${dichte} (Soll ≥ ${soll}): ${ziele.length + gesperrt.gesperrt.length} Ziele, kleinste Achse ${minimum.toFixed(2)}px, flache Zeile ${kleinsteZeile}px` +
            (Number.isFinite(kleinsterAbstand) ? `, Abstand ${kleinsterAbstand}px` : ''),
        );
      }
      gegenprobe(je, 'Zeile');
      gegenprobe(je, 'Funkrufname');
      test.info().annotations.push({ type: 'messwert', description: messwerte.join(' | ') });
    });
  }
}

// Sperrzweig der Kräfte-Seiten (LLH-1462), dieselbe Achse wie die Einheit-Ansicht darüber: ein
// Nachbarmodul per Override gesperrt, je Seite steht der Grund sichtbar und die gesperrte Liste
// wird nicht abgefragt (Vorbedingung, `kraefte-sperre-fixture.ts`). Gemessen wird, was der Rolle
// bleibt; ein gesperrtes Ziel ist ein sichtbares Ziel und hält die Stufe wie ein freies.

for (const szenario of SPERR_SZENARIEN) {
  for (const seite of szenario.seiten) {
    for (const rolle of ['beobachter', 'fuehrungspersonal'] as const) {
      test(`${seite.name} (${rolle === 'beobachter' ? 'Beobachter' : 'Führungspersonal'}, Modulsperre ${szenario.name}): verbleibende Ziele halten 30 / 48 / 72 px`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        await page.setViewportSize(FUEKW);
        await anmelden(page, { startseite: false });
        const sperre = await seedKraefteGesperrt(page, szenario.module, rolle);
        const messwerte: string[] = [];
        for (const { dichte, soll } of STAFFEL) {
          await ladeInDichte(page, seite.pfad(sperre), dichte);
          await sperrzweigSteht(page, seite, sperre);
          let minimum = Infinity;
          const ziele = seite
            .ziele(page, rolle)
            .filter((z) => !z.nurIn || z.nurIn.includes(dichte));
          for (const { name, ziel, gesperrt, mindestens } of ziele) {
            const titel = `${seite.name}: ${name} (${dichte})`;
            const hoehe = mindestens
              ? await alleHaltenStufe(ziel, soll, titel, mindestens)
              : gesperrt
                ? await gesperrtHaeltStufe(ziel, soll, titel)
                : await haeltStufe(ziel, soll, titel);
            minimum = Math.min(minimum, hoehe);
          }
          messwerte.push(
            `${seite.name} ${dichte} (Soll ≥ ${soll}): ${ziele.length} Ziele, kleinste ${minimum}px`,
          );
        }
        // Auch die Messung selbst (Dichtewechsel, Neuladen) fragt keine gesperrte Liste ab.
        expect(sperre.verboten, `${seite.name}: keine gesperrte Liste abgefragt`).toEqual([]);
        test.info().annotations.push({ type: 'messwert', description: messwerte.join(' | ') });
      });
    }
  }
}

// ── Einsatz-Navigationsrahmen ───────────────────────────────────────────────────────
//
// Der Rahmen steht auf JEDER Einsatzroute und hat zwei Gestalten (Weiche an antds `lg`):
// oberhalb Rail + Modul-Panel inline, darunter dieselbe Navigation als Akkordeon im Drawer.
// Beide brauchen einen eigenen Durchgang mit eigenem Viewport.
//
// Der Drawer ist nur als DRAWER-NUTZUNG eine benannte Ausnahme, nicht auf der Dichteachse,
// und wird deshalb mitgemessen:
//  (1) Die Modulzeilen im Drawer folgen der Staffel: `mindestTrefflaeche={48}` wird per
//      `Math.max` mit `controlHeight` verrechnet (mit `??` deckelte es `handschuh` auf 48).
//  (2) Akkordeon-Kopf und Drawer-Schließer ebenso — bis LFH-384 standen sie fest auf 48 und
//      unterschritten `handschuh` um 24 px. Der Schließer ist icon-only, deshalb beide Achsen.

test('Navigationsrahmen inline: Rail, Modul-Panel, Einsatz-Kopfzeile und Kommandopalette folgen der Staffel', async ({
  page,
}) => {
  // Drei Stufen mit je einem Neuladen plus drei Paletten-Öffnungen.
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const name = `E2E Gate3 ${Date.now()} Rahmen`;
  const einsatzId = await einsatzAnlegen(page, name);

  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    // `…/personal` öffnet die Kategorie „Kräfte & Mittel": das Panel trägt ohne Klick fünf Module.
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal`, dichte);

    // Wache: der INLINE-Rahmen steht und der Drawer ist nicht im Baum — sonst wäre der Test
    // auch grün, wenn er versehentlich den Drawer misst.
    const rail = page.getByRole('navigation', { name: 'Kategorien' });
    await expect(rail, 'der inline-Rahmen steht am Fükw-Maß').toBeVisible();
    await expect(page.getByRole('button', { name: 'Navigation öffnen' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // (a) Kategorie-Rail — sechs Kategorien als Mindestmenge.
    const railZiel = await alleHaltenStufe(
      rail.locator('a, button'),
      BODEN.mitA1Boden[dichte],
      `Kategorie-Ziel (${dichte})`,
      6,
    );
    // Die Rail-Spalte ist fest; in `handschuh` muss sie mitwachsen, sonst bleibt das Ziel
    // 59 px breit (LFH-384). Ein Ziel genügt — alle teilen dieselbe Spaltenbreite.
    const railBreite = (await rail.locator('a, button').first().boundingBox())!.width;
    expect(
      railBreite,
      `Kategorie-Ziel (${dichte}, gemessen ${railBreite}px breit, Soll ≥ ${BODEN.mitA1Boden[dichte]})`,
    ).toBeGreaterThanOrEqual(BODEN.mitA1Boden[dichte] - SUBPIXEL);

    // (b) Modul-Panel — fünf freigegebene Module der Kategorie „Kräfte & Mittel".
    const panel = page.locator('[data-lfh="modul-panel"]');
    await expect(panel, 'das Modul-Panel steht am Fükw-Maß').toHaveCount(1);
    const panelZeile = await alleHaltenStufe(
      panel.locator('a, button'),
      BODEN.staffel[dichte],
      `Modul-Panel-Zeile (${dichte})`,
      5,
    );

    // (c) die Einsatz-Kopfzeile. Genau EINE (`EinsatzLayout` rendert seinen eigenen
    // `<Header>`); sonst wären die Kopfzeilen-Locator unten still mehrdeutig.
    const kopf = page.locator('.ant-layout-header');
    await expect(kopf, 'genau eine Kopfzeile auf der Einsatzroute').toHaveCount(1);
    // Der Einsatz-Wechsler über sein `title`: sein `DownOutlined` bringt ein englisches
    // `aria-label` mit, das im zugänglichen Namen stünde („… down").
    const wechsler = await haeltStufe(
      kopf.locator(`button[title="${name}"]`),
      BODEN.staffel[dichte],
      `Einsatz-Wechsler (${dichte})`,
    );
    // Alarm-Knöpfe per Regex: ihr Name trägt den ZUSTAND (Browser-Berechtigung, Tonfreigabe),
    // ein exakter Name pinnte eine Umgebung.
    const desktop = await haeltStufe(
      kopf.getByRole('button', { name: /^Benachrichtigung / }),
      BODEN.staffel[dichte],
      `Alarm-Knopf Benachrichtigung (${dichte})`,
    );
    const ton = await haeltStufe(
      kopf.getByRole('button', { name: /^Ton / }),
      BODEN.staffel[dichte],
      `Alarm-Knopf Ton (${dichte})`,
    );
    // Ab `lg` hängt der Suchzugang allein an `controlHeight` — hier die Staffel, nicht der A1-Boden.
    const suchen = await haeltStufe(
      kopf.getByRole('button', { name: 'Suchen', exact: true }),
      BODEN.staffel[dichte],
      `Suchzugang (${dichte})`,
    );
    const benutzer = await haeltStufe(
      kopf.getByRole('button', { name: 'Benutzermenü', exact: true }),
      BODEN.benutzermenue[dichte],
      `Benutzermenü (${dichte})`,
    );

    // (d) die `role="option"`-Zeilen der Kommandopalette. Bei leerer Suche steht die
    // Startansicht; `boundingBox()` misst auch Einträge, die der Kasten abschneidet.
    await kopf.getByRole('button', { name: 'Suchen', exact: true }).click();
    await expect(page.getByRole('listbox'), 'die Palette ist offen').toBeVisible();
    /**
     * Erst wenn die Einblendung durch ist — per KLASSENWACHE, kein Höhen-Poll. antds `Modal`
     * zoomt von `scale(0.2)` hoch, und `boundingBox()` liefert die transformierte Box. Ein
     * Höhen-Poll ist kein Riegel: im ersten Frame steht noch `transform: none` (volle Höhe),
     * erst danach greift die Skalierung. Die `ant-zoom`-Klasse verschwindet erst, wenn
     * rc-motion fertig ist.
     */
    await eingeblendet(page.getByRole('listbox'));
    /**
     * Auf die Listbox gescopt: `role="option"` vergibt auch jedes antd-`Select`-Dropdown.
     */
    const zeile = await alleHaltenStufe(
      page.getByRole('listbox').getByRole('option'),
      BODEN.staffel[dichte],
      `Palettenzeile (${dichte})`,
      5,
    );

    gemessen.push(
      `${dichte}: Rail ${railZiel}×${railBreite} (Soll ≥ ${BODEN.mitA1Boden[dichte]}), Panel ${panelZeile}, ` +
        `Wechsler ${wechsler}, Desktop ${desktop}, Ton ${ton}, Suchen ${suchen}, ` +
        `Benutzermenü ${benutzer} (Soll ≥ ${BODEN.benutzermenue[dichte]}), Palette ${zeile}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Globale Kopfzeile: Logo, Verwaltungs-Link, Suchzugang und Benutzermenü folgen der Staffel', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  // `/einsaetze` ist die Route von `AppLayout`, der zweiten Kopfzeile. Logo und
  // Verwaltungs-Link kommen nur dort vor.
  await anmelden(page, { startseite: false });

  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, '/einsaetze', dichte);

    const kopf = page.locator('.ant-layout-header');
    await expect(kopf, 'genau eine Kopfzeile auf der Einsatzauswahl').toHaveCount(1);

    const logo = await haeltStufe(
      kopf.getByRole('link', { name: 'lifeline-hub', exact: true }),
      BODEN.staffel[dichte],
      `Logo-Link (${dichte})`,
    );
    // Als `admin` ist die Verwaltung frei, also ein `<Link>`; gesperrt wäre sie kein Ziel,
    // und `toHaveCount(1)` sagt das laut.
    const verwaltung = await haeltStufe(
      kopf.getByRole('link', { name: 'Verwaltung', exact: true }),
      BODEN.staffel[dichte],
      `Verwaltungs-Link (${dichte})`,
    );
    const suchen = await haeltStufe(
      kopf.getByRole('button', { name: 'Suchen', exact: true }),
      BODEN.staffel[dichte],
      `Suchzugang (${dichte})`,
    );
    const benutzer = await haeltStufe(
      kopf.getByRole('button', { name: 'Benutzermenü', exact: true }),
      BODEN.benutzermenue[dichte],
      `Benutzermenü (${dichte})`,
    );

    gemessen.push(
      `${dichte}: Logo ${logo}, Verwaltung ${verwaltung}, Suchen ${suchen}, ` +
        `Benutzermenü ${benutzer} (Soll ≥ ${BODEN.benutzermenue[dichte]})`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Globale Kopfzeile (ohne Verwaltungsrecht): Logo, Suchzugang und Benutzermenü folgen auf 1024 px der Staffel', async ({
  page,
}) => {
  // LFH-435: der gesperrte Zweig von `GlobalLink` — gedämpfter Text, ab `lg` plus Tag „Keine
  // Berechtigung". Er ist breiter als der freie Link und teilt sich die Zeile mit dem
  // Suchzugang, der ab `lg` `width: 100%` bei `minWidth: 0` trägt: er wird nicht niedriger,
  // sondern SCHMALER. Deshalb misst dieser Test den Suchzugang auf beiden Achsen. 1024 px ist
  // das Führungs-Tablet, die engste Breite, auf der der Tag steht.
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  await anmelden(page, { startseite: false });
  // Ohne `org_rolle` gilt 'keiner'/'keine' — `darfVerwaltung` ist false. Mitglied eines
  // Einsatzes muss der Benutzer dafür nicht sein.
  await wechsleZu(page, await benutzerAnlegen(page, 'beobachter'));

  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, '/einsaetze', dichte);

    const kopf = page.locator('.ant-layout-header');
    await expect(kopf, 'genau eine Kopfzeile auf der Einsatzauswahl').toHaveCount(1);

    // ── VORBEDINGUNGEN: der gesperrte Zweig steht, und zwar in seiner breiten Form.
    await expect(
      page.getByRole('link', { name: 'Verwaltung' }),
      'Vorbedingung: kein freier Verwaltungs-Link — sonst misst der Test den Admin-Zweig',
    ).toHaveCount(0);
    // Präfix statt Wortlaut: ab `lg` trägt dasselbe Element den Tag mit.
    await expect(
      kopf.getByText(/^Verwaltung/),
      'Vorbedingung: der gedämpfte Eintrag steht (gesperrt statt versteckt)',
    ).toBeVisible();
    await expect(
      kopf.getByText('Keine Berechtigung'),
      'Vorbedingung: ab lg steht der Tag „Keine Berechtigung"',
    ).toHaveCount(1);

    // ── Die übrigen Kopfziele. Der gedämpfte Eintrag selbst ist kein Ziel.
    const logo = await haeltStufe(
      kopf.getByRole('link', { name: 'lifeline-hub', exact: true }),
      BODEN.staffel[dichte],
      `Logo-Link (${dichte})`,
    );
    const suchZiel = kopf.getByRole('button', { name: 'Suchen', exact: true });
    // Ab `lg` hängt der Suchzugang allein an `controlHeight` — die Staffel, nicht der A1-Boden.
    const suchen = await haeltStufe(suchZiel, BODEN.staffel[dichte], `Suchzugang (${dichte})`);
    const suchBreite = (await suchZiel.boundingBox())!.width;
    expect(
      suchBreite,
      `Suchzugang-Breite (${dichte}, gemessen ${suchBreite}px, Soll ≥ ${BODEN.staffel[dichte]}) — ` +
        'der gesperrte Verwaltungs-Eintrag darf ihn nicht zusammendrücken',
    ).toBeGreaterThanOrEqual(BODEN.staffel[dichte] - SUBPIXEL);
    const benutzer = await haeltStufe(
      kopf.getByRole('button', { name: 'Benutzermenü', exact: true }),
      BODEN.benutzermenue[dichte],
      `Benutzermenü (${dichte})`,
    );

    gemessen.push(
      `${dichte}: Logo ${logo}, Suchen ${suchen}×${suchBreite}, ` +
        `Benutzermenü ${benutzer} (Soll ≥ ${BODEN.benutzermenue[dichte]})`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Navigations-Drawer auf 390 px: Hamburger, Akkordeon-Kopf, Modulzeilen und Schließer folgen der Staffel', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Anmelden und Anlegen am Fükw-Maß, erst danach umstellen.
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Drawer`);
  await page.setViewportSize(HANDSCHIRM);

  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal`, dichte);

    // Wache: hier gilt der SCHMAL-Zweig — der inline-Rahmen ist weg, der Griff steht.
    await expect(page.getByRole('navigation', { name: 'Kategorien' })).toHaveCount(0);
    const hamburger = page.getByRole('button', { name: 'Navigation öffnen' });
    // Beide Achsen: der icon-only-Knopf setzt `width` UND `height` aus derselben Zahl.
    const griff = await haeltStufe(hamburger, BODEN.mitA1Boden[dichte], `Hamburger (${dichte})`);
    const griffBreite = (await hamburger.boundingBox())!.width;
    expect(
      griffBreite,
      `Hamburger-Breite (${dichte}, gemessen ${griffBreite}px, Soll ≥ ${BODEN.mitA1Boden[dichte]})`,
    ).toBeGreaterThanOrEqual(BODEN.mitA1Boden[dichte] - SUBPIXEL);

    await hamburger.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    // Am Handy steht der Suchzugang in der Navigation (LLH-1728, D3), mit der festen Trefffläche
    // des Griffs (`navGriffMass`, `Math.max(48, …)`); das Benutzermenü im Fuß hält die Staffel.
    const suchen = await haeltStufe(
      drawer.getByRole('button', { name: 'Suchen', exact: true }),
      BODEN.mitA1Boden[dichte],
      `Suchzugang schmal (${dichte})`,
    );
    await haeltStufe(
      drawer.getByRole('button', { name: 'Benutzermenü' }),
      BODEN.mitA1Boden[dichte],
      `Benutzermenü in der Navigation (${dichte})`,
    );
    const nav = drawer.getByRole('navigation', { name: 'Einsatz-Navigation' });
    await expect(nav).toBeVisible();

    // Kategorie-Köpfe tragen `aria-expanded`, Modulknöpfe nicht — das trennt die zwei
    // Verträge ohne Strukturselektor.
    const koepfe = nav.locator('button[aria-expanded]');
    const kopfHoehe = await alleHaltenStufe(
      koepfe,
      BODEN.mitA1Boden[dichte],
      `Akkordeon-Kopf (${dichte})`,
      6,
    );
    // Die Route hat „Kräfte & Mittel" aufgeklappt — fünf Module stehen ohne Klick da.
    const modulZeile = await alleHaltenStufe(
      nav.locator('a, button:not([aria-expanded])'),
      BODEN.mitA1Boden[dichte],
      `Drawer-Modulzeile (${dichte})`,
      5,
    );
    const schliesserZiel = drawer.locator('.ant-drawer-close');
    const schliesser = await haeltStufe(
      schliesserZiel,
      BODEN.mitA1Boden[dichte],
      `Drawer-Schließer (${dichte})`,
    );
    const schliesserBreite = (await schliesserZiel.boundingBox())!.width;
    expect(
      schliesserBreite,
      `Drawer-Schließer-Breite (${dichte}, gemessen ${schliesserBreite}px, Soll ≥ ${BODEN.mitA1Boden[dichte]})`,
    ).toBeGreaterThanOrEqual(BODEN.mitA1Boden[dichte] - SUBPIXEL);

    gemessen.push(
      `${dichte}: Hamburger ${griff}×${griffBreite}, Suchen ${suchen} ` +
        `(Soll ≥ ${BODEN.mitA1Boden[dichte]}), Modulzeile ${modulZeile}, ` +
        `Akkordeon-Kopf ${kopfHoehe}, Schließer ${schliesser}×${schliesserBreite}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Seite „Kräfte“ und Verdichtungszeile ─────────────────────────────────────────────
//
// DER UMSCHALTER der Ansicht ist die `Segmentleiste` (LFH-973): jedes Segment ist ein eigenes Ziel
// und hält die Staffel selbst, die Fuge zwischen den Zellen bleibt 1 px. Die Felder der
// Fragezeile (LLH-2540; in 48 / 72 drei, LLH-2544) halten `controlHeight` als Mindesthöhe.

/** Die Ziele, die jede Rolle auf der Seite „Kräfte“ hat: Ansicht und Fragen. */
async function kraefteZiele(page: Page, soll: number, dichte: string) {
  // Tafel · Personen · Verlauf (LLH-2540, LLH-2297).
  const segmente = page.locator(
    '[data-lfh="seitenkopf-aktionen"] [data-lfh="segmentleiste"] button',
  );
  await expect(segmente).toHaveCount(3);
  const segment = await alleHaltenStufe(segmente, soll, `Ansicht-Segment (${dichte})`, 3);
  // In 48 / 72 gilt die Tablet-Form (LLH-2544): zwei Fragen und „Weitere Fragen“; kompakt
  // behält alle sechs.
  const anzahl = dichte === 'kompakt' ? 6 : 3;
  const fragen = page.locator('[data-lfh="fragezeile"] > button');
  await expect(fragen).toHaveCount(anzahl);
  const frage = await alleHaltenStufe(fragen, soll, `Frage (${dichte})`, anzahl);
  // Die Person unter „Nicht eingeteilt“ öffnet über „Ansehen“ ihre Ansicht (LLH-2559).
  const person = await haeltStufe(
    page.locator('[data-lfh="tafel-person-frei"]').first(),
    soll,
    `Person „Nicht eingeteilt“ (${dichte})`,
  );
  return { segment, frage, person };
}

test('Kräfte: Ansicht, Fragen und „Einheit bilden“ folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Meldebild`);

  // Ohne Kräfte stünde „Nicht eingeteilt“ nicht da.
  await anlegen(page, einsatzId, 'personnel', { adhoc: { name: 'Messkraft Gate3' } }, 'Personal');
  await anlegen(
    page,
    einsatzId,
    'vehicles',
    { adhoc: { funkrufname: 'Florian Musterstadt 1/44-1' } },
    'Fahrzeug',
  );

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/kraefteuebersicht`, dichte);
    await expect(page.locator('[data-lfh="kraefte-tafel"]')).toHaveCount(1);

    const { segment, frage, person } = await kraefteZiele(page, soll, dichte);
    const bilden = await haeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Einheit bilden', exact: true }),
      soll,
      `„Einheit bilden“ (${dichte})`,
    );

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Ansicht-Segment ${segment}, Frage ${frage}, ` +
        `Person ${person}, Einheit bilden ${bilden}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Kräfte (Beobachter): Ansicht und Fragen folgen der Staffel, Schreibziele fehlen', async ({
  page,
}) => {
  // LFH-435: der Nur-Lese-Zweig NIMMT WEG — „Einheit bilden“ und „In Lagebericht übernehmen“
  // fehlen. Einen Rechtehinweis gibt es hier nicht; der Zweig wird über die Abwesenheit belegt,
  // gemessen wird, was bleibt.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Meldebild Lesend`);
  await anlegen(page, einsatzId, 'personnel', { adhoc: { name: 'Messkraft Gate3' } }, 'Personal');
  await anlegen(
    page,
    einsatzId,
    'vehicles',
    { adhoc: { funkrufname: 'Florian Musterstadt 1/44-2' } },
    'Fahrzeug',
  );
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/kraefteuebersicht`, dichte);

    // Datenanker: die gesäten Kräfte sind angekommen (die freie Kraft steht unter „Nicht
    // eingeteilt“) — erst danach sagt eine Abwesenheit etwas.
    await expect(page.locator('[data-lfh="tafel-person-frei"]')).toHaveCount(1);

    // ── VORBEDINGUNGEN: die Schreibziele fehlen.
    await expect(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Einheit bilden', exact: true }),
      'Vorbedingung: ohne Schreibrecht kein „Einheit bilden“',
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'In Lagebericht übernehmen' }),
      'Vorbedingung: ohne Schreibrecht kein „In Lagebericht übernehmen“',
    ).toHaveCount(0);

    const { segment, frage, person } = await kraefteZiele(page, soll, dichte);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Ansicht-Segment ${segment}, Frage ${frage}, Person ${person}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Verdichtungszeile: der Meldebild-Link folgt der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Verdichtung`);

  // Die Zeile rendert `null`, solange nicht beide Listen da sind; gesät wird, damit sie
  // nicht nur Nullen trägt.
  await anlegen(
    page,
    einsatzId,
    'personnel',
    { adhoc: { name: 'Messkraft Verdichtung' } },
    'Personal',
  );
  await anlegen(
    page,
    einsatzId,
    'vehicles',
    { adhoc: { funkrufname: 'Florian Musterstadt 2/44-1' } },
    'Fahrzeug',
  );

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    // Die Fahrzeugseite steht für alle vier Einbauorte derselben Komponente.
    await ladeInDichte(page, `/einsaetze/${einsatzId}/fahrzeuge`, dichte);

    // Im Seitenkopf gesucht (Stärke als Meta, LLH-1786): die Einsatz-Navigation trägt seit
    // LLH-1732 einen gleichnamigen Link.
    const link = page
      .locator('[data-lfh="seitenkopf"] [data-lfh="verdichtung-meta"]')
      .getByRole('link', { name: 'Kräfte', exact: true });
    const hoehe = await haeltStufe(link, soll, `Meldebild-Link (${dichte})`);
    // Er muss auch dorthin zeigen: ein Ziel der richtigen Größe am falschen Ort bestünde sonst.
    await expect(link).toHaveAttribute('href', `/einsaetze/${einsatzId}/kraefteuebersicht`);

    gemessen.push(`${dichte} (Soll ≥ ${soll}): Link ${hoehe}`);
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Fahrzeugseite: Besatzungs-Auslöser (LFH-697) ──────────────────────────────────────
//
// Die Besatzung klappt über den beschrifteten Aufklappbereich der `Datensicht` auf, nicht mehr
// über antds 16-px-Symbol. Gemessen wird in BEIDEN Zweigen: Tabelle auf dem Fükw, Karte auf dem
// Handschirm (unter `md` fehlte der Block bis LFH-697 ganz). Der Zweig ist Vorbedingung, sonst
// mäße der Handschirm-Lauf still eine Tabelle. Nach dem Aufklappen muss der Block dastehen: ein
// Knopf der richtigen Größe ohne Wirkung bestünde sonst.

/** Zwei Fahrzeuge → zwei Auslöser je Zweig; `alleHaltenStufe` misst jeden. */
const BESATZUNG_FAHRZEUGE = ['Florian Musterstadt 3/44-1', 'Florian Musterstadt 3/44-2'];

const BESATZUNG_ZWEIGE = [
  { zweig: 'tabelle', groesse: FUEKW },
  { zweig: 'karte', groesse: HANDSCHIRM },
] as const;

/**
 * Misst die Besatzungs-Auslöser je Stufe und Zweig. `schreibend` trennt die Rollenzweige: der
 * Frei-Pool-Picker im aufgeklappten Block steht nur mit Schreibrecht da, der Auslöser in beiden
 * (Aufklappen ist Lesen).
 */
async function messeBesatzungsAusloeser(
  page: Page,
  einsatzId: string,
  schreibend: boolean,
): Promise<string[]> {
  const gemessen: string[] = [];
  for (const { zweig, groesse } of BESATZUNG_ZWEIGE) {
    await page.setViewportSize(groesse);
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/fahrzeuge`, dichte);

      // Datenanker: beide gesäten Fahrzeuge tragen ihren Auslöser.
      const ausloeser = page.getByRole('button', { name: /^Details zu Florian Musterstadt 3\// });
      await expect(ausloeser).toHaveCount(BESATZUNG_FAHRZEUGE.length);
      // Vorbedingung: der erwartete Zweig steht.
      if (zweig === 'tabelle') {
        await expect(page.locator('.ant-table')).toHaveCount(1);
      } else {
        await expect(page.locator('.ant-table')).toHaveCount(0);
        await expect(page.locator('[data-lfh="datensicht-karte"]')).toHaveCount(
          BESATZUNG_FAHRZEUGE.length,
        );
      }

      const hoehe = await alleHaltenStufe(
        ausloeser,
        soll,
        `Besatzung ${zweig} (${dichte})`,
        BESATZUNG_FAHRZEUGE.length,
      );

      const erster = page.getByRole('button', {
        name: `Details zu ${BESATZUNG_FAHRZEUGE[0]}`,
        exact: true,
      });
      await expect(erster).toHaveAttribute('aria-expanded', 'false');
      await erster.click();
      await expect(erster).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByText('Keine Besatzung zugeordnet')).toBeVisible();
      await expect(page.getByText('Kraft zur Besatzung …')).toHaveCount(schreibend ? 1 : 0);

      gemessen.push(`${zweig} ${dichte} (Soll ≥ ${soll}): Besatzung ${hoehe}`);
    }
  }
  return gemessen;
}

async function besatzungEinsatz(page: Page, bezeichnung: string): Promise<string> {
  const einsatzId = await einsatzAnlegen(page, bezeichnung);
  for (const funkrufname of BESATZUNG_FAHRZEUGE) {
    await anlegen(page, einsatzId, 'vehicles', { adhoc: { funkrufname } }, 'Fahrzeug');
  }
  return einsatzId;
}

test('Fahrzeuge: der Besatzungs-Auslöser folgt in Tabelle und Karte der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  // Zwei Zweige × drei Stufen, je ein Neuladen.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await besatzungEinsatz(page, `E2E Gate3 ${Date.now()} Besatzung`);

  const gemessen = await messeBesatzungsAusloeser(page, einsatzId, true);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Fahrzeuge: der Statusknopf ist sichtbar so hoch wie die Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  // LLH-1780 (Change `eon26eat-status-und-bedienung`, D4): der Rahmen des Statusknopfs ist
  // die Trefffläche, also misst die sichtbare Höhe — nicht ein unsichtbar vergrößerter Kasten.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Statusknopf`);
  const funkrufname = 'Florian Musterstadt 3/83-1';
  await anlegen(page, einsatzId, 'vehicles', { adhoc: { funkrufname } }, 'Fahrzeug');

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/fahrzeuge`, dichte);
    const knopf = page.getByRole('button', { name: `Status von ${funkrufname} ändern` });
    // Vorbedingung: es ist der bedienbare Knopf, nicht die randlose Anzeige.
    await expect(knopf).toHaveAttribute('data-lfh', 'status-knopf');
    const hoehe = await haeltStufe(knopf, soll, `Statusknopf (${dichte})`);
    // Sichtbar = Rahmen: der Rand liegt auf dem gemessenen Kasten.
    const rand = await knopf.evaluate((k) => getComputedStyle(k).borderTopWidth);
    expect(rand, `Statusknopf (${dichte}) trägt einen Rahmen`).not.toBe('0px');
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${hoehe}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Fahrzeuge (Beobachter): der Besatzungs-Auslöser folgt der Staffel, der Frei-Pool fehlt', async ({
  page,
}) => {
  // LFH-435: ohne Schreibrecht fehlen „Ad-hoc-Fahrzeug" im Kopf und der Frei-Pool-Picker im
  // aufgeklappten Block; der Auslöser bleibt, Aufklappen ist Lesen.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await besatzungEinsatz(page, `E2E Gate3 ${Date.now()} Besatzung Lesend`);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  // Datenanker vor der Abwesenheit: die Seite trägt ihre Fahrzeuge.
  await page.goto(`/einsaetze/${einsatzId}/fahrzeuge`);
  await expect(
    page.getByRole('button', { name: /^Details zu Florian Musterstadt 3\// }),
  ).toHaveCount(BESATZUNG_FAHRZEUGE.length);
  await expect(
    page.getByRole('button', { name: 'Ad-hoc-Fahrzeug', exact: true }),
    'Vorbedingung: ohne Schreibrecht kein „Ad-hoc-Fahrzeug"',
  ).toHaveCount(0);

  const gemessen = await messeBesatzungsAusloeser(page, einsatzId, false);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Lagebesprechung (LLH-1111) ──────────────────────────────────────────────────────
//
// Termin, Vorbereitung, Abschluss und Verlauf der Seite Lagebesprechung. Gemessen werden:
//  - die ETB-Links des Verlaufs, einer je Besprechung. ZWEI gesäte Lagebesprechungen → genau
//    zwei Links, damit der Verlauf als Schleife belegt ist.
//  - die Schnellwahl im Paneel „Termin" („+30 min", „+1 h", „+2 h", „kein Termin") und das Feld
//    „Termin wählen"; die zweite Besprechung setzt einen Termin, damit auch „kein Termin"
//    freigegeben ist.
//  - die Kopfaktion „Lagebesprechung abschließen" und die Übernahme der Vorbereitung (LFH-550).

/** Zwei abgeschlossene Lagebesprechungen → zwei Einträge im Verlauf. */
const LAGEBESPRECHUNG_ETB_LINKS = 2;
/** „+30 min", „+1 h", „+2 h" und „kein Termin" (`lagebesprechung/TerminPaneel.tsx`). */
const TERMIN_KNOEPFE = 4;

async function lagebesprechungenSaeen(page: Page, einsatzId: string) {
  for (const nr of [1, 2]) {
    await anlegen(
      page,
      einsatzId,
      'briefings',
      {
        entschluss: `Lage unverändert, Maßnahmen fortführen (${nr})`,
        ...(nr === 2 ? { naechste_at: new Date(Date.now() + 60 * 60_000).toISOString() } : {}),
      },
      `Lagebesprechung ${nr}`,
    );
  }
}

/**
 * Anker der Seite: Verlauf mit beiden Einträgen; liefert ETB-Links, Schnellwahl und die Hülle des
 * Felds „Termin wählen". Die Schnellwahl ist über ihre Namen gezählt: das Löschkreuz des Felds
 * („Zurücksetzen") steht in derselben Gruppe und ist benannt ausgenommen — das Feld selbst ist
 * das gleichwertige Ziel (wie in `trefflaeche-pruefflaechen.spec.ts`).
 */
async function lagebesprechungSteht(page: Page) {
  const verlauf = page.getByRole('region', { name: 'Verlauf', exact: true });
  await expect(verlauf).toHaveCount(1);
  const etbLinks = verlauf.getByRole('link', {
    name: /^ETB-Eintrag zu Lagebesprechung Nr\. \d+$/,
  });
  await expect(etbLinks).toHaveCount(LAGEBESPRECHUNG_ETB_LINKS);
  await expect(
    verlauf.getByRole('link', { name: 'ETB-Eintrag zu Lagebesprechung Nr. 1', exact: true }),
  ).toHaveCount(1);
  const gruppe = page
    .getByRole('region', { name: 'Termin', exact: true })
    .getByRole('group', { name: 'Termin setzen', exact: true });
  const schnellwahl = gruppe.getByRole('button', { name: /^(\+30 min|\+1 h|\+2 h|kein Termin)$/ });
  await expect(schnellwahl).toHaveCount(TERMIN_KNOEPFE);
  // Die Zeiteingabe ist Textfeld + Kalender-Knopf in einer Reihe (LLH-1070); gemessen wird die Reihe.
  const terminFeld = gruppe
    .locator('.ant-space-compact')
    .filter({ has: page.getByRole('textbox', { name: 'Termin wählen', exact: true }) });
  return { etbLinks, schnellwahl, terminFeld };
}

const lagebesprechungKopfaktion = (page: Page) =>
  page
    .locator('[data-lfh="seitenkopf-aktionen"]')
    .getByRole('button', { name: 'Lagebesprechung abschließen', exact: true });

test('Lagebesprechung: ETB-Links, Schnellwahl, Kopfaktion und Übernahme folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Besprechung`);
  await lagebesprechungenSaeen(page, einsatzId);

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagebesprechung`, dichte);
    const { etbLinks, schnellwahl, terminFeld } = await lagebesprechungSteht(page);

    // (1) ETB-Links; sie müssen auch ins ETB zeigen.
    const etb = await alleHaltenStufe(
      etbLinks,
      soll,
      `ETB-Link (${dichte})`,
      LAGEBESPRECHUNG_ETB_LINKS,
    );
    await expect(etbLinks.first()).toHaveAttribute(
      'href',
      new RegExp(`^/einsaetze/${einsatzId}/etb\\?eintrag=\\d+$`),
    );

    // (2) Die Schnellwahl im Paneel „Termin": erst freigegeben (Stand geladen, Termin gesetzt).
    for (const k of await schnellwahl.all()) await expect(k).toBeEnabled();
    const termin = await alleHaltenStufe(
      schnellwahl,
      soll,
      `Schnellwahl (${dichte})`,
      TERMIN_KNOEPFE,
    );
    const feld = await haeltStufe(terminFeld, soll, `Feld „Termin wählen" (${dichte})`);

    // (3) Die Kopfaktion: erst freigegeben, dann gemessen — gesperrt stünde sie ebenso hoch da.
    const kopfaktion = lagebesprechungKopfaktion(page);
    await expect(kopfaktion).toBeEnabled();
    const kopf = await haeltStufe(kopfaktion, soll, `Kopfaktion (${dichte})`);

    // (4) „Lagevortrag anlegen“ im Paneel „Vorbereitung“ (LFH-550, seit LLH-2293 unter diesem
    // Namen): steht nur mit Schreibrecht und freiem Modul Lageberichte, auf die Quellen der
    // Vorbereitung wartet der Knopf nicht mehr.
    const uebernahme = page
      .getByRole('region', { name: 'Vorbereitung', exact: true })
      .getByRole('button', { name: 'Lagevortrag anlegen', exact: true });
    await expect(uebernahme).toBeEnabled();
    const vorbereitung = await haeltStufe(uebernahme, soll, `Lagevortrag anlegen (${dichte})`);

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): ETB-Link ${etb}, Schnellwahl ${termin}, ` +
        `Termin wählen ${feld}, Kopfaktion ${kopf}, Übernahme ${vorbereitung}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Lagebesprechung (Beobachter): ETB-Links, gesperrte Schnellwahl und gesperrte Kopfaktion folgen der Staffel', async ({
  page,
}) => {
  // LFH-435: im Nur-Lese-Zweig steht „Lagebesprechung abschließen" GESPERRT, die Schnellwahl
  // ebenso, darüber der Rechtehinweis; die Übernahme der Vorbereitung fehlt. Gemessen wird, was
  // bleibt: Lese-Links und die gesperrten Ziele.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Besprechung Lesend`);
  await lagebesprechungenSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagebesprechung`, dichte);
    // Datenanker: der Verlauf trägt beide Einträge, erst danach sind Sperren eine Aussage.
    const { etbLinks, schnellwahl, terminFeld } = await lagebesprechungSteht(page);

    // ── VORBEDINGUNGEN: Rechtehinweis steht, Schnellwahl gesperrt, keine Übernahme.
    await rechteHinweisSteht(page);
    for (const k of await schnellwahl.all()) {
      await expect(
        k,
        'Vorbedingung: ohne Schreibrecht ist die Schnellwahl gesperrt',
      ).toBeDisabled();
    }
    await expect(
      page.getByRole('button', { name: 'Lagevortrag anlegen' }),
      'Vorbedingung: ohne Schreibrecht kein „Lagevortrag anlegen“',
    ).toHaveCount(0);

    // ── Was bleibt.
    const etb = await alleHaltenStufe(
      etbLinks,
      soll,
      `ETB-Link (${dichte})`,
      LAGEBESPRECHUNG_ETB_LINKS,
    );
    const termin = await alleHaltenStufe(
      schnellwahl,
      soll,
      `Schnellwahl gesperrt (${dichte})`,
      TERMIN_KNOEPFE,
    );
    const feld = await haeltStufe(terminFeld, soll, `Feld „Termin wählen" gesperrt (${dichte})`);
    const kopf = await gesperrtHaeltStufe(
      lagebesprechungKopfaktion(page),
      soll,
      `Kopfaktion gesperrt (${dichte})`,
    );

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): ETB-Link ${etb}, Schnellwahl gesperrt ${termin}, ` +
        `Termin wählen gesperrt ${feld}, Kopfaktion gesperrt ${kopf}`,
    );
  }

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Funkplan (LFH-548) ──────────────────────────────────────────────────────────────────
//
// Handgebaute Ziele: die Titel-Links der Baumtabelle (`Datensicht`, `minHeight`
// `controlHeight`) und die Verweise der Lücken (`linkZeilenzielStil`). Dazu die antd-Knöpfe der
// Werkzeugzeile. Gesät wird je Ebene eine Zeile und je Lücke ein Treffer mit Verweis.

// ── Informationstelefon (LFH-554) ────────────────────────────────────────────────────
//
// Gemessen werden die Ziele, die Vitest nur als Stil belegt: der Sprung „Vermisste ›“, die
// Statusanzeige als Auslöser (`StatusWahl`) und der antd-Knopf „Erfassen“. Das Presse-Log ist mit
// dem Modul Stab entfallen (i6k6mzed, design.md D1).

async function infotelefonSaeen(page: Page, einsatzId: string) {
  await anlegen(
    page,
    einsatzId,
    'staff/info-line',
    {
      anliegen: 'vermisstensuche',
      notiz: 'sucht Vater',
      rueckruf: '0171 000',
      rueckruf_noetig: true,
    },
    'Anruf',
  );
}

test('Informationstelefon: Erfassung, Statusauslöser und der Verweis „Vermisste“ folgen der Staffel', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Infotelefon`);
  await infotelefonSaeen(page, einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/infotelefon`, dichte);
    await expect(page.getByText('sucht Vater')).toHaveCount(1);
    const erfassen = await haeltStufe(
      page.getByRole('button', { name: 'Erfassen', exact: true }),
      soll,
      `Erfassen (${dichte})`,
    );
    const anrufStatus = await haeltStufe(
      page.getByRole('button', { name: /^Status von Anruf Vermisstensuche .* ändern$/ }),
      soll,
      `Anruf-Status (${dichte})`,
    );
    const vermisste = await haeltStufe(
      page.getByRole('link', { name: /Vermisste/ }),
      soll,
      `Vermisste (${dichte})`,
    );
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Erfassen ${erfassen}, Anruf-Status ${anrufStatus}, ` +
        `Vermisste ${vermisste}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Informationstelefon (Beobachter): der Verweis „Vermisste“ folgt der Staffel, die Erfassung fehlt', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Infotelefon Lesend`);
  await infotelefonSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/infotelefon`, dichte);
    await expect(page.getByText('sucht Vater')).toHaveCount(1);
    // Vorbedingung: der Rollenzweig steht, bevor gemessen wird.
    await expect(
      page.getByRole('button', { name: 'Erfassen', exact: true }),
      'Vorbedingung: ohne Schreibrecht keine Erfassung',
    ).toHaveCount(0);
    const vermisste = await haeltStufe(
      page.getByRole('link', { name: /Vermisste/ }),
      soll,
      `Vermisste (${dichte})`,
    );
    gemessen.push(`${dichte} (Soll ≥ ${soll}): Vermisste ${vermisste}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/** Abschnitt und Einheit: zwei Titel-Links in der Tabelle (seit LLH-2602 kein Fahrzeug mehr). */
const FUNKPLAN_TITEL_LINKS = 2;
/** Einheit ohne Sprechgruppe, ohne Funkrufname und ohne Telefon (LLH-1134). */
const FUNKPLAN_LUECKEN_LINKS = 3;
/**
 * Lücken am Ort (LLH-2602, `data-luecke`): die drei der Einheit und „nur einer im Netz“ am Block
 * der Sprechgruppe des Abschnitts.
 */
const FUNKPLAN_LUECKEN_AM_ORT = 4;

/**
 * Ein Abschnitt auf einer einsatzlokalen Sprechgruppe (er leitet sie allein: ⋮ an Block und
 * Zeile, Lücke „nur einer im Netz“) und eine Einheit ohne Sprechgruppe, Funkrufname und Telefon
 * im Block „ohne Sprechgruppe“.
 */
async function funkplanSaeen(page: Page, einsatzId: string) {
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const sprechgruppe = await post('talk-groups', { bezeichnung: 'TMO 311', betriebsart: 'TMO' });
  const abschnitt = await post('sectors', {
    name: 'Abschnitt Nord',
    sprechgruppe_ids: [sprechgruppe],
  });
  await post('units', { name: '1. Zug', abschnitt_id: abschnitt });
}

/**
 * Die Bedienziele in der Funkplan-Tabelle (LLH-2602): Titel-Links der Stellen, Lücken am Ort
 * (Knopf, ohne Schreibrecht ein fokussierbares Feld) und die ⋮ an Blockkopf und Zeile (ohne
 * Schreibrecht gesperrt, aber da).
 */
async function messeFunkplanTabelle(page: Page, dichte: string, soll: number): Promise<string> {
  const tabelle = page.getByRole('table', { name: 'Funkplan', exact: true });
  // Datenanker: die Einheit steht im Block „ohne Sprechgruppe“ erst, wenn alle Listen geladen sind.
  await expect(tabelle.getByRole('link', { name: '1. Zug', exact: true })).toHaveCount(1);
  const titel = await alleHaltenStufe(
    tabelle.locator('tr[data-stelle]').getByRole('link'),
    soll,
    `Titel-Link (${dichte})`,
    FUNKPLAN_TITEL_LINKS,
  );
  const amOrt = await alleHaltenStufe(
    tabelle.locator('[data-luecke]'),
    soll,
    `Lücke am Ort (${dichte})`,
    FUNKPLAN_LUECKEN_AM_ORT,
  );
  const menue = await alleHaltenStufe(
    tabelle.getByRole('button', { name: /^Aktionen zu / }),
    soll,
    `⋮ (${dichte})`,
    2,
  );
  return `Titel-Link ${titel}, Lücke am Ort ${amOrt}, ⋮ ${menue}`;
}

/**
 * Misst den Seitendruck „Drucken / als PDF“ im Seitenkopf (LLH-1836, `druck/AGENTS.md`, „Wortlaut
 * und Platz der Druckeinstiege“). In `kompakt` ab `md` ein Knopf; in `komfortabel` und `handschuh`
 * steht er im Menü „Weitere“ (`nebenwegeImMenue`, LLH-1786): dann halten der Auslöser und der
 * Eintrag die Stufe, und neben dem Auslöser steht kein Druckknopf.
 */
async function seitendruckMessen(
  page: Page,
  weitere: string,
  dichte: string,
  soll: number,
): Promise<number> {
  const knopf = page.getByRole('button', { name: 'Drucken / als PDF', exact: true });
  if (dichte === 'kompakt') return haeltStufe(knopf, soll, `Drucken (${dichte})`);
  await haeltStufe(weitereAusloeser(page, weitere), soll, `Weitere (${dichte})`);
  await expect(knopf, `Drucken (${dichte}): kein Knopf neben „Weitere“`).toHaveCount(0);
  const eintrag = await weitereOeffnen(page, weitere, 'Drucken / als PDF');
  const hoehe = await haeltStufe(eintrag, soll, `Drucken im Menü (${dichte})`);
  await page.keyboard.press('Escape');
  await expect(eintrag).toBeHidden();
  return hoehe;
}

test('Funkplan: Titel-Links, Lücken am Ort, ⋮, Lücken-Verweise und Werkzeugknöpfe folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Funkplan`);
  await funkplanSaeen(page, einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/fernmeldewesen/funkplan`, dichte);
    const luecken = page.getByRole('region', { name: 'Lücken', exact: true });
    const tabelle = await messeFunkplanTabelle(page, dichte, soll);
    const verweise = await alleHaltenStufe(
      luecken.getByRole('button').or(luecken.getByRole('link')),
      soll,
      `Lücken-Treffer (${dichte})`,
      FUNKPLAN_LUECKEN_LINKS,
    );
    const uebernahme = await haeltStufe(
      page.getByRole('button', { name: 'In Lagebericht übernehmen', exact: true }),
      soll,
      `Übernahme (${dichte})`,
    );
    const befehl = await haeltStufe(
      page.getByRole('button', { name: 'In Befehl übernehmen', exact: true }),
      soll,
      `Übernahme Befehl (${dichte})`,
    );
    const druck = await seitendruckMessen(
      page,
      'Weitere Aktionen zum Fernmeldewesen',
      dichte,
      soll,
    );
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): ${tabelle}, Lücken-Verweis ${verweise}, ` +
        `Übernahme ${uebernahme}, Übernahme Befehl ${befehl}, Drucken ${druck}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Funkplan (Beobachter): Titel-Links, Lücken am Ort, ⋮, Lücken-Verweise und Drucken folgen der Staffel, die Übernahme fehlt', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Funkplan Lesend`);
  await funkplanSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/fernmeldewesen/funkplan`, dichte);
    await expect(
      page.getByRole('table', { name: 'Funkplan', exact: true }).getByRole('link', {
        name: '1. Zug',
        exact: true,
      }),
    ).toHaveCount(1);
    // Vorbedingung: der Rollenzweig steht, bevor gemessen wird.
    await expect(
      page.getByRole('button', { name: 'In Lagebericht übernehmen' }),
      'Vorbedingung: ohne Schreibrecht keine Übernahme',
    ).toHaveCount(0);

    const tabelle = await messeFunkplanTabelle(page, dichte, soll);
    const verweise = await alleHaltenStufe(
      page.getByRole('region', { name: 'Lücken', exact: true }).getByRole('link'),
      soll,
      `Lücken-Verweis (${dichte})`,
      FUNKPLAN_LUECKEN_LINKS,
    );
    const druck = await seitendruckMessen(
      page,
      'Weitere Aktionen zum Fernmeldewesen',
      dichte,
      soll,
    );
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): ${tabelle}, Lücken-Verweis ${verweise}, Drucken ${druck}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Aufklappsymbol der Baumtabellen (LLH-1240) ──────────────────────────────────────────
//
// antds Symbol misst fest ~17 px, in jeder Stufe; `Datensicht` setzt es in einen Knopf mit dem
// Boden der Staffel (`baumSymbolZielStil`): Höhe 30 / 48 / 72, Breite 24 / 48 / 72 wie der
// Knopfboden (`antdKnopf()`, `minWidth` = `controlHeightSM`). Gemessen am Knopf, nicht am
// Symbol. Dazu je Stufe der hängende Einzug (`baum-einzug-kern.ts`): das Symbol steht neben der
// ersten Textzeile, auch wenn der Text ein nackter Text ist („Ohne Einheit“) statt eines Links
// mit Steuerhöhe — der Textblock einer Elternzeile hält dafür die Höhe des Knopfs und mittet.

/** Knopfbreite je Stufe, als Literal wie {@link STAFFEL}. */
const BAUM_ZIEL_BREITE = { kompakt: 24, komfortabel: 48, handschuh: 72 } as const;

/**
 * Eine Baumtabelle je Route: Pfad, Name des Bereichs, Datenanker (Link), Mindestzahl der Knöpfe,
 * Einzugsvergleich.
 */
const BAUMTABELLEN = [
  // Die Seite „Kräfte“ ist seit LLH-2540 eine Tafel ohne Baumtabelle; ihr Baum steht nur auf Papier.
  // Die Gliederung der Einheiten ging mit LLH-2542 in der Tafel auf. Der Funkplan ist seit LLH-2602
  // eine Tabelle je Sprechgruppe ohne Baum; der Kommunikationsplan (Startseite des
  // Fernmeldewesens, LLH-2601) gliedert seine Stellen weiter als Baum.
  // Die Gruppen „Abschnitte“ und „Externe Stellen“ (je eine Stelle mit Verbindung).
  {
    pfad: 'fernmeldewesen',
    bereich: 'Kommunikationsplan',
    anker: 'Abschnitt Nord',
    knoepfe: 2,
    vergleich: 'text',
  },
] as const;

test('Baumtabellen: das Aufklappsymbol hält 30 / 48 / 72 px im Kommunikationsplan', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Baum`);
  await kommunikationsplanSaeen(page, einsatzId);

  const gemessen: string[] = [];
  for (const { pfad, bereich, anker, knoepfe, vergleich } of BAUMTABELLEN) {
    const je = new Map<string, number>();
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/${pfad}`, dichte);
      const tabelle = page.getByRole('region', { name: bereich, exact: true });
      // Datenanker: die gesäte Stelle steht erst, wenn ihre Liste geladen ist.
      await expect(tabelle.getByRole('link', { name: anker, exact: true })).toHaveCount(1);
      const ziele = tabelle.locator('[data-lfh="datensicht-baum-ziel"]');
      const hoehe = await alleHaltenStufe(
        ziele,
        soll,
        `${bereich}: Aufklappsymbol (${dichte})`,
        knoepfe,
      );
      let breite = Number.POSITIVE_INFINITY;
      for (let i = 0; i < (await ziele.count()); i += 1) {
        const kasten = (await ziele.nth(i).boundingBox())!;
        expect(
          kasten.width,
          `${bereich}: Aufklappsymbol #${i + 1} (${dichte}, gemessen ${kasten.width}px breit, Soll ≥ ${BAUM_ZIEL_BREITE[dichte]})`,
        ).toBeGreaterThanOrEqual(BAUM_ZIEL_BREITE[dichte] - SUBPIXEL);
        breite = Math.min(breite, kasten.width);
      }
      pruefeHaengendenEinzug(
        await baumLage(page, `[aria-label="${bereich}"]`),
        `${bereich} (${dichte})`,
        vergleich,
      );
      je.set(`${dichte} Aufklappsymbol`, hoehe);
      gemessen.push(`${bereich} ${dichte} (Soll ≥ ${soll}): ${breite}×${hoehe}`);
    }
    gegenprobe(je, 'Aufklappsymbol');
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Kommunikationsplan S6 (LFH-848) ──────────────────────────────────────────────────
//
// Wählbare Nummern (`tel:`) als handgebaute Bedienziele (`linkZeilenzielStil`), die Titel-Links
// abgeleiteter Zeilen, „+ Verbindung“, der Menüauslöser und die Seitenknöpfe. Der Beobachter
// misst ohne Aktionsspalte und ohne „Stelle hinzufügen“.

async function kommunikationsplanSaeen(page: Page, einsatzId: string) {
  const basis = `/api/incidents/${einsatzId}`;
  const plan = await page.request.post(`${basis}/staff/comms-plan/positions`, {
    data: { stellenart: 'leitstelle', bezeichnung: 'ILS Nord' },
  });
  expect(plan.ok(), `Seeding Stelle: ${await plan.text()}`).toBeTruthy();
  const [stelle] = (await plan.json()) as { id: number }[];
  const verbindung = await page.request.post(
    `${basis}/staff/comms-plan/positions/${stelle.id}/connections`,
    { data: { mittel: 'festnetz', wert: '0421 112' } },
  );
  expect(verbindung.ok(), `Seeding Verbindung: ${await verbindung.text()}`).toBeTruthy();
  const abschnitt = await page.request.post(`${basis}/sectors`, {
    data: { name: 'Abschnitt Nord', verbindungen: [{ mittel: 'mobil', wert: '0170 1' }] },
  });
  expect(abschnitt.ok(), `Seeding Abschnitt: ${await abschnitt.text()}`).toBeTruthy();
}

async function messeKommunikationsplan(
  page: Page,
  soll: number,
  dichte: string,
  schreibend: boolean,
) {
  const tabelle = page.getByRole('region', { name: 'Kommunikationsplan', exact: true });
  // Datenanker: Nummer der Leitstelle und Titel-Link des Abschnitts stehen beide.
  await expect(tabelle.getByRole('link', { name: '0421 112' })).toHaveCount(1);
  await expect(tabelle.getByRole('link', { name: 'Abschnitt Nord' })).toHaveCount(1);
  if (!schreibend) {
    await expect(
      page.getByRole('button', { name: 'Stelle hinzufügen' }),
      'Vorbedingung: ohne Schreibrecht kein „Stelle hinzufügen“',
    ).toHaveCount(0);
  }
  // Zwei Nummern (Leitstelle, Abschnitt) und ein Titel-Link (Abschnitt).
  const links = await alleHaltenStufe(tabelle.getByRole('link'), soll, `Link (${dichte})`, 3);
  const druck = await seitendruckMessen(
    page,
    'Weitere Aktionen zum Kommunikationsplan',
    dichte,
    soll,
  );
  let schreiben = '';
  if (schreibend) {
    const neu = await haeltStufe(
      page.getByRole('button', { name: 'Stelle hinzufügen', exact: true }),
      soll,
      `Stelle hinzufügen (${dichte})`,
    );
    const verbindung = await haeltStufe(
      tabelle.getByRole('button', { name: 'Verbindung zu ILS Nord hinzufügen' }),
      soll,
      `+ Verbindung (${dichte})`,
    );
    const menue = await haeltStufe(
      tabelle.getByRole('button', { name: 'Weitere Aktionen zu ILS Nord' }),
      soll,
      `Menü (${dichte})`,
    );
    schreiben = `, Stelle hinzufügen ${neu}, + Verbindung ${verbindung}, Menü ${menue}`;
  }
  return `${dichte} (Soll ≥ ${soll}): Link ${links}, Drucken ${druck}${schreiben}`;
}

for (const schreibend of [true, false]) {
  test(`Kommunikationsplan (${schreibend ? 'Admin' : 'Beobachter'}): Bedienziele folgen der Dichte-Staffel 30 / 48 / 72 px`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(FUEKW);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Kommunikationsplan`);
    await kommunikationsplanSaeen(page, einsatzId);
    if (!schreibend) await wechsleZuRolle(page, 'beobachter', einsatzId);

    const gemessen: string[] = [];
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, `/einsaetze/${einsatzId}/fernmeldewesen`, dichte);
      gemessen.push(await messeKommunikationsplan(page, soll, dichte, schreibend));
    }
    test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
  });
}

// ── Einheit aus Vorlage bilden (LLH-1049) ──────────────────────────────────────────────
//
// Kopf (Name, Abschnitt), je Fahrzeug und Person ein beschriftetes Kästchen und die Aktion mit
// der Zusammenfassung. Das Kästchen trägt den Boden des Kontexts (`antdKaestchen`, LFH-907):
// 24 / 48 / 72, in `kompakt` also nicht die Steuerhöhe 30. Gesät: Zug mit ELW und Führer, Staffel
// mit zwei RTW, drei Personen darauf und eine ohne Fahrzeug — acht Kästchen.

const VORLAGE_KAESTCHEN = 8;
const BODEN_KAESTCHEN = { kompakt: 24, komfortabel: 48, handschuh: 72 } as const;

for (const schreibend of [true, false]) {
  test(`Einheit aus Vorlage (${schreibend ? 'Admin' : 'Beobachter'}): Kopffelder, Kästchen und Aktion folgen der Dichte-Staffel`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(FUEKW);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Vorlage`);
    const v = await seedeVorlage(page, 'Gate3 ');
    if (!schreibend) await wechsleZuRolle(page, 'beobachter', einsatzId);

    const gemessen: string[] = [];
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(
        page,
        `/einsaetze/${einsatzId}/einheiten/aus-vorlage/${v.vorlageId}`,
        dichte,
      );
      const main = page.getByRole('main');
      // Datenanker: das Kästchen eines Fahrzeugs der Staffel steht.
      await expect(main.getByRole('checkbox', { name: v.fahrzeuge.rtw2 })).toHaveCount(1);
      const bilden = main.getByRole('button', { name: 'Einheit bilden', exact: true });
      if (!schreibend) {
        await rechteHinweisSteht(page);
        await expect(
          main.getByRole('checkbox', { name: v.fahrzeuge.rtw2 }),
          'Vorbedingung: ohne Schreibrecht ist kein Kästchen wählbar',
        ).toBeDisabled();
      }
      const name = await haeltStufe(
        main.getByLabel('Name', { exact: true }),
        soll,
        `Name (${dichte})`,
      );
      const abschnitt = await haeltStufe(
        main.locator('.ant-select').filter({
          has: page.getByRole('combobox', { name: 'Abschnitt', exact: true }),
        }),
        soll,
        `Abschnitt (${dichte})`,
      );
      const kaestchen = await alleHaltenStufe(
        main.locator('label.ant-checkbox-wrapper'),
        BODEN_KAESTCHEN[dichte],
        `Kästchen (${dichte})`,
        VORLAGE_KAESTCHEN,
      );
      // Zielabstand (Kriterium 2): die Kästchen stehen untereinander, gemessen wird die Lücke
      // zwischen zwei aufeinanderfolgenden; `kompakt` hat die Spacing-Ausnahme.
      const kanten = (
        await main
          .locator('label.ant-checkbox-wrapper')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
      ).sort((a, b) => a.y - b.y);
      let luecke = Infinity;
      for (let i = 1; i < kanten.length; i += 1) {
        luecke = Math.min(luecke, kanten[i].y - (kanten[i - 1].y + kanten[i - 1].height));
      }
      const abstandSoll = ZIELABSTAND[dichte];
      if (abstandSoll != null) {
        expect(luecke, `Abstand zwischen zwei Kästchen (${dichte})`).toBeGreaterThanOrEqual(
          abstandSoll - SUBPIXEL,
        );
      }
      const knopf = schreibend
        ? await haeltStufe(bilden, soll, `Einheit bilden (${dichte})`)
        : await gesperrtHaeltStufe(bilden, soll, `Einheit bilden (${dichte})`);
      const abbrechen = await haeltStufe(
        main.getByRole('button', { name: 'Abbrechen', exact: true }),
        soll,
        `Abbrechen (${dichte})`,
      );
      gemessen.push(
        `${dichte} (Soll ≥ ${soll}): Name ${name}, Abschnitt ${abschnitt}, ` +
          `Kästchen ${kaestchen} (Boden ${BODEN_KAESTCHEN[dichte]}, Abstand ${luecke}), ` +
          `Einheit bilden ${knopf}, ` +
          `Abbrechen ${abbrechen}`,
      );
    }
    test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
  });
}

// ── Fernmeldeskizze (LFH-893) ────────────────────────────────────────────────────────
//
// Die Bedienung um die Zeichenfläche: Werkzeugleiste (antd-`Button`, zwei `Segmentleiste`n),
// Palette (Einträge mit „Setzen“/„Zeigen“, die drei Anlegen-Knöpfe), Eigenschaftspaneel des
// gewählten Elements, die Wahlknöpfe des Lücken-Paneels (handgebaut, `linkZeilenzielStil`) und
// der Umschalter der Darstellung. Die Elemente AUF der Fläche skalieren mit dem Maßstab, nicht
// mit der Dichte; unter dem Mindestmaßstab der Stufe ist die Fläche Übersicht, und das erste
// Tippen zoomt (LFH-1038). Ihre Trefffläche misst `fernmeldeskizze.spec.ts` („Prüfliste 1 und 2“).
// Seeding wie der Funkplan (Abschnitt Nord, 1. Zug, je ohne Sprechgruppe: drei Lücken mit
// Wahlknopf) und eine einsatzlokale Sprechgruppe für die Palette.

/** Palette, Verkleinern, Vergrößern, Einpassen, Rückgängig, Wiederholen, Neu anordnen. */
const SKIZZE_WERKZEUGE_SCHREIBEND = 7;
/** Verkleinern, Vergrößern, Einpassen. */
const SKIZZE_WERKZEUGE_LESEND = 3;
/** Ebenen: Alle, Sprechfunk, Leitergebunden, Daten („Nur Lücken“ steht seit LLH-2603 im Kopf). */
const SKIZZE_EBENEN = 4;
/** Kopf der Pläne (LLH-2603): ‹, › und „Nur Lücken“. */
const PLANKOPF_KNOEPFE = 3;
/** Drei Anlegen-Knöpfe und mindestens ein Palettenknopf („Setzen“ bzw. „Zeigen“). */
const SKIZZE_PALETTE = 4;
/** Abschnitt ohne Sprechgruppe, Einheit ohne Sprechgruppe, Einheit ohne Erreichbarkeit. */
const SKIZZE_LUECKEN_WAHL = 3;

async function skizzeSaeen(page: Page, einsatzId: string) {
  await funkplanSaeen(page, einsatzId);
  await anlegen(
    page,
    einsatzId,
    'talk-groups',
    { bezeichnung: 'BN_BOS', betriebsart: 'TMO' },
    'Sprechgruppe',
  );
}

async function messeSkizze(page: Page, soll: number, dichte: string, schreibend: boolean) {
  const zug = page
    .getByRole('group', { name: 'Fernmeldeskizze', exact: true })
    .getByRole('button', { name: /^Einheit 1\. Zug/ });
  // Datenanker: der Zug steht erst, wenn Abschnitte und Einheiten geladen sind.
  await expect(zug).toBeVisible();
  const werkzeuge = page.getByRole('toolbar', { name: 'Werkzeuge der Skizze' });
  const palette = page.getByRole('navigation', { name: 'Palette' });
  if (schreibend) {
    // Am Fükw (unter `xxl`) ist die Palette zu; gemessen wird sie offen.
    const knopf = werkzeuge.getByRole('button', { name: 'Palette' });
    if ((await knopf.getAttribute('aria-expanded')) !== 'true') await knopf.click();
    await expect(palette).toBeVisible();
  } else {
    await expect(
      page.getByRole('button', { name: 'In Lagebericht übernehmen' }),
      'Vorbedingung: ohne Schreibrecht keine Übernahme',
    ).toHaveCount(0);
    await expect(palette, 'Vorbedingung: ohne Schreibrecht keine Palette').toHaveCount(0);
  }
  await tippe(page, zug);
  const paneel = page.locator('[data-lfh="skizze-paneel"]');
  await expect(paneel.locator('[data-lfh="skizze-paneel-titel"]')).toContainText('1. Zug');
  if (!schreibend) {
    await expect(paneel.locator('[data-lfh="skizze-rechte-grund"]')).toContainText(
      'Kein Schreibrecht im Einsatz',
    );
  }

  const knoepfe = await alleHaltenStufe(
    werkzeuge.getByRole('button'),
    soll,
    `Werkzeugknopf (${dichte})`,
    schreibend ? SKIZZE_WERKZEUGE_SCHREIBEND : SKIZZE_WERKZEUGE_LESEND,
  );
  const segmente = await alleHaltenStufe(
    werkzeuge.getByRole('radio'),
    soll,
    `Segment der Werkzeugleiste (${dichte})`,
    SKIZZE_EBENEN,
  );
  const paletteKnoepfe = schreibend
    ? await alleHaltenStufe(
        palette.getByRole('button'),
        soll,
        `Palette (${dichte})`,
        SKIZZE_PALETTE,
      )
    : null;
  const paneelZiele = await alleHaltenStufe(
    paneel.getByRole('button').or(paneel.getByRole('link')),
    soll,
    `Paneel (${dichte})`,
    1,
  );
  const kopf = await alleHaltenStufe(
    page.locator('[data-lfh="plankopf"]').getByRole('button'),
    soll,
    `Kopf der Pläne (${dichte})`,
    PLANKOPF_KNOEPFE,
  );
  const wahl = await alleHaltenStufe(
    page.getByRole('region', { name: 'Lücken', exact: true }).getByRole('button'),
    soll,
    `Lücken-Wahlknopf (${dichte})`,
    SKIZZE_LUECKEN_WAHL,
  );
  // Reiter des Fernmeldewesens (LLH-1180) statt des Umschalters „Darstellung“, als Segmentleiste
  // (Spec `bedien-umschalten`): `role="tab"` sitzt auf dem Knopf, der den Klick trägt.
  const umschalter = await alleHaltenStufe(
    page.getByRole('tablist', { name: 'Fernmeldewesen' }).getByRole('tab'),
    soll,
    `Reiter (${dichte})`,
    4,
  );
  const druck = await seitendruckMessen(page, 'Weitere Aktionen zum Fernmeldewesen', dichte, soll);
  return (
    `${dichte} (Soll ≥ ${soll}): Werkzeug ${knoepfe}, Segment ${segmente}, ` +
    `${paletteKnoepfe == null ? '' : `Palette ${paletteKnoepfe}, `}Paneel ${paneelZiele}, ` +
    `Kopf ${kopf}, Lücken-Wahl ${wahl}, Umschalter ${umschalter}, Drucken ${druck}`
  );
}

test('Fernmeldeskizze: Werkzeugleiste, Palette, Paneel, Lücken-Wahl und Umschalter folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Fernmeldeskizze`);
  await skizzeSaeen(page, einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(
      page,
      `/einsaetze/${einsatzId}/fernmeldewesen/funkplan?ansicht=skizze`,
      dichte,
    );
    gemessen.push(await messeSkizze(page, soll, dichte, true));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Fernmeldeskizze (Beobachter): Werkzeugleiste, Paneel, Lücken-Wahl und Umschalter folgen der Staffel, Palette und Übernahme fehlen', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Fernmeldeskizze Lesend`);
  await skizzeSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(
      page,
      `/einsaetze/${einsatzId}/fernmeldewesen/funkplan?ansicht=skizze`,
      dichte,
    );
    gemessen.push(await messeSkizze(page, soll, dichte, false));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Organigramm der Führungsorganisation (LFH-626) ───────────────────────────────────
//
// Ansicht der Seite Einsatzabschnitte. Die Namen sind handgebaute Bedienziele
// (`baumZielStil`, ein `<a>` erbt keine Steuerhöhe); Klappknöpfe und Werkzeugzeile sind
// antd-`Button`, gemessen wird trotzdem, weil sie in eigenen Flex-Hüllen stehen.

/** Abschnitt Nord, Unterabschnitt Deich, 1. Zug, Gruppe Deich. */
const ORGANIGRAMM_NAMEN = 4;
/** Abschnitt Nord (Kinder: Deich, 1. Zug) und Unterabschnitt Deich (Kind: Gruppe Deich). */
const ORGANIGRAMM_KLAPPZIELE = 2;

async function organigrammSaeen(page: Page, einsatzId: string) {
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const nord = await post('sectors', { name: 'Abschnitt Nord' });
  const deich = await post('sectors', {
    name: 'Unterabschnitt Deich',
    ueber_abschnitt_id: nord,
  });
  await post('units', { name: '1. Zug', abschnitt_id: nord });
  await post('units', { name: 'Gruppe Deich', abschnitt_id: deich });
}

async function messeOrganigramm(page: Page, soll: number, dichte: string, schreibend: boolean) {
  const organigramm = page.getByRole('region', { name: 'Organigramm', exact: true });
  // Datenanker: die Gruppe steht erst, wenn Abschnitte und Einheiten geladen sind.
  await expect(organigramm.getByRole('link', { name: 'Gruppe Deich' })).toHaveCount(1);
  if (!schreibend) {
    await expect(
      page.getByRole('button', { name: 'In Lagebericht übernehmen' }),
      'Vorbedingung: ohne Schreibrecht keine Übernahme',
    ).toHaveCount(0);
  }
  const namen = await alleHaltenStufe(
    organigramm.getByRole('link'),
    soll,
    `Name (${dichte})`,
    ORGANIGRAMM_NAMEN,
  );
  const klappen = await alleHaltenStufe(
    organigramm.getByRole('button', { name: /^Unterstellte von / }),
    soll,
    `Klappziel (${dichte})`,
    ORGANIGRAMM_KLAPPZIELE,
  );
  const alleAuf = await haeltStufe(
    page.getByRole('button', { name: 'Alle aufklappen', exact: true }),
    soll,
    `Alle aufklappen (${dichte})`,
  );
  const druck = await seitendruckMessen(
    page,
    'Weitere Aktionen zu den Einsatzabschnitten',
    dichte,
    soll,
  );
  const uebernahme = schreibend
    ? await haeltStufe(
        page.getByRole('button', { name: 'In Lagebericht übernehmen', exact: true }),
        soll,
        `Übernahme (${dichte})`,
      )
    : null;
  return (
    `${dichte} (Soll ≥ ${soll}): Name ${namen}, Klappziel ${klappen}, Alle aufklappen ${alleAuf}, ` +
    `Drucken ${druck}${uebernahme != null ? `, Übernahme ${uebernahme}` : ''}`
  );
}

test('Organigramm: Namen, Klappziele und Werkzeugknöpfe folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Organigramm`);
  await organigrammSaeen(page, einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(
      page,
      `/einsaetze/${einsatzId}/einsatzabschnitte?ansicht=organigramm`,
      dichte,
    );
    gemessen.push(await messeOrganigramm(page, soll, dichte, true));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Organigramm (Beobachter): Namen, Klappziele und Drucken folgen der Staffel, die Übernahme fehlt', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Organigramm Lesend`);
  await organigrammSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(
      page,
      `/einsaetze/${einsatzId}/einsatzabschnitte?ansicht=organigramm`,
      dichte,
    );
    gemessen.push(await messeOrganigramm(page, soll, dichte, false));
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Ablösung ─────────────────────────────────────────────────────────────────────────
//
// Nur antd-`Button`, gemessen wird trotzdem: die Karte ist eine eigene Flex-Hülle, ein
// `align-items`/Schrumpfen darin drückte die Knöpfe unter den Boden, ohne dass eine
// Größen-Prop im Quelltext stünde. ZWEI Schichten, damit die Karten als Schleife belegt sind.

test('Ablösung: Kartenaktionen folgen der Dichte-Staffel 30 / 48 / 72 px', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Abloesung`);

  const post = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const abschnitt = await post('sectors', { name: 'Deichwache Nord' }, 'Abschnitt');
  // In der Vorwarnung: erst wenn die Ablösung ansteht, trägt die Karte den Knopf (LLH-2418, A6).
  const beginn_at = new Date(Date.now() - 345 * 60_000).toISOString();
  for (const name of ['Florian Nord 1', 'Florian Nord 2']) {
    const einheit = await post('units', { name, abschnitt_id: abschnitt.id }, name);
    await post(
      'reliefs',
      { einheit_id: einheit.id, rhythmus_minuten: 360, beginn_at },
      `Schicht ${name}`,
    );
  }

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/abloesung`, dichte);

    const karten = page.locator('[data-lfh="abloesung-karte"]');
    await expect(karten).toHaveCount(2);
    const vollziehen = karten.getByRole('button', { name: 'Ablösung vollziehen', exact: true });
    const primaer = await alleHaltenStufe(vollziehen, soll, `Vollziehen (${dichte})`, 2);
    const menue = karten.getByRole('button', { name: /^Aktionen zu Florian Nord \d$/ });
    const dreipunkt = await alleHaltenStufe(menue, soll, `Dreipunkt (${dichte})`, 2);
    // Abstand Kartenaktion ↔ Dreipunkt: im Handschuh-Betrieb ≥ 16 px (MIL-STD-1472F Fig. 24
    // [abgeleitet]). Gemessen an der ersten Karte, waagerecht oder senkrecht: seit LLH-2418 (A6)
    // steht der Dreipunkt neben der Einstufung im Kopf, der Knopf darunter.
    const a = (await vollziehen.first().boundingBox())!;
    const b = (await menue.first().boundingBox())!;
    const waagerecht = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
    const senkrecht = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
    const luecke = Math.round(Math.max(waagerecht, senkrecht));
    if (dichte === 'handschuh') {
      expect(
        luecke,
        `Abstand Kartenaktionen (handschuh, gemessen ${luecke}px)`,
      ).toBeGreaterThanOrEqual(16);
    }
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Vollziehen ${primaer}, Dreipunkt ${dreipunkt}, Abstand ${luecke}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Ablösung (Beobachter): gesperrte Primäraktion und Ansichtsleiste folgen der Staffel, Kartenaktionen fehlen', async ({
  page,
}) => {
  // LFH-435: ohne Schreibrecht steht „Schicht beginnen" GESPERRT im Kopf, darüber der
  // Rechtehinweis; Kartenaktionen fehlen (Vorgaben stehen seit LLH-2418 in den Einstellungen). Gemessen werden die gesperrte
  // Primäraktion und die Segmente der Ansichtsleiste — die Ziele, die dem Beobachter bleiben.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Abloesung Lesend`);

  const post = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const abschnitt = await post('sectors', { name: 'Deichwache Nord' }, 'Abschnitt');
  for (const name of ['Florian Nord 1', 'Florian Nord 2']) {
    const einheit = await post('units', { name, abschnitt_id: abschnitt.id }, name);
    await post('reliefs', { einheit_id: einheit.id, rhythmus_minuten: 360 }, `Schicht ${name}`);
  }
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/abloesung`, dichte);

    // Datenanker: beide Karten sind geladen.
    const karten = page.locator('[data-lfh="abloesung-karte"]');
    await expect(karten).toHaveCount(2);

    // ── VORBEDINGUNGEN: Rechtehinweis steht, Kartenaktionen fehlen.
    await rechteHinweisSteht(page);
    await expect(
      karten.getByRole('button'),
      'Vorbedingung: ohne Schreibrecht tragen die Karten keine Aktionen',
    ).toHaveCount(0);

    // ── Was bleibt: die gesperrte Primäraktion und die zwei Segmente der Ansichtsleiste
    //    (`role="radio"`, deshalb per Struktur gegriffen, nicht per `getByRole('button')`).
    const kopf = await gesperrtHaeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Schicht beginnen', exact: true }),
      soll,
      `„Schicht beginnen" gesperrt (${dichte})`,
    );
    const segmente = page.locator(
      '[data-lfh="abloesung-werkzeugzeile"] [data-lfh="segmentleiste"] button',
    );
    // „Laufend“, „Ohne Schicht“, „Vergangen“ (LLH-1128), „Schichtplan“ (LLH-1554).
    await expect(segmente).toHaveCount(4);
    const segment = await alleHaltenStufe(segmente, soll, `Ansichts-Segment (${dichte})`, 4);

    gemessen.push(`${dichte} (Soll ≥ ${soll}): Primär gesperrt ${kopf}, Segment ${segment}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Evakuierung und Betreuung ─────────────────────────────────────────────────────────
//
// Seit LLH-1034 zwei Seiten: Bezirke als Tabelle auf der Evakuierungsseite, Stellen als Tabelle
// auf der Betreuungsseite, nur antd-`Button`. Gemessen wird trotzdem: in der Tabellenzelle
// entscheidet der Abstand im `Space wrap` (≥ 16 px im Handschuh-Betrieb).
//
// Gesät: ZWEI Bezirke und DREI Stellen, davon eine geschlossen — dort entfällt „Belegung
// melden", der Dreipunkt bleibt. Namen ohne „Betreuung", weil die Palette Module und Einsätze
// gemeinsam durchsucht.

test('Evakuierung und Betreuung: Zeilenaktionen folgen der Dichte-Staffel 30 / 48 / 72 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Raeumung`);

  const senden = async (
    modul: 'evacuation' | 'care',
    methode: 'post' | 'patch',
    pfad: string,
    data: unknown,
    was: string,
  ) => {
    const antwort = await page.request[methode](`/api/incidents/${einsatzId}/${modul}/${pfad}`, {
      data,
    });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const BEZIRKE = ['Deichweg 1–9', 'Uferstraße 12–40'];
  for (const bezeichnung of BEZIRKE) {
    const bezirk = await senden(
      'evacuation',
      'post',
      'districts',
      { bezeichnung, plan_personen: 640, plan_erhebung: 'geschaetzt' },
      `Bezirk ${bezeichnung}`,
    );
    await senden(
      'evacuation',
      'post',
      `districts/${bezirk.id}/progress`,
      { evakuiert: 212, erhebung: 'gezaehlt' },
      'Stand',
    );
  }
  const OFFEN = ['Turnhalle Ost', 'Gemeindehaus Süd'];
  for (const bezeichnung of OFFEN) {
    const stelle = await senden(
      'care',
      'post',
      'positions',
      { bezeichnung, art: 'notunterkunft', kapazitaet_personen: 150 },
      `Stelle ${bezeichnung}`,
    );
    await senden('care', 'patch', `positions/${stelle.id}`, { status: 'in_betrieb' }, 'Status');
    await senden('care', 'post', `positions/${stelle.id}/occupancies`, { belegt: 140 }, 'Belegung');
  }
  // Ohne Meldung darf eine Stelle schließen.
  const zu = await senden(
    'care',
    'post',
    'positions',
    { bezeichnung: 'Schule Nord', art: 'anlaufstelle' },
    'Stelle Schule Nord',
  );
  await senden('care', 'patch', `positions/${zu.id}`, { status: 'geschlossen' }, 'Schließen');

  // Abstand Primäraktion ↔ Dreipunkt an der ersten Zeile: im Handschuh-Betrieb ≥ 16 px
  // (MIL-STD-1472F Fig. 24 [abgeleitet]).
  const luecke = async (links: Locator, rechts: Locator) => {
    const l = (await links.boundingBox())!;
    const r = (await rechts.boundingBox())!;
    return Math.round(r.x - (l.x + l.width));
  };

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    // ── Evakuierung ──
    await ladeInDichte(page, `/einsaetze/${einsatzId}/evakuierung`, dichte);

    const bezirkZeilen = page.locator('tr[data-row-key^="bezirk-"]');
    await expect(bezirkZeilen).toHaveCount(2);
    const standMelden = bezirkZeilen.getByRole('button', { name: /^Stand melden für Bezirk / });
    const bezirkMenue = bezirkZeilen.getByRole('button', { name: /^Aktionen zu Bezirk / });
    // GENAUE Zahlen vor der Messung: `alleHaltenStufe` prüft nur eine Untergrenze.
    await expect(standMelden).toHaveCount(2);
    await expect(bezirkMenue).toHaveCount(2);
    const zeileStand = await alleHaltenStufe(standMelden, soll, `Stand melden (${dichte})`, 2);
    const bezirkDrei = await alleHaltenStufe(bezirkMenue, soll, `Dreipunkt Bezirk (${dichte})`, 2);
    const kopfEvak = await haeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Evakuierungsbezirk anlegen', exact: true }),
      soll,
      `Kopfaktion Evakuierung (${dichte})`,
    );
    // Der Aufklapp-Auslöser „Verlauf" an jeder Zeile, dazu „Zurücknehmen" im aufgeklappten
    // Verlauf.
    const verlaufBezirk = page.getByRole('button', { name: /^Verlauf zu Bezirk / });
    await expect(verlaufBezirk).toHaveCount(2);
    const vBezirk = await alleHaltenStufe(verlaufBezirk, soll, `Verlauf Bezirk (${dichte})`, 2);
    await verlaufBezirk.first().click();
    const zurueck = page.getByRole('button', { name: /zurücknehmen$/ });
    await expect(zurueck).toHaveCount(1);
    const vZurueck = await haeltStufe(zurueck, soll, `Zurücknehmen im Verlauf (${dichte})`);
    const lueckeBezirk = await luecke(standMelden.first(), bezirkMenue.first());

    // ── Betreuung ──
    await page.goto(`/einsaetze/${einsatzId}/betreuung`);
    const tabelle = page.getByRole('region', { name: 'Betreuungsstellen' });
    await expect(tabelle.locator('tr[data-row-key^="stelle-"]')).toHaveCount(3);
    const belegung = tabelle.getByRole('button', { name: /^Belegung melden für / });
    const zeileMenue = tabelle.getByRole('button', { name: /^Aktionen zu Stelle / });
    await expect(belegung).toHaveCount(2);
    await expect(zeileMenue).toHaveCount(3);
    const zeileBelegung = await alleHaltenStufe(belegung, soll, `Belegung melden (${dichte})`, 2);
    // Drei, nicht zwei: auch die geschlossene Stelle behält ihr Menü.
    const zeileDrei = await alleHaltenStufe(zeileMenue, soll, `Dreipunkt Stelle (${dichte})`, 3);
    const kopfStelle = await haeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Betreuungsstelle anlegen', exact: true }),
      soll,
      `Kopfaktion Betreuung (${dichte})`,
    );
    const verlaufZeile = tabelle.getByRole('button', { name: /^Verlauf zu Stelle / });
    await expect(verlaufZeile).toHaveCount(3);
    const vZeile = await alleHaltenStufe(verlaufZeile, soll, `Verlauf Stelle (${dichte})`, 3);
    const lueckeZeile = await luecke(belegung.first(), zeileMenue.first());

    if (dichte === 'handschuh') {
      expect(
        lueckeBezirk,
        `Abstand Bezirksaktionen (handschuh, gemessen ${lueckeBezirk}px)`,
      ).toBeGreaterThanOrEqual(16);
      expect(
        lueckeZeile,
        `Abstand Stellenaktionen (handschuh, gemessen ${lueckeZeile}px)`,
      ).toBeGreaterThanOrEqual(16);
    }
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Stand melden ${zeileStand}, Dreipunkt Bezirk ${bezirkDrei}, ` +
        `Kopf Evakuierung ${kopfEvak}, Verlauf Bezirk ${vBezirk}, Zurücknehmen ${vZurueck}, ` +
        `Belegung melden ${zeileBelegung}, Dreipunkt Stelle ${zeileDrei}, Kopf Betreuung ${kopfStelle}, ` +
        `Verlauf Stelle ${vZeile}, Abstand Bezirk ${lueckeBezirk}, Abstand Stelle ${lueckeZeile}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Evakuierung und Betreuung (Beobachter): gesperrte Anlage-Knöpfe und Verlaufs-Auslöser folgen der Staffel, Meldeaktionen fehlen', async ({
  page,
}) => {
  // LFH-435, seit LLH-1034 auf zwei Seiten: ohne Schreibrecht stehen „Evakuierungsbezirk
  // anlegen" und „Betreuungsstelle anlegen" GESPERRT, darüber der Rechtehinweis. „Stand melden",
  // „Belegung melden", beide Dreipunkte und „Zurücknehmen" im Verlauf fehlen. Die
  // Verlaufs-Auslöser bleiben — Aufklappen ist Lesen.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Raeumung Lesend`);

  const senden = async (
    modul: 'evacuation' | 'care',
    methode: 'post' | 'patch',
    pfad: string,
    data: unknown,
    was: string,
  ) => {
    const antwort = await page.request[methode](`/api/incidents/${einsatzId}/${modul}/${pfad}`, {
      data,
    });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  // Dieselbe Saat wie im Admin-Test: die Stände geben dem Verlauf Einträge, an denen
  // „Zurücknehmen" fehlen KANN; die offenen Stellen tragen Belegungen.
  for (const bezeichnung of ['Deichweg 1–9', 'Uferstraße 12–40']) {
    const bezirk = await senden(
      'evacuation',
      'post',
      'districts',
      { bezeichnung, plan_personen: 640, plan_erhebung: 'geschaetzt' },
      `Bezirk ${bezeichnung}`,
    );
    await senden(
      'evacuation',
      'post',
      `districts/${bezirk.id}/progress`,
      { evakuiert: 212, erhebung: 'gezaehlt' },
      'Stand',
    );
  }
  for (const bezeichnung of ['Turnhalle Ost', 'Gemeindehaus Süd']) {
    const stelle = await senden(
      'care',
      'post',
      'positions',
      { bezeichnung, art: 'notunterkunft', kapazitaet_personen: 150 },
      `Stelle ${bezeichnung}`,
    );
    await senden('care', 'patch', `positions/${stelle.id}`, { status: 'in_betrieb' }, 'Status');
    await senden('care', 'post', `positions/${stelle.id}/occupancies`, { belegt: 140 }, 'Belegung');
  }
  const zu = await senden(
    'care',
    'post',
    'positions',
    { bezeichnung: 'Schule Nord', art: 'anlaufstelle' },
    'Stelle Schule Nord',
  );
  await senden('care', 'patch', `positions/${zu.id}`, { status: 'geschlossen' }, 'Schließen');
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    // ── Evakuierung ──
    await ladeInDichte(page, `/einsaetze/${einsatzId}/evakuierung`, dichte);

    // Datenanker: zwei Bezirkszeilen sind geladen.
    const bezirkZeilen = page.locator('tr[data-row-key^="bezirk-"]');
    await expect(bezirkZeilen).toHaveCount(2);
    await rechteHinweisSteht(page);
    for (const [ziel, was] of [
      [bezirkZeilen.getByRole('button', { name: /^Stand melden für Bezirk / }), '„Stand melden"'],
      [bezirkZeilen.getByRole('button', { name: /^Aktionen zu Bezirk / }), 'Dreipunkt Bezirk'],
    ] as const) {
      await expect(ziel, `Vorbedingung: ohne Schreibrecht kein ${was}`).toHaveCount(0);
    }
    const kopf = await gesperrtHaeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Evakuierungsbezirk anlegen', exact: true }),
      soll,
      `Kopfaktion Evakuierung gesperrt (${dichte})`,
    );
    const verlaufBezirk = page.getByRole('button', { name: /^Verlauf zu Bezirk / });
    await expect(verlaufBezirk).toHaveCount(2);
    const vBezirk = await alleHaltenStufe(verlaufBezirk, soll, `Verlauf Bezirk (${dichte})`, 2);
    // Aufgeklappt: erst der Verlaufseintrag (Anker), dann fehlt „Zurücknehmen".
    await verlaufBezirk.first().click();
    await expect(page.locator('[data-lfh="verlauf-eintrag"]').first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: /zurücknehmen/i }),
      'Vorbedingung: ohne Schreibrecht kein „Zurücknehmen" im Verlauf',
    ).toHaveCount(0);

    // ── Betreuung ──
    await page.goto(`/einsaetze/${einsatzId}/betreuung`);
    const tabelle = page.getByRole('region', { name: 'Betreuungsstellen' });
    await expect(tabelle.locator('tr[data-row-key^="stelle-"]')).toHaveCount(3);
    await rechteHinweisSteht(page);
    for (const [ziel, was] of [
      [tabelle.getByRole('button', { name: /^Belegung melden für / }), '„Belegung melden"'],
      [tabelle.getByRole('button', { name: /^Aktionen zu Stelle / }), 'Dreipunkt Stelle'],
    ] as const) {
      await expect(ziel, `Vorbedingung: ohne Schreibrecht kein ${was}`).toHaveCount(0);
    }
    const stelleAnlegen = await gesperrtHaeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Betreuungsstelle anlegen', exact: true }),
      soll,
      `Kopfaktion Betreuung gesperrt (${dichte})`,
    );
    const verlaufZeile = tabelle.getByRole('button', { name: /^Verlauf zu Stelle / });
    await expect(verlaufZeile).toHaveCount(3);
    const vZeile = await alleHaltenStufe(verlaufZeile, soll, `Verlauf Stelle (${dichte})`, 3);

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Kopf Evakuierung gesperrt ${kopf}, Verlauf Bezirk ${vBezirk}, ` +
        `Kopf Betreuung gesperrt ${stelleAnlegen}, Verlauf Stelle ${vZeile}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Unterkunft planen (LLH-1525, Prüfliste LLH-1520 Kriterien 1 und 2) ──────────────────
//
// Die Eingaben leben nur auf der Seite: `stelleDichte` lädt neu und leert sie, deshalb baut
// `unterkunftAufbauen` den Messzustand je Stufe neu auf. Gemessen wird der vollste Stand der
// Grundlage: Weg „Räume“, Trennung an (je Raum ein Feld „Belegung“), zwei Räume (also je Raum
// „… entfernen“) und ein Abzug im ersten Raum; dazu die Kopfaktionen frei und der Dialog
// „Nachforderungen anlegen“ offen. Der Schalter folgt `kleineZeilenhoehe` (24 / 48 / 72,
// `switchMasse`), die Kästchen im Dialog demselben Boden ({@link BODEN_KAESTCHEN}).

const UNTERKUNFT_STELLE = 'Sporthalle Messweg';
const BODEN_SCHALTER = { kompakt: 24, komfortabel: 48, handschuh: 72 } as const;
/** Knöpfe der Grundlage im Messzustand: Abzug 1 entfernen, 2× Abzug hinzufügen, 2× Raum … entfernen, Raum hinzufügen. */
const UNTERKUNFT_GRUNDLAGE_KNOEPFE = 6;
/** Zahlenfelder: je Raum Länge und Breite, dazu Länge und Breite des Abzugs. */
const UNTERKUNFT_ZAHLENFELDER = 6;

async function unterkunftStelleSaeen(page: Page, einsatzId: string): Promise<number> {
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/care/positions`, {
    data: { bezeichnung: UNTERKUNFT_STELLE, art: 'notunterkunft', kapazitaet_personen: 30 },
  });
  expect(antwort.ok(), `Seeding Stelle: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return ((await antwort.json()) as { id: number }).id;
}

/** Bringt die Grundlage in den Messzustand; Datenanker ist die freie Kopfaktion (200 m² ⇒ 50 Plätze). */
async function unterkunftAufbauen(page: Page) {
  const grundlage = page.getByRole('region', { name: 'Grundlage', exact: true });
  await grundlage.getByRole('switch', { name: 'Nach Männern und Frauen trennen' }).click();
  const raum1 = grundlage.getByRole('group', { name: 'Raum 1' });
  await raum1.getByLabel('Länge Raum 1 (m)').fill('20');
  await raum1.getByLabel('Breite Raum 1 (m)').fill('10');
  await raum1.getByRole('button', { name: 'Abzug hinzufügen', exact: true }).click();
  await grundlage.getByRole('button', { name: 'Raum hinzufügen', exact: true }).click();
  await expect(grundlage.getByRole('group', { name: 'Raum 2' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Kapazität übernehmen · 50 Plätze', exact: true }),
  ).toBeEnabled();
  return grundlage;
}

test('Unterkunft planen (LLH-1525): Grundlage, Kopfaktionen und Dialog „Nachforderungen anlegen“ folgen der Dichte-Staffel, Abstand nach Stufe', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Unterkunft`);
  const stelleId = await unterkunftStelleSaeen(page, einsatzId);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/betreuung/${stelleId}/unterkunft`, dichte);
    const grundlage = await unterkunftAufbauen(page);

    const segmente = page.getByRole('main').locator('[data-lfh="segmentleiste"] button');
    await expect(segmente, 'Ansicht (2) und Grundlage (4)').toHaveCount(6);
    const segment = await alleHaltenStufe(segmente, soll, `Segment (${dichte})`, 6);
    const schalter = await haeltStufe(
      grundlage.getByRole('switch', { name: 'Nach Männern und Frauen trennen' }),
      BODEN_SCHALTER[dichte],
      `Schalter Trennung (${dichte}, Boden ${BODEN_SCHALTER[dichte]})`,
    );

    const zahlen = grundlage.locator('.ant-input-number');
    await expect(zahlen).toHaveCount(UNTERKUNFT_ZAHLENFELDER);
    const zahl = await alleHaltenStufe(
      zahlen,
      soll,
      `Zahlenfeld (${dichte})`,
      UNTERKUNFT_ZAHLENFELDER,
    );
    const texte = grundlage.getByRole('textbox', { name: /^Bezeichnung Raum \d$/ });
    await expect(texte).toHaveCount(2);
    const text = await alleHaltenStufe(texte, soll, `Bezeichnung (${dichte})`, 2);
    const auswahlen = grundlage.locator('.ant-select');
    await expect(auswahlen, 'je Raum „Belegung“').toHaveCount(2);
    const auswahl = await alleHaltenStufe(auswahlen, soll, `Belegung (${dichte})`, 2);

    const knoepfe = grundlage.getByRole('button');
    await expect(knoepfe).toHaveCount(UNTERKUNFT_GRUNDLAGE_KNOEPFE);
    const knopf = await alleHaltenStufe(
      knoepfe,
      soll,
      `Knopf der Grundlage (${dichte})`,
      UNTERKUNFT_GRUNDLAGE_KNOEPFE,
    );
    let abstandGrundlage = Number.POSITIVE_INFINITY;
    for (let i = 0; i < UNTERKUNFT_GRUNDLAGE_KNOEPFE; i += 1) {
      abstandGrundlage = Math.min(
        abstandGrundlage,
        await abstandZuNachbarn(grundlage, knoepfe.nth(i)),
      );
    }

    const kopfAktionen = page.locator('[data-lfh="seitenkopf-aktionen"]');
    const kopfKnoepfe = kopfAktionen.getByRole('button');
    await expect(kopfKnoepfe, 'Kapazität übernehmen, Nachforderungen anlegen').toHaveCount(2);
    const kopf = await alleHaltenStufe(kopfKnoepfe, soll, `Kopfaktion (${dichte})`, 2);
    const abstandKopf = await abstandZuNachbarn(kopfAktionen, kopfKnoepfe.first());

    const abstandSoll = ZIELABSTAND[dichte];
    if (abstandSoll != null) {
      expect(
        abstandGrundlage,
        `kleinster Abstand eines Knopfs der Grundlage zum Nachbarziel (${dichte})`,
      ).toBeGreaterThanOrEqual(abstandSoll - SUBPIXEL);
      expect(abstandKopf, `Abstand der Kopfaktionen (${dichte})`).toBeGreaterThanOrEqual(
        abstandSoll - SUBPIXEL,
      );
    }

    // Dialog „Nachforderungen anlegen“: Posten (Kästchen und Anzahl), Adressat, Priorität, Fuß.
    await kopfAktionen
      .getByRole('button', { name: 'Nachforderungen anlegen', exact: true })
      .click();
    const dialog = await dialogSteht(page, `Nachforderungen für ${UNTERKUNFT_STELLE}`);
    const posten = await mindestensKnoten(
      dialog.locator('label.ant-checkbox-wrapper'),
      3,
      `Posten (${dichte})`,
    );
    const kaestchen = await alleHaltenStufe(
      dialog.locator('label.ant-checkbox-wrapper'),
      BODEN_KAESTCHEN[dichte],
      `Kästchen Posten (${dichte}, Boden ${BODEN_KAESTCHEN[dichte]})`,
      posten,
    );
    await expect(dialog.locator('.ant-input-number')).toHaveCount(posten);
    const anzahl = await alleHaltenStufe(
      dialog.locator('.ant-input-number'),
      soll,
      `Anzahl (${dichte})`,
      posten,
    );
    await expect(dialog.locator('.ant-select'), 'Adressat, Priorität').toHaveCount(2);
    const auswahlDialog = await alleHaltenStufe(
      dialog.locator('.ant-select'),
      soll,
      `Adressat/Priorität (${dichte})`,
      2,
    );
    const fussKnoepfe = dialog.locator('.ant-modal-footer button');
    await expect(fussKnoepfe, 'Schließen, … anlegen').toHaveCount(2);
    const fuss = await alleHaltenStufe(fussKnoepfe, soll, `Fuß (${dichte})`, 2);
    const kreuz = await haeltStufe(
      dialog.locator('.ant-modal-close'),
      soll,
      `Schließkreuz (${dichte})`,
    );
    const abstandFuss = await abstandZuNachbarn(
      dialog.locator('.ant-modal-footer'),
      fussKnoepfe.first(),
    );
    if (abstandSoll != null) {
      expect(abstandFuss, `Abstand der Fußknöpfe (${dichte})`).toBeGreaterThanOrEqual(
        abstandSoll - SUBPIXEL,
      );
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    je.set(`${dichte} Zahlenfeld`, zahl);
    je.set(`${dichte} Schalter`, schalter);
    je.set(`${dichte} Kästchen`, kaestchen);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Segment ${segment}, Schalter ${schalter}, Zahlenfeld ${zahl}, ` +
        `Bezeichnung ${text}, Belegung ${auswahl}, Knopf Grundlage ${knopf} (Abstand ${abstandGrundlage}), ` +
        `Kopf ${kopf} (Abstand ${abstandKopf}), Dialog: ${posten} Posten, Kästchen ${kaestchen}, ` +
        `Anzahl ${anzahl}, Adressat/Priorität ${auswahlDialog}, Fuß ${fuss} (Abstand ${abstandFuss}), ` +
        `Kreuz ${kreuz}`,
    );
  }
  for (const sorte of ['Zahlenfeld', 'Schalter', 'Kästchen']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// Nur-Lese-Zweig (LFH-435): gesät als Admin, gemessen als Beobachter im selben Kontext. Gerechnet
// wird weiter im Browser, die Grundlage bleibt bedienbar; beide Kopfaktionen stehen gesperrt mit
// dem Rechtegrund daneben und halten trotzdem die Stufe.
test('Unterkunft planen (Beobachter, LLH-1525): Grundlage folgt der Staffel, beide Kopfaktionen stehen gesperrt mit Grund und halten die Stufe', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Unterkunft lesend`);
  const stelleId = await unterkunftStelleSaeen(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/betreuung/${stelleId}/unterkunft`, dichte);
    await rechteHinweisSteht(page);
    const grundlage = page.getByRole('region', { name: 'Grundlage', exact: true });
    const raum1 = grundlage.getByRole('group', { name: 'Raum 1' });
    await raum1.getByLabel('Länge Raum 1 (m)').fill('20');
    await raum1.getByLabel('Breite Raum 1 (m)').fill('10');
    // Datenanker: das Ergebnis rechnet auch lesend (200 m² ⇒ 50 Plätze).
    await expect(
      page.getByRole('group', { name: 'Ergebnis in Zahlen' }).getByText('50', { exact: true }),
    ).toBeVisible();

    const kopfAktionen = page.locator('[data-lfh="seitenkopf-aktionen"]');
    await expect(
      kopfAktionen.getByText(NUR_SCHREIBENDE),
      'Vorbedingung: der Rechtegrund steht an beiden Kopfaktionen',
    ).toHaveCount(2);
    const kapazitaet = await gesperrtHaeltStufe(
      kopfAktionen.getByRole('button', { name: 'Kapazität übernehmen', exact: true }),
      soll,
      `Kapazität übernehmen gesperrt (${dichte})`,
    );
    const nachfordern = await gesperrtHaeltStufe(
      kopfAktionen.getByRole('button', { name: 'Nachforderungen anlegen', exact: true }),
      soll,
      `Nachforderungen anlegen gesperrt (${dichte})`,
    );

    const segment = await alleHaltenStufe(
      page.getByRole('main').locator('[data-lfh="segmentleiste"] button'),
      soll,
      `Segment (${dichte})`,
      6,
    );
    const zahl = await alleHaltenStufe(
      grundlage.locator('.ant-input-number'),
      soll,
      `Zahlenfeld (${dichte})`,
      2,
    );
    const knopf = await alleHaltenStufe(
      grundlage.getByRole('button'),
      soll,
      `Knopf der Grundlage (${dichte})`,
      2,
    );
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Kapazität gesperrt ${kapazitaet}, Nachforderungen gesperrt ${nachfordern}, ` +
        `Segment ${segment}, Zahlenfeld ${zahl}, Knopf Grundlage ${knopf}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Stichprobe der Richtwerte-Listen (LLH-1525): Stammdaten → Unterkunft (Organisation) und
 * Einsatz-Einstellungen → Unterkunft. Jede Zeile trägt ein Zahlenfeld; gemessen wird JEDES.
 * Die Zahl der Richtwerte steht in `richtwerte_basis.json` — hier nur als Untergrenze.
 */
const RICHTWERT_FELDER_MINDESTENS = 20;

test('Richtwerte Unterkunft (LLH-1525): die Felder in Stammdaten und Einsatz-Einstellungen folgen der Dichte-Staffel', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Richtwerte`);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    const je: string[] = [];
    for (const [wo, pfad] of [
      ['Organisation', '/admin/stammdaten/unterkunft'],
      ['Einsatz', `/einsaetze/${einsatzId}/einstellungen/unterkunft`],
    ] as const) {
      await ladeInDichte(page, pfad, dichte);
      // Datenanker: die Zeile „Schlaffläche je Person“ steht als Feld.
      await expect(
        page.getByRole('spinbutton', { name: 'Schlaffläche je Person (m²)' }),
      ).toBeEnabled();
      const felder = page.locator('[data-schluessel] .ant-input-number');
      const kleinstes = await alleHaltenStufe(
        felder,
        soll,
        `Richtwert ${wo} (${dichte})`,
        RICHTWERT_FELDER_MINDESTENS,
      );
      je.push(`${wo} ${await felder.count()} Felder ≥ ${kleinstes}`);
    }
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${je.join(', ')}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Vorplanung (LLH-1595, Prüfliste LLH-1586 Kriterien 1 und 2) ───────────────────────────
//
// Gemessen im vollsten Stand aus `planung-kern.ts` (drei Posten in zwei Abschnitten, zwei Helfer,
// fünf Blöcke mit jeder Ampelstufe). Eine Nur-Lese-Ansicht gibt es nicht: wer nicht planen darf,
// sieht die Seiten gar nicht (`NurMitPlanungsrecht`), und wer planen darf (Admin und
// Org-Führungskraft), sieht dieselben Ziele. Deshalb kein Geschwister „(Beobachter)“.
//
// Felder werden generisch gegriffen: jedes äußerste Eingabeelement (`PLANUNG_FELD`), damit ein
// Feld ohne Staffel nicht durch eine Lücke in einer Liste fällt.

const PLANUNG_FELD =
  ':is(.ant-input-affix-wrapper, .ant-select, .ant-picker, .ant-input-number, input.ant-input)' +
  ':not(:is(.ant-input-affix-wrapper, .ant-select, .ant-picker, .ant-input-number) *)';

/** Abstand nach Stufe, falls die Stufe einen fordert; liefert den gemessenen Wert. */
function checkAbstand(abstand: number, dichte: keyof typeof ZIELABSTAND, was: string): number {
  const soll = ZIELABSTAND[dichte];
  if (soll != null) {
    expect(abstand, `${was} (${dichte}, Soll ≥ ${soll})`).toBeGreaterThanOrEqual(soll - SUBPIXEL);
  }
  return abstand;
}

/** Kleinster Abstand einer Menge von Zielen zu ihren Nachbarn in `bereich`. */
async function minAbstand(bereich: Locator, ziele: Locator): Promise<number> {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < (await ziele.count()); i += 1) {
    min = Math.min(min, await abstandZuNachbarn(bereich, ziele.nth(i)));
  }
  return min;
}

/**
 * Abstände der Blöcke im Raster: zwischen Blöcken VERSCHIEDENER Zeilen (`zeilen`, Zielabstand)
 * und zwischen Blöcken derselben Zeile (`inZeile`, nur gemeldet). Zwei Schichten an einem Posten
 * stoßen an der Schichtgrenze bündig aneinander: das Raster bildet die Uhrzeit ab, ein Spalt
 * verfälschte sie. Das ist die begründete Ausnahme vom Zielabstand (Abstimmung 08.11.2026);
 * gezielt wird dort über die Kante, nicht über den Spalt.
 */
async function measureRasterAbstaende(
  raster: Locator,
): Promise<{ zeilen: number; inZeile: number }> {
  return raster.evaluate((r) => {
    const bloecke = [...r.querySelectorAll<HTMLElement>('[data-lfh="schichtplan-block"]')];
    let zeilen = Number.POSITIVE_INFINITY;
    let inZeile = Number.POSITIVE_INFINITY;
    for (const a of bloecke) {
      for (const b of bloecke) {
        if (a === b) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const dx = Math.max(rb.left - ra.right, ra.left - rb.right, 0);
        const dy = Math.max(rb.top - ra.bottom, ra.top - rb.bottom, 0);
        const d = Math.max(dx, dy);
        const gleich =
          a.closest('[data-raster-zeile]')?.getAttribute('data-raster-zeile') ===
          b.closest('[data-raster-zeile]')?.getAttribute('data-raster-zeile');
        if (gleich) inZeile = Math.min(inZeile, d);
        else zeilen = Math.min(zeilen, d);
      }
    }
    return { zeilen, inZeile };
  });
}

test('Vorplanung (LLH-1595): Liste und Kopf im Bearbeiten folgen der Dichte-Staffel, Abstand nach Stufe', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const planung = await seedPlanung(page, `E2E Gate3 ${Date.now()} Vorplanung`);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    // ── Liste: Kopfaktion, Suche, Spaltenschalter, die Bezeichnung als Link.
    await ladeInDichte(page, '/planungen', dichte);
    const main = page.getByRole('main');
    await main.getByPlaceholder('Bezeichnung, Ort oder Zeitraum').fill(planung.bezeichnung);
    const link = main.getByRole('link', { name: planung.bezeichnung, exact: true });
    const hLink = await haeltStufe(link, soll, `Bezeichnung als Link (${dichte})`);
    const anlegen = await haeltStufe(
      page.locator('[data-lfh="adminpage-aktionen"]').getByRole('button'),
      soll,
      `Planung anlegen (${dichte})`,
    );
    const suche = await haeltStufe(
      main.locator('.ant-input-affix-wrapper'),
      soll,
      `Suche (${dichte})`,
    );
    const spalten = await haeltStufe(
      main.getByRole('button', { name: 'Spalten — Planungen', exact: true }),
      soll,
      `Spaltenschalter (${dichte})`,
    );

    // ── Planungsseite: Kopfaktion ⋮, „Planung bearbeiten“, Reiter.
    await page.goto(`/planungen/${planung.id}`);
    await waitForPlanung(page, planung.bezeichnung);
    const menue = page.getByRole('button', { name: `Aktionen zu ${planung.bezeichnung}` });
    const bearbeiten = page.getByRole('button', { name: 'Planung bearbeiten', exact: true });
    const hMenue = await haeltStufe(menue, soll, `⋮ der Planung (${dichte})`);
    const hBearbeiten = await haeltStufe(bearbeiten, soll, `Planung bearbeiten (${dichte})`);
    const reiter = await alleHaltenStufe(
      main.getByRole('tablist', { name: 'Bereiche der Planung' }).getByRole('tab'),
      soll,
      `Reiter (${dichte})`,
      3,
    );

    // ── Kopf im Bearbeiten: sechs Felder (der Zeitraum als zwei), Kalenderknöpfe, Speichern,
    //    Abbrechen.
    await bearbeiten.click();
    const form = page.getByRole('form', { name: 'Planung bearbeiten' });
    await expect(form.getByLabel('Höchstens im Dienst')).toBeVisible();
    const felder = form.locator(PLANUNG_FELD);
    const feld = await alleHaltenStufe(felder, soll, `Feld im Kopf (${dichte})`, 7);
    const knoepfe = form.getByRole('button');
    const knopf = await alleHaltenStufe(knoepfe, soll, `Knopf im Kopf (${dichte})`, 4);
    const abstandKopf = checkAbstand(
      await minAbstand(form, form.getByRole('button', { name: /^(Speichern|Abbrechen)$/ })),
      dichte,
      'Speichern und Abbrechen zum Nachbarziel',
    );
    await form.getByRole('button', { name: 'Abbrechen', exact: true }).click();
    await expect(form).toBeHidden();

    je.set(`${dichte} Feld`, feld);
    je.set(`${dichte} Reiter`, reiter);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Liste Link ${hLink}, Anlegen ${anlegen}, Suche ${suche}, ` +
        `Spalten ${spalten}; Seite ⋮ ${hMenue}, Bearbeiten ${hBearbeiten}, Reiter ${reiter}; ` +
        `Kopf Feld ${feld}, Knopf ${knopf} (Abstand ${abstandKopf})`,
    );
  }
  for (const sorte of ['Feld', 'Reiter']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Vorplanung (LLH-1595): Raster, Werkzeugzeile, Personenleiste und Dialog „Blöcke erzeugen“ folgen der Dichte-Staffel, Zeilen halten den Zielabstand', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const planung = await seedPlanung(page, `E2E Gate3 ${Date.now()} Vorplanung Plan`);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/planungen/${planung.id}`, dichte);
    await waitForPlanung(page, planung.bezeichnung);
    await waitForRaster(page);

    const werkzeug = page.locator('[data-lfh="schichtplan-werkzeugzeile"]');
    const segmente = await alleHaltenStufe(
      werkzeug.locator('[data-lfh="segmentleiste"] button'),
      soll,
      `Zeitspanne (${dichte})`,
      2,
    );
    // „Blöcke erzeugen“ liegt seit LLH-2418 (A2) unter „Mehr“.
    const aktionen = werkzeug.getByRole('button', {
      name: /^(Block anlegen|Mehr zum .+)$/,
    });
    const aktion = await alleHaltenStufe(aktionen, soll, `Werkzeug (${dichte})`, 2);
    const abstandWerkzeug = checkAbstand(
      await minAbstand(werkzeug, aktionen),
      dichte,
      'Block anlegen und Mehr zum Nachbarziel',
    );

    const raster = page.locator('[data-lfh="schichtplan-raster"]');
    const bloecke = raster.locator('[data-lfh="schichtplan-block"]');
    const block = await alleHaltenStufe(bloecke, soll, `Block (${dichte})`, BLOECKE_ANZAHL);
    const { zeilen, inZeile } = await measureRasterAbstaende(raster);
    checkAbstand(zeilen, dichte, 'Blöcke benachbarter Zeilen');

    // Die Zeilen der Personenleiste sind Griffe zum Ziehen, keine Tastaturziele (den Weg ohne
    // Ziehen trägt das Feld „Personen“ im Blockdialog): gemessen wird ihre Höhe.
    const leiste = page.getByRole('complementary', { name: 'Personen zum Einteilen' });
    const person = await alleHaltenStufe(
      leiste.locator('[data-lfh="schichtplan-person"]'),
      soll,
      `Person (${dichte})`,
      HELFER.length,
    );
    const personSuche = await haeltStufe(
      leiste.locator('.ant-input-affix-wrapper'),
      soll,
      `Personen suchen (${dichte})`,
    );

    // ── Dialog „Blöcke erzeugen“: Posten, Zeit (zwei Felder), Länge; Fuß und Kreuz.
    await werkzeug.getByRole('button', { name: /^Mehr zum / }).click();
    await page.getByRole('menuitem', { name: 'Blöcke erzeugen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Blöcke erzeugen' });
    await expect(dialog).toBeVisible();
    await modalRuht(page);
    const feld = await alleHaltenStufe(
      dialog.locator(PLANUNG_FELD),
      soll,
      `Feld „Blöcke erzeugen“ (${dichte})`,
      4,
    );
    const dialogAktion = dialog.locator('[data-lfh="erfassung-aktion"]');
    const fuss = dialogAktion.getByRole('button');
    const fussKnopf = await alleHaltenStufe(fuss, soll, `Fuß (${dichte})`, 2);
    const kreuz = await haeltStufe(dialog.locator('.ant-modal-close'), soll, `Kreuz (${dichte})`);
    const abstandFuss = checkAbstand(
      await minAbstand(dialogAktion, fuss),
      dichte,
      'Fußknöpfe „Blöcke erzeugen“',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    je.set(`${dichte} Block`, block);
    je.set(`${dichte} Person`, person);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Zeitspanne ${segmente}, Werkzeug ${aktion} (Abstand ${abstandWerkzeug}), ` +
        `Block ${block} (Zeilen ${zeilen}, in der Zeile ${inZeile}), Person ${person}, Suche ${personSuche}; ` +
        `Dialog Feld ${feld}, Fuß ${fussKnopf} (Abstand ${abstandFuss}), Kreuz ${kreuz}`,
    );
  }
  for (const sorte of ['Block', 'Person']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Vorplanung (LLH-1595): Reiter Posten mit ⋮-Menü und Dialog „Posten anlegen“, Reiter Helfer folgen der Dichte-Staffel, Abstand nach Stufe', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const planung = await seedPlanung(page, `E2E Gate3 ${Date.now()} Vorplanung Posten`);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    // ── Reiter Posten: „Posten anlegen“, Spaltenschalter, je Zeile ⋮.
    await ladeInDichte(page, `/planungen/${planung.id}?reiter=posten`, dichte);
    await waitForPlanung(page, planung.bezeichnung);
    const posten = page.locator('[data-lfh="planung-posten"]');
    await expect(posten.getByText('Fußtrupp', { exact: true })).toBeVisible();
    const anlegen = posten.getByRole('button', { name: 'Posten anlegen', exact: true });
    const hAnlegen = await haeltStufe(anlegen, soll, `Posten anlegen (${dichte})`);
    const abstandAnlegen = checkAbstand(
      await abstandZuNachbarn(posten, anlegen),
      dichte,
      '„Posten anlegen“ zum Nachbarziel',
    );
    const zeilenMenues = posten.getByRole('button', { name: /^Aktionen zu / });
    const zeilenMenue = await alleHaltenStufe(
      zeilenMenues,
      soll,
      `⋮ je Posten (${dichte})`,
      POSTEN.length,
    );
    const abstandZeilenMenue = checkAbstand(
      await minAbstand(posten, zeilenMenues),
      dichte,
      '⋮ je Posten zum Nachbarziel',
    );

    // Menü des ersten Postens („Nach oben“ gesperrt) und des mittleren (beide frei).
    let eintrag = Number.POSITIVE_INFINITY;
    for (const [name, gesperrt] of [
      ['RTW 1', 'Nach oben'],
      ['RTW 2', null],
    ] as const) {
      await posten.getByRole('button', { name: `Aktionen zu ${name}`, exact: true }).click();
      const menue = page.locator('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
      await expect(menue).toHaveCount(1);
      for (const wahl of ['Bearbeiten', 'Nach oben', 'Nach unten', 'Löschen']) {
        const item = menue.getByRole('menuitem', { name: wahl, exact: true });
        await expect(item).toHaveCount(1);
        if (wahl === gesperrt) await expect(item).toHaveAttribute('aria-disabled', 'true');
        const h = await ruhigeHoehe(item, `Menüeintrag ${wahl} an ${name} (${dichte})`);
        expect(
          h,
          `Menüeintrag ${wahl} an ${name} (${dichte}), Soll ≥ ${BODEN_MENUE[dichte]}`,
        ).toBeGreaterThanOrEqual(BODEN_MENUE[dichte] - SUBPIXEL);
        eintrag = Math.min(eintrag, h);
      }
      await page.keyboard.press('Escape');
      await expect(menue).toHaveCount(0);
    }

    // ── Dialog „Posten anlegen“ (Serie): Herkunft, Bezeichnung, Abschnitt, Schichtlänge, Soll,
    //    „Qualifikation fordern“, „Werte behalten“, Fuß und Kreuz.
    await anlegen.click();
    const dialog = page.getByRole('dialog', { name: 'Posten anlegen' });
    await expect(dialog).toBeVisible();
    await modalRuht(page);
    const feld = await alleHaltenStufe(
      dialog.locator(PLANUNG_FELD),
      soll,
      `Feld „Posten anlegen“ (${dichte})`,
      5,
    );
    const fordern = await haeltStufe(
      dialog.getByRole('button', { name: 'Qualifikation fordern', exact: true }),
      soll,
      `Qualifikation fordern (${dichte})`,
    );
    const behalten = await haeltStufe(
      dialog.locator('label.ant-checkbox-wrapper'),
      BODEN_KAESTCHEN[dichte],
      `Werte behalten (${dichte}, Boden ${BODEN_KAESTCHEN[dichte]})`,
    );
    const aktion = dialog.locator('[data-lfh="erfassung-aktion"]');
    const fuss = aktion.getByRole('button');
    const fussKnopf = await alleHaltenStufe(fuss, soll, `Fuß (${dichte})`, 3);
    const kreuz = await haeltStufe(dialog.locator('.ant-modal-close'), soll, `Kreuz (${dichte})`);
    const abstandFuss = checkAbstand(
      await minAbstand(aktion, fuss),
      dichte,
      'Fußknöpfe „Posten anlegen“',
    );
    // „Werte behalten“ steht in der Zeile über dem Fuß.
    const k = (await dialog.locator('label.ant-checkbox-wrapper').boundingBox())!;
    const f = (await fuss.first().boundingBox())!;
    const abstandBehalten = checkAbstand(
      f.y - (k.y + k.height),
      dichte,
      '„Werte behalten“ über dem Fuß',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // ── Reiter Helfer: „Helfer anlegen“, je Helfer Bearbeiten und Löschen.
    await page.getByRole('tab', { name: /^Helfer/ }).click();
    const helfer = page.locator('[data-lfh="planung-helfer"]');
    await expect(helfer.getByText(HELFER[1], { exact: true })).toBeVisible();
    const helferAnlegen = helfer.getByRole('button', { name: 'Helfer anlegen', exact: true });
    const hHelferAnlegen = await haeltStufe(helferAnlegen, soll, `Helfer anlegen (${dichte})`);
    const abstandHelferAnlegen = checkAbstand(
      await abstandZuNachbarn(helfer, helferAnlegen),
      dichte,
      '„Helfer anlegen“ zum Nachbarziel',
    );
    const zeilenKnoepfe = helfer.getByRole('button', { name: / (bearbeiten|löschen)$/ });
    const zeilenKnopf = await alleHaltenStufe(
      zeilenKnoepfe,
      soll,
      `Bearbeiten/Löschen je Helfer (${dichte})`,
      2 * HELFER.length,
    );
    const abstandZeile = checkAbstand(
      await minAbstand(helfer, zeilenKnoepfe),
      dichte,
      'Bearbeiten und Löschen je Helfer',
    );

    je.set(`${dichte} Feld`, feld);
    je.set(`${dichte} Menüeintrag`, eintrag);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Posten anlegen ${hAnlegen} (Abstand ${abstandAnlegen}), ` +
        `⋮ ${zeilenMenue} (Abstand ${abstandZeilenMenue}), Menüeintrag ${eintrag}; ` +
        `Dialog Feld ${feld}, Qualifikation ${fordern}, Werte behalten ${behalten}, ` +
        `Fuß ${fussKnopf} (Abstand ${abstandFuss}, zu „Werte behalten“ ${abstandBehalten}), Kreuz ${kreuz}; ` +
        `Helfer anlegen ${hHelferAnlegen} (Abstand ${abstandHelferAnlegen}), Zeile ${zeilenKnopf} (Abstand ${abstandZeile})`,
    );
  }
  for (const sorte of ['Feld', 'Menüeintrag']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Vorplanung (LLH-1595): die Handy-Liste des Plans folgt auf 390 px der Dichte-Staffel, Blöcke halten den Zielabstand', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(HANDSCHIRM);
  await anmelden(page, { startseite: false });
  const planung = await seedPlanung(page, `E2E Gate3 ${Date.now()} Vorplanung Handy`);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/planungen/${planung.id}`, dichte);
    await waitForPlanung(page, planung.bezeichnung);
    const liste = page.locator('[data-lfh="schichtplan-liste"]');
    const bloecke = liste.locator('[data-lfh="schichtplan-listen-block"]');
    await expect(bloecke).toHaveCount(BLOECKE_ANZAHL);
    const block = await alleHaltenStufe(bloecke, soll, `Block (${dichte})`, BLOECKE_ANZAHL);
    // Zwei Blöcke an RTW 1 und zwei an RTW 2 stehen untereinander.
    const abstand = checkAbstand(
      await minAbstand(liste, bloecke),
      dichte,
      'Blöcke der Handy-Liste',
    );
    const werkzeug = page
      .locator('[data-lfh="schichtplan-werkzeugzeile"]')
      .getByRole('button', { name: /^(Block anlegen|Mehr zum .+)$/ });
    const aktion = await alleHaltenStufe(werkzeug, soll, `Werkzeug (${dichte})`, 2);
    je.set(`${dichte} Block`, block);
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Block ${block} (Abstand ${abstand}), Werkzeug ${aktion}`,
    );
  }
  gegenprobe(je, 'Block');
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Verpflegung ──────────────────────────────────────────────────────────────────────
//
// Nur antd-`Button`, gemessen wird wegen der eigenen Flex-Hüllen (Aktionszeile der Karte,
// Aktionsspalte des `Zeitachseneintrag`). Der Sprung „Ausgabe öffnen“ ist ein `<a>` (LLH-1032):
// er erbt keine Steuerhöhe und trägt den Boden über `SprungKnopf`. ZWEI Karten, damit BEIDE
// Aktionsformen stehen:
//  - „Frühstück Deich": Fehlmenge, KEINE Ausgabe → vier Aktionen (Nachtragen, Bedarf,
//    Nachfordern, Löschen), also Menü; daneben nur der Sprung.
//  - „Mittag Deich": gedeckt durch zwei Ausgaben → Sprung, „Ausgabe nachtragen" und „Bedarf
//    bearbeiten" als Knöpfe, dazu die Klappe „Ausgaben" mit zwei leisen „Zurücknehmen"
//    (Textknopf, gleiche Zielgröße; LLH-2419 V6).
// Namen ohne den Modulnamen; jeder Namens-Regex endet mit dem Leerzeichen vor dem Zeitraum.

test('Verpflegung: Kartenaktionen folgen der Dichte-Staffel 30 / 48 / 72 px', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Essen`);

  const post = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/catering/${pfad}`, {
      data,
    });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  await post(
    'time-slots',
    {
      bezeichnung: 'Frühstück Deich',
      von_at: zeit(-30),
      bis_at: zeit(90),
      bedarf_kraefte: 60,
      bedarf_betreute: 20,
    },
    'Zeitfenster Frühstück',
  );
  const mittag = await post(
    'time-slots',
    {
      bezeichnung: 'Mittag Deich',
      von_at: zeit(-10),
      bis_at: zeit(110),
      bedarf_kraefte: 30,
      bedarf_betreute: 10,
    },
    'Zeitfenster Mittag',
  );
  for (const minuten of [-8, -4]) {
    await post(
      `time-slots/${mittag.id}/distributions`,
      { menge: 20, zeitpunkt_at: zeit(minuten), ort: 'Feldküche Nord' },
      'Ausgabe',
    );
  }

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/verpflegung`, dichte);

    const fruehstueck = page.getByRole('article', { name: /^Zeitfenster Frühstück Deich / });
    const mittagKarte = page.getByRole('article', { name: /^Zeitfenster Mittag Deich / });
    await expect(page.locator('[data-lfh="verpflegung-karte"]')).toHaveCount(2);
    await expect(fruehstueck).toHaveAttribute('data-einstufung', 'unterdeckung');
    await expect(mittagKarte).toHaveAttribute('data-einstufung', 'gedeckt');

    const oeffnen = page.getByRole('link', { name: /^Ausgabe öffnen zu \S.* / });
    const menue = fruehstueck.getByRole('button', {
      name: /^Aktionen zu Zeitfenster Frühstück Deich /,
    });
    const nachtragen = mittagKarte.getByRole('button', {
      name: /^Ausgabe nachtragen zu Mittag Deich /,
    });
    const bearbeiten = mittagKarte.getByRole('button', {
      name: /^Bedarf bearbeiten zu Mittag Deich /,
    });
    const zuruecknehmen = mittagKarte.getByRole('button', {
      name: /^Zurücknehmen: Ausgabe 20 EP um \d{4} zu Mittag Deich /,
    });
    // Die Buchungen liegen eingeklappt (LLH-2419 V1): erst der Klappkopf, dann die Rücknahmen.
    const ausgabenKlappe = mittagKarte.getByRole('button', { name: /^Ausgaben · 2 gebucht/ });
    await expect(zuruecknehmen).toHaveCount(0);
    const klappe = await haeltStufe(ausgabenKlappe, soll, `Klappe „Ausgaben" (${dichte})`);
    await ausgabenKlappe.click();
    // GENAUE Zahlen vor der Messung: `alleHaltenStufe` prüft nur eine Untergrenze.
    await expect(oeffnen).toHaveCount(2);
    await expect(menue).toHaveCount(1);
    await expect(fruehstueck.getByRole('button', { name: /^Bedarf bearbeiten zu / })).toHaveCount(
      0,
    );
    await expect(
      fruehstueck.getByRole('button', { name: /^Ausgabe nachtragen zu / }),
      'Frühstück: ab drei Aktionen liegt auch „Ausgabe nachtragen" im Menü',
    ).toHaveCount(0);
    await expect(nachtragen).toHaveCount(1);
    await expect(bearbeiten).toHaveCount(1);
    await expect(mittagKarte.getByRole('button', { name: /^Aktionen zu / })).toHaveCount(0);
    await expect(zuruecknehmen).toHaveCount(2);

    const sprung = await alleHaltenStufe(oeffnen, soll, `Ausgabe öffnen (${dichte})`, 2);
    const dreipunkt = await haeltStufe(menue, soll, `Dreipunkt (${dichte})`);
    const nachtrag = await haeltStufe(nachtragen, soll, `Ausgabe nachtragen (${dichte})`);
    const zweiter = await haeltStufe(bearbeiten, soll, `Bedarf bearbeiten (${dichte})`);
    const zurueck = await alleHaltenStufe(zuruecknehmen, soll, `Zurücknehmen (${dichte})`, 2);
    const kopf = await haeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Zeitfenster anlegen', exact: true }),
      soll,
      `Kopfaktion (${dichte})`,
    );

    // Abstand Kartenaktion ↔ Nachbar: im Handschuh-Betrieb ≥ 16 px (MIL-STD-1472F Fig. 24
    // [abgeleitet]); „Zurücknehmen" gegen JEDES andere Bedienziel der Karte.
    const luecke = async (links: Locator, rechts: Locator) => {
      const l = (await links.boundingBox())!;
      const r = (await rechts.boundingBox())!;
      return Math.round(r.x - (l.x + l.width));
    };
    const lueckeMenue = await luecke(
      fruehstueck.getByRole('link', { name: /^Ausgabe öffnen zu / }),
      menue,
    );
    const lueckeKnopf = await luecke(
      mittagKarte.getByRole('link', { name: /^Ausgabe öffnen zu / }),
      nachtragen,
    );
    const lueckeZweiter = await luecke(nachtragen, bearbeiten);
    const lueckeZurueck = Math.round(await abstandZuNachbarn(mittagKarte, zuruecknehmen.first()));
    if (dichte === 'handschuh') {
      expect(
        lueckeMenue,
        `Abstand „Ausgabe öffnen" ↔ Dreipunkt (handschuh, gemessen ${lueckeMenue}px)`,
      ).toBeGreaterThanOrEqual(16);
      expect(
        lueckeKnopf,
        `Abstand „Ausgabe öffnen" ↔ „Ausgabe nachtragen" (handschuh, gemessen ${lueckeKnopf}px)`,
      ).toBeGreaterThanOrEqual(16);
      expect(
        lueckeZweiter,
        `Abstand „Ausgabe nachtragen" ↔ „Bedarf bearbeiten" (handschuh, gemessen ${lueckeZweiter}px)`,
      ).toBeGreaterThanOrEqual(16);
      expect(
        lueckeZurueck,
        `Abstand „Zurücknehmen" ↔ nächstes Ziel der Karte (handschuh, gemessen ${lueckeZurueck}px)`,
      ).toBeGreaterThanOrEqual(16);
    }

    // Bearbeiten in der Karte (LLH-1139, `frontend/AGENTS.md`, „Bearbeiten in der Ansicht“):
    // Speichern/Abbrechen folgen derselben Staffel, Escape schließt ohne Aufruf.
    await bearbeiten.click();
    const bearbeitung = mittagKarte.getByRole('form', { name: 'Mittag Deich bearbeiten' });
    await expect(bearbeitung).toBeVisible();
    const speichern = bearbeitung.getByRole('button', { name: 'Speichern', exact: true });
    const abbrechen = bearbeitung.getByRole('button', { name: 'Abbrechen', exact: true });
    const hSpeichern = await haeltStufe(speichern, soll, `Speichern in der Karte (${dichte})`);
    const hAbbrechen = await haeltStufe(abbrechen, soll, `Abbrechen in der Karte (${dichte})`);
    const sb = (await speichern.boundingBox())!;
    const ab = (await abbrechen.boundingBox())!;
    const [erster, zweiterKnopf] = sb.x < ab.x ? [sb, ab] : [ab, sb];
    const lueckeLeiste = Math.round(zweiterKnopf.x - (erster.x + erster.width));
    if (dichte === 'handschuh') {
      expect(
        lueckeLeiste,
        `Abstand „Speichern" ↔ „Abbrechen" (handschuh, gemessen ${lueckeLeiste}px)`,
      ).toBeGreaterThanOrEqual(16);
    }
    await bearbeitung.getByRole('textbox', { name: 'Bezeichnung' }).press('Escape');
    await expect(bearbeitung).toHaveCount(0);
    await expect(bearbeiten).toBeFocused();

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Ausgabe öffnen ${sprung}, Dreipunkt ${dreipunkt}, ` +
        `Ausgabe nachtragen ${nachtrag}, Bedarf bearbeiten ${zweiter}, Zurücknehmen ${zurueck}, ` +
        `Klappe Ausgaben ${klappe}, Kopf ${kopf}, Abstand Menü ${lueckeMenue}, Abstand Knopf ${lueckeKnopf}, ` +
        `Abstand Nachtragen ${lueckeZweiter}, Abstand Zurücknehmen ${lueckeZurueck}, ` +
        `Speichern ${hSpeichern}, Abbrechen ${hAbbrechen}, Abstand Leiste ${lueckeLeiste}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Ausgabeansicht (LLH-1032, design.md D9) ─────────────────────────────────────────
//
// „+1“ ist eine Ausnahme NACH OBEN: in jeder Stufe ≥ 72 px hoch und breit, am unteren Rand (im
// unteren Drittel des Fensters). Alle übrigen Zähltasten folgen der Staffel; in `handschuh`
// stehen sie ≥ 16 px auseinander. „−1“ und „Buchen“ sind ohne Sammlung gesperrt und werden als
// gesperrte Ziele gemessen. Der Boden 72 steht als Literal, wie die Staffel.

test('Ausgabeansicht: „+1“ ≥ 72 px in jeder Stufe und unten, übrige Zähltasten nach Staffel, Abstand ≥ 16 px im Handschuh', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Zaehlen`);
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/catering/time-slots`, {
    data: {
      bezeichnung: 'Mittag Deich',
      von_at: zeit(-10),
      bis_at: zeit(110),
      bedarf_kraefte: 30,
      bedarf_betreute: 10,
      sonderkost: { vegetarisch: 4 },
    },
  });
  expect(antwort.ok(), `Seeding: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  const zf = (await antwort.json()) as { id: number };

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/verpflegung/${zf.id}/ausgabe`, dichte);
    await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
    const feld = page.locator('[data-lfh="zaehltasten"]');
    const plus1 = feld.getByRole('button', { name: '+1', exact: true });
    const uebrige = [
      feld.getByRole('button', { name: 'Menge …', exact: true }),
      feld.getByRole('button', { name: '+5', exact: true }),
      feld.getByRole('button', { name: '+10', exact: true }),
      page.getByRole('button', { name: /^vegetarisch 0\/4/ }),
    ];
    const minus = feld.getByRole('button', { name: '−1', exact: true });
    const buchen = page.getByRole('button', { name: 'Buchen', exact: true });

    // „+1“: Höhe UND Breite ≥ 72, in jeder Stufe.
    await expect(plus1).toHaveCount(1);
    const k = (await plus1.boundingBox())!;
    expect(
      k.height + SUBPIXEL,
      `„+1“ hoch (${dichte}, gemessen ${k.height}px)`,
    ).toBeGreaterThanOrEqual(72);
    expect(
      k.width + SUBPIXEL,
      `„+1“ breit (${dichte}, gemessen ${k.width}px)`,
    ).toBeGreaterThanOrEqual(72);
    const fenster = page.viewportSize()!;
    expect(
      k.y + k.height / 2,
      `„+1“ im unteren Drittel (${dichte}, Mitte bei ${k.y + k.height / 2}px von ${fenster.height}px)`,
    ).toBeGreaterThanOrEqual((fenster.height * 2) / 3);

    const werte: number[] = [];
    for (const [i, t] of uebrige.entries())
      werte.push(await haeltStufe(t, soll, `Zähltaste ${i} (${dichte})`));
    const gesperrt = [
      await gesperrtHaeltStufe(minus, soll, `„−1“ gesperrt (${dichte})`),
      await gesperrtHaeltStufe(buchen, soll, `„Buchen“ gesperrt (${dichte})`),
    ];

    // Abstand je Nachbarpaar im Tastenfeld: −1 · Menge … · +5 · +10 · +1.
    const reihe = [minus, ...uebrige.slice(0, 3), plus1];
    const luecken: number[] = [];
    for (let i = 0; i + 1 < reihe.length; i++) {
      const l = (await reihe[i].boundingBox())!;
      const r = (await reihe[i + 1].boundingBox())!;
      // Gleiche Zeile: waagerechter Abstand; sonst (Umbruch) senkrechter.
      luecken.push(
        Math.round(
          Math.abs(l.y - r.y) < 1 ? r.x - (l.x + l.width) : Math.abs(r.y - (l.y + l.height)),
        ),
      );
    }
    if (dichte === 'handschuh') {
      for (const [i, l] of luecken.entries()) {
        expect(
          l,
          `Abstand Zähltaste ${i} ↔ ${i + 1} (handschuh, gemessen ${l}px)`,
        ).toBeGreaterThanOrEqual(16);
      }
    }
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): +1 ${k.width}×${k.height}, übrige ${werte.join('/')}, ` +
        `gesperrt ${gesperrt.join('/')}, Abstände ${luecken.join('/')}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Verpflegung (Beobachter): gesperrte Primäraktion und Ansichtsleiste folgen der Staffel, Kartenaktionen fehlen', async ({
  page,
}) => {
  // LFH-435: ohne Schreibrecht steht „Zeitfenster anlegen" GESPERRT im Kopf, darüber der
  // Rechtehinweis. Die Aktionszeile der Karte (`verpflegung-aktionen`) entfällt ganz, ebenso
  // „Zurücknehmen" an den Ausgaben; es bleibt nur der Klappkopf „Ausgaben" (LLH-2419). Gemessen werden die gesperrte Primäraktion und die Segmente
  // der Ansichtsleiste.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Essen Lesend`);

  const post = async (pfad: string, data: unknown, was: string) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/catering/${pfad}`, {
      data,
    });
    expect(
      antwort.ok(),
      `Seeding ${was}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  // Dieselbe Saat wie im Admin-Test: die Ausgaben am Mittag geben „Zurücknehmen" eine Stelle,
  // an der es fehlen KANN.
  await post(
    'time-slots',
    {
      bezeichnung: 'Frühstück Deich',
      von_at: zeit(-30),
      bis_at: zeit(90),
      bedarf_kraefte: 60,
      bedarf_betreute: 20,
    },
    'Zeitfenster Frühstück',
  );
  const mittag = await post(
    'time-slots',
    {
      bezeichnung: 'Mittag Deich',
      von_at: zeit(-10),
      bis_at: zeit(110),
      bedarf_kraefte: 30,
      bedarf_betreute: 10,
    },
    'Zeitfenster Mittag',
  );
  for (const minuten of [-8, -4]) {
    await post(
      `time-slots/${mittag.id}/distributions`,
      { menge: 20, zeitpunkt_at: zeit(minuten), ort: 'Feldküche Nord' },
      'Ausgabe',
    );
  }
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/verpflegung`, dichte);

    // Datenanker: beide Karten mit ihrer Einstufung und die zwei Ausgaben am Mittag.
    const karten = page.locator('[data-lfh="verpflegung-karte"]');
    const fruehstueck = page.getByRole('article', { name: /^Zeitfenster Frühstück Deich / });
    const mittagKarte = page.getByRole('article', { name: /^Zeitfenster Mittag Deich / });
    await expect(karten).toHaveCount(2);
    await expect(fruehstueck).toHaveAttribute('data-einstufung', 'unterdeckung');
    await expect(mittagKarte).toHaveAttribute('data-einstufung', 'gedeckt');
    // Die Buchungen liegen eingeklappt (LLH-2419 V1); Lesen darf aufklappen.
    await mittagKarte.getByRole('button', { name: /^Ausgaben · 2 gebucht/ }).click();
    await expect(mittagKarte.locator('[data-lfh="verpflegung-ausgabe"]')).toHaveCount(2);

    // ── VORBEDINGUNGEN: Rechtehinweis steht, die Karten tragen keine Aktion.
    await rechteHinweisSteht(page);
    await expect(
      karten.locator('[data-lfh="verpflegung-aktionen"]'),
      'Vorbedingung: ohne Schreibrecht keine Aktionszeile an den Karten',
    ).toHaveCount(0);
    await expect(
      karten.getByRole('button'),
      'Vorbedingung: ohne Schreibrecht nur der Klappkopf „Ausgaben" (auch kein „Zurücknehmen")',
    ).toHaveCount(1);

    // ── Was bleibt: gesperrte Primäraktion und die drei Segmente der Ansichtsleiste
    //    (`role="radio"`, deshalb per Struktur gegriffen).
    const kopf = await gesperrtHaeltStufe(
      page
        .locator('[data-lfh="seitenkopf-aktionen"]')
        .getByRole('button', { name: 'Zeitfenster anlegen', exact: true }),
      soll,
      `„Zeitfenster anlegen" gesperrt (${dichte})`,
    );
    const segmente = page.locator(
      '[data-lfh="verpflegung-werkzeugzeile"] [data-lfh="segmentleiste"] button',
    );
    await expect(segmente).toHaveCount(3);
    const segment = await alleHaltenStufe(segmente, soll, `Ansichts-Segment (${dichte})`, 3);

    gemessen.push(`${dichte} (Soll ≥ ${soll}): Primär gesperrt ${kopf}, Segment ${segment}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Verpflegungsstellen (LLH-1040) ────────────────────────────────────────────────────
//
// Ansicht „Stellen“: eine GEPLANTE Stelle trägt drei Aktionen hinter einem `MenueAusloeser`, eine
// AKTIVE zwei Knöpfe („Bearbeiten …“, „Auflösen“) in `stelle-aktionen` (Lücke `marginSM` =
// 8 / 12 / 16 px). Die Stellenwahl der Ausgabeansicht ist ein antd-`Select` (`.ant-select` trägt
// die Steuerhöhe); vorgewählt ist die einzige zugeordnete Stelle.

test('Verpflegungsstellen: Zeilenaktionen und Stellenwahl der Ausgabeansicht folgen der Staffel, Abstand ≥ 16 px im Handschuh', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Stellen`);
  const basis = `/api/incidents/${einsatzId}/catering`;
  const senden = async (pfad: string, data: unknown, methode: 'post' | 'patch' = 'post') => {
    const antwort = await page.request[methode](`${basis}/${pfad}`, { data });
    expect(
      antwort.ok(),
      `Seeding ${pfad}: ${antwort.status()} ${await antwort.text()}`,
    ).toBeTruthy();
    return (await antwort.json()) as { id: number };
  };
  const jetzt = Date.now();
  const zeit = (minuten: number) => new Date(jetzt + minuten * 60_000).toISOString();
  await senden('positions', { bezeichnung: 'Zuführung Deich', art: 'zufuehrung' });
  const feldkueche = await senden('positions', {
    bezeichnung: 'Feldküche BR Sportplatz',
    art: 'feldkueche',
  });
  await senden(`positions/${feldkueche.id}/status`, { status: 'aktiv' });
  const zf = await senden('time-slots', {
    bezeichnung: 'Mittag Deich',
    von_at: zeit(-10),
    bis_at: zeit(110),
    bedarf_kraefte: 30,
    bedarf_betreute: 0,
  });
  await senden(`time-slots/${zf.id}`, { stelle_ids: [feldkueche.id] }, 'patch');

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/verpflegung`, dichte);
    await page.getByRole('radio', { name: 'Stellen (2)' }).click();
    const geplant = page.getByRole('article', { name: 'Stelle Zuführung Deich' });
    const aktiv = page.getByRole('article', { name: 'Stelle Feldküche BR Sportplatz' });
    await expect(geplant).toHaveAttribute('data-status', 'geplant');
    await expect(aktiv).toHaveAttribute('data-status', 'aktiv');

    const menue = await haeltStufe(
      geplant.getByRole('button', { name: 'Aktionen zu Stelle Zuführung Deich', exact: true }),
      soll,
      `Menü der geplanten Stelle (${dichte})`,
    );
    const knoepfe = aktiv.locator('[data-lfh="stelle-aktionen"]').getByRole('button');
    const knopf = await alleHaltenStufe(knoepfe, soll, `Knöpfe der aktiven Stelle (${dichte})`, 2);
    await expect(knoepfe).toHaveCount(2);
    const luecke = await abstandZuNachbarn(
      aktiv.locator('[data-lfh="stelle-aktionen"]'),
      knoepfe.first(),
    );
    if (dichte === 'handschuh') {
      expect(
        luecke,
        `Abstand „Bearbeiten …“ ↔ „Auflösen“ (handschuh, gemessen ${luecke}px)`,
      ).toBeGreaterThanOrEqual(16 - SUBPIXEL);
    }

    await page.goto(`/einsaetze/${einsatzId}/verpflegung/${zf.id}/ausgabe`);
    await expect(page.getByRole('heading', { level: 1, name: 'Mittag Deich' })).toBeVisible();
    const wahl = page.locator('[data-lfh="ausgabe-stelle"] .ant-select');
    await expect(wahl).toContainText('Feldküche BR Sportplatz');
    const stellenwahl = await haeltStufe(wahl, soll, `Stellenwahl (${dichte})`);

    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Menü ${menue}, Knöpfe ${knopf}, Lücke ${luecke}, ` +
        `Stellenwahl ${stellenwahl}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Betroffene ───────────────────────────────────────────────────────────────────────
//
// Vier Flächen:
//  - Liste: der Zustand-Knopf leer („… hinzufügen") und gefüllt („… bearbeiten", der Wert
//    selbst ist ein Textknopf der `BemerkungZelle`), dazu der Abstand zum nächsten Ziel.
//  - Detailseite: „Auf Lagekarte verorten", ein handgebauter `<Link>` in einer
//    `Descriptions`-Zelle — ein `<a>` erbt keine Steuerhöhe.
//  - Aufnahme-Route und Modal mit „Weitere Angaben": Zustand, Koordinate, „vermisst seit".
//  - Karte `?ansicht=karte`: Marker (WebGL, per KLICK mit Versatz neben den gezeichneten
//    Kreis gemessen), Cluster-Donut (DOM) und die Kartenknöpfe.

/** Die Zeile einer Person in der Tabelle (antd `data-row-key` = DB-`id`). */
const personZeile = (page: Page, id: number) =>
  page.locator(`tr.ant-table-row[data-row-key="${id}"]`);

async function personAnlegen(page: Page, einsatzId: string, daten: object): Promise<number> {
  const antwort = await page.request.post(`/api/incidents/${einsatzId}/persons`, { data: daten });
  expect(antwort.ok(), `Seeding Person: ${antwort.status()} ${await antwort.text()}`).toBeTruthy();
  return ((await antwort.json()) as { id: number }).id;
}

/**
 * Kleinster Achsen-Abstand von `ziel` zu irgendeinem anderen Bedienziel in `bereich`.
 * Vorfahren und Nachfahren des Ziels zählen nicht — sie SIND das Ziel. `ohne` nimmt Ziele
 * unter einem Selektor aus (etwa die rechts fixierte Aktionsspalte, unter die rollende Spalten
 * laufen dürfen).
 */
async function abstandZuNachbarn(bereich: Locator, ziel: Locator, ohne?: string): Promise<number> {
  const zielGriff = await ziel.elementHandle();
  const abstand = await bereich.evaluate(
    (wurzel, [z, ausnahme]) => {
      const a = (z as Element).getBoundingClientRect();
      const kandidaten = wurzel.querySelectorAll<HTMLElement>(
        'a[href], button, [role="button"], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      let min = Number.POSITIVE_INFINITY;
      for (const k of kandidaten) {
        if (k === z || k.contains(z as Element) || (z as Element).contains(k)) continue;
        if (ausnahme && k.closest(ausnahme)) continue;
        const b = k.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) continue;
        const dx = Math.max(b.left - a.right, a.left - b.right, 0);
        const dy = Math.max(b.top - a.bottom, a.top - b.bottom, 0);
        min = Math.min(min, Math.max(dx, dy));
      }
      return min;
    },
    [zielGriff, ohne ?? null] as const,
  );
  // Ohne jedes Nachbarziel bliebe der Wert +∞ und „≥ 16 px" trivial grün.
  expect(Number.isFinite(abstand), 'mindestens ein Nachbarziel in der Zeile').toBe(true);
  return abstand;
}

/** Die `Segmentleiste` ist eine Spur ohne Fuge (LLH-2401, `theme/sprache.css`). */
const SPUR_FUGE = '0px 0px';

/**
 * Zielabstand im Fugenraster (LFH-630, LFH-865): jedes der `ziele` gegen jedes andere
 * Bedienziel in `raster`, Soll nach {@link ZIELABSTAND} (`kompakt` nur gemessen). Im Handschuh
 * zusätzlich die berechnete Fuge: sie bleibt `fuge` in beiden Richtungen — der Abstand kommt aus
 * dem Einzug in der Zelle, nicht aus einer breiteren Fuge. Vorgabe 1 px (Fugenraster); die
 * `Segmentleiste` ist seit LLH-2401 eine Spur ohne Fuge (`SPUR_FUGE`), dort trägt der Einzug den
 * Abstand allein. Liefert den kleinsten Abstand.
 */
async function zielabstandImFugenraster(
  raster: Locator,
  ziele: Locator,
  dichte: keyof typeof ZIELABSTAND,
  name: string,
  mindestens: number,
  fuge = '1px 1px',
): Promise<number> {
  const anzahl = await mindestensKnoten(ziele, mindestens, name);
  let abstand = Number.POSITIVE_INFINITY;
  for (let i = 0; i < anzahl; i += 1) {
    abstand = Math.min(abstand, await abstandZuNachbarn(raster, ziele.nth(i)));
  }
  const soll = ZIELABSTAND[dichte];
  if (soll != null) {
    expect(abstand, `kleinster Abstand zwischen ${name} (${dichte})`).toBeGreaterThanOrEqual(
      soll - SUBPIXEL,
    );
  }
  if (dichte === 'handschuh') {
    const gemessen = await raster.evaluate((el) => {
      const stil = getComputedStyle(el);
      return `${stil.columnGap} ${stil.rowGap}`;
    });
    expect(gemessen, `${name}: die Fuge wächst im Handschuh-Betrieb nicht`).toBe(fuge);
  }
  return abstand;
}

test('Betroffene Liste: Zustand-Knopf leer und gefüllt folgen der Staffel, Abstand ≥ 16 px im Handschuh', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Betroffene`);
  await personAnlegen(page, einsatzId, { name: 'Albers' });
  const gefuellt = await personAnlegen(page, einsatzId, { name: 'Brandt', zustand: 'gehfähig' });

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen`, dichte);
    const leer = page.getByRole('button', { name: 'Zustand / Verdacht zu R-001 hinzufügen' });
    const voll = page.getByRole('button', { name: 'Zustand / Verdacht zu R-002 bearbeiten' });
    const hLeer = await haeltStufe(leer, soll, `Zustand-Knopf leer (${dichte})`);
    const hVoll = await haeltStufe(voll, soll, `Zustand-Knopf gefüllt (${dichte})`);
    for (const [ziel, name] of [
      [leer, 'leer'],
      [voll, 'gefüllt'],
    ] as const) {
      const breite = (await ziel.boundingBox())!.width;
      expect(breite, `Zustand-Knopf ${name} (${dichte}) breit ${breite}px`).toBeGreaterThanOrEqual(
        24 - SUBPIXEL,
      );
    }
    // Gegen die Ziele der mitrollenden Spalten. Das ⋮ steht in der rechts fixierten Aktionsspalte
    // (LLH-1721); läuft die Tabelle waagerecht über (Fükw im Handschuh), rollen die Spalten unter
    // sie, und ihr Abstand zum Zustand-Knopf hängt an der Rollstellung. Dafür gilt die Regel
    // „nicht ganz dahinter“ (Spec `einsatztauglichkeit-layout`, „Durch eine Zeile neben der
    // fixierten Aktionsspalte“), geprüft in `e2e/fokus-verdeckung.spec.ts`.
    const abstand = await abstandZuNachbarn(
      personZeile(page, gefuellt),
      voll,
      '.ant-table-cell-fix-end',
    );
    if (dichte === 'handschuh') {
      expect(abstand, `Abstand Zustand-Knopf → Nachbarziel (handschuh)`).toBeGreaterThanOrEqual(
        16 - SUBPIXEL,
      );
    }
    // Zeilenaktionen (LLH-1130): Sichtungsauslöser, „Verbleib erfassen“ in der Lücke und der
    // Menüauslöser der Aktionsspalte sind antd-Knöpfe und folgen der Staffel.
    const zeilenZiele = [
      [page.getByRole('button', { name: 'R-001 sichten' }), 'Sichtungsauslöser'],
      [page.getByRole('button', { name: 'Verbleib erfassen für R-001' }), 'Verbleib erfassen'],
      [page.getByRole('button', { name: 'Aktionen zu R-001' }), 'Zeilenmenü'],
    ] as const;
    const hZiele: string[] = [];
    for (const [ziel, name] of zeilenZiele) {
      hZiele.push(`${name} ${await haeltStufe(ziel, soll, `${name} (${dichte})`)}`);
      const breite = (await ziel.boundingBox())!.width;
      expect(breite, `${name} (${dichte}) breit ${breite}px`).toBeGreaterThanOrEqual(24 - SUBPIXEL);
    }
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): leer ${hLeer}, gefüllt ${hVoll}, Abstand ${abstand}, ${hZiele.join(', ')}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Betroffene Liste (Beobachter): die Ansichtsleiste folgt der Staffel, Zustand-Knöpfe und Erfassung fehlen', async ({
  page,
}) => {
  // LFH-435: der Nur-Lese-Zweig der Betroffenen NIMMT WEG — Zustand steht als Text statt als
  // `BemerkungZelle`, Erfassungsband, die zwei Kopfknöpfe und die Zeilenaktionen (Sichtung,
  // „Verbleib erfassen“, Zeilenmenü, LLH-1130) fehlen; über der Liste steht „Nur Ansicht · Grund“.
  // Dem Beobachter bleibt im Kopf die Ansichtsleiste; sie wird gemessen.
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Betroffene Lesend`);
  await personAnlegen(page, einsatzId, { name: 'Albers' });
  const gefuellt = await personAnlegen(page, einsatzId, { name: 'Brandt', zustand: 'gehfähig' });
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen`, dichte);

    // Datenanker: die Zeile mit gesätem Zustand ist geladen und zeigt ihn als Text.
    await expect(personZeile(page, gefuellt)).toContainText('gehfähig');

    // ── VORBEDINGUNGEN: die Schreibziele fehlen.
    await expect(
      page.getByRole('button', { name: /^Zustand \/ Verdacht zu R-\d+ (hinzufügen|bearbeiten)$/ }),
      'Vorbedingung: ohne Schreibrecht keine Zustand-Knöpfe',
    ).toHaveCount(0);
    await expect(page.locator('[data-lfh="zustand-zelle"]')).toHaveCount(0);
    await expect(
      page.locator('[data-lfh="rechte-hinweis"]'),
      'Vorbedingung: „Nur Ansicht“ mit Grund über der Liste',
    ).toContainText('Nur Ansicht');
    await expect(
      page.getByRole('button', {
        name: /^(Sichtung R-\d+ ändern|R-\d+ sichten|Aktionen zu R-|Verbleib erfassen für R-)/,
      }),
      'Vorbedingung: ohne Schreibrecht keine Zeilenaktionen',
    ).toHaveCount(0);
    await expect(
      page.locator('[data-lfh="erfassungsband"]'),
      'Vorbedingung: ohne Schreibrecht kein Erfassungsband',
    ).toHaveCount(0);
    const kopfAktionen = page.locator('[data-lfh="seitenkopf-aktionen"]');
    for (const name of ['Betroffene erfassen', 'Vermisst melden']) {
      await expect(
        kopfAktionen.getByRole('button', { name, exact: true }),
        `Vorbedingung: ohne Schreibrecht kein Kopfknopf „${name}"`,
      ).toHaveCount(0);
    }

    // ── Was bleibt: die vier Segmente der Ansichtsleiste im Kopf (`role="radio"`): Zeilen,
    // Sichtungsraster, Karte und Anmeldung (LLH-2552).
    const leiste = kopfAktionen.locator('[data-lfh="segmentleiste"]');
    const segmente = leiste.locator('button');
    await expect(segmente).toHaveCount(4);
    const segment = await alleHaltenStufe(segmente, soll, `Ansichts-Segment (${dichte})`, 4);
    // Zielabstand (LFH-865): die Segmente rücken in ihrer Rasterzelle ein; die Spur hat keine
    // Fuge (LLH-2401), der Abstand kommt allein aus dem Einzug.
    const abstand = await zielabstandImFugenraster(
      leiste,
      segmente,
      dichte,
      'Segmenten',
      4,
      SPUR_FUGE,
    );

    gemessen.push(`${dichte} (Soll ≥ ${soll}): Segment ${segment}, Abstand ${abstand}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Personendaten feldweise (LLH-1103, Spec `einsatztauglichkeit-layout`, „Leere Angaben mit
 * Schreibrecht“): die Knöpfe „+ …“ der Zeile „Ohne Angabe“ und die Wertknöpfe im Raster halten
 * die Staffel.
 */
test('Betroffene Detailseite: Knöpfe „+ …“ und Wertknöpfe der Personendaten folgen der Staffel', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Personendaten`);
  const id = await personAnlegen(page, einsatzId, { name: 'Claasen' });

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen/${id}`, dichte);
    const daten = page.locator('[data-lfh="personendaten"]');
    const plus = daten.getByRole('button', { name: 'Geburtsdatum eintragen', exact: true });
    const wert = daten.getByRole('button', { name: 'Name bearbeiten', exact: true });
    const hPlus = await haeltStufe(plus, soll, `„+ Geburtsdatum“ (${dichte})`);
    const hWert = await haeltStufe(wert, soll, `Wertknopf „Name“ (${dichte})`);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): + ${hPlus}, Wert ${hWert}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Die Knöpfe „+ …“ der Zeile „Ohne Angabe“ brechen am Handschirm um. Auch zwischen den Reihen
 * stehen sie nach der Leitlinie auseinander, ≥ 8 px mit Maus (`kompakt`), ≥ 16 px mit Touch —
 * dieselbe Stufe wie der Dialogfuß (`padding`, 12/20/24 px). Gemessen wird der Abstand zwischen
 * den Knopfkanten zweier Reihen, nicht der Stil. Mutationsprobe: `rowGap` weg — 0 px, rot.
 */
test('Betroffene Detailseite: die Knöpfe „+ …“ halten auch umgebrochen den Abstand', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(HANDSCHIRM);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Ohne Angabe`);
  const id = await personAnlegen(page, einsatzId, { name: 'Claasen' });
  const boden = { kompakt: 8, komfortabel: 16, handschuh: 16 } as const;

  const gemessen: string[] = [];
  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen/${id}`, dichte);
    const zeile = page.locator('[data-lfh="personendaten"] [data-lfh="ohne-angabe"]');
    await expect(zeile.getByRole('button', { name: 'Notiz eintragen', exact: true })).toBeVisible();
    const reihen = await zeile.evaluate((el) => {
      const kanten = Array.from(el.querySelectorAll('[data-lfh="leere-angabe"] button'))
        .map((k) => k.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const nachOben = new Map<number, { oben: number; unten: number }>();
      for (const r of kanten) {
        const schluessel = Math.round(r.top);
        const reihe = nachOben.get(schluessel) ?? { oben: r.top, unten: r.bottom };
        reihe.oben = Math.min(reihe.oben, r.top);
        reihe.unten = Math.max(reihe.unten, r.bottom);
        nachOben.set(schluessel, reihe);
      }
      return [...nachOben.values()].sort((a, b) => a.oben - b.oben);
    });
    // Ohne Umbruch gäbe es nichts zu messen, und „≥ 16 px“ wäre trivial grün.
    expect(reihen.length, `„Ohne Angabe“ bricht um (${dichte})`).toBeGreaterThanOrEqual(2);
    let abstand = Number.POSITIVE_INFINITY;
    for (let i = 1; i < reihen.length; i += 1) {
      abstand = Math.min(abstand, reihen[i].oben - reihen[i - 1].unten);
    }
    expect(abstand, `Reihenabstand der Knöpfe „+ …“ (${dichte})`).toBeGreaterThanOrEqual(
      boden[dichte] - SUBPIXEL,
    );
    gemessen.push(`${dichte} (Soll ≥ ${boden[dichte]}): ${abstand.toFixed(1)} px`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Betroffene Detailseite: „Auf Lagekarte verorten" folgt der Staffel', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Verorten`);
  const id = await personAnlegen(page, einsatzId, { name: 'Claasen' });

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen/${id}`, dichte);
    const link = page.getByRole('link', { name: 'Auf Lagekarte verorten', exact: true });
    const hoehe = await haeltStufe(link, soll, `Verorten-Link (${dichte})`);
    const breite = (await link.boundingBox())!.width;
    expect(breite).toBeGreaterThanOrEqual(24 - SUBPIXEL);
    await expect(link).toHaveAttribute('href', /platzieren=person/);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${hoehe} × ${breite}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * Wartet, bis die Einblend-Animation des Modals vorbei ist — antds Zoom skaliert den Dialog,
 * sonst mäße der Test die Animation statt des Felds.
 */
async function modalRuht(page: Page) {
  await eingeblendet(page.locator('.ant-modal'));
  await page.waitForFunction(() => {
    const m = document.querySelector('.ant-modal');
    return m != null && m.getAnimations({ subtree: true }).length === 0;
  });
}

test('Betroffene Aufnahme: Zustand, Fundort und „vermisst seit" folgen der Staffel (Route und Modal)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Aufnahme`);

  /**
   * Die sichtbare Feldhülle: beim schlichten `Input` das Element selbst (`ant-input`), bei einem
   * Feld mit Präfix oder Suffix (die Zeiteingabe, LLH-1070) der Vorfahr
   * `.ant-input-affix-wrapper` — nicht das innere `<input>`. Die Vereinigung steht in
   * Dokumentreihenfolge, der Vorfahr also vorn. Klassen-TOKEN statt Teilstring.
   */
  const huelle = (feld: Locator) =>
    feld.locator(
      'xpath=(ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ant-input-affix-wrapper ")] | self::*)[1]',
    );

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    // Route (Modus betroffen): Zustand + Fundort (Ortsfeld; die Koordinate steht darin, LLH-1407).
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personen/aufnahme`, dichte);
    await page.getByRole('button', { name: /Weitere Angaben/ }).click();
    const zustand = await haeltStufe(
      huelle(page.getByLabel('Zustand / Verdacht', { exact: true })),
      soll,
      `Route Zustand (${dichte})`,
    );
    const fundort = await haeltStufe(
      huelle(page.getByLabel('Fundort', { exact: true })),
      soll,
      `Route Fundort (${dichte})`,
    );

    // Modal „Betroffene erfassen": dieselben zwei Felder im zweiten Mount von `AufnahmeFelder`.
    await page.goto(`/einsaetze/${einsatzId}/personen`);
    await page.getByRole('button', { name: 'Betroffene erfassen' }).click();
    const schnell = page.getByRole('dialog');
    await schnell.getByRole('button', { name: /Weitere Angaben/ }).click();
    await modalRuht(page);
    const modalZustand = await haeltStufe(
      huelle(schnell.getByLabel('Zustand / Verdacht', { exact: true })),
      soll,
      `Modal Zustand (${dichte})`,
    );
    await haeltStufe(
      huelle(schnell.getByLabel('Fundort', { exact: true })),
      soll,
      `Modal Fundort (${dichte})`,
    );
    await page.keyboard.press('Escape');
    await expect(schnell).toBeHidden();

    // Modal „Vermisst melden": „vermisst seit".
    await page.goto(`/einsaetze/${einsatzId}/personen`);
    await page.getByRole('button', { name: 'Vermisst melden' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /Weitere Angaben/ }).click();
    await modalRuht(page);
    const seit = await haeltStufe(
      huelle(dialog.getByLabel('vermisst seit', { exact: true })),
      soll,
      `Modal vermisst seit (${dichte})`,
    );
    await page.keyboard.press('Escape');
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Zustand ${zustand}, Fundort ${fundort}, Modal Zustand ${modalZustand}, vermisst seit ${seit}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

interface KartenHaken {
  loaded(): boolean;
  project(lngLat: [number, number]): { x: number; y: number };
  getCanvas(): HTMLCanvasElement;
  jumpTo(o: { center: [number, number]; zoom: number }): void;
  queryRenderedFeatures(p: [number, number], o: { layers: string[] }): unknown[];
  once(ereignis: string, f: () => void): void;
}

async function karteBereit(page: Page) {
  await page.waitForFunction(
    () => Boolean((window as unknown as { __lfhKarte?: KartenHaken }).__lfhKarte?.loaded()),
    undefined,
    { timeout: 60_000 },
  );
}

/** Seitenkoordinaten eines Punkts auf der Karte. */
async function aufSeite(page: Page, lngLat: [number, number]) {
  return page.evaluate((ll) => {
    const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
    const p = k.project(ll);
    const r = k.getCanvas().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }, lngLat);
}

test('Betroffene Karte: Marker-Trefferzone, Cluster-Donut und Kartenknöpfe folgen der Staffel', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Karte`);
  // Zwei EINZELNE Marker weit auseinander und ein enges Paar (rund 20 m), das bei jedem
  // Startausschnitt zu einem Cluster verschmilzt.
  const einzeln: [number, number] = [8.8, 53.0];
  const zielId = await personAnlegen(page, einsatzId, {
    name: 'Einzeln',
    antreff_lat: einzeln[1],
    antreff_lon: einzeln[0],
    sichtung: 'sk2',
  });
  await personAnlegen(page, einsatzId, { name: 'Fern', antreff_lat: 53.3, antreff_lon: 9.3 });
  for (const [i, sk] of (['sk1', 'sk3'] as const).entries()) {
    await personAnlegen(page, einsatzId, {
      name: `Paar ${i}`,
      antreff_lat: 52.8 + i * 0.0002,
      antreff_lon: 8.6,
      sichtung: sk,
    });
  }

  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    // Dichte vor der Ansicht (LFH-770): `?ansicht=karte` räumt die Seite nach dem Anwenden aus
    // der URL; ein `reload` danach lüde die Zeilenansicht, und die Karte käme nie.
    await stelleDichte(page, dichte);
    await page.goto(`/einsaetze/${einsatzId}/personen?ansicht=karte`);
    await expect(page.locator('html')).toHaveAttribute('data-dichte', dichte);
    await karteBereit(page);

    // Kartenknöpfe (DOM): Hineinzoomen, Herauszoomen, Nach Norden.
    let knopf = Number.POSITIVE_INFINITY;
    for (const name of ['Hineinzoomen', 'Herauszoomen', 'Nach Norden ausrichten']) {
      knopf = Math.min(
        knopf,
        await haeltStufe(
          page.getByRole('button', { name, exact: true }),
          soll,
          `${name} (${dichte})`,
        ),
      );
    }

    // Cluster (DOM-Donut), in BEIDEN Achsen gemessen. MapLibre setzt `maplibregl-marker` auf
    // das übergebene Element selbst: ohne Hülle IST der Ring der Marker, mit Hülle steckt er darin.
    const cluster = page.locator(
      '.maplibregl-marker[data-sichtung], .maplibregl-marker:has([data-sichtung])',
    );
    await expect(cluster).toHaveCount(1, { timeout: 20_000 });
    const donut = (await cluster.boundingBox())!;
    expect(donut.height, `Cluster-Donut (${dichte}) hoch ${donut.height}`).toBeGreaterThanOrEqual(
      soll - SUBPIXEL,
    );
    expect(donut.width, `Cluster-Donut (${dichte}) breit ${donut.width}`).toBeGreaterThanOrEqual(
      soll - SUBPIXEL,
    );
    await expect(cluster.locator('[data-lfh="cluster-sichtung"]')).toHaveText('I');

    // Marker (WebGL): ein Klick NEBEN den gezeichneten Kreis (Kante bei 13 px), aber in der
    // Zone, öffnet die Person; Versatz = halbe Stufe minus 1 px. Vorher den Marker in die
    // Mitte holen und ins Bild scrollen — in `handschuh` schiebt der höhere Seitenkopf den
    // Ausschnitt sonst unter den Viewport. Zoom 15 liegt über `clusterMaxZoom` (14).
    await page.locator('[data-lfh="betroffene-karte"] canvas').scrollIntoViewIfNeeded();
    // `idle` statt `loaded()`: ohne Kachelquelle bleibt `loaded()` nach einem Sprung stehen.
    await page.evaluate(
      (ll) =>
        new Promise<void>((fertig) => {
          const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
          k.once('idle', () => fertig());
          k.jumpTo({ center: ll, zoom: 15 });
        }),
      einzeln,
    );
    const mitte = await aufSeite(page, einzeln);
    const versatz = soll / 2 - 1;
    const daneben = await page.evaluate(
      ([x, y]) => {
        const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
        const r = k.getCanvas().getBoundingClientRect();
        const p: [number, number] = [x - r.left, y - r.top];
        const sichtbar = ['marker-kante', 'marker-kreis', 'marker-kurz'];
        return k.queryRenderedFeatures(p, { layers: sichtbar }).length;
      },
      [mitte.x + versatz, mitte.y] as const,
    );
    // Selbstprobe des Versatzes: dort ist NICHTS gezeichnet, sonst mäße der Klick den Kreis.
    expect(daneben, `am Versatz ${versatz}px liegt kein gezeichneter Marker`).toBe(0);
    await page.mouse.click(mitte.x + versatz, mitte.y);
    await expect(page).toHaveURL(new RegExp(`/personen/${zielId}$`));
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): Knöpfe ${knopf}, Donut ${donut.width}×${donut.height}, Versatzklick ${versatz}px trifft`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── ETB, Lagekarte, Gefahrenmatrix ───────────────────────────────────────────────────
//
// Zwei Zusätze zu den Helfern (`trefflaeche-kern.ts`):
//  - DIE KURZE ACHSE: ein unbeschriftetes Ziel (Symbolknopf, Matrixzelle) muss die Stufe auf
//    BEIDEN Achsen halten; {@link kurzeAchseHaelt} misst `min(Breite, Höhe)`.
//  - EINE GEGENPROBE, DIE ROT WERDEN KANN: Untergrenzen blieben grün, wenn jedes Ziel in
//    jeder Stufe 72 px mäße — dann hätte die Stufe nichts bewirkt. Jeder Block sichert
//    deshalb zu, dass das kleinste Maß in `kompakt` STRENG kleiner ist als in `handschuh`;
//    die Matrix hält in `kompakt` zusätzlich eine Obergrenze (< 48).

test('ETB (LFH-373): Slash-Menü, Zeilenauslöser und Zeilenmenü folgen der Dichte-Staffel', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 373 Nord ${Date.now()}`);
  for (let n = 1; n <= 3; n += 1) {
    await anlegen(
      page,
      einsatzId,
      'etb',
      { typ: 'meldung', inhalt: `Probe ${n}: Lage unverändert`, von: 'ELW 1', an: 'Leitstelle' },
      `ETB-Eintrag ${n}`,
    );
  }

  const gemessen: string[] = [];
  const je = new Map<string, number>();

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/etb`, dichte);
    const zeitachse = page.getByRole('region', { name: 'Einsatztagebuch' });
    await expect(zeitachse.getByTestId('etb-ereigniszeile')).toHaveCount(3);

    // Zeilenauslöser: ein Symbolknopf ohne Beschriftung — kurze Achse.
    const ausloeser = zeitachse.getByRole('button', { name: /^Aktionen zu Eintrag \d+$/ });
    const zeile = await kurzeAchseHaelt(ausloeser, soll, `Zeilenauslöser (${dichte})`, 3);

    // Slash-Menü über „/“ im Inhalt (öffnet am Zeilenanfang Typen und Felder). Auf
    // `[data-slash-menu]` eingegrenzt, weil die Kommandopalette ebenfalls `role="option"` rendert.
    const inhalt = page.getByPlaceholder('Inhalt …');
    await inhalt.fill('');
    await inhalt.pressSequentially('/');
    const optionen = page.locator('[data-slash-menu] [role="option"]');
    const slash = await alleHaltenStufe(optionen, soll, `Slash-Option (${dichte})`, 5);
    // Zu: Escape im Textfeld schließt das Menü; der Text geht wieder.
    await inhalt.press('Escape');
    await expect(page.locator('[data-slash-menu]')).toHaveCount(0);
    await inhalt.fill('');

    // Zeilenmenü: die Einträge sind das Ziel, das nach dem Öffnen getroffen wird.
    await ausloeser.first().click();
    const menue = page.locator('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
    await expect(menue).toHaveCount(1);
    let eintrag = Number.POSITIVE_INFINITY;
    for (const name of ['Berichtigen', 'Wiedervorlage', 'Auftrag erteilen']) {
      const item = menue.getByRole('menuitem', { name: new RegExp(name) });
      await expect(item).toHaveCount(1);
      const h = await ruhigeHoehe(item, `Menüeintrag ${name} (${dichte})`);
      expect(
        h,
        `Menüeintrag ${name} (${dichte}), Soll ≥ ${BODEN_MENUE[dichte]}`,
      ).toBeGreaterThanOrEqual(BODEN_MENUE[dichte] - SUBPIXEL);
      eintrag = Math.min(eintrag, h);
    }
    await page.keyboard.press('Escape');

    je.set(`${dichte} Zeilenauslöser`, zeile.kleinstes);
    je.set(`${dichte} Slash-Option`, slash);
    je.set(`${dichte} Menüeintrag`, eintrag);
    gemessen.push(
      `${dichte}: Zeilenauslöser ${zeile.kleinstes}, Slash ${slash}, Menüeintrag ${eintrag}`,
    );
  }

  for (const sorte of ['Zeilenauslöser', 'Slash-Option', 'Menüeintrag']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Lagekarte (LFH-373): Objektliste, Kartenknöpfe, Werkzeugmenü, Kartengrundlage und Zeitachse folgen der Dichte-Staffel, Knöpfe und Grundlage halten den Zielabstand', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 373 Ost ${Date.now()}`);
  const ablagen = ['Ablage Ost 1', 'Ablage Ost 2'];
  for (const [i, bezeichnung] of ablagen.entries()) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/uhs`, {
      data: { typ: 'patientenablage', bezeichnung },
    });
    expect(antwort.ok(), `Seeding UHS: ${await antwort.text()}`).toBeTruthy();
    const { id } = (await antwort.json()) as { id: number };
    const lage = await page.request.patch(`/api/incidents/${einsatzId}/uhs/${id}`, {
      data: { lat: 49.35 + i / 100, lon: 9.14 },
    });
    expect(lage.ok(), `Verortung UHS: ${await lage.text()}`).toBeTruthy();
  }
  for (const bezeichnung of ['Stand A', 'Stand B']) {
    await anlegen(page, einsatzId, 'situation-snapshots', { bezeichnung }, `Stand ${bezeichnung}`);
  }

  const gemessen: string[] = [];
  const je = new Map<string, number>();

  // Ab `xl` startet die Zeitachse ausgeklappt; die Wahl wird trotzdem gesetzt, damit ein
  // Nachbarspec im selben Browserprofil sie nicht eingeklappt hinterlässt.
  await page.goto(`/einsaetze/${einsatzId}/lagekarte`);
  await page.evaluate(() => localStorage.setItem('lfh:lagekarte:zeitachse-eingeklappt', '0'));

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, dichte);
    await expect(page.getByTestId('kartenflaeche').locator('canvas.maplibregl-canvas')).toHaveCount(
      1,
      { timeout: 60_000 },
    );

    // Objektliste (LLH-1033): handgebaute Zeilen in der Gruppe „UHS“ (ohne Begriff zu, also
    // öffnen) und die Marke „Nicht verortet“ (der Einsatzort hat keine Koordinate). Per exaktem
    // Namen, weil sonst auch der Klappkopf träfe.
    await oeffneObjektGruppe(page, 'uhs');
    const leiste = page.locator('[data-lfh="kartenleiste"]');
    let verortet = await haeltStufe(
      leiste.getByRole('button', { name: 'Nicht verortet', exact: true }),
      soll,
      `Marke Nicht verortet (${dichte})`,
    );
    for (const name of ablagen) {
      verortet = Math.min(
        verortet,
        await haeltStufe(
          leiste.getByRole('button', { name, exact: true }),
          soll,
          `Objektzeile ${name} (${dichte})`,
        ),
      );
    }

    // Kartenknöpfe: Symbolknöpfe, kurze Achse, eigener Boden (32 in kompakt).
    const knoepfe = page.locator('[data-lfh="karten-knoepfe"]').getByRole('button', {
      name: /^(Hineinzoomen|Herauszoomen|Nach Norden ausrichten|Messen|Zeichenwerkzeuge)$/,
    });
    await expect(knoepfe).toHaveCount(5);
    const karte = await kurzeAchseHaelt(knoepfe, BODEN_KARTE[dichte], `Kartenknopf (${dichte})`, 5);
    // Zielabstand (LFH-865): JEDER Knopf des Blocks (auch Eigenposition und Leisten-Umschalter)
    // gegen seine Nachbarn; die Knöpfe rücken in ihrer Zelle ein, die Fuge bleibt 1 px.
    const block = page.locator('[data-lfh="karten-knoepfe"]');
    const knopfAbstand = await zielabstandImFugenraster(
      block,
      block.getByRole('button'),
      dichte,
      'Kartenknöpfen',
      5,
    );

    // Werkzeugmenü an der Karte (LLH-1038): jeder Eintrag hält die Stufe, auch wo ein Name
    // umbricht. Sechs Zonentypen und sechs Zusatzformen (Linie, Kreis); taktische Zeichen setzt
    // seit LLH-2575 die Schnellwahl.
    const menue = await oeffneWerkzeugmenue(page);
    const werkzeug = await alleHaltenStufe(
      menue.getByRole('button'),
      soll,
      `Werkzeugmenü (${dichte})`,
      12,
    );
    await page.keyboard.press('Escape');
    await expect(menue).toHaveCount(0);

    // Kartengrundlage über der Karte (ab `md`): Segmente der lokalen Leiste, dieselbe Zelle.
    const grundlage = page.locator('[data-lfh="grundlage-leiste"]');
    // Online-Stile je nach e2e-Konfiguration, dazu immer Offline und „Ohne Karte“: mindestens drei.
    const grundSegmente = grundlage.getByRole('radio');
    const grundHoehe = await alleHaltenStufe(
      grundSegmente,
      soll,
      `Grundlage-Segment (${dichte})`,
      3,
    );
    const grundAbstand = await zielabstandImFugenraster(
      grundlage,
      grundSegmente,
      dichte,
      'Grundlage-Segmenten',
      3,
      SPUR_FUGE,
    );

    // Zeitachse (LFH-899): die Auswahl „Stand“ hält die Höhe, die Knöpfe die kurze Achse
    // („Stand sichern“ trägt seit LLH-1936 ein Wort, die kurze Achse ist dann seine Höhe).
    const band = page.locator('[data-lfh="zeitachse"]');
    // Erst messen, wenn die Stände geladen sind — ohne Stand steht statt des Bands nur der Knopf
    // „Stand sichern“ (LLH-1936).
    await expect(band.getByRole('combobox', { name: 'Stand' })).toBeVisible();
    // Gemessen wird der Kasten der Auswahl, nicht ihr inneres Suchfeld.
    const beschriftet = band.locator('.ant-select');
    const zeitBeschriftet = await alleHaltenStufe(beschriftet, soll, `Zeitachse (${dichte})`, 1);
    const symbole = band.getByRole('button', {
      name: /^(Abspielen|Zeitachse ausblenden|Stand sichern)$/,
    });
    const zeitSymbol = await kurzeAchseHaelt(symbole, soll, `Zeitachse Symbol (${dichte})`, 3);

    je.set(`${dichte} Objektliste`, verortet);
    je.set(`${dichte} Kartenknopf`, karte.kleinstes);
    je.set(`${dichte} Zeitachse`, zeitBeschriftet);
    je.set(`${dichte} Werkzeugmenü`, werkzeug);
    gemessen.push(
      `${dichte}: Objektliste ${verortet}, Kartenknopf ${karte.kleinstes} (Abstand ${knopfAbstand}), ` +
        `Werkzeugmenü ${werkzeug}, ` +
        `Grundlage ${grundHoehe} (Abstand ${grundAbstand}), ` +
        `Zeitachse ${zeitBeschriftet}, Zeitachse Symbol ${zeitSymbol.kleinstes}`,
    );
  }

  for (const sorte of ['Objektliste', 'Kartenknopf', 'Zeitachse', 'Werkzeugmenü']) {
    gegenprobe(je, sorte);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Trefferzonen der Lagekarte ───────────────────────────────────────────────────────
//
// Jeder Marker-Builder setzt `trefferDurchmesser = controlHeight`; gemessen am UHS-Zeichen.
//
// Der Versatz ist nicht `soll/2 − 1` wie bei den Betroffenen: ein TZ-Symbol ist bis zu 34 px
// groß, in `kompakt` läge der Zonenrand (15) INNERHALB des Symbols. Geprüft wird deshalb EIN
// fester Punkt 23 px über dem Zeichen: in `komfortabel`/`handschuh` liegt er in der Zone und
// wählt den Marker, in `kompakt` liegt dort kein Klickziel — die Gegenprobe. Senkrecht, weil
// die Plakette rechts vom Zeichen steht.
//
// DICHT LIEGENDE MARKER: zwei Zeichen 50 px übereinander, `handschuh` (Radius 36). Geklickt
// wird 21 px unter dem oberen — außerhalb beider Symbole, innerhalb beider Zonen. „Die oberste
// gewinnt" wählte beide Male denselben Marker, „die nächste gewinnt" (`naechstesMerkmal`) je
// den richtigen.

/** Klickebenen der Zeichnung OHNE Trefferzonen, für die Selbstprobe „dort ist nichts
 *  gezeichnet". Die Plakette gehört dazu: sie ist Klickziel wie das Zeichen. */
const GEZEICHNETE_KLICKEBENEN = [
  'marker-symbol',
  'marker-kreis',
  'marker-kurz',
  'marker-status-ring',
  'marker-label',
  'marker-einsatzort-symbol',
  'marker-einsatzort-label',
];

/** Features an einem Seitenpunkt, je Ebenenliste. */
async function merkmaleAm(page: Page, punkt: { x: number; y: number }, ebenen: string[]) {
  return page.evaluate(
    ([x, y, ids]) => {
      const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
      const r = k.getCanvas().getBoundingClientRect();
      return k.queryRenderedFeatures([x - r.left, y - r.top], { layers: ids }).length;
    },
    [punkt.x, punkt.y, ebenen] as const,
  );
}

/** Springt ohne Animation und wartet, bis nichts mehr zu zeichnen ist (`idle`, s. o.). */
async function springe(page: Page, center: [number, number], zoom: number) {
  await page.evaluate(
    ([ll, z]) =>
      new Promise<void>((fertig) => {
        const k = (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte;
        k.once('idle', () => fertig());
        k.jumpTo({ center: ll, zoom: z });
      }),
    [center, zoom] as const,
  );
}

/**
 * Wartet, bis die Karte steht: eine Markerauswahl fliegt die Karte zum Marker, ein vorher
 * berechneter Seitenpunkt wäre danach veraltet.
 */
async function kartenRuht(page: Page) {
  await page.waitForFunction(
    () => !(window as unknown as { __lfhKarte: { isMoving(): boolean } }).__lfhKarte.isMoving(),
    undefined,
    { timeout: 15_000 },
  );
}

test('Lagekarte (LFH-711): Objektmarker tragen die Trefferzone der Staffel, dicht liegende wählt der nächste', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 711 Zone ${Date.now()}`);
  const einzeln: [number, number] = [9.14, 49.35];
  // Das Paar liegt weit genug vom Einzelnen, dass keine Zone hinüberreicht, und senkrecht
  // übereinander; den Pixelabstand stellt der Zoom unten auf 50 px.
  const nord: [number, number] = [9.3, 49.45];
  const sued: [number, number] = [9.3, 49.45 - 0.00035];
  for (const [bezeichnung, [lon, lat]] of [
    ['Zone Einzeln', einzeln],
    ['Zone Nord', nord],
    ['Zone Süd', sued],
  ] as const) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/uhs`, {
      data: { typ: 'patientenablage', bezeichnung },
    });
    expect(antwort.ok(), `Seeding UHS: ${await antwort.text()}`).toBeTruthy();
    const { id } = (await antwort.json()) as { id: number };
    const lage = await page.request.patch(`/api/incidents/${einsatzId}/uhs/${id}`, {
      data: { lat, lon },
    });
    expect(lage.ok(), `Verortung UHS: ${await lage.text()}`).toBeTruthy();
  }

  const auswahl = (name: string) =>
    page.locator('[data-lfh="auswahl"]').getByRole('heading', { name, exact: true });
  const VERSATZ = 23;
  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, dichte);
    await karteBereit(page);
    await page.getByTestId('kartenflaeche').locator('canvas').scrollIntoViewIfNeeded();
    // Zoom 17 liegt über `clusterMaxZoom` (14): der Marker steht einzeln, nicht im Donut.
    await springe(page, einzeln, 17);
    const mitte = await aufSeite(page, einzeln);
    // Vorbedingung: das Zeichen ist WIRKLICH gezeichnet — sonst wäre die Selbstprobe unten grün.
    expect(await merkmaleAm(page, mitte, ['marker-symbol']), `Symbol (${dichte})`).toBe(1);
    const daneben = { x: mitte.x, y: mitte.y - VERSATZ };
    expect(
      await merkmaleAm(page, daneben, GEZEICHNETE_KLICKEBENEN),
      `am Versatz ${VERSATZ}px liegt nichts Gezeichnetes (${dichte})`,
    ).toBe(0);
    const inZone = await merkmaleAm(page, daneben, ['marker-treffer']);

    if (dichte === 'kompakt') {
      // Gegenprobe: 30-px-Zone, Radius 15 — der Punkt liegt außerhalb.
      expect(inZone, 'kompakt: der Versatzpunkt liegt außerhalb der 30-px-Zone').toBe(0);
      gemessen.push(`kompakt: Versatz ${VERSATZ}px außerhalb der Zone`);
      continue;
    }
    expect(inZone, `${dichte}: der Versatzpunkt liegt in der Zone`).toBe(1);
    await page.mouse.click(daneben.x, daneben.y);
    await expect(auswahl('Zone Einzeln')).toBeVisible();
    gemessen.push(`${dichte}: Versatzklick ${VERSATZ}px wählt den Marker`);

    if (dichte !== 'handschuh') continue;
    await kartenRuht(page);

    // Dicht liegende Marker: den Zoom so wählen, dass das Paar 50 px auseinander steht.
    const zoom = await page.evaluate(
      ([a, b]) => {
        const k = (window as unknown as { __lfhKarte: KartenHaken & { getZoom(): number } })
          .__lfhKarte;
        const pa = k.project(a);
        const pb = k.project(b);
        return k.getZoom() + Math.log2(50 / Math.hypot(pa.x - pb.x, pa.y - pb.y));
      },
      [nord, sued] as const,
    );
    expect(zoom, 'das Paar darf nicht clustern').toBeGreaterThan(14);
    for (const [ziel, anker, zu] of [
      ['Zone Nord', nord, 1],
      ['Zone Süd', sued, -1],
    ] as const) {
      // Eine Auswahl fliegt die Karte auf Zoom 15, dort stünde das Paar nur ~12 px auseinander.
      // Deshalb je Klick Ruhe abwarten, Ausschnitt und Zoom neu setzen, Lage neu lesen.
      await kartenRuht(page);
      await springe(page, [nord[0], (nord[1] + sued[1]) / 2], zoom);
      const oben = await aufSeite(page, nord);
      const unten = await aufSeite(page, sued);
      expect(Math.abs(unten.y - oben.y - 50), 'Paarabstand').toBeLessThan(1);
      const von = anker === nord ? oben : unten;
      const punkt = { x: von.x, y: von.y + zu * 21 };
      expect(
        await merkmaleAm(page, punkt, GEZEICHNETE_KLICKEBENEN),
        `${ziel}: nichts gezeichnet`,
      ).toBe(0);
      expect(await merkmaleAm(page, punkt, ['marker-treffer']), `${ziel}: beide Zonen`).toBe(2);
      await page.mouse.click(punkt.x, punkt.y);
      await expect(auswahl(ziel)).toBeVisible();
    }
    gemessen.push('handschuh: Paar 50 px, 21 px neben jedem wählt je den nächsten');
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

/**
 * LFH-600: Die Punkte der Fachebenen tragen eine unsichtbare Trefferzone der Staffel
 * (`fachebene-<key>-treffer`), getrennt vom gezeichneten Kreis, dessen Radius die Stufe ist.
 * HERMETISCH: jede Ebene antwortet per `page.route` mit Literalen in der Wire-Form von
 * `api/types.generated.ts`; der echte Abruf mäße die Erreichbarkeit der Quelle.
 *
 * Die Probepunkte tragen die KLEINEN Stufen (Radius ≤ 5, Kante bis 9 px), damit der Versatz in
 * `kompakt` (13 px, Zone 15) außerhalb alles Gezeichneten liegt. Der Radius-Kanal läuft über
 * eigene Paare (klein/groß) weiter unten.
 */
const FACHEBENEN_PROBE = [
  { key: 'pegelonline', schalter: 'Pegel / Hochwasser', titel: 'Probe Pegel', props: {} },
  {
    key: 'hochwasser',
    schalter: 'Hochwasser-Meldeklassen (LHP)',
    titel: 'Probe Hochwasser',
    props: { klasse: 'kein_hochwasser' },
  },
  {
    key: 'luftqualitaet',
    schalter: 'Luftqualität (UBA)',
    titel: 'Probe Luftqualität',
    props: { klasse: 'gut' },
  },
  {
    key: 'odl',
    schalter: 'Strahlung / ODL (BfS)',
    titel: 'Probe ODL',
    props: { stufe: 'normal' },
  },
  {
    key: 'autobahn',
    schalter: 'Autobahn-Lage (BAB)',
    titel: 'Probe Autobahn',
    props: { kategorie: 'baustelle' },
  },
  {
    key: 'kritis',
    schalter: 'KRITIS / sensible Objekte',
    titel: 'Probe KRITIS',
    props: { kategorie: 'krankenhaus' },
  },
  {
    key: 'energie',
    schalter: 'Energieanlagen',
    titel: 'Probe Energie',
    props: { anlagenart: 'wind' },
  },
] as const;

/** Die Probepunkte stehen 0,01° auseinander auf einer Linie — bei Zoom 16 gut 200 px. */
const probeOrt = (i: number): [number, number] => [9.2 + i * 0.01, 49.4];

/** Paare für den Radius-Kanal: klein und groß derselben Ebene, weit genug auseinander. */
const STUFENPAARE = [
  { key: 'hochwasser', klein: { klasse: 'kein_hochwasser' }, gross: { klasse: 'sehr_gross' } },
  { key: 'luftqualitaet', klein: { klasse: 'sehr_gut' }, gross: { klasse: 'sehr_schlecht' } },
] as const;
const paarOrt = (key: string, groesse: 'klein' | 'gross'): [number, number] => [
  9.2 + (key === 'hochwasser' ? 0 : 0.02) + (groesse === 'gross' ? 0.01 : 0),
  49.43,
];

/** Gezeichnete Ebenen aller Punkt-Fachebenen — für „am Versatz ist nichts gezeichnet". */
const FACHEBENEN_GEZEICHNET = FACHEBENEN_PROBE.flatMap(({ key }) => [
  `fachebene-${key}-circle`,
  `fachebene-${key}-kante`,
  ...(key === 'kritis' ? ['fachebene-kritis-buendel', 'fachebene-kritis-buendel-kante'] : []),
]);

/** KRITIS als Bündel: vier Objekte an einer Stelle (gesetzt vom Bündel-Test). */
let kritisBuendelOrt: [number, number] | null = null;

async function fachebenenBeantworten(page: Page) {
  for (const [i, { key, titel, props }] of FACHEBENEN_PROBE.entries()) {
    await page.route(`**/api/map/overlays/${key}**`, (route) => {
      const punkt = (ll: [number, number], p: Record<string, unknown>) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: ll },
        properties: p,
      });
      const features = [punkt(probeOrt(i), { titel, name: titel, ...props })];
      for (const paar of STUFENPAARE) {
        if (paar.key !== key) continue;
        features.push(punkt(paarOrt(key, 'klein'), { titel: `${titel} klein`, ...paar.klein }));
        features.push(punkt(paarOrt(key, 'gross'), { titel: `${titel} groß`, ...paar.gross }));
      }
      if (key === 'kritis' && kritisBuendelOrt) {
        for (const n of [0, 1, 2, 3]) {
          features.push(
            punkt([kritisBuendelOrt[0] + n * 1e-7, kritisBuendelOrt[1]], {
              name: `Bündel ${n}`,
              kategorie: 'krankenhaus',
            }),
          );
        }
      }
      return route.fulfill({
        json: {
          quelle: key,
          status: 'ok',
          attribution: `© Probe ${key}`,
          abgerufen: new Date().toISOString(),
          features: { type: 'FeatureCollection', features },
        },
      });
    });
  }
}

/** Fachebenen-Paneel auf und jede Probe-Ebene sichtbar (die Wahl übersteht den Neuladen nicht
 *  sicher — geschaltet wird nur, was aus ist). */
async function fachebenenAn(page: Page) {
  // Ebenenbaum (LLH-1028): jede Fachebenen-Untergruppe aufklappen.
  await oeffneAlleFachebenen(page);
  for (const { schalter } of FACHEBENEN_PROBE) {
    const knopf = page.getByRole('switch', { name: schalter });
    if ((await knopf.getAttribute('aria-checked')) !== 'true') await knopf.click();
    await expect(knopf).toHaveAttribute('aria-checked', 'true');
  }
}

test('Lagekarte (LFH-600): Punkt-Fachebenen tragen die Trefferzone der Staffel, der Radius bleibt die Stufe', async ({
  page,
}) => {
  test.setTimeout(420_000);
  await page.setViewportSize(FUEKW);
  await fachebenenBeantworten(page);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 600 Fachebenen ${Date.now()}`);
  const auswahl = (name: string) =>
    page.locator('[data-lfh="auswahl"]').getByRole('heading', { name, exact: true });
  const gezeichnet = [...GEZEICHNETE_KLICKEBENEN, ...FACHEBENEN_GEZEICHNET];
  // Versatz je Stufe: innerhalb der Zone (Radius = Boden/2), außerhalb alles Gezeichneten.
  const VERSATZ = { kompakt: 13, komfortabel: 21, handschuh: 32 } as const;
  const GEGENPROBE = 23;
  const gemessen: string[] = [];

  for (const { dichte } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, dichte);
    await karteBereit(page);
    await fachebenenAn(page);
    await page.getByTestId('kartenflaeche').locator('canvas').scrollIntoViewIfNeeded();

    for (const [i, { key, titel }] of FACHEBENEN_PROBE.entries()) {
      // Zoom 16: über `clusterMaxZoom` (KRITIS steht einzeln) und über den Mindest-Zooms der
      // bbox-Ebenen (KRITIS, Energie).
      await springe(page, probeOrt(i), 16);
      const zone = `fachebene-${key}-treffer`;
      await expect
        .poll(async () => merkmaleAm(page, await aufSeite(page, probeOrt(i)), [zone]), {
          message: `${key}: Punkt erscheint (${dichte})`,
          timeout: 20_000,
        })
        .toBe(1);
      const mitte = await aufSeite(page, probeOrt(i));
      const daneben = { x: mitte.x, y: mitte.y - VERSATZ[dichte] };
      expect(
        await merkmaleAm(page, daneben, gezeichnet),
        `${key}: am Versatz ${VERSATZ[dichte]}px liegt nichts Gezeichnetes (${dichte})`,
      ).toBe(0);
      expect(
        await merkmaleAm(page, daneben, [zone]),
        `${key}: Versatz in der Zone (${dichte})`,
      ).toBe(1);
      // Der Mauszeiger kündigt die Zone an: vom Punkt nach außen bleibt er „pointer“, auch wenn
      // der gezeichnete Kreis verlassen ist (Review LFH-600).
      await page.mouse.move(mitte.x, mitte.y);
      await page.mouse.move(daneben.x, daneben.y, { steps: 4 });
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __lfhKarte: KartenHaken }).__lfhKarte.getCanvas().style.cursor,
        ),
        `${key}: Zeiger über der Zone (${dichte})`,
      ).toBe('pointer');
      await page.mouse.click(daneben.x, daneben.y);
      await expect(
        auswahl(titel),
        `${key}: Versatzklick öffnet die Detailansicht (${dichte})`,
      ).toBeVisible();
      await kartenRuht(page);

      if (dichte === 'kompakt') {
        // Gegenprobe: 30-px-Zone, Radius 15 — 23 px liegt außerhalb.
        await springe(page, probeOrt(i), 16);
        const m = await aufSeite(page, probeOrt(i));
        expect(
          await merkmaleAm(page, { x: m.x, y: m.y - GEGENPROBE }, [zone, ...gezeichnet]),
          `${key}: kompakt ${GEGENPROBE}px außerhalb`,
        ).toBe(0);
      }
    }
    gemessen.push(`${dichte}: Versatzklick ${VERSATZ[dichte]}px trifft alle 7 Ebenen`);

    // Radius-Kanal: der gezeichnete Kreis ist in jeder Stufe gleich groß, klein ≠ groß.
    // Kreis bis Radius + 2 (weißer Rand): klein ≤ 6, groß ≥ 11 — der Abstand 8 trennt.
    for (const { key } of STUFENPAARE) {
      await springe(page, paarOrt(key, 'klein'), 16);
      const kreis = [`fachebene-${key}-circle`];
      const neben = async (groesse: 'klein' | 'gross') => {
        const m = await aufSeite(page, paarOrt(key, groesse));
        return merkmaleAm(page, { x: m.x, y: m.y - 8 }, kreis);
      };
      await springe(page, paarOrt(key, 'gross'), 16);
      expect(await neben('gross'), `${key}: großer Kreis reicht über 8 px (${dichte})`).toBe(1);
      await springe(page, paarOrt(key, 'klein'), 16);
      expect(await neben('klein'), `${key}: kleiner Kreis endet vor 8 px (${dichte})`).toBe(0);
    }
    gemessen.push(`${dichte}: Stufenkreise klein < 8 px < groß`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Lagekarte (LFH-600): im Handschuh-Modus zoomt ein Tipp neben ein KRITIS-Bündel hinein', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await fachebenenBeantworten(page);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 600 Bündel ${Date.now()}`);
  kritisBuendelOrt = [9.25, 49.46];
  try {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/lagekarte`, 'handschuh');
    await karteBereit(page);
    await fachebenenAn(page);
    await page.getByTestId('kartenflaeche').locator('canvas').scrollIntoViewIfNeeded();
    // Zoom 13: unter `clusterMaxZoom` (14), die vier Objekte bündeln sich.
    await springe(page, kritisBuendelOrt, 13);
    await expect
      .poll(
        async () =>
          merkmaleAm(page, await aufSeite(page, kritisBuendelOrt!), ['fachebene-kritis-buendel']),
        { message: 'KRITIS-Bündel erscheint', timeout: 20_000 },
      )
      .toBe(1);
    const mitte = await aufSeite(page, kritisBuendelOrt);
    // Bündel mit vier Objekten: Radius 12, Kante bis 16 — 30 px liegt außerhalb, in der Zone (36).
    const daneben = { x: mitte.x - 30, y: mitte.y };
    expect(
      await merkmaleAm(page, daneben, [...GEZEICHNETE_KLICKEBENEN, ...FACHEBENEN_GEZEICHNET]),
      'neben dem Bündel ist nichts gezeichnet',
    ).toBe(0);
    expect(await merkmaleAm(page, daneben, ['fachebene-kritis-treffer'])).toBe(1);
    const zoom = () =>
      page.evaluate(() =>
        (window as unknown as { __lfhKarte: { getZoom(): number } }).__lfhKarte.getZoom(),
      );
    const vorher = await zoom();
    await page.mouse.click(daneben.x, daneben.y);
    await expect
      .poll(zoom, { message: 'der Tipp neben das Bündel zoomt hinein', timeout: 10_000 })
      .toBeGreaterThan(vorher + 0.5);
    test.info().annotations.push({
      type: 'messwert',
      description: `handschuh: Tipp 30 px neben dem Bündel zoomt von ${vorher.toFixed(1)} hinein`,
    });
  } finally {
    kritisBuendelOrt = null;
  }
});

/** Zwei Gefahrengebiete als Zonen, je ein kleines Quadrat nebeneinander. */
async function gefahrengebieteSaeen(page: Page, einsatzId: string, gebiete: readonly string[]) {
  for (const [i, label] of gebiete.entries()) {
    const x = 10 + i / 20;
    await anlegen(
      page,
      einsatzId,
      'zones',
      {
        typ: 'gefahrengebiet',
        geometrie_typ: 'Polygon',
        geometrie: JSON.stringify({
          type: 'Polygon',
          coordinates: [
            [
              [x, 50],
              [x + 0.01, 50],
              [x + 0.01, 50.01],
              [x, 50.01],
              [x, 50],
            ],
          ],
        }),
        label,
      },
      `Gefahrengebiet ${label}`,
    );
  }
}

test('Gefahrenmatrix (LFH-373): 58 Zellen halten die kurze Achse, die Gebietszeilen die Staffel', async ({
  page,
}) => {
  test.setTimeout(180_000);
  // Fükw OHNE `hasTouch`: mit grobem Zeiger belegte die App `komfortabel` vor, und die Wache
  // könnte eine halb umgeschaltete Stufe nicht von einer gewählten unterscheiden. Den
  // Tablet-Nachweis trägt `gefahren-matrix-zelle.spec.ts`.
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 373 Sued ${Date.now()}`);
  const gebiete = ['Sektor Sued 1', 'Sektor Sued 2'];
  await gefahrengebieteSaeen(page, einsatzId, gebiete);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  let groesstesKompakt = 0;

  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/gefahren`, dichte);

    // 13 Gefahrentypen × 5 Schutzobjekte, davon 7 Paare „nicht anwendbar" = 58, exakt.
    const zellen = page.getByRole('button', { name: /^Bewertung / });
    await expect(zellen).toHaveCount(58);
    const zelle = await kurzeAchseHaelt(zellen, soll, `Matrixzelle (${dichte})`, 58);
    // Deckung (LLH-1102, Spec `gefahrenmatrix`, „Die ganze Zelle ist das Bedienziel“): der Knopf
    // füllt seine Zelle bis auf ihre 1-px-Linie; ein kleinerer ließe einen Tipp daneben ins Leere
    // gehen. Bis LLH-1665 stand das in einem eigenen Fall in `trefflaeche-pruefflaechen.spec.ts`,
    // der dieselbe Seite in denselben drei Stufen ein zweites Mal lud.
    for (let i = 0; i < 58; i += 1) {
      const knopf = (await zellen.nth(i).boundingBox())!;
      const td = (await zellen.nth(i).locator('xpath=ancestor::td[1]').boundingBox())!;
      const name = `Matrixzelle #${i + 1} (${dichte})`;
      expect(td.width - knopf.width, `${name}: Breite deckt die Zelle`).toBeLessThanOrEqual(2);
      expect(td.height - knopf.height, `${name}: Höhe deckt die Zelle`).toBeLessThanOrEqual(2);
    }
    // Seit LLH-1102 füllt der Auslöser die Zelle: die Breite ist die der Spalte, die Höhe die
    // der Zeile. Die Obergrenze unten gilt deshalb der Höhe.
    if (dichte === 'kompakt') {
      for (let i = 0; i < 58; i += 1) {
        groesstesKompakt = Math.max(
          groesstesKompakt,
          (await zellen.nth(i).boundingBox())?.height ?? Number.POSITIVE_INFINITY,
        );
      }
    }

    let gebiet = Number.POSITIVE_INFINITY;
    for (const label of gebiete) {
      gebiet = Math.min(
        gebiet,
        await haeltStufe(
          page.getByRole('button', { name: new RegExp(label) }),
          soll,
          `Gebietszeile ${label} (${dichte})`,
        ),
      );
    }

    // LFH-969: Umbenennen ist ein Knopf in Steuerhöhe statt antds 13-px-Stift, der Sprung ein
    // einzelner Link — beide halten die Stufe.
    const umbenennen = await haeltStufe(
      page.getByRole('button', { name: 'Umbenennen', exact: true }),
      soll,
      `Umbenennen (${dichte})`,
    );
    const sprung = await haeltStufe(
      page.getByRole('link', { name: 'Auf Karte zeigen', exact: true }),
      soll,
      `Auf Karte zeigen (${dichte})`,
    );
    // LLH-1090: die Beurteilung je Gebiet ist ein Knopf in Steuerhöhe.
    const beurteilung = await haeltStufe(
      page.getByRole('button', { name: 'Beurteilung bestätigen', exact: true }),
      soll,
      `Beurteilung bestätigen (${dichte})`,
    );
    await expect(page.locator('a button'), 'kein Knopf in einem Link').toHaveCount(0);
    // Knopf und Sprung stehen nebeneinander: der Zielabstand der Stufe gilt zwischen ihnen.
    const abstand = await abstandZuNachbarn(
      page.locator('[data-lfh="gefahrengebiet-kopf"]'),
      page.getByRole('button', { name: 'Umbenennen', exact: true }),
    );
    const sollAbstand = ZIELABSTAND[dichte];
    if (sollAbstand != null) {
      expect(abstand, `Abstand Umbenennen ↔ Sprung (${dichte})`).toBeGreaterThanOrEqual(
        sollAbstand - SUBPIXEL,
      );
    }

    je.set(`${dichte} Matrixzelle`, zelle.kleinstes);
    je.set(`${dichte} Gebietszeile`, gebiet);
    je.set(`${dichte} Umbenennen`, umbenennen);
    je.set(`${dichte} Sprung`, sprung);
    je.set(`${dichte} Beurteilung`, beurteilung);
    gemessen.push(
      `${dichte}: Zelle kurz ${zelle.kleinstes} / lang ${zelle.groesstes}, Gebietszeile ${gebiet}, ` +
        `Umbenennen ${umbenennen}, Sprung ${sprung}, Beurteilung ${beurteilung}, Abstand ${abstand}`,
    );
  }

  for (const sorte of ['Matrixzelle', 'Gebietszeile', 'Umbenennen', 'Sprung', 'Beurteilung'])
    gegenprobe(je, sorte);
  // Obergrenze: in `kompakt` ist keine Zelle ≥ 48 px hoch — sonst stünde sie auch ohne Staffel
  // auf komfortabel-Maß, und die Messung oben bewiese nichts.
  expect(
    groesstesKompakt,
    `Matrixzelle in kompakt: größte Höhe ${groesstesKompakt} px, Soll < 48`,
  ).toBeLessThan(48);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Gefahrenmatrix (Beobachter): Gebietszeilen und „Auf Karte zeigen" folgen der Staffel, „Umbenennen" fehlt', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E 969 Lesend ${Date.now()}`);
  const gebiete = ['Sektor Lesend 1', 'Sektor Lesend 2'];
  await gefahrengebieteSaeen(page, einsatzId, gebiete);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/gefahren`, dichte);
    // Datenanker: die Matrix des ersten Gebiets steht.
    await expect(page.getByRole('heading', { level: 3, name: gebiete[0] })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Bewertung / })).toHaveCount(58);
    // Vorbedingung: der Rollenzweig steht, bevor gemessen wird.
    await expect(page.locator('[data-lfh="rechte-hinweis"]')).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Umbenennen', exact: true }),
      'Vorbedingung: ohne Schreibrecht kein „Umbenennen"',
    ).toHaveCount(0);
    // Die Legende bleibt auch lesend da (LFH-969).
    await expect(page.getByRole('note', { name: 'Legende der Matrix' })).toBeVisible();
    // LLH-1090: statt der Zellzählung die Beurteilung des Gebiets, ohne Knopf.
    await expect(
      page.locator('[data-lfh="gefahrengebiet-beurteilung"]').getByText('unbestätigt'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Beurteilung bestätigen' })).toHaveCount(0);

    let gebiet = Number.POSITIVE_INFINITY;
    for (const label of gebiete) {
      gebiet = Math.min(
        gebiet,
        await haeltStufe(
          page.getByRole('button', { name: new RegExp(label) }),
          soll,
          `Gebietszeile ${label} (${dichte})`,
        ),
      );
    }
    const sprung = await haeltStufe(
      page.getByRole('link', { name: 'Auf Karte zeigen', exact: true }),
      soll,
      `Auf Karte zeigen (${dichte})`,
    );
    je.set(`${dichte} Gebietszeile`, gebiet);
    je.set(`${dichte} Sprung`, sprung);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): Gebietszeile ${gebiet}, Sprung ${sprung}`);
  }
  for (const sorte of ['Gebietszeile', 'Sprung']) gegenprobe(je, sorte);
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── LFH-968 · ETB-Sprung der Detailseiten und „Kräfte ohne BR“ ─────────────────────────
//
// Der ETB-Sprung stand als nackter Link (15 px) 3 px neben „Fortschreiben“, das ohne Rückfrage
// einen Entwurf anlegt. Die „zuweisen“-Knöpfe der BR-Seitenleiste standen fest 6 px auseinander,
// auch im Handschuh. Gemessen auf beiden Tablet-Lagen, weil der Befehl seine Aktionen unter `lg`
// am unteren Rand verankert und darüber im Kopf trägt.

const TABLET_HOCH = { width: 820, height: 1180 };
const TABLET_QUER = { width: 1180, height: 820 };

/** Lagebericht und Befehl, je freigegeben: erst dann trägt die Seite den Sprung. */
async function freigegebeneDokumenteSaeen(page: Page, einsatzId: string) {
  const E = `/api/incidents/${einsatzId}`;
  // Die Freigabe verlangt jeden Abschnitt der Vorlage mit Text (sonst 422).
  const freigegeben = async (
    pfad: string,
    data: object,
    abschnitte: string[],
    was: string,
  ): Promise<number> => {
    const neu = await page.request.post(`${E}/${pfad}`, { data });
    expect(neu.ok(), `Seeding ${was}: ${neu.status()} ${await neu.text()}`).toBe(true);
    const { id } = (await neu.json()) as { id: number };
    const text = await page.request.patch(`${E}/${pfad}/${id}`, {
      data: {
        abschnitte: abschnitte.map((schluessel) => ({ schluessel, text: `${was} ${schluessel}` })),
      },
    });
    expect(text.ok(), `Text ${was}: ${text.status()} ${await text.text()}`).toBe(true);
    const frei = await page.request.post(`${E}/${pfad}/${id}/release`);
    expect(frei.ok(), `Freigabe ${was}: ${frei.status()} ${await frei.text()}`).toBe(true);
    return id;
  };
  const R = `/einsaetze/${einsatzId}`;
  return [
    {
      name: 'Lagebericht',
      pfad: `${R}/lageberichte/${await freigegeben(
        'situation-reports',
        { vorlage: 'lagebericht', titel: 'Lage 968' },
        [
          'auftrag',
          'gefahren_schadenlage',
          'eigene_lage',
          'lageentwicklung',
          'fuehrungsprobleme',
          'antraege_vorschlaege',
          'medienlage',
          'zusammenfassung',
        ],
        'Lagebericht',
      )}`,
      // Sprung und Drucken stehen als Nebenwege im Seitenkopf (LFH-1079).
      aktionen: '[data-lfh="seitenkopf-aktionen"]',
      weitere: 'Weitere Aktionen zum Lagebericht',
      fortschreiben: 'Fortschreiben',
    },
    {
      name: 'Befehl',
      pfad: `${R}/auftraege/befehle/${await freigegeben(
        'orders',
        { vorlage: 'befehl_lad', titel: 'Befehl 968' },
        ['lage', 'auftrag', 'durchfuehrung'],
        'Befehl',
      )}`,
      // Sprung und Drucken stehen in jeder Breite im Seitenkopf (LFH-1079); unter `lg` trägt die
      // verankerte Leiste nur die Handlungen.
      aktionen: '[data-lfh="seitenkopf-aktionen"]',
      weitere: 'Weitere Aktionen zum Befehl',
      fortschreiben: 'Fortschreiben',
    },
  ];
}

/**
 * Misst den ETB-Sprung einer Detailseite: Stufe, „›“ und Abstand zu jedem anderen Ziel im
 * Aktionsblock (Drucken, Fortschreiben). Liefert Höhe und Abstand für die Anmerkung.
 *
 * In `komfortabel` und `handschuh` steht der Sprung ab `md` im Menü „Weitere“ (LLH-1786, Spec
 * `einsatztauglichkeit-layout`): dann misst die Stufe der Menüeintrag, ohne „›“ (es stünde im
 * vorgelesenen Namen) und ohne Nachbarabstand (die Einträge eines Menüs stoßen aneinander).
 */
async function etbSprungMessen(
  page: Page,
  aktionen: string,
  weitere: string,
  dichte: keyof typeof ZIELABSTAND,
  soll: number,
  name: string,
): Promise<{ hoehe: number; abstand: number }> {
  if (dichte !== 'kompakt') {
    const eintrag = await weitereOeffnen(page, weitere, 'Zum ETB-Eintrag');
    // Das Menü steht ausgezoomt (`weitereOeffnen`); gemessen wird der Eintrag selbst.
    const hoehe = await haeltStufe(eintrag, soll, `${name}: ETB-Sprung im Menü (${dichte})`);
    await page.keyboard.press('Escape');
    return { hoehe, abstand: Number.NaN };
  }
  const sprung = page.getByRole('link', { name: 'Zum ETB-Eintrag', exact: true });
  const hoehe = await haeltStufe(sprung, soll, `${name}: ETB-Sprung (${dichte})`);
  await expect(sprung, `${name}: der Sprung trägt „›“`).toContainText('›');
  const abstand = await abstandZuNachbarn(page.locator(aktionen), sprung);
  const sollAbstand = ZIELABSTAND[dichte];
  if (sollAbstand != null) {
    expect(abstand, `${name}: Abstand ETB-Sprung ↔ Nachbarziel (${dichte})`).toBeGreaterThanOrEqual(
      sollAbstand - SUBPIXEL,
    );
  }
  return { hoehe, abstand };
}

test('Detailseiten (LFH-968): der ETB-Sprung hält die Staffel und den Zielabstand zu Drucken und Fortschreiben', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize(TABLET_HOCH);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Sprung`);
  const seiten = await freigegebeneDokumenteSaeen(page, einsatzId);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const lage of [TABLET_HOCH, TABLET_QUER]) {
    await page.setViewportSize(lage);
    for (const seite of seiten) {
      for (const { dichte, soll } of STAFFEL) {
        await ladeInDichte(page, seite.pfad, dichte);
        // Vorbedingung: der Schreibzweig steht („Fortschreiben“).
        await expect(
          page.getByRole('button', { name: seite.fortschreiben, exact: true }),
          `Vorbedingung ${seite.name}: „${seite.fortschreiben}“ steht`,
        ).toHaveCount(1);
        const name = `${seite.name} ${lage.width}`;
        const { hoehe, abstand } = await etbSprungMessen(
          page,
          seite.aktionen,
          seite.weitere,
          dichte,
          soll,
          name,
        );
        je.set(`${dichte} ${name}`, hoehe);
        gemessen.push(`${name} ${dichte}: Höhe ${hoehe}, Abstand ${abstand}`);
      }
      gegenprobe(je, `${seite.name} ${lage.width}`);
    }
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Detailseiten (Beobachter, LFH-968): der ETB-Sprung hält ohne „Fortschreiben“ die Staffel, gesperrt nennt er den Grund sichtbar', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize(TABLET_HOCH);
  await anmelden(page);
  const stempel = Date.now();
  const frei = await einsatzAnlegen(page, `E2E Gate3 ${stempel} Sprung lesend`);
  const gesperrt = await einsatzAnlegen(page, `E2E Gate3 ${stempel} Sprung gesperrt`);
  const seitenFrei = await freigegebeneDokumenteSaeen(page, frei);
  const [berichtGesperrt] = await freigegebeneDokumenteSaeen(page, gesperrt);
  // Modulsperre per Override (`e2e/AGENTS.md`, LFH-820): das ETB nur für Admins.
  const sperre = await page.request.put(`/api/incidents/${gesperrt}/module-overrides/etb`, {
    data: { sichtbar: true, benoetigte_rolle: 'admin' },
  });
  expect(sperre.ok(), `Override: ${sperre.status()} ${await sperre.text()}`).toBeTruthy();
  const konto = await benutzerAnlegen(page, 'beobachter');
  await mitgliedEintragen(page, frei, konto.id, 'beobachter');
  await mitgliedEintragen(page, gesperrt, konto.id, 'beobachter');
  await wechsleZu(page, konto);

  const gemessen: string[] = [];
  const je = new Map<string, number>();
  for (const { dichte, soll } of STAFFEL) {
    for (const seite of seitenFrei) {
      await ladeInDichte(page, seite.pfad, dichte);
      // Drucken steht in `kompakt` als Knopf, in 48 / 72 im Menü (LLH-1786).
      if (dichte === 'kompakt') {
        await expect(page.getByRole('button', { name: 'Drucken' })).toHaveCount(1);
      }
      // Vorbedingung: der Rollenzweig steht — ohne Schreibrecht kein „Fortschreiben“.
      await expect(
        page.getByRole('button', { name: seite.fortschreiben, exact: true }),
        `Vorbedingung ${seite.name}: ohne Schreibrecht kein „${seite.fortschreiben}“`,
      ).toHaveCount(0);
      const { hoehe, abstand } = await etbSprungMessen(
        page,
        seite.aktionen,
        seite.weitere,
        dichte,
        soll,
        seite.name,
      );
      je.set(`${dichte} ${seite.name}`, hoehe);
      gemessen.push(`${seite.name} ${dichte}: Höhe ${hoehe}, Abstand ${abstand}`);
    }

    // Gesperrtes ETB: der Grund steht im Text, nicht nur im `title` (auf Touch unsichtbar).
    await ladeInDichte(page, berichtGesperrt.pfad, dichte);
    // In 48 / 72 steht der gesperrte Sprung als gesperrter Eintrag im Menü (LLH-1786).
    const gesperrterSprung =
      dichte === 'kompakt'
        ? page.getByRole('button', { name: 'Zum ETB-Eintrag (Keine Berechtigung)', exact: true })
        : await weitereOeffnen(
            page,
            berichtGesperrt.weitere,
            'Zum ETB-Eintrag (Keine Berechtigung)',
          );
    const hoehe = await gesperrtHaeltStufe(
      gesperrterSprung,
      soll,
      `gesperrter ETB-Sprung (${dichte})`,
    );
    await expect(gesperrterSprung).toContainText('Keine Berechtigung');
    await expect(page.getByRole('link', { name: 'Zum ETB-Eintrag' })).toHaveCount(0);
    je.set(`${dichte} gesperrt`, hoehe);
    gemessen.push(`gesperrt ${dichte}: Höhe ${hoehe}`);
  }
  for (const seite of seitenFrei) gegenprobe(je, seite.name);
  gegenprobe(je, 'gesperrt');
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Kräfte ohne BR (LFH-968): zwei „zuweisen“-Knöpfe einer Gruppe halten den Zielabstand, der Klappkopf „Verlauf“ die Stufe (LLH-1095), „Eintreffen buchen“ und seine Trefferknöpfe die Stufe (LLH-1075), lesend fehlen die Knöpfe', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} BR`);
  const E = `/api/incidents/${einsatzId}`;
  // Drei einheitenlose Fahrzeuge: eine Gruppe „Fahrzeuge ohne Einheit“, Zeile an Zeile.
  for (const funkrufname of ['Florian BR 1', 'Florian BR 2', 'Florian BR 3']) {
    await anlegen(page, einsatzId, 'vehicles', { adhoc: { funkrufname } }, funkrufname);
  }
  const br = await page.request.post(`${E}/staging-areas`, {
    data: { bezeichnung: 'BR Festplatz' },
  });
  expect(br.ok(), `Seeding BR: ${br.status()} ${await br.text()}`).toBe(true);
  const { id: brId } = (await br.json()) as { id: number };
  const aktiv = await page.request.post(`${E}/staging-areas/${brId}/status`, {
    data: { status: 'aktiv' },
  });
  expect(aktiv.ok(), 'Vorbedingung: der BR ist in Betrieb, sonst fehlen die Zuweisungen').toBe(
    true,
  );
  const pfad = `/einsaetze/${einsatzId}/bereitstellungsraeume/${brId}`;
  const leiste = page.getByTestId('kraefte-ohne-br');
  const zuweisen = leiste.getByRole('button', { name: /^Florian BR \d zuweisen$/ });

  const gemessen: string[] = [];
  for (const lage of [TABLET_HOCH, TABLET_QUER]) {
    await page.setViewportSize(lage);
    for (const { dichte, soll } of STAFFEL) {
      await ladeInDichte(page, pfad, dichte);
      const anzahl = await mindestensKnoten(zuweisen, 3, `zuweisen (${dichte})`);
      const hoehe = await alleHaltenStufe(zuweisen, soll, `zuweisen (${dichte})`, 3);
      // Klappkopf „Verlauf“ (LLH-1095 D12): Boden über den Kontext wie jedes `Collapse` (LFH-653).
      const verlaufHoehe = await haeltStufe(
        page.getByRole('button', { name: 'Verlauf des Bereitstellungsraums BR Festplatz' }),
        soll,
        `Klappkopf „Verlauf“ (${dichte})`,
      );
      // „Eintreffen buchen“ im Kopf und die Trefferknöpfe im Dialog (LLH-1075, design.md D14):
      // die drei einheitenlosen Fahrzeuge stehen unter „Erwartet“.
      const eintreffen = page.getByRole('button', { name: 'Eintreffen buchen' });
      const eintreffenHoehe = await haeltStufe(eintreffen, soll, `„Eintreffen buchen“ (${dichte})`);
      await eintreffen.click();
      const dialog = await dialogSteht(page, 'Eintreffen buchen');
      const trefferHoehe = await alleHaltenStufe(
        dialog.getByRole('button', { name: /^Eintreffen Florian BR \d$/ }),
        soll,
        `Trefferknopf „Eintreffen“ (${dichte})`,
        3,
      );
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      let abstand = Number.POSITIVE_INFINITY;
      for (let i = 0; i < anzahl; i += 1) {
        abstand = Math.min(abstand, await abstandZuNachbarn(leiste, zuweisen.nth(i)));
      }
      const sollAbstand = ZIELABSTAND[dichte];
      if (sollAbstand != null) {
        expect(
          abstand,
          `kleinster Abstand zwischen „zuweisen“ (${lage.width}, ${dichte})`,
        ).toBeGreaterThanOrEqual(sollAbstand - SUBPIXEL);
      }
      gemessen.push(
        `${lage.width} ${dichte}: Höhe ${hoehe}, Abstand ${abstand}, Verlauf ${verlaufHoehe}, Eintreffen ${eintreffenHoehe}, Treffer ${trefferHoehe}`,
      );
    }
  }

  // Lesend (LFH-435): die Kräfte stehen, die Zuweisung fehlt.
  await page.setViewportSize(TABLET_HOCH);
  await wechsleZuRolle(page, 'beobachter', einsatzId);
  await page.goto(pfad);
  await expect(leiste.getByText('Florian BR 1')).toBeVisible();
  await expect(leiste.getByRole('button', { name: /zuweisen$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Eintreffen buchen' })).toHaveCount(0);

  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Personenansicht (LLH-1060) ──────────────────────────────────────────────────────
//
// Eine frisch disponierte Ad-hoc-Kraft mit Einheit: so steht jede Angabe der Ansicht als Ziel da
// (Ad-hoc-Angaben im Paneel „Person“, „Stornieren“ in der Frist). Gemessen werden alle Ziele der
// vier Paneele in den drei Stufen, dazu der Abstand zwischen „Entlassen“ und „Stornieren“.

const KRAFT_ANSICHT = 'Messkraft Ansicht';

test('Personenansicht: alle Ziele der vier Paneele halten 30 / 48 / 72 px, Entlassen und Stornieren den Abstand', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Ansicht`);
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${await antwort.text()}`).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const einheitId = await post('units', { name: 'Messeinheit Ansicht' });
  const epId = await post('personnel', { adhoc: { name: KRAFT_ANSICHT } });
  const zu = await page.request.put(
    `/api/incidents/${einsatzId}/units/${einheitId}/personnel/${epId}`,
  );
  expect(zu.ok(), await zu.text()).toBeTruthy();

  const main = page.getByRole('main');
  const knopf = (name: string) => main.getByRole('button', { name, exact: true });
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal/${epId}`, dichte);
    // Datenanker: die Einheit steht aufgelöst, die Zeitachse geladen. Die Einheit ist ein
    // Verweis auf ihre Ansicht, der Stift daneben bearbeitet (LLH-2275).
    const einheitVerweis = main.getByRole('link', { name: 'Messeinheit Ansicht', exact: true });
    await expect(einheitVerweis).toBeVisible();
    await expect(knopf('Einheit bearbeiten')).toBeVisible();
    await expect(knopf('Nachtragen')).toBeVisible();

    const entlassen = knopf(`${KRAFT_ANSICHT} entlassen`);
    const stornieren = knopf('Stornieren');
    const ziele: [string, Locator][] = [
      ['Status', knopf(`Status von ${KRAFT_ANSICHT} ändern`)],
      ['Einsatzfunktion', knopf(`Funktion zu ${KRAFT_ANSICHT} eintragen`)],
      ['Einheit', knopf('Einheit bearbeiten')],
      ['Einheit (Verweis)', einheitVerweis],
      ['Fahrzeug', knopf('Fahrzeug eintragen')],
      ['Unfallhilfsstelle', knopf('Unfallhilfsstelle eintragen')],
      ['Position', knopf('Position eintragen')],
      ['Bemerkung', knopf('Bemerkung eintragen')],
      ['Name', knopf('Name bearbeiten')],
      ['Qualifikation', knopf('Qualifikation eintragen')],
      ['Träger', knopf('Träger eintragen')],
      ['Nachtragen', knopf('Nachtragen')],
      ['Entlassen', entlassen],
      ['Stornieren', stornieren],
    ];
    let kleinste = Number.POSITIVE_INFINITY;
    for (const [name, ziel] of ziele) {
      kleinste = Math.min(kleinste, await haeltStufe(ziel, soll, `${name} (${dichte})`));
    }
    // Die Sprünge „Meldebild“ und „Einheit“ unter der Einteilung.
    const spruenge = main.locator('[data-lfh="inspector-sprung"]');
    kleinste = Math.min(kleinste, await alleHaltenStufe(spruenge, soll, `Sprung (${dichte})`, 2));
    let abstand = Number.NaN;
    if (dichte !== 'kompakt') {
      const a = (await entlassen.boundingBox())!;
      const b = (await stornieren.boundingBox())!;
      abstand = Math.max(b.x - a.x - a.width, b.y - a.y - a.height);
      expect(abstand, `Entlassen → Stornieren (${dichte})`).toBeGreaterThanOrEqual(
        (dichte === 'handschuh' ? 16 : 8) - SUBPIXEL,
      );
    }
    gemessen.push(
      `${dichte} (Soll ≥ ${soll}): ${ziele.length + 2} Ziele, kleinste ${kleinste}px${Number.isNaN(abstand) ? '' : `, Abstand ${abstand}px`}`,
    );
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Personenansicht (Beobachter): die Sprünge folgen der Staffel, Schreibziele fehlen', async ({
  page,
}) => {
  // LLH-1060: ohne Schreibrecht steht „Nur Ansicht“; Angaben, Entlassen und Stornieren fehlen,
  // „Nachtragen“ ist gesperrt. Ziele bleiben die Sprünge „Meldebild“ und „Einheit“.
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Ansicht Lesend`);
  const post = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/${pfad}`, { data });
    expect(antwort.ok(), `Seeding ${pfad}: ${await antwort.text()}`).toBeTruthy();
    return ((await antwort.json()) as { id: number }).id;
  };
  const einheitId = await post('units', { name: 'Messeinheit Lesend' });
  const epId = await post('personnel', { adhoc: { name: KRAFT_ANSICHT } });
  const zu = await page.request.put(
    `/api/incidents/${einsatzId}/units/${einheitId}/personnel/${epId}`,
  );
  expect(zu.ok(), await zu.text()).toBeTruthy();
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const main = page.getByRole('main');
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal/${epId}`, dichte);
    // Datenanker vor der Abwesenheit: die Einheit steht aufgelöst, der Hinweis steht.
    await expect(main.getByText('Messeinheit Lesend', { exact: true })).toBeVisible();
    await expect(main.getByText(/^Nur Ansicht/).first()).toBeVisible();
    // „Nachtragen“ bleibt sichtbar und gesperrt, die Zeitachse nennt „Nur Ansicht“ (Bestand
    // von `KraftZeitachse`).
    await expect(main.getByRole('button', { name: 'Nachtragen', exact: true })).toBeDisabled();
    for (const name of [
      `${KRAFT_ANSICHT} entlassen`,
      'Stornieren',
      `Status von ${KRAFT_ANSICHT} ändern`,
    ]) {
      await expect(
        main.getByRole('button', { name, exact: true }),
        `Vorbedingung: ohne Schreibrecht kein „${name}“`,
      ).toHaveCount(0);
    }
    await expect(
      main.getByRole('button', { name: /bearbeiten$|eintragen$/ }),
      'Vorbedingung: keine Angabe ist bearbeitbar',
    ).toHaveCount(0);
    const spruenge = main.locator('[data-lfh="inspector-sprung"]');
    const kleinste = await alleHaltenStufe(spruenge, soll, `Sprung lesend (${dichte})`, 2);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): Sprünge, kleinste ${kleinste}px`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

// ── Handschuh-Dichte: Rail, Personal-Kopf, sortierbare Spaltenköpfe (LLH-1273) ─────────
//
// Drei Befunde der Prüflisten LLH-1036 Teil I und LLH-1060, alle Bestand im Rahmen bzw. im
// Primitiv: „Kommunikation“ lag bei 1366 × 520 unter dem klebenden Fuß der Rail, „Personal
// disponieren“ und „Ad-hoc-Person“ standen 7 px auseinander, und sortierbare Spaltenköpfe
// stießen aneinander, weil antd die ganze Kopfzelle samt Polsterung zum Ziel macht.

/**
 * Trefferstreifen eines Tabellenkopfs: tastet die Zeile waagerecht in ihrer Mitte ab und ordnet
 * jedem Pixel das Ziel zu, das ein Finger dort träfe (`elementFromPoint`): die Sortierfläche oder
 * den Filterauslöser einer Spalte, sonst nichts. Die Polsterung einer sortierbaren Kopfzelle ist
 * kein Ziel, ihren Klick hält `polsterKlickRiegel` an; dass das wirkt, belegt der Klick-Fall
 * unten. Liefert die Lücken zwischen den Zielen benachbarter Spalten; Auslöser und Sortierfläche
 * derselben Spalte sind antds Verschachtelung.
 */
async function kopfZielLuecken(kopf: Locator): Promise<{ ziele: number; luecken: number[] }> {
  return kopf.evaluate((thead) => {
    const zellen = [...thead.querySelectorAll<HTMLElement>('th')];
    const r = thead.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const links = Math.max(0, Math.ceil(r.left));
    const rechts = Math.min(window.innerWidth, Math.floor(r.right));
    type Lauf = { spalte: number; von: number; bis: number };
    const laeufe: Lauf[] = [];
    for (let x = links; x < rechts; x += 1) {
      const ziel = document
        .elementFromPoint(x, y)
        ?.closest('.ant-table-column-sorters, .ant-table-filter-trigger')
        ?.closest('th');
      const spalte = ziel && thead.contains(ziel) ? zellen.indexOf(ziel) : -1;
      if (spalte < 0) continue;
      const letzter = laeufe[laeufe.length - 1];
      if (letzter && letzter.spalte === spalte && letzter.bis === x - 1) letzter.bis = x;
      else laeufe.push({ spalte, von: x, bis: x });
    }
    const luecken: number[] = [];
    for (let i = 1; i < laeufe.length; i += 1) {
      if (laeufe[i]!.spalte !== laeufe[i - 1]!.spalte) {
        luecken.push(laeufe[i]!.von - laeufe[i - 1]!.bis - 1);
      }
    }
    return { ziele: new Set(laeufe.map((l) => l.spalte)).size, luecken };
  });
}

/** Trefferhöhe der Sortierfläche einer Kopfzelle: senkrecht abgetastet in ihrer Textmitte. */
async function sortierTrefferHoehe(kopfZelle: Locator): Promise<number> {
  return kopfZelle.evaluate((th) => {
    // Erst ins Bild: läuft die Tabelle waagerecht über (Fükw im Handschuh), läge ein Kopf rechts
    // außerhalb ihres Rahmens, und das Abtasten träfe ihn nicht, obwohl er nach dem Rollen trifft.
    th.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const titel = th.querySelector('.ant-table-column-title') ?? th;
    const t = titel.getBoundingClientRect();
    const x = t.left + Math.min(t.width / 2, 8);
    const zeile = th.closest('thead')!.getBoundingClientRect();
    let hoehe = 0;
    for (let y = Math.floor(zeile.top) - 20; y < Math.ceil(zeile.bottom) + 20; y += 1) {
      const treffer = document.elementFromPoint(x, y);
      if (treffer?.closest('.ant-table-column-sorters')?.closest('th') === th) {
        hoehe += 1;
      }
    }
    return hoehe;
  });
}

async function seedPersonal(page: Page, einsatzId: string) {
  for (const name of ['Messkraft Kopf A', 'Messkraft Kopf B']) {
    const antwort = await page.request.post(`/api/incidents/${einsatzId}/personnel`, {
      data: { adhoc: { name } },
    });
    expect(antwort.ok(), `Seeding ${name}: ${await antwort.text()}`).toBeTruthy();
  }
}

/** Misst die sortierbaren Spaltenköpfe der Personalliste in einer Stufe; liefert die Anmerkung. */
async function measurePersonalKopf(page: Page, dichte: keyof typeof ZIELABSTAND, soll: number) {
  const main = page.getByRole('main');
  // Datenanker: beide Kräfte stehen in der Tabelle.
  await expect(main.getByText('Messkraft Kopf B', { exact: true })).toBeVisible();
  const kopf = main.locator('.ant-table-thead').first();
  const sortierbar = kopf.locator('th.ant-table-column-has-sorters');
  // Name, Qualifikation, Einsatzfunktion, Fahrzeug, Status, Im Einsatz stehen am Fükw ohne
  // Spaltenschalter (LLH-2543).
  const anzahl = await mindestensKnoten(sortierbar, 4, `sortierbare Spaltenköpfe (${dichte})`);

  const { ziele, luecken } = await kopfZielLuecken(kopf);
  expect(ziele, 'jede sortierbare Spalte im Bild trifft').toBeGreaterThanOrEqual(4);
  const kleinsteLuecke = Math.min(...luecken);
  const sollAbstand = ZIELABSTAND[dichte];
  if (sollAbstand != null) {
    expect(
      kleinsteLuecke,
      `kleinste Lücke zwischen den Zielen benachbarter Spaltenköpfe (${dichte}): ${luecken.join(', ')}`,
    ).toBeGreaterThanOrEqual(sollAbstand - SUBPIXEL);
  }
  let kleinsteHoehe = Number.POSITIVE_INFINITY;
  for (let i = 0; i < anzahl; i += 1) {
    const hoehe = await sortierTrefferHoehe(sortierbar.nth(i));
    expect(
      hoehe,
      `Trefferhöhe der Sortierfläche #${i + 1} (${dichte}, Soll ≥ ${soll})`,
    ).toBeGreaterThanOrEqual(soll - 1);
    kleinsteHoehe = Math.min(kleinsteHoehe, hoehe);
  }
  return `Spaltenköpfe ${anzahl}, Lücke ≥ ${kleinsteLuecke}px, Höhe ≥ ${kleinsteHoehe}px`;
}

test('Personal (LLH-1273): Kopfaktionen halten den Zielabstand, sortierbare Spaltenköpfe stoßen nicht aneinander und halten die Stufe', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Personal Kopf`);
  await seedPersonal(page, einsatzId);

  const main = page.getByRole('main');
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal`, dichte);
    const disponieren = main.getByRole('button', { name: 'Personal disponieren', exact: true });
    // In der Ansicht „Personen“ ist „Ad-hoc-Person“ ein Nebenweg (LLH-2543): ab Stufe 48 steht er
    // hinter „Weitere“, dann ist dessen Auslöser das Nachbarziel.
    const nachbar =
      dichte === 'kompakt'
        ? main.getByRole('button', { name: 'Ad-hoc-Person', exact: true })
        : main.getByRole('button', { name: 'Weitere Aktionen zu den Personen' });
    const nachbarName = dichte === 'kompakt' ? 'Ad-hoc-Person' : 'Weitere';
    await haeltStufe(disponieren, soll, `Personal disponieren (${dichte})`);
    await haeltStufe(nachbar, soll, `${nachbarName} (${dichte})`);
    const a = (await disponieren.boundingBox())!;
    const b = (await nachbar.boundingBox())!;
    const abstand = Math.max(b.x - a.x - a.width, b.y - a.y - a.height);
    const sollAbstand = ZIELABSTAND[dichte];
    if (sollAbstand != null) {
      expect(abstand, `Personal disponieren → ${nachbarName} (${dichte})`).toBeGreaterThanOrEqual(
        sollAbstand - SUBPIXEL,
      );
    }
    const kopf = await measurePersonalKopf(page, dichte, soll);
    gemessen.push(`${dichte} (Soll ≥ ${soll}): Kopfaktionen ${abstand}px auseinander, ${kopf}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test('Personal (LLH-1273): ein Tipp in die Polsterung sortiert nicht, auch nicht über der fixierten Spalte, der Titel sortiert', async ({
  page,
}) => {
  // Tablet hoch im Handschuh: die Tabelle läuft waagerecht über, die Namensspalte ist fixiert.
  // Unter ihr rollen die übrigen Kopfzellen durch; ein Tipp in ihre Polsterung fiel mit
  // `pointer-events: none` an der Zelle auf die verdeckte Spalte (Review LLH-1273).
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 768, height: 1024 });
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Personal Polster`);
  await seedPersonal(page, einsatzId);
  // Alle Spalten eingeblendet: die Ansicht „Personen“ (LLH-2543) blendet vorab aus und lässt
  // Qualifikation und Einsatzfunktion am schmalen Schirm weichen, dann liefe nichts über.
  await page.addInitScript(() =>
    localStorage.setItem(
      'lfh:spalten:kraefte-personen',
      JSON.stringify({ aus: [], an: ['qualifikation', 'funktion'] }),
    ),
  );
  await ladeInDichte(page, `/einsaetze/${einsatzId}/personal`, 'handschuh');
  const main = page.getByRole('main');
  await expect(main.getByText('Messkraft Kopf B', { exact: true })).toBeVisible();

  const kopf = main.locator('.ant-table-thead').first();
  const fixiert = kopf.locator('th.ant-table-column-has-sorters.ant-table-cell-fix-start').first();
  await expect(fixiert).toHaveCount(1);
  // Der Kopf klebt als eigene Tabelle (`.ant-table-header`) und rollt mit dem Körper.
  const kopfRolle = main.locator('.ant-table-header').first();
  const koerper = main.locator('.ant-table-body').first();
  // Vorbedingung: die Tabelle läuft über, sonst rollte nichts unter die fixierte Zelle.
  expect(await kopfRolle.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(100);
  await koerper.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await expect.poll(() => kopfRolle.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);

  // Punkte in der Polsterung der fixierten Zelle: rechts und links neben dem Inhalt, mittig.
  const punkte = await fixiert.evaluate((th) => {
    const z = th.getBoundingClientRect();
    const inhalt = th.querySelector('.ant-table-column-sorters')!.getBoundingClientRect();
    const y = z.top + z.height / 2;
    return [
      { x: (inhalt.right + z.right) / 2, y },
      { x: (z.left + inhalt.left) / 2, y },
    ];
  });
  const sortStand = () =>
    kopf.evaluate((t) =>
      [...t.querySelectorAll('th[aria-sort]')]
        .map((th) => `${th.textContent}:${th.getAttribute('aria-sort')}`)
        .join(),
    );
  const vorher = { stand: await sortStand(), adresse: page.url() };
  // Vorbedingung: die Namensspalte trägt eine Richtung, die ein falscher Klick kehren würde.
  expect(vorher.stand).toMatch(/ascending|descending/);
  for (const p of punkte) {
    // Getroffen wird die fixierte Zelle selbst, keine verdeckte Spalte darunter.
    const getroffen = await page.evaluate(
      ([x, y]) => {
        const t = document.elementFromPoint(x, y);
        return {
          fixiert: !!t?.closest('th.ant-table-cell-fix-start'),
          inhalt: !!t?.closest('.ant-table-column-sorters, .ant-table-filter-trigger'),
        };
      },
      [p.x, p.y] as const,
    );
    expect(getroffen, `Tipp bei x ${Math.round(p.x)}`).toEqual({ fixiert: true, inhalt: false });
    await page.mouse.click(p.x, p.y);
  }
  // Nichts sortiert: dieselbe Richtung, dieselbe Adresse.
  expect(await sortStand(), 'Tipps in die Polsterung ändern die Sortierung nicht').toBe(
    vorher.stand,
  );
  // Länger als die Entprellung des Listengedächtnisses (`GEDAECHTNIS_ENTPRELLUNG_MS`, 300 ms): ein
  // falscher Klick stünde jetzt in der Adresse.
  await page.waitForTimeout(1000);
  expect(page.url()).toBe(vorher.adresse);

  // Gegenprobe: der Titel derselben Zelle kehrt die Richtung.
  const richtung = await fixiert.getAttribute('aria-sort');
  await fixiert.locator('.ant-table-column-title').click();
  await expect(fixiert).not.toHaveAttribute('aria-sort', richtung ?? '');
  // Die Adresse folgt entprellt (`listenGedaechtnis`).
  await expect(page).toHaveURL(/[?&]sort=/);
});

test('Personal (Beobachter, LLH-1273): ohne Kopfaktionen halten die sortierbaren Spaltenköpfe Abstand und Stufe', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Personal Kopf Lesend`);
  await seedPersonal(page, einsatzId);
  await wechsleZuRolle(page, 'beobachter', einsatzId);

  const main = page.getByRole('main');
  const gemessen: string[] = [];
  for (const { dichte, soll } of STAFFEL) {
    await ladeInDichte(page, `/einsaetze/${einsatzId}/personal`, dichte);
    const kopf = await measurePersonalKopf(page, dichte, soll);
    // Nach dem Datenanker: ohne Schreibrecht fehlen beide Kopfaktionen.
    for (const name of ['Personal disponieren', 'Ad-hoc-Person']) {
      await expect(
        main.getByRole('button', { name, exact: true }),
        `Vorbedingung: ohne Schreibrecht kein „${name}“`,
      ).toHaveCount(0);
    }
    gemessen.push(`${dichte} (Soll ≥ ${soll}): ${kopf}`);
  }
  test.info().annotations.push({ type: 'messwert', description: gemessen.join(' | ') });
});

test.describe('Rail bei 1366 × 520 in Handschuh (LLH-1273)', () => {
  test.use({ hasTouch: true });

  /** Name des Knopfs, den ein Tipp auf den Punkt träfe. */
  const getroffen = (page: Page, x: number, y: number) =>
    page.evaluate(
      ([px, py]) =>
        document.elementFromPoint(px, py)?.closest('a, button')?.getAttribute('aria-label'),
      [x, y] as const,
    );

  test('alle fünf Kategorien sind ohne Wischen antippbar, der Fuß kommt per Wischen ins Bild', async ({
    page,
  }) => {
    await anmelden(page);
    await page.setViewportSize({ width: 1366, height: 520 });
    const einsatzId = await einsatzAnlegen(page, `E2E Gate3 ${Date.now()} Rail`);
    await ladeInDichte(page, `/einsaetze/${einsatzId}/etb`, 'handschuh');

    const rail = page.getByRole('navigation', { name: 'Kategorien' });
    const spalte = rail.locator('[data-lfh="rail-spalte"]');
    const fuss = rail.locator('[data-lfh="rail-fuss"]');
    const kategorien = rail.locator('[data-lfh="rail-haupt"] :is(a, button)');
    // Vorbedingung: die Spalte reicht nicht für Kategorien UND Fuß. Sonst bewiese der Tipp nichts.
    expect(await spalte.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await expect(kategorien).toHaveCount(5);

    // Ohne Wischen: jede Kategorie steht ganz im Bild, über dem Fuß, und trifft oben, in der Mitte
    // und unten.
    const sicht = (await spalte.boundingBox())!;
    const sichtUnten = Math.min(sicht.y + sicht.height, 520);
    const fussOben = (await fuss.boundingBox())!.y;
    for (const k of await kategorien.all()) {
      const name = (await k.getAttribute('aria-label'))!;
      const b = (await k.boundingBox())!;
      expect(b.height, `${name}: die Stufe bleibt`).toBeGreaterThanOrEqual(72 - SUBPIXEL);
      expect(b.y + b.height, `${name} endet im Bild`).toBeLessThanOrEqual(sichtUnten + SUBPIXEL);
      expect(b.y + b.height, `${name} endet über dem Fuß`).toBeLessThanOrEqual(fussOben + SUBPIXEL);
      for (const anteil of [0.1, 0.5, 0.9]) {
        expect(
          await getroffen(page, b.x + b.width / 2, b.y + b.height * anteil),
          `${name}: Treffer bei ${anteil * 100} % der Höhe`,
        ).toBe(name);
      }
    }
    const kommunikation = rail.getByRole('link', { name: 'Kommunikation', exact: true });
    const k = (await kommunikation.boundingBox())!;
    await page.touchscreen.tap(k.x + k.width / 2, k.y + k.height / 2);
    await expect(kommunikation).toHaveAttribute('aria-current', 'true');

    // Der Fuß steht hinter den Kategorien. Gewischt wird wie mit dem Finger auf der Rail: ein
    // Rollen über der Spalte, kein `scrollIntoView` von außen.
    await page.mouse.move(sicht.x + sicht.width / 2, sicht.y + sicht.height / 3);
    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => spalte.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThanOrEqual(1);
    const einstellungen = rail.getByRole('link', { name: 'Einstellungen', exact: true });
    const e = (await einstellungen.boundingBox())!;
    expect(e.y + e.height, 'Einstellungen endet nach dem Wischen im Bild').toBeLessThanOrEqual(
      sichtUnten + SUBPIXEL,
    );
    expect(await getroffen(page, e.x + e.width / 2, e.y + e.height / 2)).toBe('Einstellungen');
    await page.touchscreen.tap(e.x + e.width / 2, e.y + e.height / 2);
    await expect(einstellungen).toHaveAttribute('aria-current', 'true');
    test.info().annotations.push({
      type: 'messwert',
      description: `Kommunikation endet ${Math.round(fussOben - k.y - k.height)}px über dem Fuß, Sicht bis ${Math.round(sichtUnten)}px`,
    });
  });
});

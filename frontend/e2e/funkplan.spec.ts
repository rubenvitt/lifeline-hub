import { expect, test, type Page } from '@playwright/test';
import {
  ABSCHNITT,
  A4_DRUCKBREITE,
  EINHEIT,
  EINHEIT_RUF,
  FUEKW,
  KURZ,
  LOKAL,
  SG_HINWEIS,
  SG_NETZ,
  SG_SICHERHEIT,
  SUBPIXEL,
  TELEFON,
  anmelden,
  block,
  blockFolge,
  einsatzAnlegen,
  oeffne,
  seede,
  seedeSprechgruppen,
  stelleIn,
  stellenFolge,
  tabelle,
  ueberstaende,
} from './funkplan-kern';
import { wechsleZuRolle } from './rollen-kern';
import { doppelteSchluesselVerbieten } from './react-schluessel-kern';
import { waehleDruckweg } from './druckweg-kern';
import { waehleStehend, zeigtWahl } from './auswahl-kern';
import { dialogSteht } from './dialog-kern';
import { einsatzPerApi } from './einsatz-kern';

/**
 * Funkplan S6 (LFH-548; seit LLH-2602 eine Tabelle je Sprechgruppe nach DV 810.3): die Nachweise,
 * die NUR im Browser gehen. jsdom rechnet kein Layout, wertet `@media print` nicht aus und kennt
 * keine Contentbreite. Blöcke, Zeilen, Rollen und Lücken am Ort aus gemockten Listen belegt
 * `FunkplanPage.test.tsx`.
 *
 * - MESSUNG (Aufgabe 1.1, Akzeptanzkriterium „Breite vor dem Bau“): Contentbreite am Fükw mit
 *   offenem Panel und die Laufweiten langer Werte. Die Werte stehen in design.md D4 (Nachtrag);
 *   hier bleiben sie als Annotation stehen, und die Tabelle hat am Fükw keinen Überhang.
 * - LÜCKEN IM ERSTEN BILD bei 1366 × 768 mit offenem Modulpanel (`toBeInViewport`): Zahl im Kopf
 *   der Pläne, Hinweis auf die eigene Führungsstelle an der Wurzel des Plans.
 * - 390 px: Tabelle, nicht Karten; Rufname und Bemerkung rücken unter die Stelle (LLH-2602).
 * - UMBRUCH IN DER ZELLE (LLH-2602, löst den hängenden Einzug des Baums ab, LFH-977): bei 390, 820,
 *   1180 und 1440 px und im Druck bei A4-Breite ragt kein Text und kein Element aus seiner Zelle,
 *   keine Zelle aus der Tabelle; als Admin und als Beobachter (LFH-435).
 * - ÜBERNAHME: genau EIN POST auf `…/situation-reports`, kein PATCH, danach der Bericht offen.
 * - ZEILENLINK: das Ziel jeder Stelle belegt `FunkplanPage.test.tsx` („führt jede Zeile per Link
 *   zu ihrem Pflegeort“); der e2e-Fall dazu entfiel (LLH-1665, Spec `e2e-zuschnitt`).
 * - TABELLE JE SPRECHGRUPPE (LLH-2602, aus dem früheren Reiter „Sprechgruppen“, LFH-848 D8): am
 *   Fükw Blöcke in der Folge TMO vor DMO, wer leitet zuerst, kein Überhang, der Verweis eines
 *   Teilnehmers bedient (geklickt). Die Führungsstelle ist Teilnehmer ihrer Sprechgruppe (LFH-1018).
 *
 * Der Druckpfad (A4-Breite, `beforeprint`) steht in `funkplan-druck.spec.ts` und läuft dort auch
 * in Firefox und WebKit (`DRUCK_SPECS`, LFH-915). Hier bleiben der Druckschritt der Führungsstelle
 * (er hängt an der Erfassung auf den Einsatzdaten und an der Übernahme) und der Umbruch im Druck.
 *
 * Gestrichen mit LLH-2602, weil es ihren Gegenstand nicht mehr gibt: die Zeilenschleuse im Baum
 * (LFH-1020; die Tabelle ist keine `Datensicht` mehr, den Zufluss prüft weiter
 * `kommunikationsplan.spec.ts`), das fixierte Stellen-Feld der antd-Tabelle bei 390 px und die
 * Fahrzeugzeile als Umbruchprobe.
 *
 * - LÜCKEN MIT AUSWEG (LLH-2432, LLH-2600, LLH-2603): die Lücke an einer Einheit öffnet die
 *   Eingabe am Ort (im Bild, Fokus im Feld der Lücke; am Handschirm als Blatt), gespeichert
 *   verschwindet sie; die Sprechgruppen-Lücken ordnen an ihrer Lücke zu, und Lücke und Zahl im Kopf
 *   der Pläne folgen ohne Neuladen. Ein Paneel „Lücken“ gibt es nicht mehr. Lage im Bild und Fokus: das zeigt nur der Browser. Den Verweis ohne Schreibrecht
 *   prüft `pages/FunkplanPage.test.tsx`.
 */

doppelteSchluesselVerbieten();

const HANDSCHIRM = { width: 390, height: 844 };

test('Fükw mit offenem Panel: Messwerte, kein Überhang, Lücken im ersten Bild', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan ${Date.now()}`);
  await seede(page, einsatzId);
  await oeffne(page, einsatzId);

  await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();

  // ── Messung (Aufgabe 1.1): Contentbreite und Laufweiten in der Tabellenschrift.
  const messwerte = await page.evaluate(
    async ({ werte }) => {
      await document.fonts.ready;
      const inhalt = document.querySelector('[data-lfh="seiten-inhalt"]') as HTMLElement;
      const s = getComputedStyle(inhalt);
      const contentBreite =
        inhalt.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const zelle = document.querySelector(
        '[data-lfh="funkplan-tabelle"] tr[data-stelle] td:nth-child(2)',
      ) as HTMLElement;
      const zs = getComputedStyle(zelle);
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
      document.body.append(probe);
      const miss = (wert: string, schrift: string) => {
        probe.style.font = schrift;
        probe.textContent = wert;
        return Math.ceil(probe.getBoundingClientRect().width);
      };
      const mono = "400 12px 'LFH JetBrains Mono', ui-monospace, monospace";
      const ergebnis: Record<string, number> = {
        contentBreite,
        zellpolster: parseFloat(zs.paddingLeft) + parseFloat(zs.paddingRight),
      };
      for (const [k, v] of Object.entries(werte)) ergebnis[`mono:${k}`] = miss(v, mono);
      probe.remove();
      return ergebnis;
    },
    { werte: { kurz: KURZ, einheitRuf: EINHEIT_RUF, sprechgruppe: 'TMO 412_F_DRK' } },
  );
  for (const [k, v] of Object.entries(messwerte)) {
    test.info().annotations.push({ type: 'messwert', description: `${k}=${v}` });
  }

  // Die Spalten passen in die Contentbreite: kein waagerechter Bildlauf, auch mit dem Telefon
  // (1366 ≥ xl; LLH-1134 statt Kommunikationsmittel und Erreichbarkeit).
  await expect(
    tabelle(page).getByRole('columnheader', { name: 'Telefon', exact: true }),
  ).toBeVisible();
  await expect(tabelle(page).getByText(TELEFON)).toBeVisible();
  expect(
    await ueberstaende(page, '[data-lfh="funkplan"]'),
    'Tabelle am Fükw ohne Überhang',
  ).toEqual([]);

  // ── Lücken im ersten Bild (LLH-2603): die Zahl im Kopf der Pläne, der Hinweis auf die eigene
  // Führungsstelle an der Wurzel des Plans, die Lücken selbst am Ort.
  const zahl = page.locator('[data-lfh="plankopf-luecken"]:visible');
  await expect(zahl).toBeInViewport();
  await expect(zahl).toHaveAttribute('data-anzahl', /^[1-9]\d*$/);
  const wurzel = page.locator('[data-lfh="funkplan-wurzel"]');
  await expect(wurzel.getByText('Eigene Gegenstelle (Führungsstelle)')).toBeInViewport();
  await expect(wurzel.getByText('nicht erfasst')).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Lücken' })).toHaveCount(0);
  await expect(
    tabelle(page).locator('[data-luecke^="eh-"][data-luecke$=":ohne-sprechgruppe"]'),
  ).toHaveCount(1);
  await expect(tabelle(page).locator('[data-luecke$=":lokal-ohne-zuordnung"]')).toHaveText(
    '+ Teilnehmer',
  );
});

test('390 px: Tabelle statt Karten, Rufname rückt unter die Stelle, nichts ragt heraus', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan schmal ${Date.now()}`);
  const n = await seede(page, einsatzId);
  await page.setViewportSize(HANDSCHIRM);
  await oeffne(page, einsatzId);
  await expect(page.locator('[data-lfh="datensicht-karte"]')).toHaveCount(0);
  // Unter `md` (LLH-2602): Rufname, Telefon und Bemerkung haben keine eigene Spalte.
  await expect(tabelle(page).locator('thead th')).toHaveText([
    'Lfd',
    'Stelle',
    'Rolle',
    'Aktionen',
  ]);
  const zelle = stelleIn(page, 'ohne', `eh-${n.einheit}`).locator('td').nth(1);
  const name = await zelle.getByRole('link', { name: EINHEIT, exact: true }).boundingBox();
  const ruf = await zelle.getByText(EINHEIT_RUF, { exact: true }).boundingBox();
  expect(name && ruf, 'Stelle und Rufname messbar').toBeTruthy();
  expect(ruf!.y, 'der Rufname steht unter der Stelle').toBeGreaterThanOrEqual(
    name!.y + name!.height - SUBPIXEL,
  );
  expect(await ueberstaende(page, '[data-lfh="funkplan"]'), '390 px ohne Überhang').toEqual([]);
  const breite = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(breite, 'kein waagerechter Bildlauf').toBeLessThanOrEqual(HANDSCHIRM.width);
});

// ── Umbruch in der Zelle (LLH-2602, löst den hängenden Einzug ab, LFH-977) ──────────────────
//
// Mutationsprobe: die Texte der Zellen per Stil auf `white-space: nowrap` gezwungen → bei 390 px
// ragen die Namen von Abschnitt und Einheit aus ihrer Zelle, `ueberstaende` meldet sie, rot.

/** Die vier Viewports der Prüfung: Handy, Tablet hoch, Tablet quer, Desktop. */
const UMBRUCH_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
];

/** Eine Einheit ohne Funkrufname, Telefon und Sprechgruppe: drei Lücken am Ort in einer Zeile. */
const OHNE_ALLES = 'Betreuungsgruppe Musterstadt-Südwest Reserve';

for (const rolle of ['admin', 'beobachter'] as const) {
  test(`Jede Angabe bleibt in ihrer Zelle, 390 bis 1440 px und im Druck (${rolle})`, async ({
    page,
  }) => {
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Umbruch ${Date.now()}`);
    const n = await seedeSprechgruppen(page, einsatzId);
    const ohne = await page.request.post(`/api/incidents/${einsatzId}/units`, {
      data: { name: OHNE_ALLES, abschnitt_id: n.abschnitt },
    });
    expect(ohne.ok(), `Seeding Einheit: ${ohne.status()} ${await ohne.text()}`).toBeTruthy();
    if (rolle === 'beobachter') {
      await wechsleZuRolle(page, 'beobachter', einsatzId);
      await page.setViewportSize(FUEKW);
      await oeffne(page, einsatzId);
      // Rollenzweig als Vorbedingung: ohne Schreibrecht fehlt die Übernahme.
      await expect(page.getByRole('button', { name: 'In Lagebericht übernehmen' })).toHaveCount(0);
    }

    for (const viewport of UMBRUCH_VIEWPORTS) {
      await page.setViewportSize(viewport);
      await oeffne(page, einsatzId);
      const wo = `${viewport.width} px (${rolle})`;
      await expect(block(page, 'ohne').getByText(OHNE_ALLES)).toBeVisible();
      if (viewport.width === HANDSCHIRM.width) {
        // Vorbedingung: der lange Name der Einheit bricht wirklich um.
        const zeilen = await stelleIn(page, `sg-${n.tmo}`, `eh-${n.einheit}`)
          .getByRole('link', { name: EINHEIT, exact: true })
          .evaluate((el) => {
            // Zeilenboxen des Textes, nicht des Links: der Link kann ein Block-Kasten sein.
            const bereich = document.createRange();
            bereich.selectNodeContents(el);
            const kaesten = Array.from(bereich.getClientRects()).filter((r) => r.width > 0);
            return new Set(kaesten.map((r) => Math.round(r.top))).size;
          });
        expect(zeilen, `${wo}: der Name der Einheit bricht um`).toBeGreaterThan(1);
      }
      expect(await ueberstaende(page, '[data-lfh="funkplan"]'), wo).toEqual([]);
    }

    // Druckpfad bei A4-Breite: mit Telefon-Spalte, ohne Aktionen.
    await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
    await oeffne(page, einsatzId);
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
      };
    });
    await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Fernmeldewesen' });
    await page.emulateMedia({ media: 'print' });
    await expect(
      tabelle(page).getByRole('columnheader', { name: 'Telefon', exact: true }),
    ).toHaveCount(1);
    expect(await ueberstaende(page, '.funkplan-print-root'), `Druck A4 (${rolle})`).toEqual([]);
    await page.emulateMedia({ media: null });
  });
}

test('Übernahme: genau ein POST, kein PATCH, danach der Bericht', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Übernahme ${Date.now()}`);
  await seede(page, einsatzId);
  await page.setViewportSize(FUEKW);
  await oeffne(page, einsatzId);

  const anfragen: string[] = [];
  page.on('request', (r) => {
    if (/\/situation-reports(\/\d+)?$/.test(new URL(r.url()).pathname) && r.method() !== 'GET') {
      anfragen.push(`${r.method()} ${new URL(r.url()).pathname}`);
    }
  });
  await page.getByRole('button', { name: 'In Lagebericht übernehmen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/lageberichte/\\d+$`));
  expect(anfragen).toEqual([`POST /api/incidents/${einsatzId}/situation-reports`]);
  await expect(page.getByText(ABSCHNITT).first()).toBeVisible();
  await expect(page.getByText(TELEFON)).toHaveCount(0);
});

test('Übernahme in den Befehl (LFH-1027): genau ein POST, danach der LADEF-Befehl', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Befehl ${Date.now()}`);
  await seede(page, einsatzId);
  await page.setViewportSize(FUEKW);
  await oeffne(page, einsatzId);

  const anfragen: string[] = [];
  page.on('request', (r) => {
    if (/\/orders(\/\d+)?$/.test(new URL(r.url()).pathname) && r.method() !== 'GET') {
      anfragen.push(`${r.method()} ${new URL(r.url()).pathname}`);
    }
  });
  await page.getByRole('button', { name: 'In Befehl übernehmen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/auftraege/befehle/\\d+$`));
  expect(anfragen).toEqual([`POST /api/incidents/${einsatzId}/orders`]);
  await expect(page.getByText('Führung und Kommunikation').first()).toBeVisible();
  await expect(page.getByText(ABSCHNITT).first()).toBeVisible();
  await expect(page.getByText(TELEFON)).toHaveCount(0);
});

// ── Eigene Führungsstelle (LFH-849) ─────────────────────────────────────────────────────────────
//
// Erfasst wird sie auf den Einsatzdaten (Zeilenbearbeitung), der Funkplan zeigt sie als erste
// Zeile ihres Blocks: ohne Sprechgruppe im Block „ohne Sprechgruppe“ (LLH-2602). Der Druckpfad
// (A4, `beforeprint`) trägt ihr Telefon (LLH-1134), die Übernahme nie.

const FS_RUF = 'Florian Musterstadt 10/1';
const FS_TELEFON = '+49 171 7654321';

test('Führungsstelle: auf Einsatzdaten erfasst, erste Zeile im Plan, im Druck mit Telefon, im Bericht ohne', async ({
  page,
}) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Führungsstelle ${Date.now()}`);
  await seede(page, einsatzId);

  await page.setViewportSize(FUEKW);
  await page.goto(`/einsaetze/${einsatzId}/einsatzdaten`);
  const paneel = page.getByRole('region', { name: 'Eigene Führungsstelle' });
  await paneel.getByRole('button', { name: 'Rufname eintragen', exact: true }).click();
  const ruf = paneel.getByRole('combobox', { name: 'Rufname', exact: true });
  await ruf.fill(FS_RUF);
  await ruf.press('Enter');
  await expect(paneel.getByRole('button', { name: 'Rufname bearbeiten' })).toContainText(FS_RUF);
  // Telefon als typisierte Verbindung (LLH-1134): Liste öffnen, eine Zeile (Mobil) anlegen.
  const verbindungen = 'Telefon und weitere Verbindungen';
  await paneel.getByRole('button', { name: `${verbindungen} eintragen`, exact: true }).click();
  await paneel.getByRole('button', { name: 'Verbindung hinzufügen' }).click();
  const nummer = paneel.getByRole('textbox', { name: 'Nummer oder Adresse 1', exact: true });
  await nummer.fill(FS_TELEFON);
  await nummer.press('Enter');
  // Die Nummer ist ein eigener Link, „Bearbeiten“ steht daneben (LLH-1426: kein Link im Knopf).
  await expect(paneel.getByRole('link', { name: FS_TELEFON })).toHaveAttribute('href', /^tel:/);
  await expect(paneel.getByRole('button', { name: `${verbindungen} bearbeiten` })).toBeVisible();

  await oeffne(page, einsatzId);
  // Ohne Sprechgruppe steht sie im Block „ohne Sprechgruppe“, dort als erste Zeile (LLH-2602).
  await expect.poll(() => stellenFolge(page, 'ohne')).toEqual(expect.arrayContaining(['fs']));
  expect((await stellenFolge(page, 'ohne'))[0], 'Führungsstelle zuerst').toBe('fs');
  const fs = stelleIn(page, 'ohne', 'fs');
  await expect(fs).toContainText(FS_RUF);
  await expect(
    page.locator('[data-lfh="funkplan-wurzel"]').getByText('Eigene Gegenstelle (Führungsstelle)'),
  ).toHaveCount(0);

  // Druckpfad bei A4-Breite: das Telefon der Führungsstelle steht da.
  await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
  await expect(fs).not.toContainText(FS_TELEFON);
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Fernmeldewesen' });
  await page.emulateMedia({ media: 'print' });
  await expect(fs).toContainText(FS_TELEFON);
  await page.emulateMedia({ media: null });

  // Übernahme: die Führungsstelle steht im Bericht, ihr Telefon nie.
  await page.reload();
  await page.setViewportSize(FUEKW);
  await expect(fs).toContainText(FS_RUF);
  await expect(tabelle(page).locator('[data-luecke$=":lokal-ohne-zuordnung"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'In Lagebericht übernehmen' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/lageberichte/\\d+$`));
  await expect(page.getByText(FS_RUF).first()).toBeVisible();
  await expect(page.getByText(FS_TELEFON)).toHaveCount(0);
});

// ── Darstellung „Skizze“ ────────────────────────────────────────────────────────────────────────
//
// Die Fernmeldeskizze (LFH-893) hat ihre eigene Spec: `fernmeldeskizze.spec.ts` (Fläche, Ziehen,
// Tastatur, Rechte, Lage) und `fernmeldeskizze-druck.spec.ts` (Druck). Die Tests der alten
// Baum-Skizze (LFH-625: Klappen, Kante, Schleuse) sind dort ersetzt.

// ── Tabelle je Sprechgruppe (LLH-2602; bis dahin Reiter „Sprechgruppen“, LFH-848 D8) ───────────
//
// - AM FÜKW mit offenem Panel: kein Reiter „Sprechgruppen“ mehr, die Blöcke in der Folge TMO vor
//   DMO, im Kopf Zweck und Bedingung (LFH-1030), wer leitet zuerst; der Teilnehmer-Verweis führt
//   (geklickt) zur Einheit.
// - BREITE: lange Bezeichnung, Zweck, Netz und Sicherheit brechen um, statt die Tabelle über die
//   Contentbreite zu treiben (LFH-548 D4); die Lücken stehen im ersten Bild.
//
// Die Breitenprobe ist dieselbe wie beim Umbruch in der Zelle (`ueberstaende`, Mutationsprobe dort).

test('Tabelle je Sprechgruppe am Fükw: Blöcke, Teilnehmer, kein Überhang, Lücken im ersten Bild', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Sprechgruppen ${Date.now()}`);
  const n = await seedeSprechgruppen(page, einsatzId);
  await oeffne(page, einsatzId);
  await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();

  // Der frühere Reiter „Sprechgruppen“ ist in der Tabelle aufgegangen.
  const reiter = page.getByRole('tablist');
  await expect(reiter.getByRole('tab')).toHaveText([
    'Kommunikationsplan',
    'Funkplan',
    'Fernmeldeskizze',
  ]);
  await expect(reiter.getByRole('tab', { name: 'Funkplan' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  // TMO vor DMO, die einsatzlokale ohne Teilnehmer dahinter; jede Stelle hat eine Sprechgruppe.
  expect(await blockFolge(page)).toEqual([`sg-${n.tmo}`, `sg-${n.dmo}`, `sg-${n.lokal}`]);
  const kopf = block(page, `sg-${n.tmo}`).locator('th[scope="rowgroup"]');
  await expect(kopf).toContainText(SG_HINWEIS);
  // Bedingung statt Betriebsart (LFH-1030): lange Angaben brechen um, statt zu überhängen.
  await expect(kopf).toContainText(`TMO · ${SG_NETZ} · ${SG_SICHERHEIT}`);
  await expect(kopf.locator('svg')).toHaveCount(1);
  // Wer leitet, steht zuerst: der oberste Abschnitt; die Einheiten sind Teilnehmer.
  expect(await stellenFolge(page, `sg-${n.tmo}`)).toEqual([
    `ab-${n.abschnitt}`,
    `eh-${n.einheit}`,
    `eh-${n.einheitZwei}`,
  ]);
  const abschnitt = stelleIn(page, `sg-${n.tmo}`, `ab-${n.abschnitt}`);
  await expect(abschnitt).toContainText('leitet');
  await expect(abschnitt).toContainText('auch in 2');
  const zug = stelleIn(page, `sg-${n.tmo}`, `eh-${n.einheit}`);
  await expect(zug).toContainText(EINHEIT_RUF);
  await expect(zug).toContainText('Teilnehmer');
  await expect(
    block(page, `sg-${n.lokal}`).locator(`[data-luecke="sg-${n.lokal}:lokal-ohne-zuordnung"]`),
  ).toBeVisible();

  expect(
    await ueberstaende(page, '[data-lfh="funkplan"]'),
    'Tabelle je Sprechgruppe am Fükw ohne Überhang',
  ).toEqual([]);
  await expect(page.locator('[data-lfh="plankopf-luecken"]:visible')).toBeInViewport();

  // Der Verweis eines Teilnehmers bedient (geklickt, nicht nur sichtbar).
  await zug.getByRole('link', { name: EINHEIT, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einheiten/${n.einheit}$`));
});

// ── Führungsstelle als Teilnehmer (LFH-1018) ──────────────────────────────────────────────
//
// Eine Sprechgruppe, die nur die eigene Führungsstelle nutzt, führt sie als leitende Zeile statt
// „keiner im Netz“, und der Verweis führt (geklickt) auf die Einsatzdaten. Wird die Führungsstelle
// abgelehnt, behauptet der Block keine Vollständigkeit.
//
// Mutationsprobe: ohne die Führungsstellen-Schleife in `baueSprechgruppenplan` fehlt die Zeile
// `fs`, der erste Teil wird rot; ohne ihren Strukturzustand wird der zweite rot.

const NUR_FS = 'DMO 777 Führung';

test('Tabelle je Sprechgruppe: die Führungsstelle ist Teilnehmer, ohne sie keine Vollständigkeit', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Sprechgruppen FS ${Date.now()}`);
  const n = await seedeSprechgruppen(page, einsatzId);
  const basis = `/api/incidents/${einsatzId}`;
  const sg = await page.request.post(`${basis}/talk-groups`, {
    data: { bezeichnung: NUR_FS, betriebsart: 'DMO' },
  });
  expect(sg.ok(), `Seeding Sprechgruppe: ${sg.status()}`).toBeTruthy();
  const nurFs = ((await sg.json()) as { id: number }).id;
  const fsAntwort = await page.request.patch(`${basis}/command-post`, {
    data: { rufname: FS_RUF, sprechgruppe_ids: [nurFs] },
  });
  expect(fsAntwort.ok(), `Seeding Führungsstelle: ${fsAntwort.status()}`).toBeTruthy();

  await oeffne(page, einsatzId);
  const fs = stelleIn(page, `sg-${nurFs}`, 'fs');
  await expect(fs.getByRole('link', { name: 'Führungsstelle' })).toBeVisible();
  await expect(fs).toContainText(FS_RUF);
  await expect(fs).toContainText('leitet');
  // Sie allein ist ein Teilnehmer, nicht keiner.
  await expect(
    block(page, `sg-${nurFs}`).locator(`[data-luecke="sg-${nurFs}:ein-teilnehmer"]`),
  ).toContainText('nur einer im Netz');
  // Die übrige lokale ohne Zuordnung bleibt „ohne Zuordnung“: die Führungsstelle ist geladen.
  await expect(
    block(page, `sg-${n.lokal}`).locator(`[data-luecke="sg-${n.lokal}:lokal-ohne-zuordnung"]`),
  ).toBeVisible();

  await fs.getByRole('link', { name: 'Führungsstelle' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einsatzdaten$`));

  // Führungsstelle abgelehnt: weder ihre noch die übrige lokale Sprechgruppe gilt als vollständig.
  await page.route(`**${basis}/command-post`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 403, json: { error: 'verboten' } })
      : route.continue(),
  );
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen/funkplan`);
  await expect(tabelle(page).getByRole('link', { name: EINHEIT, exact: true })).toBeVisible();
  for (const key of [`sg-${n.lokal}`, `sg-${nurFs}`]) {
    await expect(block(page, key).locator('th[scope="rowgroup"]')).toContainText(
      'unvollständig · Führungsstelle',
    );
    await expect(block(page, key).locator('[data-luecke]')).toHaveCount(0);
  }
  await expect(stelleIn(page, `sg-${nurFs}`, 'fs')).toHaveCount(0);
});

/** Die Zahl im Kopf der Pläne; sie steht erst, wenn alle Quellen geladen sind (LLH-2603). */
async function lueckenZahl(page: Page): Promise<number> {
  const zahl = page.locator('[data-lfh="plankopf-luecken"][data-anzahl]:visible');
  return Number.parseInt((await zahl.getAttribute('data-anzahl')) ?? '', 10);
}

/** Eine Lücke am Ort in der Tabelle über ihre Kennung `<stelle>:<art>`. */
const lueckeAmOrt = (page: Page, kennung: string) =>
  tabelle(page).locator(`[data-luecke="${kennung}"]`);

const OHNE_RUF = 'Betreuungsgruppe Musterstadt-Süd';

test('Lücke an einer Einheit öffnet die Eingabe am Ort, gespeichert schließt sie (LLH-2600)', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Eingabe am Ort ${Date.now()}`);
  const n = await seede(page, einsatzId);
  const ohne = await page.request.post(`/api/incidents/${einsatzId}/units`, {
    data: { name: OHNE_RUF },
  });
  expect(ohne.ok(), `Seeding Einheit: ${ohne.status()} ${await ohne.text()}`).toBeTruthy();
  const ohneId = ((await ohne.json()) as { id: number }).id;
  await oeffne(page, einsatzId);
  await expect(page.locator('[data-lfh="plankopf-luecken"][data-anzahl]:visible')).toBeVisible();
  const vorher = await lueckenZahl(page);

  await lueckeAmOrt(page, `eh-${ohneId}:ohne-funkrufname`).click();
  const eingabe = page.getByRole('form', { name: `Kommunikation ${OHNE_RUF}` });
  await expect(eingabe).toBeInViewport();
  const funkrufname = eingabe.getByLabel('Funkrufname');
  await expect(funkrufname).toBeFocused();
  await funkrufname.fill('Rotkreuz Musterstadt 1/77-1');
  await eingabe.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(eingabe).toBeHidden();
  await expect(lueckeAmOrt(page, `eh-${ohneId}:ohne-funkrufname`)).toHaveCount(0);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 1);
  await expect(tabelle(page).getByText('Rotkreuz Musterstadt 1/77-1')).toBeVisible();

  // Am Handschirm öffnet dieselbe Lücke das Blatt von unten, der Fokus steht in ihrem Feld.
  await page.setViewportSize(HANDSCHIRM);
  await oeffne(page, einsatzId);
  await lueckeAmOrt(page, `eh-${n.einheit}:ohne-sprechgruppe`).click();
  const blatt = page.getByRole('form', { name: `Kommunikation ${EINHEIT}` });
  await expect(blatt).toBeInViewport();
  await expect(blatt.getByLabel('Sprechgruppe')).toBeFocused();
});

test('Sprechgruppen-Lücken ordnen an ihrer Lücke zu: Lücke und Zahl im Kopf folgen (LLH-2432)', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Zuordnen ${Date.now()}`);
  const n = await seede(page, einsatzId);
  await oeffne(page, einsatzId);

  const einTeilnehmer = lueckeAmOrt(page, `sg-${n.dmo}:ein-teilnehmer`);
  const ohneZuordnung = lueckeAmOrt(page, `sg-${n.lokal}:lokal-ohne-zuordnung`);
  await expect(einTeilnehmer).toBeVisible();
  await expect(page.locator('[data-lfh="plankopf-luecken"][data-anzahl]:visible')).toBeVisible();
  const vorher = await lueckenZahl(page);

  /** Wählt Stellen im offenen Dialog und ordnet zu; der Dialog schließt von selbst. */
  const ordneZu = async (zeichen: string, stellen: string[]) => {
    const dialog = await dialogSteht(page, `${zeichen} zuordnen`);
    const feld = dialog.getByRole('combobox', { name: 'Stellen' });
    await feld.click();
    for (const stelle of stellen) {
      await waehleStehend(page, stelle);
      await zeigtWahl(feld, stelle);
    }
    // Die Liste der Mehrfachauswahl bleibt offen und läge über dem Fuß: erst schließen.
    await dialog.getByText('Teilnehmer', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Zuordnen', exact: true }).click();
    await expect(dialog).toBeHidden();
  };

  // Eine einsatzlokale Sprechgruppe braucht zwei Teilnehmer, sonst wanderte ihre Lücke nur zu
  // „nur ein Teilnehmer“ und die Zahl bliebe gleich: der Dialog nimmt beide in einem Zug.
  await ohneZuordnung.click();
  await ordneZu(LOKAL, [ABSCHNITT, EINHEIT]);
  await expect(ohneZuordnung).toHaveCount(0);
  await expect(lueckeAmOrt(page, `sg-${n.lokal}:ein-teilnehmer`)).toHaveCount(0);
  // Die Einheit trug bisher keine Sprechgruppe: ihre eigene Lücke schließt mit.
  await expect(lueckeAmOrt(page, `eh-${n.einheit}:ohne-sprechgruppe`)).toHaveCount(0);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 2);

  // „DMO 505“ trägt nur der Abschnitt; er steht als Teilnehmer da, mit dem Weg zum Lösen.
  await einTeilnehmer.click();
  const dialog = await dialogSteht(page, 'DMO 505 zuordnen');
  await expect(dialog.getByRole('link', { name: ABSCHNITT })).toHaveAttribute(
    'href',
    /\/einsatzabschnitte\?abschnitt=\d+&feld=sprechgruppen$/,
  );
  await ordneZu('DMO 505', [EINHEIT]);
  await expect(einTeilnehmer).toHaveCount(0);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 3);
});

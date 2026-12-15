import { expect, test, type Page } from '@playwright/test';
import {
  ABSCHNITT,
  A4_DRUCKBREITE,
  EINHEIT,
  EINHEIT_RUF,
  EINHEIT_ZWEI,
  FAHRZEUG,
  FUEKW,
  KURZ,
  LOKAL,
  SG_HINWEIS,
  SG_NETZ,
  SG_SICHERHEIT,
  SG_LANG,
  SUBPIXEL,
  TELEFON,
  anmelden,
  einsatzAnlegen,
  oeffne,
  seede,
  seedeSprechgruppen,
  sgZeile,
  sprechgruppenSicht,
  tabelle,
} from './funkplan-kern';
import { baumLage, pruefeHaengendenEinzug } from './baum-einzug-kern';
import { wechsleZuRolle } from './rollen-kern';
import { doppelteSchluesselVerbieten } from './react-schluessel-kern';
import { waehleDruckweg } from './druckweg-kern';
import { waehleStehend, zeigtWahl } from './auswahl-kern';
import { dialogSteht } from './dialog-kern';
import { einsatzPerApi } from './einsatz-kern';

/**
 * Funkplan S6 (LFH-548): die Nachweise, die NUR im Browser gehen. jsdom rechnet kein Layout,
 * wertet `@media print` nicht aus und kennt keine Contentbreite.
 *
 * - MESSUNG (Aufgabe 1.1, Akzeptanzkriterium „Breite vor dem Bau“): Contentbreite am Fükw mit
 *   offenem Panel und die Laufweiten langer Werte. Die Werte stehen in design.md D4 (Nachtrag);
 *   hier bleiben sie als Annotation stehen, und die Tabelle hat am Fükw keinen Überhang.
 * - LÜCKEN IM ERSTEN BILD bei 1366 × 768 mit offenem Modulpanel (`toBeInViewport`).
 * - 390 px: Tabelle, nicht Karten; die Kennung bleibt fixiert.
 * - ÜBERNAHME: genau EIN POST auf `…/situation-reports`, kein PATCH, danach der Bericht offen.
 * - ZEILENLINK: das Ziel jeder Kennung belegt `FunkplanPage.test.tsx` („führt jede Zeile per Link
 *   zu ihrem Pflegeort“); der e2e-Fall dazu entfiel (LLH-1665, Spec `e2e-zuschnitt`).
 * - HÄNGENDER EINZUG (LFH-977): bei 390, 820, 1180 und 1440 px und im Druck bei A4-Breite steht
 *   der Text jeder Zeile rechts von dem ihrer Elternzeile, auch wenn er umbricht; als Admin und
 *   als Beobachter (LFH-435).
 *
 * Der Druckpfad (A4-Breite, `beforeprint`) steht in `funkplan-druck.spec.ts` und läuft dort auch
 * in Firefox und WebKit (`DRUCK_SPECS`, LFH-915). Hier bleibt nur der Druckschritt der
 * Führungsstelle: er hängt an der Erfassung auf den Einsatzdaten und an der Übernahme.
 *
 * - ZEILENSCHLEUSE IM BAUM (LFH-1020): Fokus oder Zeiger in der Tabelle, eine Einheit kommt live
 *   dazu: keine Zeile rückt, der Sammelbanner nennt sie.
 *
 * Mutationsprobe (LFH-977): mit dem `Datensicht` von vor LFH-977 wird der Einzug rot.
 *
 * - LÜCKEN MIT AUSWEG (LLH-2432, LLH-2600): ein Treffer an einer Einheit öffnet die Eingabe am
 *   Ort (im Bild, Fokus im Feld der Lücke; am Handschirm als Blatt), gespeichert verschwindet er;
 *   die Sprechgruppen-Lücken ordnen am Treffer zu, und Zeile und Zahl im Kopf folgen ohne
 *   Neuladen. Lage im Bild und Fokus: das zeigt nur der Browser. Den Verweis ohne Schreibrecht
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
      const zelle = document.querySelector('tr.ant-table-row td:nth-child(2)') as HTMLElement;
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
    {
      werte: {
        kurz: KURZ,
        einheitRuf: EINHEIT_RUF,
        fahrzeug: FAHRZEUG,
        sprechgruppe: 'TMO 412_F_DRK',
      },
    },
  );
  for (const [k, v] of Object.entries(messwerte)) {
    test.info().annotations.push({ type: 'messwert', description: `${k}=${v}` });
  }

  // Die Spaltenbreiten (Σ 1020 px) passen in die Contentbreite: kein waagerechter Bildlauf,
  // auch mit dem Telefon (1366 ≥ xl; LLH-1134 statt Kommunikationsmittel und Erreichbarkeit).
  await expect(
    tabelle(page).getByRole('columnheader', { name: 'Telefon', exact: true }),
  ).toBeVisible();
  const ueberhang = await page
    .locator('.ant-table-body')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(ueberhang, `Tabelle am Fükw ohne Überhang (gemessen ${ueberhang}px)`).toBeLessThanOrEqual(
    SUBPIXEL,
  );

  // ── Lücken im ersten Bild, mit ihren Zahlen.
  const luecken = page.getByRole('region', { name: 'Lücken' });
  await expect(luecken).toBeInViewport();
  const zeile = (titel: string) =>
    luecken.locator('[data-lfh="funkplan-luecke"]').filter({ hasText: titel });
  await expect(zeile('Einheiten ohne Sprechgruppe')).toContainText('1');
  await expect(
    zeile('Einheiten ohne Sprechgruppe').getByRole('button', { name: EINHEIT }),
  ).toBeVisible();
  await expect(zeile('Abschnitte ohne Sprechgruppe')).toContainText('0');
  await expect(zeile('Einsatzlokale Sprechgruppen ohne Zuordnung')).toContainText(LOKAL);
  await expect(luecken.getByText('nicht erfasst')).toBeInViewport();
});

test('390 px: Tabelle statt Karten, die Kennung bleibt fixiert', async ({ page }) => {
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Funkplan schmal ${Date.now()}`);
  await seede(page, einsatzId);
  await page.setViewportSize(HANDSCHIRM);
  await oeffne(page, einsatzId);
  await expect(tabelle(page).locator('.ant-table')).toHaveCount(1);
  await expect(page.locator('[data-lfh="datensicht-karte"]')).toHaveCount(0);
  const fixiert = tabelle(page).locator('th.ant-table-cell-fix-start');
  await expect(fixiert).toHaveCount(1);
  await expect(fixiert).toHaveText('Stelle');
  await expect(fixiert).toHaveCSS('position', 'sticky');
});

// ── Hängender Einzug (LFH-977) ──────────────────────────────────────────────────────────────

/** Die vier Viewports der Prüfung: Handy, Tablet hoch, Tablet quer, Desktop. */
const EINZUG_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
];

/** Vorbedingung: der lange Fahrzeug-Funkrufname bricht auf Ebene ≥ 2 wirklich um. */
function pruefeUmbruch(zeilen: Awaited<ReturnType<typeof baumLage>>, wo: string) {
  const fahrzeug = zeilen.find((z) => z.text.startsWith(FAHRZEUG));
  expect(fahrzeug, `${wo}: Fahrzeugzeile fehlt`).toBeDefined();
  expect(fahrzeug!.ebene, `${wo}: Fahrzeug unter Abschnitt und Einheit`).toBeGreaterThanOrEqual(2);
  expect(fahrzeug!.zeilen, `${wo}: der Funkrufname bricht um`).toBeGreaterThan(1);
}

for (const rolle of ['admin', 'beobachter'] as const) {
  test(`Einzug bleibt beim Umbruch erhalten, 390 bis 1440 px und im Druck (${rolle})`, async ({
    page,
  }) => {
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Einzug ${Date.now()}`);
    await seede(page, einsatzId);
    if (rolle === 'beobachter') {
      await wechsleZuRolle(page, 'beobachter', einsatzId);
      await page.setViewportSize(FUEKW);
      await oeffne(page, einsatzId);
      // Rollenzweig als Vorbedingung: ohne Schreibrecht fehlt die Übernahme.
      await expect(page.getByRole('button', { name: 'In Lagebericht übernehmen' })).toHaveCount(0);
    }

    for (const viewport of EINZUG_VIEWPORTS) {
      await page.setViewportSize(viewport);
      await oeffne(page, einsatzId);
      const wo = `${viewport.width} px (${rolle})`;
      const zeilen = await baumLage(page, '[aria-label="Funkplan"]');
      pruefeUmbruch(zeilen, wo);
      pruefeHaengendenEinzug(zeilen, wo);
    }

    // Druckpfad bei A4-Breite, alle Knoten offen (wie im Druck-Test oben).
    await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
    await oeffne(page, einsatzId);
    await page.evaluate(() => {
      window.print = () => {
        window.dispatchEvent(new Event('beforeprint'));
      };
    });
    await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Fernmeldewesen' });
    await page.emulateMedia({ media: 'print' });
    await expect(tabelle(page).getByText(TELEFON)).toHaveCount(1);
    const druck = await baumLage(page, '.funkplan-print-root');
    pruefeUmbruch(druck, `Druck A4 (${rolle})`);
    pruefeHaengendenEinzug(druck, `Druck A4 (${rolle})`);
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
// Zeile. Der Druckpfad (A4, `beforeprint`) trägt ihr Telefon (LLH-1134), die Übernahme nie.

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
  const ersteZeile = tabelle(page).locator('tr[data-row-key]').first();
  await expect(ersteZeile).toHaveAttribute('data-row-key', 'fs');
  await expect(ersteZeile).toContainText(FS_RUF);
  await expect(
    page.getByRole('region', { name: 'Lücken' }).getByText('Eigene Gegenstelle (Führungsstelle)'),
  ).toHaveCount(0);

  // Druckpfad bei A4-Breite: das Telefon der Führungsstelle steht da.
  await page.setViewportSize({ width: A4_DRUCKBREITE, height: 900 });
  await expect(ersteZeile).not.toContainText(FS_TELEFON);
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
    };
  });
  await waehleDruckweg(page, { weitere: 'Weitere Aktionen zum Fernmeldewesen' });
  await page.emulateMedia({ media: 'print' });
  await expect(tabelle(page).locator('tr[data-row-key="fs"]')).toContainText(FS_TELEFON);
  await page.emulateMedia({ media: null });

  // Übernahme: die Führungsstelle steht im Bericht, ihr Telefon nie.
  await page.reload();
  await page.setViewportSize(FUEKW);
  await expect(tabelle(page).getByText(FAHRZEUG)).toBeVisible();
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

// ── Darstellung „Sprechgruppen“: die Kanalbelegung (LFH-848 D8) ───────────────────────────────────
//
// - UMSCHALTEN am Fükw mit offenem Panel: dritte Stellung des Umschalters, eine Zeile je
//   Sprechgruppe mit ihren Teilnehmern; der Teilnehmer-Verweis führt (geklickt) zur Einheit.
// - BREITE: Σ Spaltenbreiten 930 px gegen die gemessene Contentbreite (LFH-548 D4) — kein
//   waagerechter Bildlauf, die Lücken stehen im ersten Bild.
//
// Mutationsprobe: `mindestBreite` der Teilnehmer auf 600 → am Fükw Überhang, die Breitenprobe wird
// rot.

test('Sprechgruppen am Fükw: Umschalten, Teilnehmer, kein Überhang, Lücken im ersten Bild', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Sprechgruppen ${Date.now()}`);
  const { einheit } = await seedeSprechgruppen(page, einsatzId);
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen`);
  await expect(tabelle(page).getByRole('link', { name: EINHEIT })).toBeVisible();
  await expect(page.locator('[data-lfh="modul-panel"]'), 'Panel offen am Fükw').toBeVisible();

  // Reiter des Fernmeldewesens statt des Umschalters „Darstellung“ (LLH-1180).
  const reiter = page.getByRole('tablist');
  await reiter.getByRole('tab', { name: 'Sprechgruppen' }).click();
  await expect(reiter.getByRole('tab', { name: 'Sprechgruppen' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(tabelle(page)).toHaveCount(0);

  // Datenanker: die Zeile der langen TMO-Gruppe mit beiden Einheiten und dem Abschnitt.
  const tmo = sgZeile(page, SG_LANG);
  await expect(tmo.getByRole('link', { name: EINHEIT_ZWEI })).toBeVisible();
  await expect(tmo.getByRole('link', { name: ABSCHNITT })).toBeVisible();
  await expect(tmo).toContainText(SG_HINWEIS);
  // Bedingung statt Betriebsart (LFH-1030): lange Angaben brechen um, statt zu überhängen.
  await expect(tmo).toContainText(`TMO · ${SG_NETZ} · ${SG_SICHERHEIT}`);
  await expect(tmo).toContainText(EINHEIT_RUF);
  // `POST …/incidents/{id}/talk-groups` legt einsatzlokal an; der Katalog ist Org-Stammdaten.
  await expect(tmo).toContainText('einsatzlokal');
  // TMO vor DMO, die lokale ohne Zuordnung mit „keine“.
  await expect(sprechgruppenSicht(page).locator('tr.ant-table-row').first()).toContainText(SG_LANG);
  await expect(sgZeile(page, LOKAL)).toContainText('einsatzlokal');
  await expect(sgZeile(page, LOKAL)).toContainText('keine');

  const ueberhang = await sprechgruppenSicht(page)
    .locator('.ant-table-body')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(ueberhang, `Sprechgruppen am Fükw ohne Überhang (${ueberhang}px)`).toBeLessThanOrEqual(
    SUBPIXEL,
  );
  await expect(page.getByRole('region', { name: 'Lücken' })).toBeInViewport();

  // Der Verweis eines Teilnehmers bedient (geklickt, nicht nur sichtbar).
  await tmo.getByRole('link', { name: EINHEIT, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einheiten/${einheit}$`));
});

// ── Zeilenschleuse im Baum (LFH-1020, Spec `datensicht-zufluss`) ────────────────────────────────
//
// Gemessen wird die Zeile UNTER der Einfügestelle, relativ zur Tabelle: das Fahrzeug ohne Einheit
// steht im Sammelknoten am Ende, eine neue Einheit im Abschnitt schöbe es ohne Schleuse sofort nach
// unten. Relativ, weil das Lücken-Paneel ÜBER der Tabelle mit seinem Inhalt wächst (eine neue Lücke
// ist eine Zeile mehr); das ist nicht die Datensicht. Die neue Einheit bekommt deshalb einen
// Funkrufnamen und ein Telefon (LLH-1134: je eine eigene Lücke).
// Mutationsproben: das Gerippe der Schleuse nicht mehr halten (`gerippe: null` in `standJetzt`)
// → beide Fälle rot (die Zeile rückt, kein Banner); die Zeigerhandler am `<section>` entfernt →
// der Zeigerfall rot.

const SAMMEL_FAHRZEUG = 'Florian ELW 1';
const NEUE_EINHEIT = 'Wasserrettungszug Musterstadt-Nord';

for (const art of ['Fokus', 'Zeiger'] as const) {
  test(`Schleuse, ${art}: eine live angelegte Einheit schiebt keine Zeile`, async ({ page }) => {
    await page.setViewportSize(FUEKW);
    await anmelden(page);
    const einsatzId = await einsatzAnlegen(page, `E2E Funkplan Schleuse ${art} ${Date.now()}`);
    const { abschnitt } = await seede(page, einsatzId);
    await oeffne(page, einsatzId);

    const zeile = tabelle(page).locator('tr.ant-table-row', { hasText: SAMMEL_FAHRZEUG });
    const lage = async () => {
      const [z, t] = await Promise.all([zeile.boundingBox(), tabelle(page).boundingBox()]);
      expect(z && t, 'Zeile und Tabelle sichtbar').toBeTruthy();
      return z!.y - t!.y;
    };
    if (art === 'Fokus') await tabelle(page).getByRole('link', { name: EINHEIT }).focus();
    else await zeile.hover();
    const vorher = await lage();

    const antwort = await page.request.post(`/api/incidents/${einsatzId}/units`, {
      data: {
        name: NEUE_EINHEIT,
        funkrufname: 'Florian Musterstadt 3/10',
        abschnitt_id: abschnitt,
        verbindungen: [{ mittel: 'mobil', wert: '+49 171 7777777' }],
      },
    });
    expect(antwort.ok(), `Einheit: ${await antwort.text()}`).toBeTruthy();

    const banner = tabelle(page).getByRole('button', { name: '1 neuer Eintrag — anzeigen' });
    await expect(banner).toBeVisible();
    await expect(tabelle(page).getByText(NEUE_EINHEIT)).toHaveCount(0);
    expect(await lage(), 'keine Zeile rückt').toBe(vorher);

    await banner.click();
    await expect(tabelle(page).getByText(NEUE_EINHEIT)).toBeVisible();
    await expect(banner).toHaveCount(0);
    expect(await lage()).toBeGreaterThan(vorher);
  });
}

// ── Führungsstelle als Teilnehmer (LFH-1018) ──────────────────────────────────────────────
//
// Eine Sprechgruppe, die nur die eigene Führungsstelle nutzt, nennt sie als Teilnehmer statt
// „keine“, und der Verweis führt (geklickt) auf die Einsatzdaten. Wird die Führungsstelle
// abgelehnt, behauptet die Zelle keine Vollständigkeit.
//
// Mutationsprobe: ohne die Führungsstellen-Schleife in `baueSprechgruppenplan` steht „keine“, der
// erste Teil wird rot; ohne ihren Strukturzustand wird der zweite rot.

const NUR_FS = 'DMO 777 Führung';

test('Sprechgruppen: die Führungsstelle ist Teilnehmer, ohne sie keine Vollständigkeit', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page);
  const einsatzId = await einsatzAnlegen(page, `E2E Sprechgruppen FS ${Date.now()}`);
  await seedeSprechgruppen(page, einsatzId);
  const basis = `/api/incidents/${einsatzId}`;
  const sg = await page.request.post(`${basis}/talk-groups`, {
    data: { bezeichnung: NUR_FS, betriebsart: 'DMO' },
  });
  expect(sg.ok(), `Seeding Sprechgruppe: ${sg.status()}`).toBeTruthy();
  const fs = await page.request.patch(`${basis}/command-post`, {
    data: {
      rufname: 'Florian Musterstadt 10/1',
      sprechgruppe_ids: [((await sg.json()) as { id: number }).id],
    },
  });
  expect(fs.ok(), `Seeding Führungsstelle: ${fs.status()}`).toBeTruthy();

  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen?ansicht=sprechgruppen`);
  const zeile = sgZeile(page, NUR_FS);
  await expect(zeile.getByRole('link', { name: 'Führungsstelle' })).toBeVisible();
  await expect(zeile).toContainText('Florian Musterstadt 10/1');
  await expect(zeile).not.toContainText('keine');
  // Die übrige lokale ohne Zuordnung bleibt „keine“: die Führungsstelle ist geladen.
  await expect(sgZeile(page, LOKAL)).toContainText('keine');

  await zeile.getByRole('link', { name: 'Führungsstelle' }).click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/einsatzdaten$`));

  // Führungsstelle abgelehnt: weder ihre noch die übrige lokale Sprechgruppe heißt „keine“.
  await page.route(`**${basis}/command-post`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 403, json: { error: 'verboten' } })
      : route.continue(),
  );
  await page.goto(`/einsaetze/${einsatzId}/fernmeldewesen?ansicht=sprechgruppen`);
  await expect(sgZeile(page, LOKAL)).toContainText('Führungsstelle nicht freigegeben');
  await expect(sgZeile(page, LOKAL)).not.toContainText('keine');
  await expect(sgZeile(page, NUR_FS)).toContainText('Führungsstelle nicht freigegeben');
});

const lueckenZeile = (page: Page, titel: string) =>
  page
    .getByRole('region', { name: 'Lücken' })
    .locator('[data-lfh="funkplan-luecke"]')
    .filter({ hasText: titel });

/** Die Zahl im Kopf des Paneels („6 Lücken“); sie steht erst, wenn alle Quellen geladen sind. */
async function lueckenZahl(page: Page): Promise<number> {
  const text = await page
    .getByRole('region', { name: 'Lücken' })
    .getByText(/^\d+ Lücken?$/)
    .textContent();
  return Number.parseInt(text ?? '', 10);
}

const OHNE_RUF = 'Betreuungsgruppe Musterstadt-Süd';

test('Lücke an einer Einheit öffnet die Eingabe am Ort, gespeichert schließt sie (LLH-2600)', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Eingabe am Ort ${Date.now()}`);
  await seede(page, einsatzId);
  const ohne = await page.request.post(`/api/incidents/${einsatzId}/units`, {
    data: { name: OHNE_RUF },
  });
  expect(ohne.ok(), `Seeding Einheit: ${ohne.status()} ${await ohne.text()}`).toBeTruthy();
  await oeffne(page, einsatzId);
  const vorher = await lueckenZahl(page);

  await lueckenZeile(page, 'Einheiten ohne Funkrufname')
    .getByRole('button', { name: OHNE_RUF })
    .click();
  const eingabe = page.getByRole('form', { name: `Kommunikation ${OHNE_RUF}` });
  await expect(eingabe).toBeInViewport();
  const funkrufname = eingabe.getByLabel('Funkrufname');
  await expect(funkrufname).toBeFocused();
  await funkrufname.fill('Rotkreuz Musterstadt 1/77-1');
  await eingabe.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(eingabe).toBeHidden();
  await expect(lueckenZeile(page, 'Einheiten ohne Funkrufname')).not.toContainText(OHNE_RUF);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 1);
  await expect(tabelle(page).getByText('Rotkreuz Musterstadt 1/77-1')).toBeVisible();

  // Am Handschirm öffnet derselbe Treffer das Blatt von unten, der Fokus steht in der Lücke.
  await page.setViewportSize(HANDSCHIRM);
  await oeffne(page, einsatzId);
  await lueckenZeile(page, 'Einheiten ohne Sprechgruppe')
    .getByRole('button', { name: EINHEIT, exact: true })
    .click();
  const blatt = page.getByRole('form', { name: `Kommunikation ${EINHEIT}` });
  await expect(blatt).toBeInViewport();
  await expect(blatt.getByLabel('Sprechgruppe')).toBeFocused();
});

test('Sprechgruppen-Lücken ordnen am Treffer zu: Zeile und Zahl im Kopf folgen (LLH-2432)', async ({
  page,
}) => {
  await page.setViewportSize(FUEKW);
  await anmelden(page, { startseite: false });
  const einsatzId = await einsatzPerApi(page, `E2E Zuordnen ${Date.now()}`);
  await seede(page, einsatzId);
  await oeffne(page, einsatzId);

  const einTeilnehmer = lueckenZeile(page, 'Sprechgruppen mit nur einem Teilnehmer');
  const ohneZuordnung = lueckenZeile(page, 'Einsatzlokale Sprechgruppen ohne Zuordnung');
  await expect(einTeilnehmer.getByRole('button', { name: 'DMO 505 zuordnen' })).toBeVisible();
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

  // Eine einsatzlokale Sprechgruppe braucht zwei Teilnehmer, sonst wanderte sie nur in die Zeile
  // „nur ein Teilnehmer“ und die Zahl bliebe gleich: der Dialog nimmt beide in einem Zug.
  await ohneZuordnung.getByRole('button', { name: `${LOKAL} zuordnen` }).click();
  await ordneZu(LOKAL, [ABSCHNITT, EINHEIT]);
  await expect(ohneZuordnung.getByRole('button', { name: `${LOKAL} zuordnen` })).toHaveCount(0);
  await expect(einTeilnehmer).not.toContainText(LOKAL);
  // Die Einheit trug bisher keine Sprechgruppe: ihre eigene Lücke schließt mit.
  await expect(lueckenZeile(page, 'Einheiten ohne Sprechgruppe')).not.toContainText(EINHEIT);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 2);

  // „DMO 505“ trägt nur der Abschnitt; er steht als Teilnehmer da, mit dem Weg zum Lösen.
  await einTeilnehmer.getByRole('button', { name: 'DMO 505 zuordnen' }).click();
  const dialog = await dialogSteht(page, 'DMO 505 zuordnen');
  await expect(dialog.getByRole('link', { name: ABSCHNITT })).toHaveAttribute(
    'href',
    /\/einsatzabschnitte\?abschnitt=\d+&feld=sprechgruppen$/,
  );
  await ordneZu('DMO 505', [EINHEIT]);
  await expect(einTeilnehmer.getByRole('button', { name: 'DMO 505 zuordnen' })).toHaveCount(0);
  await expect.poll(() => lueckenZahl(page)).toBe(vorher - 3);
});

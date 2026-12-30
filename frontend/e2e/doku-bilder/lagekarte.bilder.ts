import type { Locator, Page } from '@playwright/test';
import { stehendeAuswahl, waehleStehend } from '../auswahl-kern';
import {
  DROHNEN_MISSION,
  drohnenFotoOrt,
  drohnenLageSimulieren,
  drohnenquelleAnlegen,
} from '../drohne-kern';
import {
  objektListe,
  objektZeile,
  oeffneEbenenGruppe,
  oeffneObjektGruppe,
  oeffneBaukasten,
  oeffneSchnellwahl,
  waehleWerkzeug,
  zeigeLeistenAnsicht,
} from '../leisten-kern';
import {
  anmelden,
  demoEinsatz,
  einsatzortDerLage,
  expect,
  fotografiere,
  fuelle,
  test,
} from './kern';
import { GRUNDKARTE, oeffneKarte } from './lagekarte-kern';

/**
 * Bilder des Kapitels „Lagekarte, Zeichnen und Messen“ (`docs/anwender/kapitel/lagekarte.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep lagekarte`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   lagekarte.png          frontend/src/pages/LagekartePage.tsx,
 *                          frontend/src/pages/lagekarte/Sidebar.tsx (Ansichten),
 *                          frontend/src/pages/lagekarte/Ebenenbaum.tsx,
 *                          frontend/src/pages/lagekarte/KartenUeberlagerung.tsx,
 *                          frontend/src/pages/lagekarte/markerLayer.ts (Raumzeichen, LLH-1107)
 *   objektliste.png        frontend/src/pages/lagekarte/MarkerSuche.tsx (Ansicht „Objekte“),
 *                          frontend/src/pages/lagekarte/objektsuche.ts
 *   taktisches-zeichen.png frontend/src/pages/lagekarte/Schnellwahl.tsx,
 *                          frontend/src/zeichen/wortkatalog.ts,
 *                          frontend/src/pages/lagekarte/KartenUeberlagerung.tsx (Knopf „Zeichen“)
 *   zeichen-auswahl.png    frontend/src/pages/lagekarte/FreiesZeichenInspector.tsx,
 *                          frontend/src/pages/lagekarte/KartenDetailCard.tsx,
 *                          frontend/src/pages/lagekarte/angeheftet.ts
 *   eigenes-zeichen.png    frontend/src/pages/lagekarte/EigenesZeichenDialog.tsx,
 *                          frontend/src/pages/lagekarte/baukasten.ts
 *   zone-zeichnen.png      frontend/src/pages/lagekarte/ZeichnenSteuerung.tsx
 *   kreis-zeichnen.png     frontend/src/pages/lagekarte/KreisSteuerung.tsx,
 *                          frontend/src/pages/lagekarte/kreisVorschau.ts (Vorschau, Radius-Griff)
 *   messen.png             frontend/src/pages/lagekarte/MessSteuerung.tsx
 *   lageplan-anlage.png    frontend/src/pages/lagekarte/LageplanAnlageDialog.tsx
 *   drohne-zuschalten.png  frontend/src/pages/lagekarte/DrohnenQuelle.tsx,
 *                          frontend/src/pages/lagekarte/Ebenenbaum.tsx (Gruppe „Drohne“)
 *   drohne-livebild.png    frontend/src/pages/lagekarte/DrohnenVideoFenster.tsx,
 *                          frontend/src/pages/lagekarte/fachebenenLayer.ts (Drohnenlage),
 *                          frontend/src/pages/lagekarte/drohnenSymbol.ts
 *   drohne-foto.png        frontend/src/pages/lagekarte/FachebenenInspector.tsx (Drohnenfoto)
 *   kartenansicht.png      frontend/src/pages/lagekarte/AnsichtSwitcher.tsx,
 *                          frontend/src/pages/lagekarte/Ebenenbaum.tsx (Paneel „Kartenansicht“)
 *   lagestand.png          frontend/src/pages/lagekarte/HistorienBanner.tsx,
 *                          frontend/src/pages/lagekarte/SnapshotLeiste.tsx
 *
 * Karte und Lage aus `lagekarte-kern.ts` (Fixture-Grundlage ohne Netz, Demo-Lage verortet). Die
 * Drohnenquelle ist eine echte, angehaltene Anbindung „Suchlage (Drohne)“, zugeschaltet über die
 * Oberfläche; Lage, Livebild und Foto simuliert `e2e/drohne-kern.ts` (ohne Suchlage).
 */

const KAPITEL = 'lagekarte';

/**
 * Mitte der simulierten Drohnenlage, versetzt gegen den Einsatzort der Lage (lon, lat): rund
 * 650 m östlich, rechts neben dem Livebild-Fenster. Das Foto liegt so neben den Marken der
 * Einheiten, sonst träfe der Klick ihre Beschriftung statt des Fotos.
 */
function drohnenMitte([lon, lat]: [number, number]): [number, number] {
  return [lon + 0.0093, lat - 0.0003];
}

/** Klickt relativ zur Kartenmitte; darunter liegt die Steuerung im Kartenfuß. */
async function tippe(page: Page, canvas: Locator, dx: number, dy: number) {
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2 + dx;
  const y = box.y + box.height / 2 + dy;
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.click(x, y);
}

// Die Tests teilen sich die Datenbank des Laufs: was einer anlegt, steht in den Bildern der
// folgenden. Deshalb erst Überblick und Messen, das Anlegen am Schluss.
test.describe(KAPITEL, () => {
  test('Lagekarte des Demo-Einsatzes', async ({ page }) => {
    const canvas = await oeffneKarte(page);
    await expect(page.getByRole('group', { name: 'Kartensteuerung' })).toBeVisible();
    await fotografiere(page, KAPITEL, 'lagekarte');
    // Ablauf weiter: eine Ebene aus- und wieder einblenden, ein Objekt verorten.
    const zonen = page.getByRole('switch', { name: /^Zonen/ });
    await zonen.click();
    await expect(zonen).toHaveAttribute('aria-checked', 'false');
    await zonen.click();
    await expect(zonen).toHaveAttribute('aria-checked', 'true');
    // Die Objektliste: Marke „Nicht verortet“, Einsatzort, die Einheiten aufgeklappt.
    await oeffneObjektGruppe(page, 'einheit');
    await page.mouse.move(0, 0);
    await fotografiere(objektListe(page), KAPITEL, 'objektliste');
    // Suchen, dann „Platzieren“ in der Zeile.
    const zeile = await objektZeile(page, 'Turnhalle Musterstadt');
    await zeile.getByRole('button', { name: 'Platzieren' }).click();
    await tippe(page, canvas, 160, 120);
    await expect(page.getByText('Objekt verortet')).toBeVisible();
    // Die Kartengrundlage wechseln und zurück.
    const grundlage = page.getByRole('radiogroup', { name: 'Kartengrundlage' });
    await grundlage.getByRole('radio', { name: 'Ohne Karte' }).click();
    await expect(grundlage.getByRole('radio', { name: 'Ohne Karte' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await grundlage.getByRole('radio', { name: GRUNDKARTE.name }).click();
    await expect(grundlage.getByRole('radio', { name: GRUNDKARTE.name })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('Strecke messen', async ({ page }) => {
    const canvas = await oeffneKarte(page);
    await page.getByRole('button', { name: 'Messen' }).click();
    const wert = page.locator('[data-lfh="messwert"]');
    await expect(wert).toHaveText('—');
    await page.getByRole('radio', { name: 'Strecke' }).click();
    // Abseits der Marker: ein Tipp auf ein Punktziel setzt keinen Messpunkt (klickziel.ts).
    await tippe(page, canvas, -200, -140);
    await tippe(page, canvas, -20, -200);
    await tippe(page, canvas, 180, -220);
    await page.getByRole('button', { name: 'Abschließen' }).click();
    await expect(page.getByRole('button', { name: 'Neu messen' })).toBeVisible();
    await expect(wert).toHaveText(/^\d[\d.,]* (m|km)$/);
    await page.mouse.move(0, 0);
    await fotografiere(page.getByTestId('kartenflaeche'), KAPITEL, 'messen');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-lfh="mess-steuerung"]')).toHaveCount(0);
  });

  test('Taktisches Zeichen setzen', async ({ page }) => {
    const canvas = await oeffneKarte(page);
    // Der Knopf „Zeichen“ öffnet die Schnellwahl (LLH-2575); „rtw“ findet den Rettungswagen.
    const wahl = await oeffneSchnellwahl(page);
    await page.keyboard.type('rtw');
    await expect(wahl.getByRole('option', { name: /^RettungswagenRTW/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('[data-lfh="kartenspalte"]'), KAPITEL, 'taktisches-zeichen');
    await page.keyboard.press('Enter');
    await expect(wahl).toHaveCount(0);
    // Der Stempel bleibt: zwei Tipps setzen zwei Rettungswagen, Esc beendet ihn.
    const band = page.locator('[data-modus-band="zeichen"]');
    await expect(band.getByText('Stempel · Rettungswagen')).toBeVisible();
    await tippe(page, canvas, 220, 40);
    await expect(band.getByText('1 gesetzt')).toBeVisible();
    await tippe(page, canvas, 260, 100);
    await expect(band.getByText('2 gesetzt')).toBeVisible();
    await expect(
      page.locator('.ant-message').getByText('Rettungswagen (RTW) gesetzt'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(band).toHaveCount(0);

    // Danach beschreiben (LLH-2577): Tipp auf das erste Zeichen, Bezeichnung und Organisation offen.
    await tippe(page, canvas, 220, 40);
    const auswahl = page.locator('[data-paneel="ausgewaehlt"]');
    const bezeichnung = auswahl.getByLabel('Bezeichnung');
    await expect(bezeichnung).toBeVisible();
    await bezeichnung.fill('RTW 83-1');
    await bezeichnung.press('Enter');
    await expect(auswahl.getByRole('heading', { name: 'RTW 83-1' })).toBeVisible();
    await auswahl.getByRole('radio', { name: 'Hilfsorganisation' }).click();
    await expect(auswahl.getByRole('radio', { name: 'Hilfsorganisation' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await auswahl.getByRole('button', { name: 'Anheften' }).click();
    await expect(auswahl.getByRole('button', { name: 'Lösen' })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(auswahl, KAPITEL, 'zeichen-auswahl');
  });

  test('Eigenes Zeichen zusammensetzen', async ({ page }) => {
    await oeffneKarte(page);
    // Ein Wasserrettungstrupp der HiOrg in vier Griffen (LLH-2578).
    const dialog = await oeffneBaukasten(page);
    const waehle = (gruppe: string, wort: string) =>
      dialog
        .getByRole('radiogroup', { name: gruppe })
        .getByRole('radio')
        .filter({ hasText: new RegExp(`^${wort}$`) })
        .click();
    await waehle('Was ist es?', 'Einheit');
    await waehle('Aufgabe', 'Wasserrettung');
    await waehle('Organisation', 'HiOrg');
    await waehle('Stärke', 'Trupp');
    await expect(dialog.getByRole('button', { name: 'Stempeln' })).toBeEnabled();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'eigenes-zeichen');
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog).toBeHidden();
  });

  test('Zone zeichnen', async ({ page }) => {
    const canvas = await oeffneKarte(page);
    await waehleWerkzeug(page, 'Gefahrengebiet');
    await expect(page.getByRole('button', { name: 'Abschließen' })).toBeVisible();
    await expect(canvas).toHaveCSS('cursor', 'crosshair');
    await tippe(page, canvas, -160, -160);
    await tippe(page, canvas, 40, -200);
    await tippe(page, canvas, 120, -60);
    await tippe(page, canvas, -100, -20);
    await expect(page.locator('[data-lfh="zeichnen-punkte"]')).toHaveText('4 Punkte');
    await fotografiere(page.getByTestId('kartenflaeche'), KAPITEL, 'zone-zeichnen');
    // Den letzten Punkt zurücknehmen und neu setzen.
    await page.getByRole('button', { name: 'Letzten Punkt zurück' }).click();
    await expect(page.locator('[data-lfh="zeichnen-punkte"]')).toHaveText('3 Punkte');
    await tippe(page, canvas, -100, -20);
    await expect(page.locator('[data-lfh="zeichnen-punkte"]')).toHaveText('4 Punkte');
    await page.getByRole('switch', { name: 'Weitere zeichnen' }).click();
    await page.getByRole('button', { name: 'Abschließen' }).click();
    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Zone angelegt')).toBeVisible();
  });

  test('Kreis zeichnen', async ({ page }) => {
    const canvas = await oeffneKarte(page);
    await waehleWerkzeug(page, 'Absperrbereich als Kreis');
    const band = page.locator('[data-lfh="kreis-steuerung"]');
    await expect(band).toBeVisible();
    // Die Mitte über der Kartenmitte, abseits der Marker; darunter liegt das Band.
    await tippe(page, canvas, -60, -190);
    await expect(band.locator('[data-lfh="kreis-mitte"]')).not.toContainText('—');
    await band.getByRole('button', { name: '300 m' }).click();
    await expect(band.getByRole('button', { name: '300 m' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('[data-lfh="kreisgriff"]')).toHaveCount(1);
    await page.mouse.move(0, 0);
    await fotografiere(page.getByTestId('kartenflaeche'), KAPITEL, 'kreis-zeichnen');
    // Ablauf weiter: „Übernehmen“ legt an, „Fertig“ beendet die Serie.
    await band.getByRole('button', { name: 'Übernehmen' }).click();
    await expect(band).toContainText('1 gespeichert');
    await band.getByRole('button', { name: /Fertig/ }).click();
    await expect(band).toHaveCount(0);
  });

  test('Lageplan als Anlage an einen offenen Entwurf', async ({ page }) => {
    // Die Demo gibt Lagebericht und Befehl frei; der Dialog bietet nur Entwürfe an. Je einer dazu.
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await fuelle(page, 'post', `/api/incidents/${demo.id}/situation-reports`, {
      vorlage: 'lagebericht',
      titel: 'Lage 1400',
    });
    await fuelle(page, 'post', `/api/incidents/${demo.id}/orders`, {
      vorlage: 'befehl_lad',
      titel: 'Verlegung Behandlungsplatz',
    });
    await oeffneKarte(page);
    await page.getByRole('button', { name: 'Als Anlage an …', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Lageplan als Anlage' });
    const entwurf = dialog.getByRole('radio', { name: 'Lagebericht · Lage 1400' });
    await expect(
      dialog.getByRole('radio', { name: 'Befehl · Verlegung Behandlungsplatz' }),
    ).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Neuer Lagevortrag' })).toBeVisible();
    await entwurf.check();
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('.ant-modal'), KAPITEL, 'lageplan-anlage');
    // Ablauf weiter: anfügen, die Karte bleibt offen.
    await dialog.getByRole('button', { name: 'Anfügen' }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect(page.getByText('Lageplan an „Lagebericht · Lage 1400“ angefügt')).toBeVisible();
  });

  // Zuletzt: die Drohnenquelle stünde sonst als Zeile in der Leiste der übrigen Bilder.
  test('Drohnenbild aus Suchlage', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const mitte = drohnenMitte(await einsatzortDerLage(page, demo.id));
    await drohnenquelleAnlegen(page, 'Drohnengruppe Suchlage');
    await drohnenLageSimulieren(page, demo.id, mitte);
    const canvas = await oeffneKarte(page);
    await oeffneEbenenGruppe(page, 'drohne');
    const gruppe = page.locator('section[data-paneel="drohne"]');
    const zuschalten = gruppe.getByRole('button', { name: 'Suchlage zuschalten' });
    await expect(gruppe.getByText('Nicht zugeschaltet')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(gruppe, KAPITEL, 'drohne-zuschalten');

    // Zuschalten über den Server; die Lage erscheint, die Zeile nennt die Mission.
    await zuschalten.click();
    await expect(gruppe.getByText(`Zugeschaltet · Mission ${DROHNEN_MISSION}`)).toBeVisible();
    // Das Zuschalten blendet die Ebene an diesem Arbeitsplatz ein (LLH-2138), kein eigener Tipp.
    const ebene = gruppe.getByRole('switch', { name: /^Drohnenlage \(Suchlage\)/ });
    await expect(ebene).toHaveAttribute('aria-checked', 'true');

    // Livebild über der Karte, mit laufendem Bild.
    await gruppe.getByRole('button', { name: 'Livebild' }).click();
    const fenster = page.locator('[data-lfh="drohnen-video-fenster"]');
    await expect(fenster).toBeVisible();
    await expect
      .poll(() => fenster.locator('video').evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThanOrEqual(2);
    await page.mouse.move(0, 0);
    await fotografiere(page.getByTestId('kartenflaeche'), KAPITEL, 'drohne-livebild');
    await page.getByRole('button', { name: 'Livebild schließen' }).click();
    await expect(fenster).toBeHidden();

    // Ein Foto antippen: die Vorschau steht unter „Auswahl“.
    const punkt = await page.evaluate(([lon, lat]) => {
      const karte = (
        window as unknown as {
          __lfhKarte: { project(p: [number, number]): { x: number; y: number } };
        }
      ).__lfhKarte;
      return karte.project([lon, lat]);
    }, drohnenFotoOrt(mitte));
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + punkt.x, box.y + punkt.y);
    const vorschau = page.getByRole('img', { name: 'Drohnenfoto' });
    await expect(vorschau).toBeVisible();
    await expect.poll(() => vorschau.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(480);
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('[data-paneel="ausgewaehlt"]'), KAPITEL, 'drohne-foto');

    // Ablauf weiter: abschalten, die Zeile steht wieder auf „Nicht zugeschaltet“.
    await zeigeLeistenAnsicht(page, 'Ebenen');
    await gruppe.getByRole('button', { name: 'Abschalten' }).click();
    await expect(gruppe.getByText('Nicht zugeschaltet')).toBeVisible();
  });
  // Nach der Drohne: die zweite Kartenansicht und die gesicherten Stände stünden sonst in den
  // Bildern davor (Auswahl „Ansicht“, Zeitachse statt des Knopfs „Stand sichern“).
  test('Kartenansicht: Ebenen in der Ansicht speichern', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Erst die Liste abrufen: das legt die Standardansicht an, „Verkehrslage“ kommt danach.
    expect((await page.request.get(`/api/incidents/${demo.id}/map-views`)).ok()).toBe(true);
    await fuelle(page, 'post', `/api/incidents/${demo.id}/map-views`, { name: 'Verkehrslage' });
    await oeffneKarte(page);
    await zeigeLeistenAnsicht(page, 'Ebenen');
    const paneel = page.locator('section[data-paneel="ansicht"]');
    await paneel.getByRole('combobox', { name: 'Kartenansicht wählen' }).click();
    // Die Optionen tragen ein Element als Beschriftung und damit keinen Titel.
    const liste = await stehendeAuswahl(page);
    await liste.locator('.ant-select-item-option', { hasText: 'Verkehrslage' }).click();
    await expect(paneel.getByText('Verkehrslage')).toBeVisible();
    // Eine Ebene schalten: die Ansicht gilt als geändert, „In dieser Ansicht speichern“ erscheint.
    const zonen = page.getByRole('switch', { name: /^Zonen/ });
    await zonen.click();
    await expect(zonen).toHaveAttribute('aria-checked', 'false');
    const speichern = paneel.getByRole('button', { name: 'In dieser Ansicht speichern' });
    await expect(speichern).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'kartenansicht');
    // Ablauf weiter: speichern.
    await speichern.click();
    await expect(page.getByText('In der Ansicht gespeichert')).toBeVisible();
    await expect(speichern).toHaveCount(0);
  });

  test('Gesicherter Lagestand', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await oeffneKarte(page);
    // Den ersten Stand über die Oberfläche sichern, den zweiten über die API.
    await page.getByRole('button', { name: 'Stand sichern' }).click();
    const dialog = page.getByRole('dialog', { name: 'Stand sichern' });
    await dialog.getByRole('textbox', { name: 'Snapshot-Bezeichnung' }).fill('Lagebesprechung 1');
    await dialog.getByRole('button', { name: 'Sichern' }).click();
    await expect(page.getByText('Stand gesichert')).toBeVisible();
    await fuelle(page, 'post', `/api/incidents/${demo.id}/situation-snapshots`, {
      bezeichnung: 'Lagebesprechung 2',
    });
    const zeitachse = page.locator('[data-lfh="zeitachse"]');
    await expect(zeitachse).toBeVisible();
    const stand = zeitachse.getByRole('combobox', { name: 'Stand' });
    await stand.click();
    await waehleStehend(page, 'Lagebesprechung 1', { exact: false });
    const banner = page.getByRole('alert').filter({ hasText: 'Historischer Stand' });
    await expect(banner).toContainText('Lagebesprechung 1');
    await page.mouse.move(0, 0);
    await fotografiere(banner.locator('..'), KAPITEL, 'lagestand');
    // Ablauf weiter: „Aktuell“ führt zur laufenden Lage zurück.
    await banner.getByRole('button', { name: 'Aktuell' }).click();
    await expect(banner).toHaveCount(0);
  });
});

import {
  kachelnBeantworten,
  kartenConfigBeantworten,
  vektorStilBeantworten,
} from '../kartenFixture';
import {
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  skizze,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Lagebild für Externe“ (`docs/anwender/kapitel/lagebild-extern.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder e2e/doku-bilder/lagebild-extern.bilder.ts`, Mitänderungsregel in
 * `docs/anwender/AGENTS.md`):
 *   link-ausgeben.png  frontend/src/pages/einstellungen/EinsatzLagebildExtern.tsx (Dialog „Link
 *                      ausgeben“, ausgefüllt vor „Ausgeben“)
 *   lagebild.png       frontend/src/extern/LagebildExternPage.tsx (Kopf und Kennzahlen, ohne Karte)
 *
 * Skizzen (Quelle `docs/anwender/skizzen/lagebild-extern/<name>.svg`, LLH-2388) — wer das
 * beschriebene Verhalten ändert, zieht Kapitel und Skizze nach:
 *   skizze-stufen.png      Hintergrund „Inhalt je Stufe“ (src/routes/lagebild_extern.rs)
 *   skizze-gueltigkeit.png Hintergrund „Gültigkeit“ (crates/lifeline-fachmodule/src/lagebild_extern/mod.rs)
 *   skizze-elw-hub.png     Hintergrund „ELW und Hub“ (src/routes/lagebild_extern.rs)
 *
 * Der Dialog nach „Ausgeben“ (QR-Code und Link) bleibt ohne Bild: der Link nennt die Adresse des
 * Laufs (`127.0.0.1` mit wechselndem Port) und in jedem Lauf einen neuen Schlüssel.
 */

const KAPITEL = 'lagebild-extern';
const EMPFAENGER = 'Krisenstab Kreis';
const STIL_PFAD = '/api/map/proxy/9/style.json';
const KACHEL_PRAEFIX = '/api/map/proxy/9/tile/';

test.describe(KAPITEL, () => {
  test('Dialog „Link ausgeben“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einstellungen/geraete`);
    const paneel = page.getByRole('region', { name: 'Lagebild für Externe' });
    await paneel.getByRole('button', { name: 'Link ausgeben' }).click();
    const dialog = page.getByRole('dialog', { name: 'Link ausgeben' });
    const empfaenger = dialog.getByLabel('Empfänger');
    await empfaenger.fill(EMPFAENGER);
    await empfaenger.blur();
    await expect(dialog.getByText('Zahlen, Unfallhilfsstellen, Karte, Lagebericht')).toBeVisible();
    await expect(dialog.getByText('24 Stunden')).toBeVisible();
    await fotografiere(dialog, KAPITEL, 'link-ausgeben');
  });

  test('Externe Ansicht', async ({ page, browser }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const neu = await fuelle<{ schluessel: string }>(
      page,
      'post',
      `/api/incidents/${demo.id}/situation-picture-shares`,
      { empfaenger: EMPFAENGER, stufe: 'lagebild', dauer: '24h' },
    );
    // Der Empfänger hat kein Konto: eigener Kontext ohne Sitzung. Breite wie der Inhalt der Seite
    // (höchstens 1200 px), damit das Bild nicht aus leerem Rand besteht.
    const kontext = await browser.newContext({ viewport: { width: 1240, height: 900 } });
    try {
      const extern = await kontext.newPage();
      await uhrAnhalten(extern);
      // Kartengrundlage ohne Netz (docs/anwender/AGENTS.md, „Bilder“); die Karte selbst steht
      // unter dem Ausschnitt.
      await kartenConfigBeantworten(extern, {
        online_styles: [{ name: 'Kachel-Fixture', typ: 'vektor', url: STIL_PFAD }],
      });
      await vektorStilBeantworten(extern, STIL_PFAD, {
        id: 'fixture',
        kachelVorlage: `${KACHEL_PRAEFIX}{z}/{x}/{y}.pbf`,
        layer: 'strassen',
      });
      await kachelnBeantworten(extern, KACHEL_PRAEFIX, 'strassen');
      await extern.goto(`/extern#${encodeURIComponent(neu.schluessel)}`);
      await expect(extern.locator('[data-lfh="extern-titel"]')).toContainText(demo.bezeichnung);
      await expect(extern.locator('[data-lfh="extern-empfaenger"]')).toContainText(EMPFAENGER);
      const letztesBand = extern.getByRole('group', { name: 'Unfallhilfsstellen' });
      await expect(letztesBand).toBeVisible();
      // Ausschnitt: Kopf und Kennzahlen bis zur Karte. Die Seite hat keinen gemeinsamen Rahmen nur
      // für diese Teile; der Viewport endet deshalb knapp unter dem letzten Kennzahlenband, vor der
      // Fuge zur Karte.
      const kasten = await letztesBand.boundingBox();
      expect(kasten, 'Kennzahlenband steht').not.toBeNull();
      await extern.setViewportSize({
        width: 1240,
        height: Math.ceil(kasten!.y + kasten!.height + 8),
      });
      await fotografiere(extern, KAPITEL, 'lagebild');
    } finally {
      await kontext.close();
    }
  });

  test('Skizze Inhalt je Stufe', async ({ page }) => {
    await skizze(page, KAPITEL, 'stufen');
  });

  test('Skizze Gültigkeit', async ({ page }) => {
    await skizze(page, KAPITEL, 'gueltigkeit');
  });

  test('Skizze ELW und Hub', async ({ page }) => {
    await skizze(page, KAPITEL, 'elw-hub');
  });
});

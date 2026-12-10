import type { Page } from '@playwright/test';
import { anmelden, demoEinsatz, expect, fotografiere, fuelle, test, uhrAnhalten } from './kern';

/**
 * Bilder des Kapitels „Lagebild“ (`docs/anwender/kapitel/lagebild.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep lagebild`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   lagebild.png          frontend/src/pages/lage-dashboard/LageDashboardPage.tsx,
 *                         frontend/src/pages/lage-dashboard/LagePaneele.tsx,
 *                         frontend/src/wetter/WetterKopfMarke.tsx (Wettermarke im Kopf, LLH-1117)
 *   etb-eintraege-neu.png frontend/src/pages/lage-dashboard/LagePaneele.tsx (MeldungsstromPaneel,
 *                         Paneel „Jüngste ETB-Einträge“)
 *   bilanz.png            frontend/src/pages/lage-dashboard/LagePaneele.tsx (BilanzPaneel),
 *                         frontend/src/components/instrument/diagramm/Bilanz.tsx (LLH-2361)
 */

const KAPITEL = 'lagebild';

/**
 * Das Wetter am Einsatzort als Literal in der Wire-Form (wie `wetter-pegel.bilder.ts`): sonst ginge
 * das Backend an Bright Sky, und das Bild zeigte das Wetter des Lauftags. Stufe „mäßig“: die Marke
 * im Kopf erscheint, der Unwetterhinweis der AlarmZentrale nicht (er läge über dem Bild).
 */
async function stelleWetter(page: Page, einsatzId: number, jetzt: Date) {
  const um = (ms: number) => new Date(jetzt.getTime() + ms).toISOString();
  await page.route(`**/api/incidents/${einsatzId}/weather`, (route) =>
    route.fulfill({
      json: {
        ort: { name: 'Musterstadt', kreis: 'Landkreis Musterland', land: 'Niedersachsen' },
        warnungen: {
          zustand: 'ok',
          abgerufen_at: um(-4 * 60_000),
          daten: [
            {
              stufe: 'maessig',
              ereignis: 'DAUERREGEN',
              ueberschrift: 'Amtliche WARNUNG vor DAUERREGEN',
              beginn: um(-3 * 3_600_000),
              ende: um(9 * 3_600_000),
            },
          ],
        },
        vorhersage: { zustand: 'kein_ort' },
        aktuell: { zustand: 'kein_ort' },
      },
    }),
  );
}

test.describe(KAPITEL, () => {
  test('Lagebild des Demo-Einsatzes', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const jetzt = await uhrAnhalten(page);
    await stelleWetter(page, demo.id, jetzt);
    await page.goto(`/einsaetze/${demo.id}/lage-dashboard`);
    await expect(page.locator('[data-lfh="wetter-kopfmarke"]')).toContainText('Dauerregen');
    await expect(page.locator('[data-lfh="gefahrenzeile"]').first()).toBeVisible();
    // Die Demo-Gebiete sind unbestätigt: der Fuß des Paneels nennt sie.
    await expect(page.locator('[data-lfh="gefahren-beurteilung"]')).toContainText('unbestätigt');
    await expect(page.locator('[data-sichtung]').first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Jüngste Einträge' })).toBeVisible();
    // Die Alarmzeile hat alle Quellen (LLH-1743).
    await expect(page.locator('[data-lfh="alarm-zeile"]')).toHaveAttribute(
      'data-stand',
      'vollstaendig',
    );
    await fotografiere(page, KAPITEL, 'lagebild');
    // Ablauf weiter: aus einem Paneel ins Modul.
    await page
      .getByRole('region', { name: 'Gefahrenmatrix' })
      .getByRole('button', { name: 'Gefahren' })
      .click();
    await expect(page).toHaveURL(new RegExp(`/einsaetze/${demo.id}/gefahren`));
  });

  test('Paneel „Bilanz“ mit Betroffenen und Kräften', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const jetzt = await uhrAnhalten(page);
    const basis = `/api/incidents/${demo.id}`;
    const liste = async <T>(pfad: string) => (await (await page.request.get(pfad)).json()) as T[];
    // Abgänge, an denen die Brücke etwas zeigt: Verbleib für fünf Personen in Versorgung.
    const offen = (
      await liste<{ id: number; status: string; versorgung: string }>(`${basis}/persons`)
    ).filter((p) => p.status !== 'vermisst' && p.versorgung === 'offen');
    const verbleibe = [
      { art: 'entlassung' },
      { art: 'entlassung' },
      { art: 'entlassung' },
      {
        art: 'transport',
        transportmittel: 'RTW',
        ziel: 'Klinikum Musterstadt',
        status: 'abtransportiert',
      },
      {
        art: 'transport',
        transportmittel: 'KTW',
        ziel: 'Klinikum Musterstadt',
        status: 'abtransportiert',
      },
    ];
    for (const [i, v] of verbleibe.entries())
      await fuelle(page, 'post', `${basis}/persons/${offen[i].id}/whereabouts`, v);
    // Zeitachse an drei Einheiten: zwei vor Ort, eine erst alarmiert (eine Ablösung entsteht nur
    // aus dem Modul Ablösung).
    const vor = (min: number) =>
      new Date(jetzt.getTime() - min * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    const einheiten = await liste<{ id: number }>(`${basis}/units`);
    const zeitachse = (eid: number, art: string, min: number) =>
      fuelle(page, 'post', `${basis}/units/${eid}/timeline`, { art, zeitpunkt_at: vor(min) });
    await zeitachse(einheiten[0].id, 'alarmierung', 180);
    await zeitachse(einheiten[0].id, 'eintreffen', 160);
    await zeitachse(einheiten[1].id, 'alarmierung', 240);
    await zeitachse(einheiten[1].id, 'eintreffen', 220);
    await zeitachse(einheiten[2].id, 'alarmierung', 10);
    // Eine Kraft aus dem Einsatz entlassen.
    const personal = await liste<{ id: number }>(`${basis}/personnel`);
    await fuelle(page, 'post', `${basis}/personnel/${personal[personal.length - 1].id}/stand-down`);

    await page.goto(`/einsaetze/${demo.id}/lage-dashboard`);
    const bilanz = page.getByRole('region', { name: 'Bilanz' });
    await expect(bilanz.getByRole('img', { name: /entlassen 3, übergeben 2/ })).toBeVisible();
    await expect(
      bilanz.getByRole('img', { name: /^Kräfte: geführt \d+, entlassen 1/ }),
    ).toBeVisible();
    await expect(bilanz.locator('[data-lfh="bilanz-teile"]').last()).toContainText('abgelöst');
    await fotografiere(bilanz, KAPITEL, 'bilanz');
  });

  test('Jüngste ETB-Einträge mit Sammelbanner für neue Einträge', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/lage-dashboard`);
    const strom = page.getByRole('region', { name: 'Jüngste ETB-Einträge' });
    await expect(page.getByRole('list', { name: 'Jüngste Einträge' })).toBeVisible();
    // Zwei neue Einträge, während die Seite offen ist: der Strom schiebt sie nicht ein, sondern
    // kündigt sie an.
    for (const inhalt of [
      'Pegel Mühlbach: Wasserstand stagniert seit 30 Minuten.',
      'UHS Turnhalle meldet freie Kapazität für vier Patienten.',
    ]) {
      await fuelle(page, 'post', `/api/incidents/${demo.id}/etb`, {
        typ: 'meldung',
        inhalt,
        von: 'Abschnitt Sanitätsdienst',
        an: 'ELW 1',
        meldeweg: 'funk',
      });
    }
    // Der Hinweis steht als Kurzform im Paneelkopf (LLH-1934); der volle Satz nur für Vorleser.
    const anzeigen = strom.getByRole('button', { name: '2 neu anzeigen' });
    await expect(anzeigen).toBeVisible();
    await fotografiere(strom, KAPITEL, 'etb-eintraege-neu');
    await anzeigen.click();
    await expect(anzeigen).toHaveCount(0);
    await expect(
      strom.getByText('UHS Turnhalle meldet freie Kapazität für vier Patienten.'),
    ).toBeVisible();
  });
});

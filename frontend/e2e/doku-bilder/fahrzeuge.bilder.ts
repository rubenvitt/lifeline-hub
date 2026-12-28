import type { APIRequestContext } from '@playwright/test';
import { offeneAuswahl, waehleStehend } from '../auswahl-kern';
import {
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  mitNeuerOberflaeche,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Fahrzeuge und FMS“ (`docs/anwender/kapitel/fahrzeuge.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep fahrzeuge`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   fahrzeuge.png    frontend/src/pages/FahrzeugePage.tsx (Ansicht „Liste“),
 *                    frontend/src/components/Datensicht.tsx
 *   besatzung.png    frontend/src/pages/FahrzeugePage.tsx (`BesatzungsBlock`)
 *   beladung.png     frontend/src/pages/FahrzeugePage.tsx (Block „Beladung“ im Aufklapper),
 *                    frontend/src/kraefte/MaterialAmOrt.tsx
 *   fahrzeuge-disponieren.png frontend/src/kraefte/FahrzeugeDisponierenModal.tsx
 *   fms-tableau.png  frontend/src/kraefte/FmsTableau.tsx, frontend/src/kraefte/fmsTableauKern.ts
 *   entlassen.png    frontend/src/kraefte/EntlassenBlock.tsx (Block unter der Liste)
 *   angaben-aendern.png frontend/src/kraefte/FahrzeugAngabenDialog.tsx,
 *                    frontend/src/kraefte/AdhocFahrzeugFelder.tsx (Zeilenmenü „Angaben ändern …“)
 *   eigene-einheit.png frontend/src/kraefte/EigeneEinheitDialog.tsx,
 *                    frontend/src/kraefte/eigeneEinheit.ts (Zeilenmenü „Als eigene Einheit führen …“)
 *   personal-uebernehmen.png frontend/src/kraefte/BesatzungUebernehmenDialog.tsx,
 *                    frontend/src/kraefte/besatzungVorschlag.ts (Knopf im `BesatzungsBlock`)
 *   neue-oberflaeche.png frontend/src/lebenslinie/kraefte/EinheitAkte.tsx, AkteBesatzung.tsx,
 *                    FahrzeugStatus.tsx (Statuswahl in der Akte der Einheit)
 *
 * Die Demo-Fahrzeuge tragen ihre Besatzung selbst (LLH-1230), Anna und Paul Probe sitzen auf dem
 * RTW „83-1“. Die Spec setzt Lena Beispiel (andere Einheit) dazu. Für den Dialog
 * „Fahrzeuge disponieren“ legt sie zwei Stamm-Fahrzeuge an, die noch nicht im Einsatz sind
 * (LLH-1100): die Demo-Fahrzeuge sind alle disponiert. Für den Block „Entlassen“ disponiert sie
 * ein Ad-hoc-Fahrzeug und entlässt es (LLH-1079 Teil II); die Bilder davor zeigen es nicht. Für den
 * Dialog „Angaben ändern“ disponiert sie ein weiteres Ad-hoc-Fahrzeug (LLH-1073). Für den Dialog
 * „Als eigene Einheit führen“ disponiert sie zuletzt ein Ad-hoc-Fahrzeug einer Nachbarwehr mit zwei
 * Ad-hoc-Kräften als Besatzung (LLH-1073 Teil II). „Personal der Einheit übernehmen“ zeigt den RTW
 * „83-2“ der Rettungsstaffel mit ihren freien Kräften; dafür gibt die Spec seine Besatzung aus den
 * Demo-Daten frei. Für die Beladung
 * (LLH-1225 Teil II) lädt sie Rettungsdecken und eine defekte Absaugpumpe auf den RTW „83-1“ und
 * legt einen freien Posten an.
 */

const KAPITEL = 'fahrzeuge';

/** Stamm-Fahrzeuge für den Dialog „Fahrzeuge disponieren“, nicht im Demo-Einsatz. */
const NEUE_STAMMFAHRZEUGE = [
  { funkrufname: 'Musterstadt 83-3', fahrzeugtyp: 'RTW', traegerorganisation: 'DRK Musterstadt' },
  { funkrufname: 'Musterstadt 85-3', fahrzeugtyp: 'KTW', traegerorganisation: 'DRK Musterstadt' },
];

interface Fahrzeug {
  id: number;
  funkrufname: string;
}
interface Person {
  id: number;
  name: string;
  fahrzeug_id?: number | null;
}

async function liste<T>(api: APIRequestContext, pfad: string): Promise<T[]> {
  const antwort = await api.get(pfad);
  expect(antwort.ok(), `${pfad}: ${antwort.status()}`).toBe(true);
  return (await antwort.json()) as T[];
}

test.describe(KAPITEL, () => {
  test('Fahrzeuge im Einsatz', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await expect(page.locator('[data-lfh="besatzung-urteil"]').first()).toBeVisible();
    await expect(page.getByText(/83-1/).first()).toBeVisible();
    await fotografiere(page, KAPITEL, 'fahrzeuge');
  });

  test('Besatzung eines Fahrzeugs', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Erst hier gefüllt, das Listenbild davor zeigt den Stand der Demo-Daten.
    const fahrzeuge = await liste<Fahrzeug>(page.request, `/api/incidents/${demo.id}/vehicles`);
    const rtw = fahrzeuge.find((f) => f.funkrufname.endsWith('83-1'));
    expect(rtw, 'RTW 83-1 im Demo-Einsatz').toBeDefined();
    const personal = await liste<Person>(page.request, `/api/incidents/${demo.id}/personnel`);
    const lena = personal.find((p) => p.name === 'Lena Beispiel');
    expect(lena, 'Lena Beispiel im Demo-Einsatz').toBeDefined();
    await fuelle(page, 'put', `/api/incidents/${demo.id}/vehicles/${rtw!.id}/crew/${lena!.id}`);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: /^Details zu .*83-1$/ }).click();
    const block = page.locator('[data-lfh="besatzung-block"]');
    await expect(block.getByText('andere Einheit')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(block, KAPITEL, 'besatzung');
  });

  test('Beladung eines Fahrzeugs', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Demo-Lücke (LLH-1225): kein Demo-Fahrzeug trägt Material. Die Spec lädt zwei Posten auf den
    // RTW „83-1“, einen davon defekt, gibt von den Decken einen Teil aus und legt einen freien
    // Posten an, den die Auswahl anbietet.
    const fahrzeuge = await liste<Fahrzeug>(page.request, `/api/incidents/${demo.id}/vehicles`);
    const rtw = fahrzeuge.find((f) => f.funkrufname.endsWith('83-1'));
    expect(rtw, 'RTW 83-1 im Demo-Einsatz').toBeDefined();
    const basis = `/api/incidents/${demo.id}/material`;
    const decken = await fuelle<{ id: number }>(page, 'post', basis, {
      adhoc: { bezeichnung: 'Rettungsdecken' },
      menge: 10,
      art: 'verbrauchsgut',
      einsatz_fahrzeug_id: rtw!.id,
    });
    await fuelle(page, 'patch', `${basis}/${decken.id}`, { ausgegeben: 4 });
    const absauger = await fuelle<{ id: number }>(page, 'post', basis, {
      adhoc: { bezeichnung: 'Absaugpumpe' },
      einsatz_fahrzeug_id: rtw!.id,
    });
    await fuelle(page, 'patch', `${basis}/${absauger.id}`, { status: 'defekt' });
    // Ein freier Posten, damit „Material zuordnen …“ etwas anbietet.
    await fuelle(page, 'post', basis, { adhoc: { bezeichnung: 'Stromerzeuger' } });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: /^Details zu .*83-1$/ }).click();
    const block = page.locator('[data-lfh="beladung-block"]');
    await expect(block.getByText('6 von 10 übrig')).toBeVisible();
    await expect(block.getByRole('combobox', { name: 'Material zuordnen' })).toBeEnabled();
    await page.mouse.move(0, 0);
    await fotografiere(block, KAPITEL, 'beladung');
  });

  test('FMS-Tableau', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=tableau`);
    const tableau = page.getByRole('region', { name: 'FMS-Tableau' });
    await expect(tableau.locator('[data-lfh="fms-kachel"]').first()).toBeVisible();
    await fotografiere(tableau, KAPITEL, 'fms-tableau');
  });

  test('Dialog „Fahrzeuge disponieren“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    for (const fahrzeug of NEUE_STAMMFAHRZEUGE)
      await fuelle(page, 'post', '/api/vehicles', fahrzeug);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: 'Fahrzeuge disponieren' }).click();
    const dialog = page.getByRole('dialog', { name: 'Fahrzeuge disponieren' });
    const titel = dialog.locator('.ant-modal-title');
    const auswahl = dialog.getByRole('combobox', { name: 'Fahrzeuge' });
    for (const fahrzeug of NEUE_STAMMFAHRZEUGE) {
      await auswahl.click();
      await auswahl.fill(fahrzeug.funkrufname);
      await waehleStehend(page, `${fahrzeug.funkrufname} (${fahrzeug.fahrzeugtyp})`);
    }
    await titel.click();
    await expect(offeneAuswahl(page)).toHaveCount(0);
    await dialog.getByRole('combobox', { name: 'In Einheit' }).click();
    await waehleStehend(page, 'Sanitätszug Musterstadt');
    await titel.click();
    await expect(offeneAuswahl(page)).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'fahrzeuge-disponieren');
  });

  test('Block „Entlassen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const weg = await fuelle<Fahrzeug>(page, 'post', `/api/incidents/${demo.id}/vehicles`, {
      adhoc: {
        funkrufname: 'Musterstadt 19-1',
        fahrzeugtyp: 'MTW',
        traegerorganisation: 'DRK Musterstadt',
      },
    });
    await fuelle(page, 'post', `/api/incidents/${demo.id}/vehicles/${weg.id}/stand-down`);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    // Eben selbst entlassen: der Block klappt von selbst auf und bietet „Rückgängig“ bis zum
    // Ende der Frist (LLH-2325).
    const block = page.locator('[data-lfh="entlassen-block"]');
    await expect(block.getByRole('button', { name: 'Rückgängig: Musterstadt 19-1' })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(block, KAPITEL, 'entlassen');
  });

  test('Dialog „Angaben ändern“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await fuelle(page, 'post', `/api/incidents/${demo.id}/vehicles`, {
      adhoc: {
        funkrufname: 'Bereitschaft 12-1',
        fahrzeugtyp: 'GW-San',
        traegerorganisation: 'DRK Nachbarstadt',
      },
    });
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: 'Weitere Aktionen zu Bereitschaft 12-1' }).click();
    await page.getByRole('menuitem', { name: 'Angaben ändern …' }).click();
    const dialog = page
      .locator('.ant-modal')
      .filter({ hasText: 'Angaben zu Bereitschaft 12-1 ändern' });
    await expect(dialog.getByLabel('Funkrufname')).toHaveValue('Bereitschaft 12-1');
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'angaben-aendern');
  });

  test('Dialog „Als eigene Einheit führen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const fahrzeug = await fuelle<Fahrzeug>(page, 'post', `/api/incidents/${demo.id}/vehicles`, {
      adhoc: {
        funkrufname: 'Nachbarstadt 44/1',
        fahrzeugtyp: 'HLF 20',
        traegerorganisation: 'FF Nachbarstadt',
      },
    });
    for (const name of ['Jonas Nachbar', 'Mia Nachbar']) {
      const kraft = await fuelle<Person>(page, 'post', `/api/incidents/${demo.id}/personnel`, {
        adhoc: { name, traegerorganisation: 'FF Nachbarstadt' },
      });
      await fuelle(
        page,
        'put',
        `/api/incidents/${demo.id}/vehicles/${fahrzeug.id}/crew/${kraft.id}`,
      );
    }
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: 'Weitere Aktionen zu Nachbarstadt 44/1' }).click();
    await page.getByRole('menuitem', { name: 'Als eigene Einheit führen …' }).click();
    const dialog = page
      .locator('.ant-modal')
      .filter({ hasText: 'Nachbarstadt 44/1 als eigene Einheit führen' });
    await expect(dialog.getByLabel('Name')).toHaveValue('Nachbarstadt 44/1');
    await expect(dialog.getByText('Besatzung: Jonas Nachbar, Mia Nachbar')).toBeVisible();
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'eigene-einheit');
  });

  test('Dialog „Personal der Einheit übernehmen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    // Die Besatzung des RTW „83-2“ aus den Demo-Daten steigt aus, damit der Dialog zwei freie
    // Kräfte der Staffel vorschlägt.
    const rtw = (await liste<Fahrzeug>(page.request, `/api/incidents/${demo.id}/vehicles`)).find(
      (f) => f.funkrufname.endsWith('83-2'),
    );
    expect(rtw, 'RTW 83-2 im Demo-Einsatz').toBeDefined();
    const besatzung = (
      await liste<Person>(page.request, `/api/incidents/${demo.id}/personnel`)
    ).filter((p) => p.fahrzeug_id === rtw!.id);
    expect(besatzung, 'Besatzung des RTW 83-2').toHaveLength(2);
    for (const p of besatzung) {
      await fuelle(page, 'delete', `/api/incidents/${demo.id}/vehicles/${rtw!.id}/crew/${p.id}`);
    }
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fahrzeuge?ansicht=liste`);
    await page.getByRole('button', { name: /^Details zu .*83-2$/ }).click();
    await page.getByRole('button', { name: 'Personal der Einheit übernehmen' }).click();
    const dialog = page
      .locator('.ant-modal')
      .filter({ hasText: /Personal der Einheit auf .*83-2/ });
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await dialog.boundingBox())?.width ?? 0).toBeGreaterThan(400);
    await fotografiere(dialog, KAPITEL, 'personal-uebernehmen');
  });

  test('Neue Oberfläche: Status in der Akte der Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await mitNeuerOberflaeche(page, async () => {
      await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
      await page.getByRole('button', { name: 'Rettungsstaffel', exact: true }).click();
      const akte = page.getByRole('complementary', { name: 'Rettungsstaffel' });
      await akte.getByRole('button', { name: /S3 Auf Anfahrt/ }).click();
      await expect(akte.getByRole('radio', { name: 'S3 Auf Anfahrt' })).toBeChecked();
      // Der Klick rollt die Akte so weit, dass die Überschrift oben angeschnitten wäre.
      await akte
        .getByRole('region', { name: 'Fahrzeuge und Besatzung' })
        .evaluate((teil) => teil.scrollIntoView({ block: 'start' }));
      await page.mouse.move(0, 0);
      await fotografiere(akte, KAPITEL, 'neue-oberflaeche');
    });
  });
});

import type { APIRequestContext, Page } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import {
  anmelden,
  apiAlsAdmin,
  demoEinsatz,
  expect,
  fotografiere,
  fuelle,
  mitNeuerOberflaeche,
  test,
  uhrAnhalten,
} from './kern';
import { KONTEXTE } from './kontexte';

/**
 * Bilder des Kapitels „Einheiten“ (`docs/anwender/kapitel/einheiten.md`).
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep einheiten`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   arbeitsplatz.png    frontend/src/pages/EinheitDetailPage.tsx (Arbeitsplatz der Einheit, LLH-2542:
 *                       frontend/src/kraefte/arbeitsplatz/ArbeitsplatzGliederung.tsx,
 *                       EinheitFelder.tsx, PersonenPool.tsx, QualiZeile.tsx, arbeitsplatz.css;
 *                       Reiter „Besatzung“ mit frontend/src/pages/einheit/FahrzeugeBesatzung.tsx)
 *   arbeitsplatz-tablet.png  frontend/src/pages/EinheitDetailPage.tsx (Tablet-Form, Blatt „Personen“
 *                       nach „→ Rettungsstaffel“ mit „Zugeordnet: …“; frontend/src/kraefte/useTabletForm.ts,
 *                       kraefte/arbeitsplatz/PersonenPool.tsx; Tablet, Dichte „Handschuh“)
 *   einheit-bilden.png  frontend/src/kraefte/EinheitBildenDialog.tsx (Dialog „Einheit bilden“ aus
 *                       dem Kopf von pages/KraefteuebersichtPage.tsx, mit den Feldern „Vorlage“
 *                       und „Abschnitt“, frontend/src/pages/einsatzabschnitte/AbschnittWahl.tsx)
 *   vorlage-bilden.png  frontend/src/pages/EinheitAusVorlagePage.tsx (Seite „Einheit aus Vorlage
 *                       bilden“: Kopf, Baum der Vorlage, Aktion mit Zusammenfassung;
 *                       frontend/src/components/Erfassung.tsx)
 *   kopf.png            frontend/src/pages/einheit/EinheitKopf.tsx (Reiter „Angaben“, Paneel „Kopfdaten“,
 *                       frontend/src/kraefte/EinheitZeichen.tsx, components/InlineAngabe.tsx)
 *   zeichen.png         frontend/src/pages/einheit/EinheitZeichenPaneel.tsx (Reiter „Angaben“, Paneel „Taktisches
 *                       Zeichen“ mit offener Zeile „Organisation“)
 *   besatzung.png       frontend/src/pages/einheit/FahrzeugeBesatzung.tsx (Paneel „Fahrzeuge und
 *                       Besatzung“: Fahrzeugzeilen mit FMS-Status, Besatzung und „Personal der
 *                       Einheit übernehmen“, Personen mit
 *                       Marken und Menü, „Ohne Fahrzeug“; frontend/src/kraefte/KraeftebaumZelle.tsx,
 *                       frontend/src/pages/einheit/ZuordnenAuswahl.tsx)
 *   neue-oberflaeche.png frontend/src/lebenslinie/kraefte/KraefteSeite.tsx mit KraefteTafel.tsx und
 *                       EinheitAkte.tsx, im Rahmen frontend/src/lebenslinie/rahmen/
 *   alle-setzen.png     frontend/src/lebenslinie/kraefte/AlleSetzen.tsx (Teil „Fahrzeuge und Besatzung“
 *                       der Akte nach „Alle setzen“, S3 gewählt; AkteBesatzung.tsx, LLH-2693)
 *   aufgeloest.png      frontend/src/kraefte/EntlassenBlock.tsx (Block unter der Tafel der Seite
 *                       „Kräfte“, pages/KraefteuebersichtPage.tsx)
 *
 * Demo-Lücke (D3): die Demo-Einheiten haben keinen Einheitsführer. Die Spec setzt Anna Probe als
 * Einheitsführerin der Rettungsstaffel. Unterstellung und Besatzung tragen die Demo-Daten
 * (LLH-1230); die Spec gibt die vierte Kraft der Staffel aus dem RTW frei, damit sie unter „Ohne
 * Fahrzeug“ steht (LLH-1036 Teil II), und legt die freie Kraft „Mia Beispiel“ an, damit der
 * Arbeitsplatz rechts eine Person mit „→ Rettungsstaffel“ zeigt; der letzte Test legt dazu „Jonas
 * Probe“ an und ordnet ihn am Tablet der Staffel zu. Für den Block „Aufgelöst“ bildet sie eine Einheit, gibt ihr eine
 * Alarmierung (eine Spur, sonst löschte das Auflösen sie ganz) und löst sie auf (LLH-1079).
 * Die Vorschau zeigt die Demo-Vorlage „Sanitätszug Musterstadt“ gegen den Demo-Einsatz, in dem
 * ihre Kräfte schon den gleichnamigen Einheiten angehören: die Zeilen tragen „in «…»“ und
 * „umhängen aus «…»“, das Namensfeld „Name schon vergeben“. Die Spec hakt RTW „Musterstadt 83-1“
 * und Anna Probe an (LLH-1049).
 */

const KAPITEL = 'einheiten';

interface Einheit {
  id: number;
  name: string;
}
interface Person {
  id: number;
  name: string;
  einheit_id: number | null;
  fahrzeug_id: number | null;
}

async function einheitNamens(api: APIRequestContext, einsatzId: number, name: string) {
  const antwort = await api.get(`/api/incidents/${einsatzId}/units`);
  expect(antwort.ok(), `Einheiten: ${antwort.status()}`).toBe(true);
  const einheit = ((await antwort.json()) as Einheit[]).find((e) => e.name === name);
  expect(einheit, `Einheit „${name}“ im Demo-Einsatz`).toBeDefined();
  return einheit!;
}

/**
 * Tablet in der Bediendichte „Handschuh“ (LLH-2544): Viewport des Tablets und die gespeicherte Wahl
 * des Geräts, gesetzt vor jedem Laden. Vor dem ersten `goto` aufrufen.
 */
async function alsTabletMitHandschuh(page: Page) {
  await page.setViewportSize(KONTEXTE.tablet);
  await page.addInitScript(() => localStorage.setItem('lifeline-hub.dichte', 'handschuh'));
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    try {
      const demo = await demoEinsatz(api);
      const rettung = await einheitNamens(api, demo.id, 'Rettungsstaffel');
      const personal = await api.get(`/api/incidents/${demo.id}/personnel`);
      expect(personal.ok(), `Personal: ${personal.status()}`).toBe(true);
      const anna = ((await personal.json()) as Person[]).find((p) => p.name === 'Anna Probe');
      expect(anna, 'Anna Probe im Demo-Einsatz').toBeDefined();
      await fuelle(api, 'patch', `/api/incidents/${demo.id}/units/${rettung.id}`, {
        fuehrer_id: anna!.id,
      });
      // Besatzung aus den Demo-Daten: zwei auf jedem RTW; die vierte Kraft steigt aus.
      const staffel = (
        (await (await api.get(`/api/incidents/${demo.id}/personnel`)).json()) as Person[]
      )
        .filter((p) => p.einheit_id === rettung.id)
        .sort((a, b) => a.id - b.id);
      expect(staffel, 'vier Kräfte der Rettungsstaffel').toHaveLength(4);
      const vierte = staffel[3];
      expect(vierte.fahrzeug_id, 'vierte Kraft sitzt auf einem RTW').toBeTruthy();
      await fuelle(
        api,
        'delete',
        `/api/incidents/${demo.id}/vehicles/${vierte.fahrzeug_id}/crew/${vierte.id}`,
      );

      // Eine freie Kraft für die Spalte „Personen“ des Arbeitsplatzes („→ Rettungsstaffel“).
      const alle = (await (
        await api.get(`/api/incidents/${demo.id}/personnel`)
      ).json()) as Person[];
      if (!alle.some((p) => p.name === 'Mia Beispiel')) {
        await fuelle(api, 'post', `/api/incidents/${demo.id}/personnel`, {
          adhoc: { name: 'Mia Beispiel' },
        });
      }

      const alt = await fuelle<Einheit>(api, 'post', `/api/incidents/${demo.id}/units`, {
        name: 'Erkundungstrupp',
      });
      await fuelle(api, 'post', `/api/incidents/${demo.id}/units/${alt.id}/timeline`, {
        art: 'alarmierung',
        zeitpunkt_at: new Date(Date.now() - 90 * 60_000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' '),
      });
      await fuelle(api, 'delete', `/api/incidents/${demo.id}/units/${alt.id}`);
    } finally {
      await api.dispose();
    }
  });

  // Überblick des Moduls: der ganze Arbeitsplatz, drei Spalten am Fükw (ab 1400 px).
  test('Arbeitsplatz der Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}`);
    const arbeitsplatz = page.locator('[data-lfh="einheit-arbeitsplatz"]');
    // Datenanker: Gliederung, Besatzung und Personen stehen erst mit ihren Listen.
    await expect(
      arbeitsplatz.getByRole('navigation', { name: 'Gliederung' }).getByText('Rettungsstaffel'),
    ).toBeVisible();
    await expect(
      arbeitsplatz
        .getByRole('region', { name: 'Fahrzeuge und Besatzung' })
        .getByRole('group', { name: 'Fahrzeug Musterstadt 83-1' }),
    ).toBeVisible();
    await expect(
      arbeitsplatz.getByRole('button', { name: 'Mia Beispiel nach Rettungsstaffel' }),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(arbeitsplatz, KAPITEL, 'arbeitsplatz');
  });

  test('Dialog „Einheit bilden“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    await page.getByRole('main').getByRole('button', { name: 'Einheit bilden' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Einheit bilden' });
    await dialog.getByLabel('Name').fill('2. Zug');
    await waehleIn(dialog.getByRole('combobox', { name: 'Typ' }), 'Zug');
    await waehleIn(dialog.getByRole('combobox', { name: 'Abschnitt' }), 'Sanitätsdienst');
    await dialog.getByRole('combobox', { name: 'Abschnitt' }).blur();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'einheit-bilden');
  });

  test('Seite „Einheit aus Vorlage bilden“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const vorlagen = await page.request.get('/api/unit-templates');
    expect(vorlagen.ok(), `Vorlagen: ${vorlagen.status()}`).toBe(true);
    const zug = ((await vorlagen.json()) as { id: number; name: string }[]).find(
      (v) => v.name === 'Sanitätszug Musterstadt',
    );
    expect(zug, 'Demo-Vorlage „Sanitätszug Musterstadt“').toBeDefined();
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/aus-vorlage/${zug!.id}`);
    const formular = page.getByRole('main').locator('form');
    await expect(formular.getByRole('heading', { name: 'Rettungsstaffel' })).toBeVisible();
    await expect(formular.getByRole('checkbox').first()).toBeVisible();
    // Ein RTW samt einer Person umgehängt: das Bild zeigt gesetzte Häkchen und die Zählung.
    await formular.getByRole('checkbox', { name: /^Musterstadt 83-1/ }).check();
    await formular.getByRole('checkbox', { name: /^Anna Probe/ }).check();
    await expect(formular.getByText(/1 Fahrzeug, 1 Kraft$/)).toBeVisible();
    // Ohne Fokusring im Bild.
    await formular.getByRole('checkbox', { name: /^Anna Probe/ }).blur();
    await page.mouse.move(0, 0);
    await fotografiere(formular, KAPITEL, 'vorlage-bilden');
  });

  test('Fahrzeuge und Besatzung einer Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}`);
    const paneel = page.getByRole('region', { name: 'Fahrzeuge und Besatzung' });
    // Datenanker: die Besatzung steht erst mit Personal- und Fahrzeugliste.
    await expect(paneel.getByRole('group', { name: 'Fahrzeug Musterstadt 83-1' })).toBeVisible();
    await expect(paneel.getByRole('group', { name: 'Ohne Fahrzeug' })).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'besatzung');
  });

  test('Kopf einer Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}?reiter=angaben`);
    const paneel = page.getByRole('region', { name: 'Kopfdaten' });
    await expect(
      paneel.getByRole('button', { name: 'Einheitsführer bearbeiten' }),
    ).toHaveAccessibleDescription('Anna Probe');
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'kopf');
  });

  // Die Zeile bleibt offen und wird nicht gespeichert: ein gespeichertes Zeichen änderte das Bild
  // der Gliederung.
  test('Taktisches Zeichen setzen', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}?reiter=angaben`);
    const paneel = page.getByRole('region', { name: 'Taktisches Zeichen' });
    await paneel.getByRole('button', { name: /^Organisation (bearbeiten|eintragen)$/ }).click();
    const auswahl = paneel.getByRole('combobox', { name: 'Organisation' });
    await waehleIn(auswahl, 'Feuerwehr');
    await auswahl.blur();
    await page.mouse.move(0, 0);
    await fotografiere(paneel, KAPITEL, 'zeichen');
  });

  test('Block „Aufgelöst“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
    const block = page.locator('[data-lfh="entlassen-block"]').filter({ hasText: 'Aufgelöst' });
    await block.getByText('Aufgelöst (1)').click();
    await expect(
      block.getByRole('list', { name: 'Aufgelöst' }).getByText('Erkundungstrupp'),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(block, KAPITEL, 'aufgeloest');
  });
  // Zuletzt: Anlegen und Zuordnen ändern die Staffel, die Bilder davor zeigen sie ohne Jonas Probe.
  test('Arbeitsplatz am Tablet mit Blatt „Personen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    const rettung = await einheitNamens(page.request, demo.id, 'Rettungsstaffel');
    // Erst hier: eine zweite freie Kraft verlängerte die Spalte „Personen“ der Bilder davor.
    await fuelle(page, 'post', `/api/incidents/${demo.id}/personnel`, {
      adhoc: { name: 'Jonas Probe' },
    });
    await alsTabletMitHandschuh(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/einheiten/${rettung.id}`);
    const arbeitsplatz = page.locator('[data-lfh="einheit-arbeitsplatz"][data-form="tablet"]');
    await expect(
      arbeitsplatz
        .getByRole('region', { name: 'Fahrzeuge und Besatzung' })
        .getByRole('group', { name: 'Fahrzeug Musterstadt 83-1' }),
    ).toBeVisible();
    await arbeitsplatz.getByRole('button', { name: /^Personen · \d+ frei$/ }).click();
    const blatt = page.getByRole('dialog').filter({
      has: page.locator('[data-lfh="arbeitsplatz-blatt-personen"]'),
    });
    await blatt.getByRole('button', { name: 'Jonas Probe nach Rettungsstaffel' }).click();
    await expect(blatt.getByText('Zugeordnet: Jonas Probe → Rettungsstaffel')).toBeVisible();
    await expect(
      blatt.getByRole('button', { name: 'Mia Beispiel nach Rettungsstaffel' }),
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'arbeitsplatz-tablet');
  });

  test('Neue Oberfläche: Tafel und Akte', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await mitNeuerOberflaeche(page, async () => {
      await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
      await page.getByRole('button', { name: 'Rettungsstaffel', exact: true }).click();
      const akte = page.getByRole('complementary', { name: 'Rettungsstaffel' });
      for (const name of ['Rückmeldung eintragen', 'Verschieben'])
        await expect(akte.getByRole('button', { name })).toBeVisible();
      await expect(akte.getByText('Musterstadt 83-1').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Alarme, keiner offen' })).toBeVisible();
      await page.mouse.move(0, 0);
      await fotografiere(page, KAPITEL, 'neue-oberflaeche');
    });
  });

  test('Neue Oberfläche: Status aller Fahrzeuge', async ({ page }) => {
    // So hoch, dass der ganze Teil über dem Fuß der Akte steht.
    await page.setViewportSize({ width: 1440, height: 1600 });
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await mitNeuerOberflaeche(page, async () => {
      await page.goto(`/einsaetze/${demo.id}/kraefteuebersicht`);
      await page.getByRole('button', { name: 'Rettungsstaffel', exact: true }).click();
      const akte = page.getByRole('complementary', { name: 'Rettungsstaffel' });
      const teil = akte.getByRole('region', { name: 'Fahrzeuge und Besatzung' });
      await teil.getByRole('button', { name: 'Alle setzen' }).click();
      // Gewählt, nicht gesetzt: Die Demo-Daten bleiben, wie sie sind.
      await teil
        .getByRole('radiogroup', { name: 'Status für alle Fahrzeuge' })
        .getByRole('radio', { name: 'S3' })
        .click();
      await expect(teil.getByRole('button', { name: /auf S3 setzen$/ })).toBeVisible();
      await page.mouse.move(0, 0);
      await fotografiere(teil, KAPITEL, 'alle-setzen');
    });
  });
});

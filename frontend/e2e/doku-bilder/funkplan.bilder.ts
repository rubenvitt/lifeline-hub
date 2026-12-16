import type { APIRequestContext } from '@playwright/test';
import { waehleIn } from '../auswahl-kern';
import {
  KONTEXTE,
  apiAlsAdmin,
  anmelden,
  demoEinsatz,
  expect,
  fotografiere,
  fuehrungsstelleOrtFuellen,
  fuelle,
  skizze,
  test,
  uhrAnhalten,
} from './kern';

/**
 * Bilder des Kapitels „Fernmeldewesen mit Kommunikationsplan, Funkplan und Fernmeldeskizze“
 * (`docs/anwender/kapitel/funkplan.md`). Seit LLH-1180 liegen die Seiten im Modul Fernmeldewesen
 * (Reiter unter dem h1), die Altadressen unter „Stab“ leiten um; seit LLH-2601 öffnet das Modul
 * mit dem Kommunikationsplan.
 *
 * Gezeigte Ansichten — wer sie umbaut, erzeugt die Bilder neu
 * (`pnpm doku:bilder --grep funkplan`, Mitänderungsregel in `docs/anwender/AGENTS.md`):
 *   tabelle.png             frontend/src/fernmeldewesen/FunkplanTabelleAnsicht.tsx (Blöcke je Sprechgruppe,
 *                           Lücken am Ort), frontend/src/pages/FunkplanPage.tsx
 *   eingabe-am-ort.png      frontend/src/fernmeldewesen/eingabeAmOrt/ (Eingabe am Ort, LLH-2600)
 *   skizze.png              frontend/src/pages/FunkplanPage.tsx, frontend/src/fernmeldewesen/FernmeldeskizzeBild.tsx
 *   kommunikationsplan.png  frontend/src/pages/KommunikationsplanPage.tsx,
 *                           frontend/src/fernmeldewesen/OrganigrammAnsicht.tsx
 *   kommunikationsplan-handy.png  dieselben, am Handy
 *   verbindung.png          frontend/src/fernmeldewesen/KommunikationsplanDialoge.tsx
 *   zuordnen.png            frontend/src/fernmeldewesen/SprechgruppeZuordnenDialog.tsx
 *   ausgeben.png            frontend/src/fernmeldewesen/FassungAusgebenDialog.tsx,
 *                           frontend/src/fernmeldewesen/useFassungAmPlan.tsx (LLH-2604)
 *   skizze-ein-datensatz.png  docs/anwender/skizzen/funkplan/ein-datensatz.svg (keine Ansicht)
 *
 * Füllung (D3): der Demo-Einsatz kennt keine Sprechgruppen und keinen Kommunikationsplan. Drei
 * einsatzlokale Sprechgruppen, die eigene Führungsstelle, Funkangaben an zwei Abschnitten und
 * zwei Einheiten sowie zwei externe Stellen und die Stelle S5 kommen über die API, jeweils nur, wenn sie fehlen
 * (ein Lauf aller Kapitel teilt eine Datenbank). Logistik und drei Einheiten bleiben ohne
 * Sprechgruppe: so zeigen die Lücken am Ort, wofür sie da sind.
 */

const KAPITEL = 'funkplan';

interface Sprechgruppe {
  id: number;
  bezeichnung: string;
}

/** Einsatzlokale Sprechgruppe, angelegt nur, wenn es sie im Einsatz noch nicht gibt. */
async function sprechgruppe(
  api: APIRequestContext,
  einsatzId: number,
  bezeichnung: string,
  betriebsart: 'TMO' | 'DMO',
): Promise<Sprechgruppe> {
  const liste = await api.get(`/api/incidents/${einsatzId}/talk-groups`);
  expect(liste.ok(), `Sprechgruppen: ${liste.status()}`).toBe(true);
  const vorhanden = ((await liste.json()) as Sprechgruppe[]).find(
    (s) => s.bezeichnung === bezeichnung,
  );
  return (
    vorhanden ??
    fuelle<Sprechgruppe>(api, 'post', `/api/incidents/${einsatzId}/talk-groups`, {
      bezeichnung,
      betriebsart,
    })
  );
}

/** Id eines Datensatzes aus einer Liste des Einsatzes, nach Name. */
async function idNachName(api: APIRequestContext, pfad: string, name: string): Promise<number> {
  const liste = (await (await api.get(pfad)).json()) as { id: number; name: string }[];
  const treffer = liste.find((x) => x.name === name);
  expect(treffer, `${pfad}: „${name}“`).toBeDefined();
  return treffer!.id;
}

test.describe(KAPITEL, () => {
  test.beforeAll(async () => {
    const api = await apiAlsAdmin();
    const demo = await demoEinsatz(api);
    const { id } = demo;
    const e = `/api/incidents/${id}`;
    const el = await sprechgruppe(api, id, 'TMO 311_F_EL', 'TMO');
    const san = await sprechgruppe(api, id, 'TMO 311_F_SAN', 'TMO');
    const dmo = await sprechgruppe(api, id, 'DMO 505', 'DMO');

    const fs = await (await api.get(`${e}/command-post`)).json();
    if (!fs.rufname) {
      const fahrzeuge = (await (await api.get(`${e}/vehicles`)).json()) as {
        id: number;
        funkrufname: string;
      }[];
      const elw = fahrzeuge.find((f) => f.funkrufname === 'Musterstadt 11-1');
      await fuelle(api, 'patch', `${e}/command-post`, {
        rufname: 'Florian Musterstadt 11-1',
        verbindungen: [{ mittel: 'festnetz', wert: '0561 123 4567' }],
        sprechgruppe_ids: [el.id, dmo.id],
        fahrzeug_ids: elw ? [elw.id] : [],
      });
    }
    await fuehrungsstelleOrtFuellen(api, id);

    // Die Zuordnung ersetzt die Menge: wiederholt ist sie dieselbe.
    const abschnitte = `${e}/sectors`;
    await fuelle(
      api,
      'patch',
      `${abschnitte}/${await idNachName(api, abschnitte, 'Sanitätsdienst')}`,
      {
        sprechgruppe_ids: [el.id, san.id],
        verbindungen: [{ mittel: 'mobil', wert: '0170 555 0101' }],
      },
    );
    await fuelle(
      api,
      'patch',
      `${abschnitte}/${await idNachName(api, abschnitte, 'UHS Turnhalle')}`,
      {
        sprechgruppe_ids: [san.id],
      },
    );
    await fuelle(api, 'patch', `${abschnitte}/${await idNachName(api, abschnitte, 'Betreuung')}`, {
      sprechgruppe_ids: [el.id],
      verbindungen: [{ mittel: 'mobil', wert: '0170 555 0202' }],
    });
    const einheiten = `${e}/units`;
    for (const name of ['Sanitätszug Musterstadt', 'Rettungsstaffel']) {
      await fuelle(api, 'patch', `${einheiten}/${await idNachName(api, einheiten, name)}`, {
        sprechgruppe_ids: [san.id],
      });
    }

    const plan = `${e}/staff/comms-plan`;
    const stellen = (await (await api.get(plan)).json()) as { bezeichnung?: string }[];
    if (!stellen.some((s) => s.bezeichnung === 'ILS Musterstadt')) {
      const neu = (await fuelle(api, 'post', `${plan}/positions?antwort=stelle`, {
        stellenart: 'leitstelle',
        bezeichnung: 'ILS Musterstadt',
      })) as { id: number };
      await fuelle(api, 'post', `${plan}/positions/${neu.id}/connections`, {
        mittel: 'festnetz',
        wert: '0561 7000 112',
        hinweis: 'Lagedienst',
      });
    }
    const mitFunktion = stellen as { funktion?: string }[];
    if (!mitFunktion.some((s) => s.funktion === 's5')) {
      const neu = (await fuelle(api, 'post', `${plan}/positions?antwort=stelle`, {
        stellenart: 'funktion',
        funktion: 's5',
      })) as { id: number };
      await fuelle(api, 'post', `${plan}/positions/${neu.id}/connections`, {
        mittel: 'email',
        wert: 'presse@musterstadt.example',
      });
    }
    if (!stellen.some((s) => s.bezeichnung === 'Ordnungsamt Musterstadt')) {
      await fuelle(api, 'post', `${plan}/positions?antwort=stelle`, {
        stellenart: 'behoerde',
        bezeichnung: 'Ordnungsamt Musterstadt',
      });
    }
    await api.dispose();
  });

  test('Funkplan als Tabelle je Sprechgruppe mit Lücken am Ort', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen/funkplan`);
    const tabelle = page.getByRole('table', { name: 'Funkplan' });
    await expect(tabelle.getByText('Florian Musterstadt 11-1').first()).toBeVisible();
    await expect(tabelle.getByText('UHS Turnhalle').first()).toBeVisible();
    await expect(tabelle.getByText('ohne Sprechgruppe')).toBeVisible();
    // Die Tabelle allein: das Bild zeigt die Blöcke, nicht Kopf und Wurzel darüber.
    await fotografiere(tabelle, KAPITEL, 'tabelle');
  });

  test('Eingabe am Ort an einer Einheit', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen/funkplan`);
    await expect(page.locator('[data-lfh="plankopf-luecken"][data-anzahl]:visible')).toBeVisible();
    // Eine Einheit ohne Sprechgruppe: ihre Lücke steht gestrichelt im Block „ohne Sprechgruppe“.
    const luecke = page
      .getByRole('table', { name: 'Funkplan' })
      .locator('tr[data-stelle^="eh-"] [data-luecke$=":ohne-sprechgruppe"]')
      .first();
    await luecke.scrollIntoViewIfNeeded();
    await luecke.click();
    const eingabe = page.getByRole('form', { name: /^Kommunikation / });
    await expect(eingabe).toBeVisible();
    await expect(eingabe.getByLabel('Sprechgruppe')).toBeFocused();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'eingabe-am-ort');
  });

  test('Fernmeldeskizze', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen/funkplan?ansicht=skizze`);
    const blatt = page.locator('[data-lfh="funkplan-blatt"]');
    await expect(blatt.locator('svg text').filter({ hasText: '311_F_SAN' }).first()).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page.locator('[data-lfh="fernmeldeskizze"]'), KAPITEL, 'skizze');
  });

  test('Kommunikationsplan', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen`);
    const plan = page.locator('[data-lfh="organigramm"]');
    await expect(plan.getByText('0561 7000 112')).toBeVisible();
    await expect(plan.getByText('presse@musterstadt.example')).toBeVisible();
    await expect(plan.getByRole('link', { name: 'Sanitätsdienst' })).toBeVisible();
    // Die eigene Führungsstelle (LFH-1148) lädt getrennt; ohne Anker fehlte ihr Kasten mal.
    await expect(plan.getByText('0561 123 4567')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(page, KAPITEL, 'kommunikationsplan');
  });

  test('Kommunikationsplan am Handy', async ({ browser }) => {
    const kontext = await browser.newContext({ viewport: KONTEXTE.handy });
    const page = await kontext.newPage();
    try {
      await anmelden(page);
      const demo = await demoEinsatz(page);
      await uhrAnhalten(page);
      await page.goto(`/einsaetze/${demo.id}/fernmeldewesen`);
      const plan = page.locator('[data-lfh="organigramm"][data-form="handy"]');
      await expect(plan.getByText('0561 123 4567')).toBeVisible();
      const logistik = plan.getByRole('button', { name: /^EA \d+ Logistik/ });
      await logistik.click();
      await expect(plan.getByText('Erkundungstrupp Mühlbach')).toBeVisible();
      // Der ganze Schirm, mit dem aufgeklappten Abschnitt in der Mitte: ein Ausschnitt des
      // Organigramms wäre höher als der Schirm, und der Kopf der App läge darüber.
      await logistik.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.mouse.move(0, 0);
      await fotografiere(page, KAPITEL, 'kommunikationsplan-handy');
    } finally {
      await kontext.close();
    }
  });

  test('Dialog „Verbindung hinzufügen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen`);
    await page
      .getByRole('button', { name: /^Verbindung zu .*Ordnungsamt Musterstadt.* hinzufügen$/ })
      .click();
    const dialog = page.getByRole('dialog', { name: /^Verbindung hinzufügen · / });
    await waehleIn(dialog.getByRole('combobox', { name: 'Mittel' }), 'Mobil');
    await dialog.getByLabel('Nummer/Adresse').fill('0170 555 0300');
    await dialog.getByLabel('Hinweis').fill('Bereitschaft, rund um die Uhr');
    await dialog.getByLabel('Hinweis').blur();
    // Der Zeiger stünde sonst über dem Feld unter der Auswahlliste (hervorgehobener Rahmen).
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'verbindung');
  });

  test('Dialog „DMO 505 zuordnen“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen/funkplan`);
    // „DMO 505“ trägt nur die Führungsstelle: die Lücke „nur ein Teilnehmer“ bietet den Dialog an.
    await page
      .getByRole('table', { name: 'Funkplan' })
      .locator('tbody[data-block]')
      .filter({ hasText: 'DMO 505' })
      .locator('[data-luecke$=":ein-teilnehmer"]')
      .click();
    const dialog = page.getByRole('dialog', { name: 'DMO 505 zuordnen' });
    await waehleIn(dialog.getByRole('combobox', { name: 'Stellen' }), 'Logistik');
    // Die Liste der Mehrfachauswahl bleibt offen und läge über dem Fuß des Dialogs.
    await dialog.getByText('Teilnehmer', { exact: true }).click();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'zuordnen');
  });

  test('Dialog „Ausgeben …“', async ({ page }) => {
    await anmelden(page);
    const demo = await demoEinsatz(page);
    await uhrAnhalten(page);
    await page.goto(`/einsaetze/${demo.id}/fernmeldewesen`);
    await expect(page.locator('[data-lfh="organigramm"]').getByText('0561 123 4567')).toBeVisible();
    await page.locator('[data-lfh="fassung-ausgeben"]:visible').click();
    const dialog = page.getByRole('dialog', { name: /^Ausgeben/ });
    // Erst mit gezählten Lücken und gerechneten Änderungen ist der Dialog bereit.
    await expect(dialog.locator('[data-lfh="fassung-luecken"][data-anzahl]')).toBeVisible();
    await page.mouse.move(0, 0);
    await fotografiere(dialog, KAPITEL, 'ausgeben');
  });

  test('Skizze Ein Datensatz, drei Pläne', async ({ page }) => {
    await skizze(page, KAPITEL, 'ein-datensatz');
  });
});
